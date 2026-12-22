import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { shouldConfirmTmdbCandidate } from '../js/match.js';
import { rankResourceLinks } from '../js/resources.js';
import { formatSeasonEpisodeCounts, matchSeason, readSeasonNumbers } from '../js/seasons.js';
import { handleResourceSearch } from '../worker/resources.js';
import worker from '../worker/_worker.js';
import { tmdbDetail } from './fixtures/tmdb.js';
import { WPZY_EMPTY_SEARCH_HTML } from './fixtures/wpzy-search.js';

const read = path => readFile(new URL(`../${path}`, import.meta.url), 'utf8');
let visitor = 0;

function mockUpstreams(t, handler) {
    const previous = { fetch: globalThis.fetch, caches: globalThis.caches, warn: console.warn, error: console.error };
    const entries = new Map();
    const calls = [];
    globalThis.caches = { default: {
        match: async key => entries.get(key.url)?.clone() ?? null,
        put: async (key, response) => { entries.set(key.url, response); },
        delete: async key => entries.delete(key.url)
    } };
    globalThis.fetch = async input => {
        const url = new URL(String(input));
        calls.push(url);
        return handler(url, calls);
    };
    console.warn = console.error = () => {};
    t.after(() => {
        Object.assign(globalThis, { fetch: previous.fetch, caches: previous.caches });
        Object.assign(console, { warn: previous.warn, error: previous.error });
    });
    return { calls, entries };
}

async function request(path) {
    const waiting = [];
    const response = await worker.fetch(new Request(`https://worker.test${path}`, {
        headers: { 'cf-connecting-ip': `review-1222-${++visitor}` }
    }), { TMDB_API_KEY: 'test-key' }, { waitUntil: promise => { waiting.push(promise); } });
    const body = await response.json();
    while (waiting.length) await Promise.allSettled(waiting.splice(0));
    return { response, body };
}
const search = query => request(`/api/tmdb/search?q=${encodeURIComponent(query)}`);

const isTmdb = url => url.hostname === 'api.themoviedb.org';
// Answers every search with `results(url)`, other TMDB paths with `other`.
const titles = (results, other = () => Response.json({ results: [] })) => url => {
    if (!isTmdb(url)) return Response.json([]);
    return url.pathname.endsWith('/search/multi') ? Response.json({ results: results(url) }) : other(url);
};
const isChinese = url => url.searchParams.get('language') === 'zh-CN';

test('a brief TMDB rate limit is retried before the visitor sees a failure', async t => {
    let failures = 1;
    const { calls } = mockUpstreams(t, url => {
        if (failures-- > 0) return new Response('', { status: 429, headers: { 'Retry-After': '0' } });
        return Response.json(tmdbDetail({ id: Number(url.pathname.split('/').at(-1)), title: '重试电影' }));
    });
    const { response, body } = await request('/api/tmdb/detail?id=901&type=movie');
    assert.equal(response.status, 200);
    assert.equal(body.title, '重试电影');
    assert.equal(calls.length, 2);
});

test('a lasting rate limit is named, so the page can say what to do', async t => {
    mockUpstreams(t, () => new Response('', { status: 429, headers: { 'Retry-After': '0' } }));
    const { response, body } = await request('/api/tmdb/detail?id=902&type=movie');
    assert.equal(response.status, 503);
    assert.equal(body.code, 'tmdb_rate_limited');
});

test('the last good answer is served when TMDB stays down', async t => {
    let down = false;
    const { entries } = mockUpstreams(t, () => down
        ? new Response('', { status: 503 })
        : Response.json(tmdbDetail({ id: 903, title: '备用电影' })));
    assert.equal((await request('/api/tmdb/detail?id=903&type=movie')).body.title, '备用电影');
    for (const key of [...entries.keys()]) if (!key.includes('tmdb-backup')) entries.delete(key);
    down = true;
    const { response, body } = await request('/api/tmdb/detail?id=903&type=movie');
    assert.equal(response.status, 200);
    assert.equal(body.title, '备用电影');
});

test('a traditional Chinese title finds the work', async t => {
    mockUpstreams(t, titles(url => [{
        id: 1429, media_type: 'tv', name: isChinese(url) ? '进击的巨人' : '進擊的巨人', original_name: '進撃の巨人',
        first_air_date: '2013-04-07', vote_count: 7000
    }], () => Response.json(tmdbDetail({ id: 1429, name: '进击的巨人', seasons: [] }))));
    const { body } = await search('進擊的巨人');
    assert.equal(body.results[0]?.id, 1429);
    assert.equal(body.results[0].title, '进击的巨人', 'the card keeps the simplified title');
});

