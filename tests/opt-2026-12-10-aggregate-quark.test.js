import test from 'node:test';
import assert from 'node:assert/strict';
import { WpzyCacheSession } from '../worker/wpzy-cache.js';
import { testDurableStorage } from './helpers/quark-attempts.js';

// One object of the shared Durable Object class, on node:sqlite storage.
function durableObject(t) {
    const storage = testDurableStorage(t);
    const object = new WpzyCacheSession({ storage }, {});
    return {
        storage,
        call: async (host, path, method = 'GET', body) => object.fetch(new Request(`https://${host}${path}`, {
            method, body: body === undefined ? undefined : JSON.stringify(body)
        })),
        // Runs the scheduled alarm at its time, as the runtime would.
        async runAlarm(clock) {
            const at = storage.fireAlarm();
            assert.notEqual(at, null, 'an alarm is scheduled');
            clock.now = Math.max(clock.now, at);
            await object.alarm();
        }
    };
}

function snapshotObject(t) {
    const { call, ...rest } = durableObject(t);
    const host = 'aggregate-snapshot.internal';
    return {
        ...rest,
        read: async () => (await call(host, '/snapshot')).json(),
        begin: async () => (await call(host, '/begin', 'POST')).json(),
        publish: async (generation, expectedRevision, expiresAt, snapshot = { ok: true }) =>
            (await call(host, '/snapshot', 'PUT', { generation, expectedRevision, expiresAt, snapshot })).json()
    };
}

function mockClock(t) {
    const clock = { now: Date.UTC(2026, 11, 10, 12) };
    t.mock.method(Date, 'now', () => clock.now);
    return clock;
}

test('an aggregate snapshot object that was only read is deleted by its alarm, every time it is recreated', async t => {
    const clock = mockClock(t);
    const object = snapshotObject(t);
    for (let round = 0; round < 3; round += 1) {
        assert.deepEqual(await object.read(), { revision: clock.now, snapshot: null });
        assert.deepEqual(object.storage.tables(), ['aggregate_snapshot']);
        assert.equal(await object.storage.getAlarm(), clock.now + 120_000, 'a read alone arms the cleanup');
        await object.runAlarm(clock);
        assert.deepEqual(object.storage.tables(), [], 'nothing is left behind');
        assert.equal(await object.storage.getAlarm(), null);
        clock.now += 3600_000;
    }
});

test('an expired aggregate snapshot is deleted only after a quiet window, and a run that began within it still publishes', async t => {
    const clock = mockClock(t);
    const object = snapshotObject(t);
    const { revision } = await object.read();
    const first = await object.begin();
    const expiresAt = clock.now + 600_000;
    assert.equal(await object.publish(first, revision, expiresAt), true);
    clock.now = expiresAt - 10_000;
    const late = await object.begin();
    assert.equal(await object.storage.getAlarm(), late + 120_000, 'a new ticket postpones the cleanup');
    // Even an alarm due at the expiry (as the previous release scheduled it)
    // leaves the object alone while a ticket is that recent.
    await object.storage.setAlarm(expiresAt);
    await object.runAlarm(clock);
    assert.equal(clock.now, expiresAt);
    assert.deepEqual(object.storage.tables(), ['aggregate_snapshot'], 'a ticket issued 10 s ago keeps the object');
    assert.equal(await object.storage.getAlarm(), late + 120_000);
    clock.now += 15_000;
    const lateExpiry = clock.now + 600_000;
    assert.equal(await object.publish(late, first, lateExpiry), true, 'the run that began in the window publishes');
    assert.equal((await object.read()).revision, late);
    assert.equal(await object.storage.getAlarm(), lateExpiry, 'the cleanup waits for the snapshot');
    // A live snapshot keeps the object until it expires.
    await object.storage.setAlarm(late + 120_000);
    await object.runAlarm(clock);
    assert.deepEqual(object.storage.tables(), ['aggregate_snapshot']);
    assert.deepEqual((await object.read()).snapshot, { ok: true });
    assert.equal(await object.storage.getAlarm(), lateExpiry);
    await object.runAlarm(clock);
    assert.equal(clock.now, lateExpiry);
    assert.deepEqual(object.storage.tables(), []);
    assert.equal(await object.storage.getAlarm(), null);
});

