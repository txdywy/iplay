import test from 'node:test';
import assert from 'node:assert/strict';
import process from 'node:process';
import { setTimeout as sleep } from 'node:timers/promises';

import worker from '../worker/_worker.js';
import { normalizeTmdbDetail } from '../worker/tmdb.js';
import { tmdbDetail } from './fixtures/tmdb.js';

let clientCounter = 0;

// A Cache API stand-in that keeps what the Worker writes, keyed by URL.
function mockUpstreams(t, handler) {
    const previous = { fetch: globalThis.fetch, caches: globalThis.caches };
    const entries = new Map();
    const calls = [];
    const puts = [];
    globalThis.caches = { default: {
        match: async key => entries.get(key.url)?.clone() ?? null,
        put: async (key, response) => {
            puts.push({ url: key.url, cacheControl: response.headers.get('cache-control') });
            entries.set(key.url, response);
        },
        delete: async key => entries.delete(key.url)
    } };
    globalThis.fetch = async url => {
        const parsed = new URL(String(url));
        calls.push(parsed);
        return handler(parsed);
    };
    t.mock.method(console, 'warn', () => {});
    t.mock.method(console, 'error', () => {});
    t.after(() => Object.assign(globalThis, previous));
    return { entries, calls, puts };
}

async function request(path) {
    const work = [];
    clientCounter += 1;
    const response = await worker.fetch(new Request(`https://worker.test${path}`, {
        headers: { 'cf-connecting-ip': `opt-tmdb-core-${clientCounter}` }
    }), { TMDB_API_KEY: 'test-key' }, { waitUntil(promise) { work.push(promise); } });
    const body = await response.json();
    // Cache writes run in the background; let them land before the next read.
    while (work.length) await Promise.allSettled(work.splice(0));
    return { response, body };
}

const crewJobs = ['Director', 'Producer', 'Writer', 'Editor', 'Screenplay', 'Story', 'Composer', 'Novel'];

const FULL_MOVIE = tmdbDetail({
    id: 11,
    title: 'Slim Movie',
    release_date: '2020-01-01',
    poster_path: '/slim.jpg',
    credits: {
        cast: [
            null,
            ...Array.from({ length: 40 }, (_, index) => ({
                id: 100 + index, name: `Actor ${index}`, character: `Role ${index}`, profile_path: `/actor${index}.jpg`, order: index
            }))
        ],
        crew: Array.from({ length: 80 }, (_, index) => ({
            id: 500 + index, name: `Crew ${index % 20}`, job: crewJobs[index % crewJobs.length], department: 'Crew'
        }))
    }
});

const FULL_PERSON = {
    id: 7,
    name: 'Slim Actor',
    known_for_department: 'Acting',
    combined_credits: {
        cast: Array.from({ length: 30 }, (_, index) => ({
            id: 1000 + index,
            media_type: index % 3 ? 'movie' : 'tv',
            ...(index % 3 ? { title: `Film ${index}`, release_date: `20${10 + (index % 10)}-01-01` } : { name: `Show ${index}`, first_air_date: `20${10 + (index % 10)}-01-01` }),
            character: `Part ${index}`,
            vote_average: (index % 9) + 1,
            vote_count: 40 + index,
            popularity: index
        })),
        crew: Array.from({ length: 60 }, (_, index) => ({ id: 3000 + index, media_type: 'movie', title: `Crew Film ${index}`, job: 'Producer' }))
    }
};

function storeFullEntry(entries, pathname, payload) {
    const [key] = [...entries.keys()].filter(url => new URL(url).pathname === pathname);
    assert.ok(key, `an entry for ${pathname} was cached`);
    entries.set(key, new Response(JSON.stringify(payload), {
        headers: { 'Content-Type': 'application/json;charset=UTF-8', 'Cache-Control': 'public, max-age=86400' }
    }));
    return key;
}

test('cached TMDB details keep only the credits the normalizer reads, with identical output', async t => {
    const { entries, calls } = mockUpstreams(t, () => Response.json(FULL_MOVIE));

    const miss = await request('/api/tmdb/detail?id=11&type=movie');
    const hit = await request('/api/tmdb/detail?id=11&type=movie');
    assert.equal(calls.length, 1, 'the second read is served from the cache');

    const key = [...entries.keys()].find(url => new URL(url).pathname === '/3/movie/11');
    const stored = await entries.get(key).clone().json();
    assert.equal(stored.credits.cast.length, 8);
    assert.ok(stored.credits.crew.every(person => ['Director', 'Writer', 'Screenplay', 'Story'].includes(person.job)));
    assert.ok(stored.credits.crew.length > 0);

    // An entry written before the trim must give the same answer.
    storeFullEntry(entries, '/3/movie/11', FULL_MOVIE);
    const legacy = await request('/api/tmdb/detail?id=11&type=movie');
    assert.equal(calls.length, 1);

    const expected = JSON.parse(JSON.stringify(normalizeTmdbDetail(FULL_MOVIE, 'movie')));
    assert.ok(expected.castDetails.length === 8 && expected.director.length > 0 && expected.writer.length > 0);
    for (const answer of [miss, hit, legacy]) {
        assert.equal(answer.response.status, 200);
        assert.deepEqual(answer.body, expected);
    }
});

