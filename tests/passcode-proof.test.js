import { testQuarkAttempts } from './helpers/quark-attempts.js';
import assert from 'node:assert/strict';
import test from 'node:test';
import worker from '../worker/_worker.js';
import { reserveQuarkAttempt } from '../worker/quark-attempts.js';
import { signPasscode, verifyPasscodeProof, withPasscodeProofs } from '../worker/passcode-proof.js';
import { quarkPasscodeEntry, rememberPasscodeProofs } from '../js/quark.js';

const ENV_KEY = { TMDB_ACCESS_TOKEN: 'test-tmdb-access-token-0123456789' };

const checkRequest = (ids, passcodes, client) => new Request(
    'https://worker.test/api/resource/quark-status',
    { method: 'POST', headers: { 'Content-Type': 'application/json', 'cf-connecting-ip': client },
        body: JSON.stringify({ ids, passcodes, content: false }) }
);

test('passcode proofs bind the share and the code, and need a key', async () => {
    const proof = await signPasscode(ENV_KEY, 'share1', 'Ab12');
    assert.match(proof, /^[A-Za-z0-9_-]{16}$/);
    assert.equal(await verifyPasscodeProof(ENV_KEY, 'share1', 'Ab12', proof), true);
    assert.equal(await verifyPasscodeProof(ENV_KEY, 'share1', 'Ab13', proof), false, 'another code');
    assert.equal(await verifyPasscodeProof(ENV_KEY, 'share2', 'Ab12', proof), false, 'another share');
    assert.equal(await verifyPasscodeProof({ TMDB_ACCESS_TOKEN: 'another-token-0123456789abcdef' }, 'share1', 'Ab12', proof), false, 'another key');
    assert.equal(await verifyPasscodeProof(ENV_KEY, 'share1', 'Ab12', proof.slice(1)), false);
    assert.equal(await signPasscode({}, 'share1', 'Ab12'), '', 'nothing is signed without a key');
    assert.equal(await verifyPasscodeProof({}, 'share1', 'Ab12', proof), false);
    assert.notEqual(await signPasscode({ ...ENV_KEY, QUARK_PASSCODE_PROOF_KEY: 'separate-proof-key-0123456789' }, 'share1', 'Ab12'), proof);
});

test('resource responses carry a proof beside each listed Quark passcode', async () => {
    const payload = {
        quarkUrls: [
            { url: 'https://pan.quark.cn/s/share1', password: 'Ab12', title: 'A' },
            { url: 'https://pan.quark.cn/s/share2', title: 'no code' },
            { url: 'https://example.com/s/share3', password: 'Ab12' }
        ],
        pages: [{ links: [{ url: 'https://pan.quark.cn/s/share4', password: 'zz99' }] }]
    };
    const response = await withPasscodeProofs(Response.json(payload, { headers: { 'X-Cache': 'HIT' } }), ENV_KEY);
    assert.equal(response.headers.get('x-cache'), 'HIT');
    const body = await response.json();
    assert.equal(body.quarkUrls[0].passwordProof, await signPasscode(ENV_KEY, 'share1', 'Ab12'));
    assert.equal(body.quarkUrls[1].passwordProof, undefined);
    assert.equal(body.quarkUrls[2].passwordProof, undefined, 'only Quark links');
    assert.equal(body.pages[0].links[0].passwordProof, await signPasscode(ENV_KEY, 'share4', 'zz99'));
    const failed = Response.json({ error: 'x' }, { status: 503 });
    assert.equal(await withPasscodeProofs(failed, ENV_KEY), failed, 'errors pass through untouched');
});

test('listed codes draw on their own allowance, which made-up codes cannot use up', async t => {
    const binding = testQuarkAttempts(t);
    const open1 = await reserveQuarkAttempt(binding, 'pool', 1000, 'aa');
    const open2 = await reserveQuarkAttempt(binding, 'pool', 1000, 'bb');
    assert.ok(open1 && open2);
    await open1.refused();
    await open2.refused();
    assert.equal(await reserveQuarkAttempt(binding, 'pool', 1000, 'cc'), null, 'guesses stay capped at two');
    const listed = [];
    for (const code of ['l1', 'l2', 'l3', 'l4']) {
        const reservation = await reserveQuarkAttempt(binding, 'pool', 1000, code, { listed: true });
        assert.ok(reservation, `listed ${code} is still checked`);
        listed.push(reservation);
        await reservation.refused();
    }
    assert.equal(await reserveQuarkAttempt(binding, 'pool', 1000, 'l5', { listed: true }), null, 'listed codes have a cap of their own');
    assert.deepEqual(await reserveQuarkAttempt(binding, 'pool', 1000, 'aa', { listed: true }), { known: 'refused' }, 'a refused code is remembered across allowances');
});

test('a signed passcode still verifies after others used up the guess allowance', async t => {
    const coordinator = testQuarkAttempts(t);
    const previous = { fetch: globalThis.fetch, caches: globalThis.caches };
    t.after(() => Object.assign(globalThis, previous));
    globalThis.caches = { default: { match: async () => undefined, put: async () => {} } };
    const sent = [];
    globalThis.fetch = async (url, options = {}) => {
        const { passcode } = JSON.parse(options.body);
        if (!passcode) return Response.json({ code: 41008 }, { status: 400 });
        sent.push(passcode);
        return passcode === 'REAL' ? Response.json({ code: 0, data: { stoken: 'tok' } }) : Response.json({ code: 41008 }, { status: 400 });
    };
    const env = { ...ENV_KEY, QUARK_PASSCODE_ATTEMPTS: coordinator };
    const probe = async (entry, ip) => {
        const writes = [];
        const response = await worker.fetch(checkRequest(['locked'], [entry], ip), env, { waitUntil(promise) { writes.push(promise); } });
        await Promise.all(writes);
        return response.json();
    };
    assert.deepEqual((await probe('locked:bad1', '198.51.100.61')).passcodeMismatch, ['locked']);
    assert.deepEqual((await probe('locked:bad2', '198.51.100.62')).passcodeMismatch, ['locked']);
    assert.deepEqual((await probe('locked:REAL', '198.51.100.63')).passcodeRequired, ['locked'], 'an unsigned code is still capped');
    const forged = await probe('locked:REAL:AAAAAAAAAAAAAAAA', '198.51.100.64');
    assert.deepEqual(forged.passcodeRequired, ['locked'], 'a forged proof counts as unsigned');
    const proof = await signPasscode(ENV_KEY, 'locked', 'REAL');
    assert.deepEqual((await probe(`locked:REAL:${proof}`, '198.51.100.65')).passcodeVerified, ['locked']);
    assert.deepEqual(sent, ['bad1', 'bad2', 'REAL']);
});

test('the page sends back the proof the Worker gave for a passcode', () => {
    rememberPasscodeProofs({ results: [
        { url: 'https://pan.quark.cn/s/pageShare', password: 'Ab12', passwordProof: 'proofproof123456' },
        { url: 'https://pan.quark.cn/s/badProof', password: 'Ab12', passwordProof: 'bad proof!' }
    ] });
    assert.equal(quarkPasscodeEntry('pageShare', 'Ab12'), 'pageShare:Ab12:proofproof123456');
    assert.equal(quarkPasscodeEntry('pageShare', 'other'), 'pageShare:other');
    assert.equal(quarkPasscodeEntry('badProof', 'Ab12'), 'badProof:Ab12');
});
