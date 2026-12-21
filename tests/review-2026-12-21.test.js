import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { performance } from 'node:perf_hooks';
import worker from '../worker/_worker.js';
import { createLooseNameCheck } from '../worker/aggregate.js';
import * as scorer from '../js/scorer.js';

const main = await readFile(new URL('../js/main.js', import.meta.url), 'utf8');

function mockUpstreams(t, fetcher) {
    const previous = { fetch: globalThis.fetch, caches: globalThis.caches };
    const writes = [];
    const store = new Map();
    globalThis.fetch = fetcher;
    globalThis.caches = { default: {
        match: async key => store.get(key.url)?.clone() || null,
        put: async (key, response) => { store.set(key.url, response); }
    } };
    t.after(() => Object.assign(globalThis, previous));
    return { waitUntil(promise) { writes.push(promise); }, writes, store };
}

function request(path) {
    return new Request(`https://worker.test${path}`, { headers: { 'cf-connecting-ip': encodeURIComponent(path) } });
}

test('the loose name check stays fast on repetitive names and titles', () => {
    // Han names also pass on any two adjacent characters, so 哈哈 matches.
    const cases = [
        [['哈'.repeat(14) + '笑'], '哈'.repeat(120), true],
        [['a'.repeat(18) + 'b'], 'a'.repeat(120), false],
        [['x'.repeat(300)], 'x'.repeat(119) + 'y', false]
    ];
    for (const [names, text, expected] of cases) {
        const startedAt = performance.now();
        assert.equal(createLooseNameCheck(names)(text), expected);
        assert.ok(performance.now() - startedAt < 200, 'a failed match must not backtrack exponentially');
    }
});

test('the loose name check keeps its two-character gap', () => {
    const names = createLooseNameCheck(['abc']);
    assert.equal(names('a__b__c'), true);
    assert.equal(names('a___b__c'), false, 'three characters between letters is too many');
    assert.equal(names('a bxbc'), true, 'a gap may contain the next letter');
    assert.equal(names('xxabxc'), true);
    assert.equal(createLooseNameCheck(['庆余年'])('庆z余z年2 (2024)'), true);
});

test('a complete Wikipedia miss is cached briefly and served without upstream calls', async t => {
    let calls = 0;
    const ctx = mockUpstreams(t, async url => {
        calls += 1;
        const parsed = new URL(url);
        if (parsed.searchParams.get('list') === 'search') return Response.json({ query: { search: [] } });
        return Response.json({ query: { pages: [{ title: '不存在的片名', missing: true }] } });
    });
    const first = await worker.fetch(request('/api/wiki/zh?q=不存在的片名'), {}, ctx);
    assert.equal(first.status, 404);
    await Promise.all(ctx.writes);
    assert.equal(ctx.store.size, 1);
    const [cached] = ctx.store.values();
    assert.equal(cached.status, 404);
    assert.equal(cached.headers.get('cache-control'), 'public, max-age=3600');

    const before = calls;
    const second = await worker.fetch(request('/api/wiki/zh?q=不存在的片名'), {}, ctx);
    assert.equal(second.status, 404);
    assert.equal(calls, before, 'the cached miss answers without asking Wikipedia again');
});

test('a Wikipedia miss after a failed title lookup is not cached', async t => {
    t.mock.method(console, 'warn', () => {});
    t.mock.method(console, 'log', () => {});
    const ctx = mockUpstreams(t, async url => {
        const parsed = new URL(url);
        if (parsed.searchParams.get('list') === 'search') return Response.json({ query: { search: [] } });
        return new Response('busy', { status: 503 });
    });
    const response = await worker.fetch(request('/api/wiki/zh?q=暂时查不到'), {}, ctx);
    assert.equal(response.status, 404);
    assert.equal((await response.json()).lookup, 'failed');
    await Promise.all(ctx.writes);
    assert.equal(ctx.store.size, 0);
});

test('the score reports its cap and deduction so the panel can explain rounding', () => {
    const plain = scorer.calculateRecommendationScore({ rating: 7.3, votes: 900, summary: 'A sufficiently detailed summary.' });
    assert.equal(plain.capped, false);
    assert.equal(plain.deduction, 0);
    const short = scorer.calculateRecommendationScore({ rating: 7.3, votes: 900, summary: '' });
    assert.equal(short.deduction, 2);
    assert.equal(short.score, plain.score - 2);
    // The panel adds the rounding note whenever the shown parts minus the
    // deduction differ from the shown total, even beside the deduction note.
    assert.match(main, /details\.base \+ details\.heat \+ details\.preference - deduction !== score/);
    assert.match(main, /adjustments\.join\(''\) \+ \(rounded \?/);
});

test('recent views open in place and 已核验可用 checks the links it hides', () => {
    assert.match(main, /link\.addEventListener\('click', event => \{[\s\S]{0,400}setAppHistoryState\(method, \{ kind: 'detail', id, mediaType, season: season \|\| null, title \}/);
    assert.match(main, /AVAILABLE_FILTER_CHECK_LIMIT/);
    assert.match(main, /if \(resourceFilter === 'unopened' \|\| resourceFilter === 'all'\) window\.localStorage\.setItem\(RESOURCE_FILTER_KEY/);
    assert.match(main, /isAvailable: \(\) => false, availableCount: 0/);
});
