// Authoritative snapshot publication. Cache API writes alone cannot order
// different Worker invocations (or different edge locations).
export const AGGREGATE_SNAPSHOT_HOST = 'aggregate-snapshot.internal';
const LIMIT = 1024 * 1024;

function init(storage) {
    storage.sql.exec(`CREATE TABLE IF NOT EXISTS aggregate_snapshot (
        id INTEGER PRIMARY KEY, next_generation INTEGER NOT NULL, generation INTEGER NOT NULL,
        expires INTEGER NOT NULL, payload TEXT
    )`);
    storage.sql.exec('INSERT OR IGNORE INTO aggregate_snapshot VALUES (1, 0, 0, 0, NULL)');
}

export async function expireAggregateSnapshot(storage) {
    init(storage);
    storage.sql.exec('UPDATE aggregate_snapshot SET payload = NULL WHERE expires <= ?', Date.now());
    const entry = storage.sql.exec('SELECT expires FROM aggregate_snapshot WHERE payload IS NOT NULL').toArray()[0];
    if (entry) await storage.setAlarm(Math.max(Date.now() + 25, entry.expires));
}

export async function handleAggregateSnapshot(request, storage) {
    init(storage);
    const path = new URL(request.url).pathname;
    if (request.method === 'GET' && path === '/snapshot') {
        const row = storage.sql.exec('SELECT generation, expires, payload FROM aggregate_snapshot WHERE id = 1').one();
        return Response.json({ revision: row.generation,
            snapshot: row.payload && row.expires > Date.now() ? JSON.parse(row.payload) : null });
    }
    if (request.method === 'POST' && path === '/begin') {
        const { next_generation: generation } = storage.sql.exec(
            'UPDATE aggregate_snapshot SET next_generation = next_generation + 1 WHERE id = 1 RETURNING next_generation'
        ).one();
        return Response.json(generation);
    }
    if (request.method === 'PUT' && path === '/snapshot') {
        const raw = await request.text();
        if (new globalThis.TextEncoder().encode(raw).byteLength > LIMIT) return new Response(null, { status: 413 });
        const { generation, expectedRevision = null, expiresAt, snapshot } = JSON.parse(raw);
        if (!Number.isSafeInteger(generation) || !Number.isSafeInteger(expiresAt) || expiresAt <= Date.now()) {
            return new Response(null, { status: 400 });
        }
        const rows = storage.sql.exec(`UPDATE aggregate_snapshot SET generation = ?, expires = ?, payload = ?
            WHERE id = 1 AND generation < ? AND next_generation >= ? AND (? IS NULL OR generation = ?) RETURNING generation`,
        generation, expiresAt, JSON.stringify(snapshot), generation, generation, expectedRevision, expectedRevision).toArray();
        if (rows.length) {
            const alarm = await storage.getAlarm();
            if (alarm === null || expiresAt < alarm) await storage.setAlarm(expiresAt);
        }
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
