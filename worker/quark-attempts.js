// Each share has one coordinator across all edge locations and callers.
const WINDOW_MS = 3600_000;
// An attempt Quark never answered (a timeout, an outage) may or may not have
// reached it. It is held for a shorter time, so a slow hour on Quark's side
// does not lock a share's passcode check for everyone until the hour is out.
const UNANSWERED_WINDOW_MS = 600_000;
const MAX_ATTEMPTS = 2;
// Codes the Worker itself listed for the share (signed on the page, or read
// from an index by the Worker) are checked from a separate allowance, so a
// caller posting made-up codes cannot use up the checks of the real ones.
const MAX_LISTED_ATTEMPTS = 4;
// What Quark said about a passcode (by its hash) is remembered for the hour:
// a refused one is never sent again, and a verified one may always be
// confirmed, however many guesses the share has refused.
const OUTCOME_MS = 3600_000;
// Table names are fixed here, never taken from a request.
const TABLES = ['attempts', 'listed_attempts'];
export const QUARK_ATTEMPT_HOST = 'quark-attempts.internal';

export class QuarkPasscodeAttempts {
    constructor(state) {
        this.storage = state.storage;
        this.sql = state.storage.sql;
    }

    async fetch(request) {
        const response = await this.handle(request);
        // Whatever the share now holds is deleted once it has expired.
        if (await this.storage.getAlarm() === null) await this.storage.setAlarm(Date.now() + WINDOW_MS);
        return response;
    }

    async handle(request) {
        const now = Date.now();
        const action = new URL(request.url).pathname.slice(1);
        const body = await request.json().catch(() => ({}));
        // Created after the body is read: the expiry alarm may have deleted
        // the tables while this request was waiting for it.
        this.sql.exec('CREATE TABLE IF NOT EXISTS attempts (id TEXT PRIMARY KEY, expires INTEGER NOT NULL)');
        this.sql.exec('CREATE TABLE IF NOT EXISTS listed_attempts (id TEXT PRIMARY KEY, expires INTEGER NOT NULL)');
        this.sql.exec('CREATE TABLE IF NOT EXISTS outcomes (code TEXT PRIMARY KEY, verdict TEXT NOT NULL, expires INTEGER NOT NULL)');
        const code = typeof body?.code === 'string' ? body.code.slice(0, 64) : '';
        const table = body?.listed === true ? 'listed_attempts' : 'attempts';
        const limit = body?.listed === true ? MAX_LISTED_ATTEMPTS : MAX_ATTEMPTS;
        if (action === 'settle') {
            const reservation = typeof body?.reservation === 'string' ? body.reservation : '';
            // Callers that sent the same wrong code before its first refusal
            // was recorded hold one slot between them, not one each.
            const refusedBefore = body.outcome === 'refused' && code !== ''
                && this.sql.exec('SELECT 1 FROM outcomes WHERE code = ? AND verdict = ? AND expires > ?', code, 'refused', now).toArray().length > 0;
            if (body.outcome === 'unanswered') {
                this.sql.exec(`UPDATE ${table} SET expires = MIN(expires, ?) WHERE id = ?`, now + UNANSWERED_WINDOW_MS, reservation);
            } else if (body.outcome !== 'refused' || refusedBefore) {
                this.sql.exec(`DELETE FROM ${table} WHERE id = ?`, reservation);
            }
            if (code && (body.outcome === 'refused' || body.outcome === 'verified')) {
                this.sql.exec('INSERT OR REPLACE INTO outcomes VALUES (?, ?, ?)', code, body.outcome, now + OUTCOME_MS);
            }
            return new Response(null, { status: 204 });
        }
        for (const name of TABLES) this.sql.exec(`DELETE FROM ${name} WHERE expires <= ?`, now);
        this.sql.exec('DELETE FROM outcomes WHERE expires <= ?', now);
        const known = code ? this.sql.exec('SELECT verdict FROM outcomes WHERE code = ?', code).toArray()[0]?.verdict : undefined;
        if (known === 'refused') return Response.json({ reservation: null, known });
        const id = globalThis.crypto.randomUUID();
        // A single conditional insert reserves capacity before contacting
        // Quark; a passcode Quark already accepted needs no capacity.
        const reserved = this.sql.exec(`INSERT INTO ${table} SELECT ?, ?
            WHERE ? OR (SELECT COUNT(*) FROM ${table}) < ? RETURNING id`, id, now + WINDOW_MS, known === 'verified' ? 1 : 0, limit).toArray();
        return Response.json({ reservation: reserved[0]?.id ?? null, ...(known ? { known } : {}) });
    }

    // Runs on the share's alarm. Expired rows are dropped; once none is left,
    // so is the share's whole storage. It never creates a table.
    async expire() {
        const now = Date.now();
        for (const name of [...TABLES, 'outcomes']) this.sql.exec(`DELETE FROM ${name} WHERE expires <= ?`, now);
        const { latest } = this.sql.exec(`SELECT MAX(expires) AS latest FROM (SELECT expires FROM attempts
            UNION ALL SELECT expires FROM listed_attempts UNION ALL SELECT expires FROM outcomes)`).toArray()[0];
        if (latest === null) await this.storage.deleteAll();
        else await this.storage.setAlarm(latest);
    }
}

// Resolves to null when no attempt may be made, to { known: 'refused' } when
// Quark already refused this passcode, or to the reservation's settle calls:
// `verified`, `refused`, `release` (no answer about the passcode) and
// `unanswered` (keep the slot for the shorter window only). `listed` draws
// on the allowance for codes the Worker itself listed for the share.
export async function reserveQuarkAttempt(binding, id, timeoutMs, code = '', { listed = false } = {}) {
    if (!binding) return null;
    const stub = binding.getByName(`quark-share:${id}`);
    const base = `https://${QUARK_ATTEMPT_HOST}/`;
    const response = await stub.fetch(`${base}reserve`, {
        method: 'POST', body: JSON.stringify({ code, ...(listed ? { listed: true } : {}) }), signal: globalThis.AbortSignal.timeout(timeoutMs)
    });
    if (!response.ok) throw new Error('Quark attempt coordination unavailable');
    const { reservation, known } = await response.json();
    if (known === 'refused') return { known };
    if (typeof reservation !== 'string') return null;
    const settle = outcome => async () => {
        await stub.fetch(`${base}settle`, {
            method: 'POST', body: JSON.stringify({ reservation, outcome, code, ...(listed ? { listed: true } : {}) }), signal: globalThis.AbortSignal.timeout(3000)
        });
    };
    return {
        known, verified: settle('verified'), refused: settle('refused'), release: settle('release'), unanswered: settle('unanswered')
    };
}
