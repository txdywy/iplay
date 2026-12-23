import test from 'node:test';
import assert from 'node:assert/strict';
import { formatReleaseProgress } from '../js/seasons.js';
import { buildAggregatePage, buildDetailCaption, buildDetailKeyboard, buildPostPage, buildQuarkPage } from '../worker/telegram.js';
import { shouldConfirmTmdbCandidate } from '../js/match.js';
import worker from '../worker/_worker.js';
import { tmdbDetail } from './fixtures/tmdb.js';
import { testQuarkAttempts } from './helpers/quark-attempts.js';
import { WPZY_EMPTY_SEARCH_HTML } from './fixtures/wpzy-search.js';

let visitor = 0;

function mockUpstreams(t, handler) {
    const previous = { fetch: globalThis.fetch, caches: globalThis.caches };
    const entries = new Map();
    const calls = [];
    globalThis.caches = { default: {
        match: async key => entries.get(key.url)?.clone() ?? null,
        put: async (key, response) => { entries.set(key.url, response); },
        delete: async key => entries.delete(key.url)
    } };
    globalThis.fetch = async (input, options) => {
        const url = new URL(String(input));
        calls.push(url);
        return handler(url, options);
    };
    t.after(() => Object.assign(globalThis, previous));
    t.mock.method(console, 'warn', () => {});
    t.mock.method(console, 'error', () => {});
    return calls;
}

async function request(path, env = {}) {
    const waiting = [];
    const response = await worker.fetch(new Request(`https://worker.test${path}`, {
        headers: { 'cf-connecting-ip': `review-1222b-${++visitor}` }
    }), { TMDB_API_KEY: 'test-key', ...env }, { waitUntil: promise => { waiting.push(promise); } });
    const body = await response.json();
    while (waiting.length) await Promise.allSettled(waiting.splice(0));
    return { response, body };
}

const squidSearch = { results: [
    { id: 93405, media_type: 'tv', name: '鱿鱼游戏', original_name: '오징어 게임', first_air_date: '2021-09-17' },
    { id: 204082, media_type: 'tv', name: '鱿鱼游戏：真人挑战赛', original_name: 'Squid Game: The Challenge', first_air_date: '2023-11-22' }
] };
const squidDetail = tmdbDetail({
    id: 93405, name: '鱿鱼游戏', original_name: '오징어 게임', first_air_date: '2021-09-17', genres: [{ id: 18, name: '剧情' }],
    seasons: [1, 2, 3].map(season_number => ({ season_number, name: `第 ${season_number} 季`, episode_count: 7 })),
    alternative_titles: { results: [{ iso_3166_1: 'US', title: 'Squid Game' }] }
});
const squidTmdb = url => Response.json(url.pathname.endsWith('/search/multi') ? squidSearch : squidDetail);
const SQUID_QUERY = `q=${encodeURIComponent('鱿鱼游戏')}&id=93405&type=tv&year=2021`;

test('the forum scan leaves out the variety show of the same name', async t => {
    const titles = ['鱿鱼游戏 第二季 (2024)', '鱿鱼游戏：真人挑战赛 第二季 (2025)', 'Squid.Game.The.Challenge.S02', 'Squid Game S02 4K', '鱿鱼游戏：挑战赛'];
    const calls = mockUpstreams(t, url => {
        if (url.hostname === 'api.themoviedb.org') return squidTmdb(url);
        if (url.hostname === 'zuidouyin.com') return Response.json([]);
        if (url.hostname === 'wpzy.org') return new Response(WPZY_EMPTY_SEARCH_HTML);
        if (url.pathname === '/api/discussions') return Response.json({ data: titles.map((title, id) => ({ id: `${id}`, attributes: { title: `${title} 夸克` } })) });
        return new Response('夸克');
    });
    const { body } = await request(`/api/resource?${SQUID_QUERY}`);
    assert.deepEqual(body.resources.map(item => item.title), ['鱿鱼游戏 第二季 (2024) 夸克', 'Squid Game S02 4K 夸克']);
    assert.equal(calls.filter(url => url.hostname === 'api.themoviedb.org').length, 2, 'one detail and one search, as before');
});

