import { AGGREGATE_SNAPSHOT_HOST, expireAggregateSnapshot, handleAggregateSnapshot } from './aggregate-snapshot.js';
import { createHttpError, remainingDeadlineMs } from './core.js';
import { QuarkPasscodeAttempts, QUARK_ATTEMPT_HOST } from './quark-attempts.js';
import { TelegramInbox, TELEGRAM_INBOX_HOST } from './telegram-inbox.js';

// Keep the existing deployed SQLite class. The unprefixed WPZY fingerprints
// and separately prefixed Quark, aggregate and Telegram names use different
// Durable Object instances. Only Telegram uses the inbox alarm engine.
const TELEGRAM_ALARM_MARKER = 'telegram-inbox-alarm-v1';
export class WpzyCacheSession {
    constructor(state, env) {
        this.sql = state.storage.sql;
        this.state = state;
        this.env = env;
    }

    getTelegramInbox() {
        this.telegramInbox ??= new TelegramInbox(this.state, this.env);
        return this.telegramInbox;
    }

    async alarm() {
        if (await this.state.storage.get(TELEGRAM_ALARM_MARKER) === true) {
            await this.getTelegramInbox().alarm();
            return;
        }
        // The other alarms expire a share's passcode attempts or an aggregate
        // snapshot; WPZY sessions set none. The object's tables say which,
        // and an alarm never creates one.
        const tables = new Set(this.sql.exec(`SELECT name FROM sqlite_master
            WHERE type = 'table' AND name IN ('outcomes', 'aggregate_snapshot')`).toArray().map(row => row.name));
        if (tables.has('outcomes')) {
            this.attempts ??= new QuarkPasscodeAttempts(this.state);
            await this.attempts.expire();
        } else if (tables.has('aggregate_snapshot')) await expireAggregateSnapshot(this.state.storage);
    }

    async fetch(request) {
        const host = new URL(request.url).hostname;
        if (host === TELEGRAM_INBOX_HOST) {
            if (request.method !== 'POST' || new URL(request.url).pathname !== '/enqueue') {
                return new Response(null, { status: 404 });
            }
            // Persist the route before the engine can enqueue and schedule an
            // alarm. A new instance after eviction must recover the same engine.
            this.telegramAlarmReady ??= this.state.storage.get(TELEGRAM_ALARM_MARKER)
                .then(marked => marked === true ? undefined : this.state.storage.put(TELEGRAM_ALARM_MARKER, true))
                .catch(error => {
                    this.telegramAlarmReady = null;
                    throw error;
                });
            await this.telegramAlarmReady;
            return this.getTelegramInbox().fetch(request);
        }
        if (host === AGGREGATE_SNAPSHOT_HOST) return handleAggregateSnapshot(request, this.state.storage);
        if (host === QUARK_ATTEMPT_HOST) {
            this.attempts ??= new QuarkPasscodeAttempts(this.state);
            return this.attempts.fetch(request);
        }
        if (!this.sessionReady) {
            this.sql.exec('CREATE TABLE IF NOT EXISTS session (id INTEGER PRIMARY KEY, generation INTEGER NOT NULL, revoked INTEGER NOT NULL)');
            this.sql.exec('INSERT OR IGNORE INTO session VALUES (1, 0, 0)');
            this.sessionReady = true;
        }
        if (request.method === 'POST') {
            const { generation, revoked } = await request.json();
            this.sql.exec(`UPDATE session SET generation = generation + ?, revoked = ?
                WHERE id = 1 AND generation = ? AND revoked != ?`, revoked, revoked, generation, revoked);
        }
        return Response.json(this.sql.exec('SELECT generation FROM session WHERE id = 1').one().generation);
    }
}

export function getWpzyCacheSession(binding, fingerprint, deadline = null) {
    let stub;
    // A coordination outage is a temporary 503 for the visitor, not a 500.
    return async (generation, revoked) => {
        let response;
        try {
            stub ??= binding.getByName(fingerprint);
            const signal = globalThis.AbortSignal.timeout(remainingDeadlineMs(deadline, 1500));
            response = await stub.fetch('https://wpzy-cache.internal/', generation === undefined ? { signal } : {
                method: 'POST', signal,
                body: JSON.stringify({ generation, revoked: Number(revoked) })
            });
        } catch {
            throw createHttpError('WPZY cache coordination unavailable', 503);
        }
        if (!response.ok) throw createHttpError('WPZY cache coordination unavailable', 503);
        const value = await response.json().catch(() => null);
        if (!Number.isInteger(value)) throw createHttpError('WPZY cache coordination unavailable', 503);
        return value;
    };
}