test('an English query finds a foreign film known by its English title', async t => {
    mockUpstreams(t, titles(url => [
        { id: 496243, media_type: 'movie', title: isChinese(url) ? '寄生虫' : 'Parasite', original_title: '기생충', original_language: 'ko', release_date: '2019-05-30', vote_count: 19000 },
        { id: 48311, media_type: 'movie', title: '寄生魔种', original_title: 'Parasite', original_language: 'en', release_date: '1982-03-12', vote_count: 80 }
    ]));
    const { body } = await search('Parasite');
    assert.equal(body.results[0].id, 496243);
    assert.ok(shouldConfirmTmdbCandidate(body.results), 'two films share the name: the visitor picks');
});

test('a spin-off known under the typed title does not hide the main work', async t => {
    // As TMDB answers: the series carries the Traditional title only as its
    // zh-TW name, while the live-action film lists it as an alternative title.
    mockUpstreams(t, titles(url => [
        { id: 1429, media_type: 'tv', name: isChinese(url) ? '进击的巨人' : '進擊的巨人', original_name: '進撃の巨人', original_language: 'ja', first_air_date: '2013-04-07', vote_count: 7000 },
        { id: 295830, media_type: 'movie', title: isChinese(url) ? '进击的巨人真人版：前篇' : '進擊的巨人 ATTACK ON TITAN', original_title: '進撃の巨人 ATTACK ON TITAN', original_language: 'ja', release_date: '2015-08-01', vote_count: 923 }
    ], url => url.pathname.endsWith('/alternative_titles')
        ? Response.json({ titles: url.pathname.includes('295830') ? [{ title: '進擊的巨人' }] : [], results: [] })
        : Response.json(tmdbDetail({ id: Number(url.pathname.split('/').at(-1)), name: '进击的巨人', title: '真人版', seasons: [] }))));
    const { body } = await search('進擊的巨人');
    assert.equal(body.results[0]?.id, 1429);
});

test('only little-known namesakes in the Chinese answer: the English one is asked too', async t => {
    const namesakes = [1982, 2004, 2015].map((year, index) => ({ id: 48311 + index, media_type: 'movie', title: 'Parasite', original_title: 'Parasite', original_language: 'en', release_date: `${year}-01-01`, vote_count: 93 - index }));
    const { calls } = mockUpstreams(t, titles(url => isChinese(url) ? namesakes
        : [{ id: 496243, media_type: 'movie', title: 'Parasite', original_title: '기생충', original_language: 'ko', release_date: '2019-05-30', vote_count: 19000 }, ...namesakes]));
    const { body } = await search('Parasite');
    assert.equal(body.results[0].id, 496243, 'the film people mean comes first');
    assert.ok(shouldConfirmTmdbCandidate(body.results));
    assert.equal(calls.filter(url => url.pathname.endsWith('/search/multi')).length, 2);
});

test('titles people use are checked against TMDB\'s alternative titles', async t => {
    const cases = [
        ['哪吒2', { id: 980477, title: '哪吒之魔童闹海', original_title: '哪吒之魔童闹海', release_date: '2025-01-29', vote_count: 500 }],
        ['刺激1995', { id: 278, title: '肖申克的救赎', original_title: 'The Shawshank Redemption', release_date: '1994-09-23', vote_count: 29000 }]
    ];
    let current;
    mockUpstreams(t, titles(() => [{ media_type: 'movie', ...current[1] }], url => url.pathname.endsWith('/alternative_titles')
        ? Response.json({ id: current[1].id, titles: [{ iso_3166_1: 'CN', title: current[0] }] })
        : url.pathname.includes('/search/') ? Response.json({ results: [] }) : Response.json(tmdbDetail(current[1]))));
    for (current of cases) {
        const { body } = await search(current[0]);
        assert.equal(body.results[0]?.id, current[1].id, current[0]);
        assert.equal(body.results[0].matchConfidence, 'high', current[0]);
    }
});

test('a number after a series name means its season; an unreleased sequel is not another film', async t => {
    let results;
    mockUpstreams(t, titles(() => results, url => url.pathname.includes('/search/')
        ? Response.json({ results: [] })
        : Response.json(url.pathname.endsWith('/alternative_titles') ? { titles: [], results: [] }
            : tmdbDetail({ id: Number(url.pathname.split('/').at(-1)), name: '鱿鱼游戏', title: '流浪地球', seasons: [1, 2, 3].map(season_number => ({ season_number, episode_count: 7 })) }))));
    results = [{ id: 93405, media_type: 'tv', name: '鱿鱼游戏', original_name: '오징어 게임', original_language: 'ko', first_air_date: '2021-09-17', vote_count: 16000 }];
    const series = (await search('鱿鱼游戏2')).body;
    assert.equal(series.results[0]?.id, 93405);
    assert.equal(series.searchMeta.season, 2);

    results = [{ id: 535167, media_type: 'movie', title: '流浪地球', original_title: '流浪地球', release_date: '2019-02-05', vote_count: 1800 }];
    const film = (await search('流浪地球3')).body;
    assert.ok(film.results.length === 0 || shouldConfirmTmdbCandidate(film.results), 'the first film never opens as the third');
});

