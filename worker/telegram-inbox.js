// The public Worker acknowledges only after this inbox stores the update.
// An alarm recovers unsent work independently of the webhook invocation.
import { logEvent, logErrorMessage } from './core.js';
import { processTelegramUpdate } from './telegram.js';

export const TELEGRAM_INBOX_HOST = 'telegram-inbox.internal';
const INBOX_ORIGIN = 'https://' + TELEGRAM_INBOX_HOST;
const MAX_ATTEMPTS = 3;
const JOB_RETRY_MS = 15_000;
const RECOVERY_MS = 45_000;
const SEEN_MS = 48 * 60 * 60_000;
const MAX_PENDING = 50;
export const TELEGRAM_EFFECT = Symbol('telegram-inbox-effect');

export async function enqueueTelegramUpdate(binding, botId, update) {
    const id = update.update_id;
    // Stable routing across isolates and deliveries, with bounded shard load.
    const object = binding.getByName(`telegram:${botId}:${id % 32}`);
    return object.fetch(INBOX_ORIGIN + '/enqueue', {
        method: 'POST', body: JSON.stringify(update), signal: globalThis.AbortSignal.timeout(3000)
    });
}

export class TelegramInbox {
    constructor(ctx, env) {
        this.ctx = ctx;
        this.env = env;
        this.storage = ctx.storage;
        this.sql = ctx.storage.sql;
        this.sql.exec(`CREATE TABLE IF NOT EXISTS inbox (
            id INTEGER PRIMARY KEY, payload TEXT, attempts INTEGER NOT NULL,
            due INTEGER NOT NULL, expires INTEGER, effects TEXT NOT NULL DEFAULT '[]'
        )`);
        this.sql.exec('CREATE INDEX IF NOT EXISTS inbox_due ON inbox(due) WHERE payload IS NOT NULL');
    }

    async fetch(request) {
        if (request.method !== 'POST' || request.url !== INBOX_ORIGIN + '/enqueue') return new Response(null, { status: 404 });
        const update = await request.json();
        const id = update?.update_id;
        if (!Number.isSafeInteger(id) || id <= 0) return new Response(null, { status: 400 });
        const now = Date.now();
        const outcome = this.storage.transactionSync(() => {
            this.sql.exec('DELETE FROM inbox WHERE expires <= ?', now);
            if ([...this.sql.exec('SELECT id FROM inbox WHERE id = ?', id)].length) return 'duplicate';
            if (this.sql.exec('SELECT COUNT(*) AS n FROM inbox WHERE payload IS NOT NULL').one().n >= MAX_PENDING) return 'full';
            this.sql.exec('INSERT INTO inbox (id, payload, attempts, due) VALUES (?, ?, 0, ?)', id, JSON.stringify(update), now);
            return 'saved';
        });
        if (outcome === 'full') return new Response(null, { status: 503 });
        // Always reconcile alarms on duplicate deliveries, including a
        // previous request interrupted immediately after inserting the row.
        await this.scheduleNext();
        return Response.json({ ok: true, duplicate: outcome === 'duplicate' });
    }

    async scheduleNext({ recovery = false } = {}) {
        // Only pending work wakes the object. Expired dedupe markers are
        // removed by the next enqueue or job, never by an alarm of their own.
        const next = this.sql.exec('SELECT MIN(due) AS time FROM inbox WHERE payload IS NOT NULL').one().time;
        if (next === null) {
            // Clear the recovery alarm processNext set before running the job.
            if (recovery) await this.storage.deleteAlarm();
            return;
        }
        const target = Math.max(Date.now() + 25, next);
        const current = await this.storage.getAlarm();
        if (current === null || current > target || recovery) await this.storage.setAlarm(target);
    }

    // The platform runs at most one alarm() at a time per object.
    async alarm() {
        await this.processNext();
    }

    async processNext() {
        const now = Date.now();
        this.sql.exec('DELETE FROM inbox WHERE expires <= ?', now);
        const row = this.sql.exec('SELECT id, payload, attempts, effects FROM inbox WHERE payload IS NOT NULL AND due <= ? ORDER BY due, id LIMIT 1', now).toArray()[0];
        if (!row) return this.scheduleNext();
        // A crash during processing still leaves a recovery alarm and payload.
        this.sql.exec('UPDATE inbox SET attempts = attempts + 1, due = ? WHERE id = ?', now + RECOVERY_MS, row.id);
        await this.scheduleNext({ recovery: true });
        const effects = JSON.parse(row.effects);
        let effectIndex = 0;
        let uncertain = false;
        const persistEffects = () => this.sql.exec('UPDATE inbox SET effects = ? WHERE id = ?', JSON.stringify(effects), row.id);
        const effect = async (method, payload, run) => {
            if (uncertain) throw new Error('Telegram previously accepted or may have accepted a reply');
            const index = effectIndex++;
            const bytes = await globalThis.crypto.subtle.digest('SHA-256', new globalThis.TextEncoder().encode(JSON.stringify([method, payload])));
            const key = Array.from(new Uint8Array(bytes), byte => byte.toString(16).padStart(2, '0')).join('');
            const previous = effects[index];
            if (previous) {
                if ((previous.status !== 'retryable' && previous.key !== key) || previous.status === 'sending') {
                    uncertain = true;
                    throw new Error('Telegram reply delivery uncertain; not replaying');
                }
                if (previous.status === 'sent') return previous.result;
                if (previous.status === 'rejected') {
                    const rejected = new Error('Telegram rejected the earlier request');
                    rejected.telegramDescription = previous.description;
                    rejected.telegramDefinitive = true;
                    throw rejected;
                }
                // An explicit rate limit did not send. Retry this ordinal,
                // preserving the other effects that were already acknowledged.

            }
            effects[index] = { key, status: 'sending' };
            // A storage output gate protects this checkpoint before outbound I/O.
            persistEffects();
            try {
                const answer = await run();
                effects[index] = { key, status: 'sent', result: { message_id: answer?.message_id ?? null } };
                persistEffects();
                return answer;
            } catch (error) {
                if (error.telegramDefinitive && error.status !== 429) {
                    effects[index] = { key, status: 'rejected', description: error.telegramDescription };
                } else if (error.telegramDefinitive) {
                    effects[index] = { key, status: 'retryable' };
                } else uncertain = true;
                persistEffects();
                throw error;
            }
        };
        try {
            if (row.attempts >= MAX_ATTEMPTS) throw new Error('Telegram update exceeded retry allowance');
            const jobContext = { waitUntil: promise => this.ctx.waitUntil(promise) };
            await processTelegramUpdate(JSON.parse(row.payload), { ...this.env, [TELEGRAM_EFFECT]: effect }, jobContext);
            if (uncertain) throw new Error('Telegram reply outcome is uncertain');
            this.finish(row.id);
        } catch (error) {
            if (uncertain || row.attempts + 1 >= MAX_ATTEMPTS) {
                this.finish(row.id);
                logEvent('error', 'telegram_inbox_processing_stopped', { error: logErrorMessage(error), uncertain });
            } else {
                const delay = Math.max(JOB_RETRY_MS * (row.attempts + 1), error.telegramRetryAfterMs || 0);
                this.sql.exec('UPDATE inbox SET due = ? WHERE id = ?', Date.now() + delay, row.id);
                logEvent('warn', 'telegram_inbox_retry', { error: logErrorMessage(error) });
            }
        }
        await this.scheduleNext({ recovery: true });
    }

    finish(id) {
        this.sql.exec("UPDATE inbox SET payload = NULL, effects = '[]', expires = ? WHERE id = ?", Date.now() + SEEN_MS, id);
    }
}