test('a ticket issued before an aggregate object was reset can never publish after it', async t => {
    const clock = mockClock(t);
    const object = snapshotObject(t);
    const { revision } = await object.read();
    // A burst of tickets in one millisecond, then one run that never publishes in time.
    const tickets = [];
    for (let index = 0; index < 50; index += 1) tickets.push(await object.begin());
    assert.deepEqual(tickets, tickets.map((_, index) => tickets[0] + index), 'tickets still increase within a millisecond');
    assert.equal(await object.publish(tickets[0], revision, clock.now + 60_000), true);
    const staleBase = tickets[0];
    const stale = tickets.at(-1);
    clock.now += 1;
    const slow = await object.begin();
    while (object.storage.tables().length) await object.runAlarm(clock);
    assert.equal(await object.storage.getAlarm(), null, 'the reset object keeps no alarm');

    // The object is recreated by a later visitor and used for a while.
    const fresh = await object.read();
    assert.ok(fresh.revision > slow, 'the new counters start above every earlier ticket');
    assert.equal(await object.publish(slow, staleBase, clock.now + 600_000), false, 'a resumed run from before the reset is refused');
    assert.equal(await object.publish(slow, null, clock.now + 600_000), false, 'and so is a refresh from before the reset');
    for (let index = 0; index < 100; index += 1) {
        const generation = await object.begin();
        assert.ok(generation > stale);
        if (index % 10 === 0) assert.equal(await object.publish(generation, null, clock.now + 600_000), true);
        clock.now += 1_000;
        for (const ticket of [...tickets, slow]) {
            assert.equal(await object.publish(ticket, null, clock.now + 600_000), false);
            assert.equal(await object.publish(ticket, (await object.read()).revision, clock.now + 600_000), false);
        }
    }
});

test('a run whose ticket predates a reset cannot publish even if the reset happens while its request is on the way', async t => {
    const clock = mockClock(t);
    const object = snapshotObject(t);
    const { revision } = await object.read();
    const ticket = await object.begin();
    clock.now += 200_000;
    await object.runAlarm(clock);
    assert.deepEqual(object.storage.tables(), []);
    // The publish itself recreates the object; the ticket is still refused.
    assert.equal(await object.publish(ticket, revision, clock.now + 600_000), false);
    assert.equal(await object.publish(ticket, null, clock.now + 600_000), false);
    assert.equal(await object.storage.getAlarm(), clock.now + 120_000, 'and the recreated object is cleaned up again');
    await object.runAlarm(clock);
    assert.deepEqual(object.storage.tables(), []);
});

test('the passcode coordinator alarm deletes expired attempts, keeps live ones, and then deletes the share', async t => {
    const clock = mockClock(t);
    const { call, storage, runAlarm } = durableObject(t);
    const host = 'quark-attempts.internal';
    const coordinator = async (action, body) => (await call(host, `/${action}`, 'POST', body)).json().catch(() => null);
    const count = table => storage.sql.exec(`SELECT COUNT(*) AS rows FROM ${table}`).toArray()[0].rows;
    const start = clock.now;
    const early = (await coordinator('reserve', { code: 'aaaaaaaaaaaa', listed: true })).reservation;
    await coordinator('settle', { reservation: early, code: 'aaaaaaaaaaaa', listed: true, outcome: 'refused' });
    assert.equal(await storage.getAlarm(), start + 3600_000);
    clock.now = start + 30 * 60_000;
    const later = (await coordinator('reserve', { code: 'bbbbbbbbbbbb', listed: true })).reservation;
    await coordinator('settle', { reservation: later, code: 'bbbbbbbbbbbb', listed: true, outcome: 'refused' });
    assert.equal(count('listed_attempts'), 2);
    assert.equal(count('outcomes'), 2);

    await runAlarm(clock);
    assert.equal(clock.now, start + 3600_000);
    assert.equal(count('listed_attempts'), 1, 'the expired attempt is deleted');
    assert.equal(count('outcomes'), 1);
    assert.equal(await storage.getAlarm(), start + 90 * 60_000, 'the next alarm waits for the live rows');
    assert.deepEqual(await coordinator('reserve', { code: 'bbbbbbbbbbbb', listed: true }), { reservation: null, known: 'refused' }, 'live rows still apply');
    const alarm = await storage.getAlarm();
    assert.equal(alarm, start + 90 * 60_000);

    await runAlarm(clock);
    assert.deepEqual(storage.tables(), [], 'the whole share is deleted once nothing is live');
    assert.equal(await storage.getAlarm(), null);
    // The same object instance recreates what it needs on its next request.
    const again = await coordinator('reserve', { code: 'bbbbbbbbbbbb', listed: true });
    assert.equal(typeof again.reservation, 'string', 'the refusal expired with the share');
    assert.deepEqual(storage.tables(), ['attempts', 'listed_attempts', 'outcomes']);
    assert.equal(await storage.getAlarm(), clock.now + 3600_000);
});

test('an alarm on an object without expiring state creates nothing', async t => {
    const clock = mockClock(t);
    const { call, storage, runAlarm } = durableObject(t);
    assert.equal(await (await call('wpzy-cache.internal', '/')).json(), 0);
    await storage.setAlarm(clock.now);
    await runAlarm(clock);
    assert.deepEqual(storage.tables(), ['session']);
    assert.equal(await storage.getAlarm(), null);
});