test('cached TMDB people drop crew credits without changing person pages', async t => {
    const { entries, calls } = mockUpstreams(t, () => Response.json(FULL_PERSON));
    const paths = [
        '/api/tmdb/person?q=Slim%20Actor&id=7',
        '/api/tmdb/person?q=Slim%20Actor&id=7&mediaType=movie',
        '/api/tmdb/person?q=Slim%20Actor&id=7&sort=rating&offset=4&limit=6'
    ];

    const slim = [];
    for (const path of paths) slim.push((await request(path)).body);
    assert.equal(calls.length, 1);
    const key = [...entries.keys()].find(url => new URL(url).pathname === '/3/person/7');
    const stored = await entries.get(key).clone().json();
    assert.deepEqual(Object.keys(stored.combined_credits), ['cast']);
    assert.equal(stored.combined_credits.cast.length, 30);

    storeFullEntry(entries, '/3/person/7', FULL_PERSON);
    for (const [index, path] of paths.entries()) {
        assert.deepEqual((await request(path)).body, slim[index], `${path} is unchanged`);
    }
    assert.equal(calls.length, 1);
    assert.ok(slim[0].credits.length > 0);
});

test('an empty IMDb-id lookup is cached for an hour, a found one for a day', async t => {
    let found = false;
    const { puts } = mockUpstreams(t, url => {
        if (url.pathname.startsWith('/3/find/')) {
            return Response.json({
                movie_results: found ? [{ id: 31, title: 'Indexed Film', original_title: 'Indexed Film', release_date: '2026-01-01', vote_count: 5 }] : [],
                tv_results: [], person_results: []
            });
        }
        if (url.pathname === '/3/movie/31') return Response.json(tmdbDetail({ id: 31, title: 'Indexed Film' }));
        return Response.json({ results: [] });
    });

    await request('/api/tmdb/search?q=tt39999999');
    found = true;
    await request('/api/tmdb/search?q=tt39999998');
    const findPuts = puts.filter(entry => new URL(entry.url).pathname.startsWith('/3/find/'));
    assert.deepEqual(findPuts.map(entry => [new URL(entry.url).pathname, entry.cacheControl]), [
        ['/3/find/tt39999999', 'public, max-age=3600'],
        ['/3/find/tt39999998', 'public, max-age=86400']
    ]);
});

const seriesWithSeasons = count => tmdbDetail({
    id: 66732,
    name: '怪奇物语',
    first_air_date: '2016-07-15',
    number_of_seasons: count,
    seasons: Array.from({ length: count }, (_, index) => ({ season_number: index + 1, episode_count: 8 }))
});

test('a season just past a day-old cached list is checked against TMDB once', async t => {
    let upstreamSeasons = 4;
    const { calls } = mockUpstreams(t, () => Response.json(seriesWithSeasons(upstreamSeasons)));
    await request('/api/tmdb/detail?id=66732&type=tv&season=1');
    assert.equal(calls.length, 1, 'the cache now lists 4 seasons');

    upstreamSeasons = 5;
    const added = await request('/api/tmdb/detail?id=66732&type=tv&season=5');
    assert.equal(added.response.status, 200);
    assert.deepEqual(added.body.seasons.map(entry => entry.seasonNumber), [1, 2, 3, 4, 5]);
    assert.equal(calls.length, 2, 'one refresh replaced the cached list');

    const cached = await request('/api/tmdb/detail?id=66732&type=tv&season=5');
    assert.equal(cached.response.status, 200);
    assert.equal(calls.length, 2, 'the refreshed entry serves the next request');
});

test('a season far beyond the listed ones answers 404 without an upstream request', async t => {
    const { calls } = mockUpstreams(t, () => Response.json(seriesWithSeasons(4)));
    await request('/api/tmdb/detail?id=66732&type=tv');
    assert.equal(calls.length, 1);

    for (const season of [99, 7]) {
        const { response, body } = await request(`/api/tmdb/detail?id=66732&type=tv&season=${season}`);
        assert.equal(response.status, 404);
        assert.equal(body.code, 'season_not_found');
        assert.equal(body.error, `未找到第 ${season} 季，该剧目前有 4 季。`);
    }
    assert.equal(calls.length, 1, 'only a season within two of the latest is re-checked');

    const missing = await request('/api/tmdb/detail?id=66732&type=tv&season=6');
    assert.equal(missing.response.status, 404);
    assert.equal(calls.length, 2, 'a near season that TMDB still lacks costs one refresh');

    const again = await request('/api/tmdb/detail?id=66732&type=tv&season=6');
    assert.equal(again.response.status, 404);
    assert.equal(calls.length, 2, 'the same missing season is not re-checked again within the hour');
});