test('the aggregate search hides shares that hold the variety show', async t => {
    const post = (id, note) => ({ url: `https://pan.quark.cn/s/${id}`, note, datetime: '2026-01-01T00:00:00Z', source: 'tg:test' });
    const shares = {
        good00000001: { title: '鱿鱼游戏 第二季', entries: ['鱿鱼游戏 S02'] },
        wrong0000001: { title: '鱿鱼游戏：真人挑战赛 S02', entries: ['S02E01.mkv'] },
        inside000001: { title: '韩剧合集', entries: ['鱿鱼游戏：真人挑战赛 第二季'] },
        both00000001: { title: '鱿鱼游戏真人挑战赛', entries: ['鱿鱼游戏 第一季', '鱿鱼游戏：真人挑战赛'] }
    };
    mockUpstreams(t, (url, options) => {
        if (url.hostname === 'api.themoviedb.org') return squidTmdb(url);
        if (url.hostname === 'so.252035.xyz') return Response.json({ data: { merged_by_type: { quark: [
            ...Object.keys(shares).map(id => post(id, '鱿鱼游戏 第二季')), post('named0000001', '鱿鱼游戏：真人挑战赛 第二季')
        ] } } });
        if (url.pathname.endsWith('/token')) return Response.json({ code: 0, data: { stoken: 'token', title: shares[JSON.parse(options.body).pwd_id].title } });
        const { entries } = shares[url.searchParams.get('pwd_id')];
        return Response.json({ code: 0, data: { list: entries.map(name => ({ file_name: name, dir: true })) }, metadata: { _total: entries.length } });
    });
    const { body } = await request(`/api/resource/aggregate?${SQUID_QUERY}`, { QUARK_PASSCODE_ATTEMPTS: testQuarkAttempts });
    assert.deepEqual(body.results.map(item => item.url.split('/').at(-1)).sort(), ['both00000001', 'good00000001']);
    assert.equal(body.meta.matched, 4, 'the post that names the show is never checked');
    assert.equal(body.meta.hidden.other_work, 2);
});

test('a series behind a page of films is found by its other Chinese name', async t => {
    const films = Array.from({ length: 19 }, (_, index) => ({
        id: 100 + index, media_type: 'movie', title: `海贼王：电影${index}`, original_title: `ONE PIECE ${index}`, original_language: 'ja', release_date: '2016-07-23', vote_count: 900
    }));
    const calls = mockUpstreams(t, url => {
        if (url.hostname !== 'api.themoviedb.org') return Response.json([]);
        const path = url.pathname.slice(2);
        if (path === '/search/multi') return Response.json({ results: [
            { id: 106480, media_type: 'tv', name: '海贼王女', original_name: '海賊王女', original_language: 'ja', first_air_date: '2021-08-15', vote_count: 200 }, ...films] });
        if (path === '/search/tv') return Response.json({ results: [
            { id: 106480, name: '海贼王女', original_name: '海賊王女', first_air_date: '2021-08-15', vote_count: 200 },
            { id: 37854, name: '航海王', original_name: 'ワンピース', original_language: 'ja', first_air_date: '1999-10-20', vote_count: 5000 }] });
        if (path === '/tv/37854/alternative_titles') return Response.json({ results: [{ iso_3166_1: 'CN', title: '海贼王' }] });
        return Response.json({ results: [], titles: [] });
    });
    const { body } = await request(`/api/tmdb/search?q=${encodeURIComponent('海贼王')}`);
    assert.deepEqual([body.results[0].id, body.results[0].title], [37854, '航海王']);
    assert.ok(shouldConfirmTmdbCandidate(body.results), 'the visitor still sees the other works');
    assert.ok(calls.length <= 8, `${calls.length} requests`);
});

test('a short first page needs no second look', async t => {
    const calls = mockUpstreams(t, url => url.hostname !== 'api.themoviedb.org' ? Response.json([]) : Response.json({ results: [
        { id: 5, media_type: 'tv', name: '某剧外传', original_name: '某剧外传', first_air_date: '2020-01-01', vote_count: 9 }] }));
    await request(`/api/tmdb/search?q=${encodeURIComponent('某剧外')}`);
    assert.ok(!calls.some(url => url.pathname.endsWith('/search/tv')));
});