test('an obscure exact match does not open over the famous work people mean', () => {
    const famous = { id: 1, mediaType: 'movie', title: '哪吒之魔童降世', matchScore: 0.8, matchConfidence: 'medium', tmdbVotes: 600 };
    const obscure = { id: 2, mediaType: 'tv', title: '哪吒', matchScore: 1, matchConfidence: 'high', tmdbVotes: 1 };
    assert.equal(shouldConfirmTmdbCandidate([obscure, famous]), true);
    assert.equal(shouldConfirmTmdbCandidate([obscure, { ...famous, tmdbVotes: 20 }]), false);
});

test('a detail answer carries a short list of what to watch next', async t => {
    const suggestion = (id, extra) => ({
        id, media_type: 'tv', name: `推荐 ${id}`, original_name: `推荐 ${id}`, first_air_date: '2020-01-01', poster_path: `/p${id}.jpg`,
        genre_ids: [18, 10765], vote_average: 8, vote_count: 100, original_language: 'zh', overview: '简介'.repeat(200), ...extra
    });
    const { calls } = mockUpstreams(t, () => Response.json(tmdbDetail({
        id: 910, name: '原作', seasons: [], recommendations: { results: [
            suggestion(910), suggestion(1, { poster_path: null }), suggestion(2, { adult: true }), suggestion(3, { vote_count: 0 }), suggestion(4), suggestion(4),
            suggestion(5, { media_type: 'movie', title: '电影', original_title: 'Film', release_date: '2019-02-03' }), null,
            ...Array.from({ length: 20 }, (_, index) => suggestion(100 + index))
        ] }
    })));
    const { body } = await request('/api/tmdb/detail?id=910&type=tv');
    assert.match(calls[0].searchParams.get('append_to_response'), /recommendations/);
    assert.equal(body.recommendations.length, 12);
    assert.deepEqual(body.recommendations.slice(0, 2).map(work => [work.id, work.mediaType, work.title, work.year]),
        [[4, 'tv', '推荐 4', '2020'], [5, 'movie', '电影', '2019']]);
    assert.deepEqual(body.recommendations[0].genres, ['剧情', 'Sci-Fi & Fantasy']);
    assert.ok(body.recommendations[0].summary.length <= 160);
    // The same from the cache, which keeps a trimmed copy.
    const again = await request('/api/tmdb/detail?id=910&type=tv');
    assert.equal(calls.length, 1);
    assert.deepEqual(again.body.recommendations, body.recommendations);
});

test('a detail without suggestions is still complete', async t => {
    mockUpstreams(t, () => Response.json(tmdbDetail({ id: 911, title: '没有推荐' })));
    assert.deepEqual((await request('/api/tmdb/detail?id=911&type=movie')).body.recommendations, []);
});

test('season names in resource titles are read', () => {
    const cases = [
        ['鱿鱼游戏 第二季 4K', '鱿鱼游戏', [2]], ['鱿鱼游戏2 (2024) 全7集', '鱿鱼游戏', [2]], ['鱿鱼游戏1-3季', '鱿鱼游戏', [1, 2, 3]],
        ['Squid.Game.S02E01.2160p', 'Squid Game', [2]], ['Squid Game S01-S03', 'Squid Game', [1, 2, 3]],
        ['老友记 全十季', '老友记', [1, 2, 3, 4, 5, 6, 7, 8, 9, 10]], ['爱情公寓 第十二季', '爱情公寓', [12]],
        ['第1季-第3季 打包', '', [1, 2, 3]], ['鱿鱼游戏1-3合集全', '鱿鱼游戏', [1, 2, 3]], ['庆余年1-36集', '庆余年', []], ['请回答1988 全20集', '请回答', []], ['庆余年 20集', '庆余年', []],
        ['庆余年4K 国语', '庆余年', []], ['一年四季', '', []], ['', '', []]
    ];
    for (const [text, title, seasons] of cases) assert.deepEqual([...readSeasonNumbers(text, [title])], seasons, text);
    assert.equal(matchSeason([null, '全集', '第2季'], 2, []), 1, 'the first text that names a season decides');
    assert.equal(matchSeason(['第1季', '第2季'], 2, []), -1);
    assert.equal(matchSeason(['高清资源'], 2, []), 0);
    assert.equal(matchSeason(['第1季'], null, []), 0);
    const startedAt = globalThis.performance.now();
    readSeasonNumbers('第一二三'.repeat(5000), ['第']);
    readSeasonNumbers('1 '.repeat(5000), ['1']);
    assert.ok(globalThis.performance.now() - startedAt < 200);
});

