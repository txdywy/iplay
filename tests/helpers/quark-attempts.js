import { DatabaseSync } from 'node:sqlite';
import { QuarkPasscodeAttempts } from '../../worker/quark-attempts.js';

// A SQLite-backed Durable Object's storage on node:sqlite, with the calls this
// project's objects use. `fireAlarm` starts the scheduled alarm the way the
// runtime does: it is no longer set while the handler runs.
export function testDurableStorage(t) {
    const db = new DatabaseSync(':memory:');
    t.after(() => db.close());
    const kv = new Map();
    let alarm = null;
    const tables = () => db.prepare("SELECT name FROM sqlite_master WHERE type = 'table' ORDER BY name").all().map(row => row.name);
    return {
        sql: {
            exec(statement, ...args) {
                const rows = db.prepare(statement).all(...args);
                return { toArray: () => rows, one: () => rows[0] };
            }
        },
        async get(key) { return kv.get(key); },
        async put(key, value) { kv.set(key, value); },
        async getAlarm() { return alarm; },
        async setAlarm(time) { alarm = Number(time); },
        async deleteAll() {
            for (const name of tables()) db.exec(`DROP TABLE "${name}"`);
            kv.clear();
            alarm = null;
        },
        tables,
        fireAlarm() {
            const scheduled = alarm;
            alarm = null;
            return scheduled;
        }
    };
}

export function testQuarkAttempts(t) {
    const shares = new Map();
    return {
        getByName(id) {
            if (!shares.has(id)) {
                const storage = testDurableStorage(t);
                const coordinator = new QuarkPasscodeAttempts({ storage });
                shares.set(id, { storage, fetch: (url, options) => coordinator.fetch(new Request(url, options)) });
            }
            return shares.get(id);
        }
    };
}
