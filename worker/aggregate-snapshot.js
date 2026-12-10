// Authoritative snapshot publication. Cache API writes alone cannot order
// different Worker invocations (or different edge locations).
export const AGGREGATE_SNAPSHOT_HOST = 'aggregate-snapshot.internal';
const LIMIT = 1024 * 1024;
// A run publishes within its own deadline (under half a minute) of taking its
// ticket. The object's storage is deleted only once it holds no live snapshot
// and no ticket was issued for this long.
const QUIET_MS = 120_000;

async function wakeNoEarlierThan(storage, time) {
    const alarm = await storage.getAlarm();
    if (alarm === null || alarm < time) await storage.setAlarm(time);
}

// Both counters start at the clock and a ticket is never below the clock that
// issued it. Storage is deleted only QUIET_MS after the last ticket, so every
// ticket from before a deletion is below the counters of the object created
// after it and can never publish there.
async function init(storage) {
    storage.sql.exec(`CREATE TABLE IF NOT EXISTS aggregate_snapshot (
        id INTEGER PRIMARY KEY, next_generation INTEGER NOT NULL, generation INTEGER NOT NULL,
        expires INTEGER NOT NULL, payload TEXT
    )`);
    const now = Date.now();
    const created = storage.sql.exec('INSERT OR IGNORE INTO aggregate_snapshot VALUES (1, ?, ?, 0, NULL) RETURNING id', now, now).toArray();
    // An object that is only ever read is deleted again too.
    if (created.length) await wakeNoEarlierThan(storage, now + QUIET_MS);
}

// The object's alarm. It never creates the table it reads.
export async function expireAggregateSnapshot(storage) {
    const row = storage.sql.exec('SELECT next_generation, expires, payload IS NOT NULL AS live FROM aggregate_snapshot WHERE id = 1').toArray()[0];
    const due = row ? Math.max(row.live ? row.expires : 0, row.next_generation + QUIET_MS) : 0;
    if (due > Date.now()) await storage.setAlarm(due);
    else await storage.deleteAll();
}

export async function handleAggregateSnapshot(request, storage) {
    const path = new URL(request.url).pathname;
    if (request.method === 'GET' && path === '/snapshot') {
        await init(storage);
        const row = storage.sql.exec('SELECT generation, expires, payload FROM aggregate_snapshot WHERE id = 1').one();
        return Response.json({ revision: row.generation,
            snapshot: row.payload && row.expires > Date.now() ? JSON.parse(row.payload) : null });
    }
    if (request.method === 'POST' && path === '/begin') {
        await init(storage);
        const { next_generation: generation } = storage.sql.exec(
            'UPDATE aggregate_snapshot SET next_generation = MAX(next_generation + 1, ?) WHERE id = 1 RETURNING next_generation', Date.now()
        ).one();
        await wakeNoEarlierThan(storage, generation + QUIET_MS);
        return Response.json(generation);
    }
    if (request.method === 'PUT' && path === '/snapshot') {
        const raw = await request.text();
        if (new globalThis.TextEncoder().encode(raw).byteLength > LIMIT) return new Response(null, { status: 413 });
        const { generation, expectedRevision = null, expiresAt, snapshot } = JSON.parse(raw);
        if (!Number.isSafeInteger(generation) || !Number.isSafeInteger(expiresAt) || expiresAt <= Date.now()) {
            return new Response(null, { status: 400 });
        }
        // After the body is read: the alarm may have deleted the table while
        // this request waited for it (and then this ticket cannot publish).
        await init(storage);
        const rows = storage.sql.exec(`UPDATE aggregate_snapshot SET generation = ?, expires = ?, payload = ?
            WHERE id = 1 AND generation < ? AND next_generation >= ? AND (? IS NULL OR generation = ?) RETURNING generation`,
        generation, expiresAt, JSON.stringify(snapshot), generation, generation, expectedRevision, expectedRevision).toArray();
        if (rows.length) await wakeNoEarlierThan(storage, expiresAt);
        return Response.json(rows.length > 0);
    }
    return new Response(null, { status: 405 });
}

export async function openAggregateSnapshot(binding, cacheUrl) {
    if (!binding) return null;
    const hash = await globalThis.crypto.subtle.digest('SHA-256', new globalThis.TextEncoder().encode(cacheUrl));
    const name = 'aggregate:' + Array.from(new Uint8Array(hash), byte => byte.toString(16).padStart(2, '0')).join('');
    const stub = binding.getByName(name);
    const call = async (path, method = 'GET', body) => {
        const result = await stub.fetch('https://' + AGGREGATE_SNAPSHOT_HOST + path, {
            method, body: body === undefined ? undefined : JSON.stringify(body), signal: globalThis.AbortSignal.timeout(1500)
        });
        if (!result.ok) throw new Error('Aggregate snapshot coordination unavailable');
        return result.json();
    };
    return {
        read: () => call('/snapshot'),
        begin: () => call('/begin', 'POST'),
        publish: (generation, expectedRevision, expiresAt, snapshot) => call('/snapshot', 'PUT', { generation, expectedRevision, expiresAt, snapshot })
    };
}