test('a "第N部" search sends the sequel lookup without waiting for the first answer', async t => {
    // Each search answers once two are in flight, or alone after a pause.
    let inFlight = 0;
    let maxInFlight = 0;
    let releaseSearches;
    const together = new Promise(resolve => { releaseSearches = resolve; });
    mockUpstreams(t, async url => {
        if (!url.pathname.includes('/search/')) return Response.json(tmdbDetail({ id: 693134, title: '沙丘2' }));
        const query = url.searchParams.get('query');
        inFlight += 1;
        maxInFlight = Math.max(maxInFlight, inFlight);
        if (inFlight >= 2) releaseSearches();
        await Promise.race([together, sleep(300)]);
        inFlight -= 1;
        return Response.json({ results: query === '沙丘2'
            ? [{ id: 693134, media_type: 'movie', title: '沙丘2', release_date: '2024-02-27' }]
            : query.startsWith('沙丘') ? [{ id: 438631, media_type: 'movie', title: '沙丘', release_date: '2021-09-15', vote_count: 12000 }] : [] });
    });

    const { body } = await request(`/api/tmdb/search?q=${encodeURIComponent('沙丘 第二部')}`);
    assert.equal(maxInFlight, 2, 'both searches are in flight together');
    assert.equal(body.results[0].title, '沙丘2', 'ranking is unchanged');
    assert.equal(body.searchMeta.attempts, 2);
});

test('a sequel lookup sent beside a refused first search never rejects unhandled', async t => {
    const unhandled = [];
    const onUnhandled = reason => unhandled.push(reason);
    process.on('unhandledRejection', onUnhandled);
    t.after(() => process.off('unhandledRejection', onUnhandled));
    mockUpstreams(t, () => Response.json({ status_message: 'slow down' }, { status: 429 }));

    const { response } = await request(`/api/tmdb/search?q=${encodeURIComponent('沙丘 第二部')}`);
    assert.equal(response.status, 503);
    await sleep(20);
    assert.deepEqual(unhandled, []);
});

function scheduledEnv(count) {
    return {
        TMDB_API_KEY: 'test-key',
        CRON_REFRESH_TITLES: Array.from({ length: count }, (_, index) => `Scheduled Title ${index + 1}`).join(',')
    };
}

async function runScheduled(env) {
    const work = [];
    await worker.scheduled({ scheduledTime: Date.now() }, env, { waitUntil(promise) { work.push(promise); } });
    const [refresh] = work;
    const outcome = await refresh.then(() => ({ ok: true }), error => ({ ok: false, error }));
    while (work.length) await Promise.allSettled(work.splice(0));
    return outcome;
}

function scheduledUpstream(url) {
    if (url.pathname === '/3/search/multi') {
        const title = url.searchParams.get('query');
        const id = Number(title.split(' ').at(-1));
        return Response.json({ results: [{ id, media_type: 'movie', title, release_date: '2026-01-01', poster_path: `/p${id}.jpg` }] });
    }
    const id = Number(url.pathname.split('/').at(-1));
    return Response.json(tmdbDetail({ id, title: `Scheduled Title ${id}` }));
}

test('a scheduled refresh of 20 configured titles stays within 50 subrequests', async t => {
    const { calls, puts } = mockUpstreams(t, scheduledUpstream);
    const outcome = await runScheduled(scheduledEnv(20));

    assert.equal(outcome.ok, true);
    assert.equal(calls.filter(url => url.pathname === '/3/search/multi').length, 12);
    assert.equal(calls.filter(url => url.pathname.startsWith('/3/movie/')).length, 12, 'every kept title refreshes its detail');
    assert.ok(calls.length + puts.length <= 50, `used ${calls.length} fetches and ${puts.length} cache writes`);
    const warnings = console.warn.mock.calls.map(call => JSON.parse(call.arguments[0]));
    assert.ok(warnings.some(entry => entry.event === 'scheduled_refresh_titles_truncated'
        && entry.configured === 20 && entry.max === 12));
});

test('a failed detail refresh is logged and fails the scheduled run', async t => {
    mockUpstreams(t, url => url.pathname === '/3/movie/3'
        ? Response.json({ status_message: 'temporary' }, { status: 500 })
        : scheduledUpstream(url));
    const outcome = await runScheduled(scheduledEnv(4));

    assert.equal(outcome.ok, false);
    assert.match(outcome.error.message, /1\/4 scheduled refreshes failed/);
    const warnings = console.warn.mock.calls.map(call => JSON.parse(call.arguments[0]));
    assert.ok(warnings.some(entry => entry.event === 'scheduled_refresh_failed' && /TMDB HTTP 500/.test(entry.error)));
    assert.ok(!warnings.some(entry => entry.event === 'scheduled_refresh_titles_truncated'));
});
