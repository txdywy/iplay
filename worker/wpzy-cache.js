import { AGGREGATE_SNAPSHOT_HOST, expireAggregateSnapshot, handleAggregateSnapshot } from './aggregate-snapshot.js';
import { createHttpError, remainingDeadlineMs } from './core.js';
import { QuarkPasscodeAttempts, QUARK_ATTEMPT_HOST } from './quark-attempts.js';

// Keep the existing deployed class name. Unprefixed WPZY fingerprints and
// prefixed Quark share IDs address different SQLite objects.
export class WpzyCacheSession {
    constructor(state) {
        this.sql = state.storage.sql;
        this.state = state;
    }

    async alarm() {
        await expireAggregateSnapshot(this.state.storage);
    }

    async fetch(request) {
        const host = new URL(request.url).hostname;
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
    const stub = binding.getByName(fingerprint);
    // A coordination outage is a temporary 503 for the visitor, not a 500.
    return async (generation, revoked) => {
        let response;
        try {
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