test('the chosen season is listed first, and choosing none changes nothing', () => {
    const items = [
        { name: 's1', season: -1, visits: 9 }, { name: 'any', season: 0 }, { name: 's2', season: 1 },
        { name: 'star', season: -1, starred: true }, { name: 'dead', season: 1, validity: 'unavailable' }
    ];
    const rank = pick => rankResourceLinks(items, item => ({ visits: item.visits || 0, starred: Boolean(item.starred), validity: item.validity, isNew: false, season: pick(item) })).map(item => item.name);
    assert.deepEqual(rank(item => item.season), ['star', 's2', 'any', 's1', 'dead']);
    assert.deepEqual(rank(() => undefined), ['star', 's1', 'any', 's2', 'dead']);
});

test('a season with no episodes yet reads as pending', () => {
    assert.equal(formatSeasonEpisodeCounts([{ seasonNumber: 1, episodeCount: 8 }, { seasonNumber: 2, episodeCount: 0 }]), '第 1 季：8 集 / 第 2 季：待定');
});

test('a film thread that names its year only in the post is kept; another year is not', async t => {
    const thread = (id, title, text) => ({
        thread: { id, attributes: { title, commentCount: 1 }, relationships: { firstPost: { data: { type: 'posts', id: `p${id}` } } } },
        post: { type: 'posts', id: `p${id}`, attributes: { contentHtml: `<p>${text} https://pan.quark.cn/s/film${id}</p>` } }
    });
    const threads = [
        thread('1', '测试影片 夸克', '上映年份 2021'), thread('2', '测试影片 夸克 4K', '上映年份 1999'),
        thread('3', '测试影片 (1999) 夸克', '上映年份 2021'), thread('4', '测试影片 夸克 国语', '高清')
    ];
    mockUpstreams(t, url => {
        if (url.hostname === 'zuidouyin.com') return Response.json([]);
        if (url.hostname === 'wpzy.org') return new Response(WPZY_EMPTY_SEARCH_HTML);
        if (url.pathname === '/api/discussions') return Response.json({ data: threads.map(item => item.thread), included: threads.map(item => item.post) });
        return new Response('', { status: 404 });
    });
    const response = await handleResourceSearch('测试影片', {}, { waitUntil() {} }, { refresh: true, id: '77', mediaType: 'movie', year: '2021' });
    const body = await response.json();
    assert.deepEqual(body.resources.map(item => item.url.split('/').at(-1)), ['1']);
    assert.deepEqual(body.quarkUrls.map(item => item.url), ['https://pan.quark.cn/s/film1']);
});

test('the page asks again once when the connection or the data service drops', async t => {
    const previous = { fetch: globalThis.fetch, location: globalThis.location };
    globalThis.location = { hostname: 'localhost' };
    t.after(() => Object.assign(globalThis, previous));
    const { TmdbAPI } = await import('../js/api.js?retry');
    let calls = 0;
    globalThis.fetch = async () => (calls += 1) === 1
        ? Response.json({ error: 'TMDB unavailable' }, { status: 503 }) : Response.json({ results: [{ id: 1 }] });
    assert.equal((await TmdbAPI.search('断线重试')).results.length, 1);
    assert.equal(calls, 2);
    calls = 0;
    globalThis.fetch = async () => { calls += 1; return Response.json({ error: 'not found' }, { status: 404 }); };
    await assert.rejects(TmdbAPI.search('没有结果'));
    assert.equal(calls, 1, 'an answer that will not change is not asked for twice');
});

test('the season picker, suggestions and copy fallback are wired into the page', async () => {
    const [html, main] = await Promise.all([read('index.html'), read('js/main.js')]);
    assert.match(html, /<label id="seasonPicker"[^>]*hidden>想看\s*<select id="seasonSelect">/);
    assert.match(html, /<section id="moreWorks" aria-labelledby="moreWorksHeading"[^>]*hidden>/);
    assert.ok(html.indexOf('id="moreWorks"') > html.indexOf('id="aggregatePanel"'), 'suggestions come after the resources');
    assert.match(main, /item\.entries\?\.map/, 'folder names of aggregate shares count as season evidence');
    assert.equal(main.match(/clipboard\.writeText/g).length, 1, 'every copy goes through the fallback');
    assert.match(main, /document\.execCommand\('copy'\)/);
});