test('an animated series never shows the summary of its live-action namesake', async t => {
    const pages = {
        '名侦探柯南 (电视剧)': { description: '日本电视剧', extract: '《名侦探柯南》是日本读卖电视台制作的真人版电视剧。' },
        '名侦探柯南 (动画)': { description: '日本动画', extract: '《名侦探柯南》是TMS制作的日本动画作品，1996年开播。' }
    };
    let genre;
    mockUpstreams(t, url => {
        if (url.hostname === 'api.themoviedb.org') return Response.json(tmdbDetail({ id: 30983, name: '名侦探柯南', first_air_date: '1996-01-08', seasons: [], genres: [{ id: genre, name: 'x' }] }));
        if (url.searchParams.get('list') === 'search') return Response.json({ query: { search: Object.keys(pages).map(title => ({ title })) } });
        if (url.pathname.startsWith('/w/api.php')) return Response.json({ query: { pages: [] } });
        const title = decodeURIComponent(url.pathname.split('/').at(-1));
        return pages[title] ? Response.json({ title, type: 'standard', ...pages[title] }) : new Response('', { status: 404 });
    });
    const wiki = id => request(`/api/wiki/zh?q=${encodeURIComponent('名侦探柯南')}&type=tv&id=${id}`);
    genre = 16;
    assert.equal((await wiki(30983)).body.title, '名侦探柯南 (动画)');
    genre = 18;
    // Another id, so neither the page nor the detail comes from the cache.
    mockUpstreams(t, url => {
        if (url.hostname === 'api.themoviedb.org') return Response.json(tmdbDetail({ id: 30984, name: '名侦探柯南', first_air_date: '2011-04-15', seasons: [], genres: [{ id: genre, name: 'x' }] }));
        if (url.searchParams.get('list') === 'search') return Response.json({ query: { search: Object.keys(pages).reverse().map(title => ({ title })) } });
        const title = decodeURIComponent(url.pathname.split('/').at(-1));
        return Response.json({ title, type: 'standard', ...pages[title] });
    });
    assert.equal((await wiki(30984)).body.title, '名侦探柯南 (电视剧)');
});

test('a running series says how far it is and when the next episode comes', () => {
    const today = '2026-12-22';
    const tv = extra => formatReleaseProgress({ mediaType: 'tv', status: 'Returning Series', ...extra }, today);
    const episode = (season, number, date) => ({ season, episode: number, date });
    assert.equal(tv({ lastEpisode: episode(2, 5, '2026-12-18'), nextEpisode: episode(2, 6, '2026-12-25') }), '更新到第 2 季第 5 集，下一集 12 月 25 日播出');
    assert.equal(tv({ lastEpisode: episode(2, 5, '2026-12-18'), nextEpisode: episode(2, 6, today) }), '更新到第 2 季第 5 集，下一集今天播出');
    assert.equal(tv({ lastEpisode: episode(2, 5, '2026-12-14'), nextEpisode: episode(2, 6, '2026-12-21') }), '更新到第 2 季第 6 集', 'a cached answer catches up by itself');
    assert.equal(tv({ lastEpisode: episode(2, 8, '2025-12-18'), nextEpisode: episode(3, 1, '2027-02-04') }), '第 3 季 2027 年 2 月 4 日开播');
    assert.equal(tv({ lastEpisode: episode(2, 8, '2025-12-18') }), '');
    assert.equal(tv({ status: 'Ended', lastEpisode: episode(3, 6, '2026-12-20') }), '');
    assert.equal(tv({}), '');
    assert.equal(formatReleaseProgress({ mediaType: 'movie', releaseDate: '2027-01-29' }, today), '2027 年 1 月 29 日上映');
    assert.equal(formatReleaseProgress({ mediaType: 'movie', releaseDate: '2020-01-29' }, today), '');
    assert.equal(formatReleaseProgress(null, today), '');
});

test('the detail answer carries the dates the page needs', async t => {
    mockUpstreams(t, url => Response.json(url.pathname.includes('/tv/')
        ? tmdbDetail({ id: 1, name: '连载剧', seasons: [], last_episode_to_air: { season_number: 1, episode_number: 4, air_date: '2026-12-20' }, next_episode_to_air: { season_number: 1, episode_number: 5, air_date: '' } })
        : tmdbDetail({ id: 2, title: '新片', release_date: '2027-01-29' })));
    const series = (await request('/api/tmdb/detail?id=1&type=tv')).body;
    assert.deepEqual([series.lastEpisode, series.nextEpisode], [{ season: 1, episode: 4, date: '2026-12-20' }, null]);
    assert.equal((await request('/api/tmdb/detail?id=2&type=movie')).body.releaseDate, '2027-01-29');
});

test('the weekly list holds works only and is shared by every visitor', async t => {
    const item = (id, extra) => ({ id, media_type: 'movie', title: `热门${id}`, original_title: `热门${id}`, release_date: '2026-01-01', poster_path: '/p.jpg', vote_average: 8, vote_count: 90, genre_ids: [18], ...extra });
    const calls = mockUpstreams(t, () => Response.json({ results: [
        item(1), { id: 2, media_type: 'person', name: '演员', profile_path: '/x.jpg', poster_path: '/x.jpg', vote_count: 90 },
        item(3, { media_type: 'tv', name: '热剧', original_name: '热剧', first_air_date: '2026-02-01' }), item(1), item(4, { poster_path: null })
    ] }));
    const { response, body } = await request('/api/tmdb/trending');
    assert.deepEqual(body.results.map(work => [work.id, work.mediaType, work.title]), [[1, 'movie', '热门1'], [3, 'tv', '热剧']]);
    assert.equal(calls[0].pathname, '/3/trending/all/week');
    assert.match(response.headers.get('cache-control'), /max-age=3600/);
    await request('/api/tmdb/trending');
    assert.equal(calls.length, 1);
});

test('an actor\'s best-rated works come from every credit, not the newest page', async t => {
    const credit = (id, year, extra = {}) => ({ id, media_type: 'movie', title: `作品${id}`, release_date: `${year}-01-01`, vote_average: 5, vote_count: 500, ...extra });
    mockUpstreams(t, () => Response.json({ id: 9, name: '演员', combined_credits: { cast: [
        ...Array.from({ length: 50 }, (_, index) => credit(index + 1, 2020)),
        credit(90, 1994, { vote_average: 8.7, title: '早年代表作' }), credit(91, 1995, { vote_average: 7.5 }),
        credit(92, 1996, { vote_average: 9.5, vote_count: 3 }), credit(93, 1997, { vote_average: 9, character: 'Self' })
    ] } }));
    const first = (await request('/api/tmdb/person?id=9')).body;
    assert.ok(!first.credits.some(item => item.id === 90));
    assert.deepEqual(first.highlights.map(item => item.id), [90, 91]);
    assert.equal((await request('/api/tmdb/person?id=9&offset=36')).body.highlights, undefined);
});

test('the bot keeps the picked season through every list and ranks it first', () => {
    const detail = { id: 93405, mediaType: 'tv', title: '鱿鱼游戏', originalTitle: '오징어 게임', year: '2021', seasons: [{ seasonNumber: 2, episodeCount: 7 }] };
    const actions = markup => markup.inline_keyboard.flat().map(entry => entry.callback_data).filter(Boolean);
    assert.deepEqual(actions(buildDetailKeyboard(detail, 2)).slice(0, 3), ['ro|tv|93405|s2', 'go|tv|93405|s2', 'w|tv|93405|s2']);
    assert.ok(actions(buildDetailKeyboard(detail)).includes('ro|tv|93405'), 'no season, no change');
    const picked = { ...detail, season: 2 };
    const url = id => `https://pan.quark.cn/s/${id}`;
    const quark = buildQuarkPage(picked, { quarkUrls: [
        { url: url('a'), title: '鱿鱼游戏 第一季' }, { url: url('b'), title: '鱿鱼游戏' }, { url: url('c'), title: '鱿鱼游戏2 全7集' },
        ...Array.from({ length: 6 }, (_, index) => ({ url: url(`x${index}`), title: '鱿鱼游戏 S03' }))
    ], resources: [{ url: 'https://pan1.me/d/1', title: '帖子' }] }, 0);
    assert.match(quark.text, /第 2 季优先/);
    assert.match(quark.text, /1\. 鱿鱼游戏2 全7集[^]*2\. 鱿鱼游戏\n[^]*3\. 鱿鱼游戏 第一季/);
    assert.ok(actions(quark.markup).filter(data => data !== 'noop').every(data => data.endsWith('|s2')), actions(quark.markup).join());
    const aggregate = buildAggregatePage(picked, { results: [
        { url: url('a'), title: '鱿鱼游戏', shareTitle: 'S1', status: 'available' }, { url: url('b'), title: '鱿鱼游戏', entries: [{ name: '第2季', dir: true }], status: 'available' }
    ] }, 0);
    assert.ok(aggregate.text.indexOf(url('b')) < aggregate.text.indexOf(url('a')));
    assert.ok(actions(aggregate.markup).includes('r|tv|93405|0|g|s2'));
    assert.ok(actions(buildPostPage(picked, { resources: [{ url: 'https://pan1.me/d/1', title: '帖子' }] }, 0).markup).includes('r|tv|93405|0|s2'));
    assert.match(buildDetailCaption({ ...detail, status: 'Returning Series', lastEpisode: null, nextEpisode: { season: 4, episode: 1, date: '2999-01-02' } }), /📅 第 4 季 2999 年 1 月 2 日开播/);
});
