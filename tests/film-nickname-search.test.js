import test from 'node:test';
import assert from 'node:assert/strict';
import { shouldConfirmTmdbCandidate } from '../js/match.js';
import { createResourceTitleMatcher } from '../worker/resources.js';
import { titleWithoutFilmPrefix } from '../worker/related-titles.js';
import worker from '../worker/_worker.js';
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
        headers: { 'cf-connecting-ip': `film-nickname-${++visitor}` }
    }), { TMDB_API_KEY: 'test-key', ...env }, { waitUntil: promise => { waiting.push(promise); } });
    const body = await response.json();
    while (waiting.length) await Promise.allSettled(waiting.splice(0));
    return body;
}

// TMDB as it answered on 2026-12-31: every word of the query must belong to
// one of a work's names, and the answer spells the title in one language only.
const WORKS = [
    { id: 194916, type: 'tv', zh: '吉伊卡哇', en: 'Chiikawa', original: 'ちいかわ', date: '2022-04-04', votes: 17 },
    { id: 1586876, type: 'movie', zh: '超剧场版吉伊卡哇：人鱼之岛的秘密', en: 'Chiikawa the Movie: The Secret of Mermaid Island',
        original: '映画ちいかわ 人魚の島のひみつ', date: '2026-07-24', votes: 15, overview: '在洞窟里遇到了传说中的生物——塞壬与人鱼。', also: ['人鱼岛的秘密', '吉伊卡哇人鱼岛的秘密'] },
    { id: 1, type: 'tv', zh: '哆啦A梦', en: 'Doraemon', original: 'ドラえもん', date: '2005-04-22', votes: 900 },
    { id: 2, type: 'movie', zh: '哆啦A梦：大雄的金银岛', en: "Doraemon: Nobita's Treasure Island", original: '映画ドラえもん のび太の宝島', date: '2018-03-03', votes: 300 },
    { id: 3, type: 'movie', zh: '哆啦A梦：大雄的恐龙', en: "Doraemon: Nobita's Dinosaur", original: '映画ドラえもん のび太の恐竜', date: '1980-03-15', votes: 100 },
    { id: 4, type: 'movie', zh: '大电影之数百亿', en: 'My DNA Says I Love You', original: '大电影之数百亿', date: '2006-12-29', votes: 20 },
    { id: 5, type: 'movie', zh: '喜羊羊与灰太狼大电影之牛气冲天', en: 'Pleasant Goat', original: '喜羊羊与灰太狼之牛气冲天', date: '2009-01-16', votes: 20 },
    { id: 6, type: 'tv', zh: '喜羊羊与灰太狼', en: 'Pleasant Goat and Big Big Wolf', original: '喜羊羊与灰太狼', date: '2005-08-03', votes: 25 },
    { id: 7, type: 'movie', zh: '刘德华演唱会', en: 'Andy Lau Concert', original: '刘德华演唱会', date: '2011-01-01', votes: 5 },
    { id: 8, type: 'tv', zh: '电影少女', en: 'Denei Shojo', original: '電影少女', date: '2018-01-13', votes: 30 },
    { id: 9, type: 'movie', zh: '主编', en: 'The Editor', original: '主编', date: '2014-01-01', votes: 30 }
];
const plain = value => value.normalize('NFKC').toLowerCase();
function search(url) {
    const words = plain(url.searchParams.get('query')).split(/\s+/);
    const language = url.searchParams.get('language');
    const only = url.pathname.match(/\/search\/(movie|tv)$/)?.[1];
    const results = WORKS.filter(work => !only || work.type === only)
        .filter(work => [work.zh, work.en, work.original, ...(work.also || [])].some(name => words.every(word => plain(name).includes(word))))
        .map(work => {
            const title = language === 'en-US' ? work.en : work.zh;
            const shared = { id: work.id, media_type: work.type, vote_count: work.votes, overview: work.overview || '', original_language: 'ja' };
            return work.type === 'tv'
                ? { ...shared, name: title, original_name: work.original, first_air_date: work.date }
                : { ...shared, title, original_title: work.original, release_date: work.date };
        });
    if (words.join('') === '刘德华' && !only) results.unshift({ id: 1579, media_type: 'person', name: '刘德华', original_name: '劉德華', known_for_department: 'Acting', popularity: 20 });
    return Response.json({ results });
}
const mockTmdb = t => mockUpstreams(t, url => {
    if (url.hostname !== 'api.themoviedb.org') return new Response('', { status: 404 });
    if (url.pathname.includes('/search/person')) return Response.json({ results: [] });
    if (url.pathname.includes('/search/')) return search(url);
    if (url.pathname.endsWith('/alternative_titles')) return Response.json({ titles: [] });
    return new Response('{}', { status: 404 });
});
const find = query => request(`/api/tmdb/search?q=${encodeURIComponent(query)}`);
const FILM = 1586876;

test('a nickname with 大电影 or 剧场版 and a story name finds the film to pick', async t => {
    const calls = mockTmdb(t);
    for (const query of [
        'chiikawa 大电影 海岛篇', 'Chiikawa大电影海岛篇', ' CHIIKAWA  大電影：海岛篇', 'chiikawa 剧场版 人鱼篇', 'chiikawa 海岛篇 大电影',
        '吉伊卡哇 大电影 海岛篇', '吉伊卡哇大电影海岛篇', '吉伊卡哇剧场版 海妖篇', 'ちいかわ 大电影 海岛篇', 'chiikawa 电影版 人鱼岛'
    ]) {
        const before = calls.length;
        const { results, searchMeta } = await find(query);
        assert.deepEqual(results.map(item => item.id), [FILM], query);
        assert.equal(results[0].title, '超剧场版吉伊卡哇：人鱼之岛的秘密', query);
        assert.ok(searchMeta.matchScore >= 0.72 && searchMeta.confidence !== 'high', query);
        // The story was not confirmed, so the page and the bot ask first.
        assert.equal(shouldConfirmTmdbCandidate(results), true, query);
        const searches = calls.slice(before).filter(url => /\/search\/(multi|movie|tv)$/.test(url.pathname));
        assert.ok(searches.length <= 6, `${query}: ${searches.length}`);
    }
});

test('a nickname with only a word for the film finds it', async t => {
    mockTmdb(t);
    for (const query of ['chiikawa 电影', 'chiikawa 大电影', 'Chiikawa剧场版', 'chiikawa the movie', 'ちいかわ 映画', '吉伊卡哇大电影', '吉伊卡哇 剧场版', '吉伊卡哇 劇場版', '吉伊卡哇电影版']) {
        const { results, searchMeta } = await find(query);
        assert.equal(results[0]?.id, FILM, query);
        assert.ok(results.every(item => item.mediaType === 'movie'), query);
        assert.equal(searchMeta.mediaType, 'movie', query);
    }
});

test('a story name without a word for the film offers the series as well', async t => {
    mockTmdb(t);
    for (const query of ['chiikawa 海岛篇', 'chiikawa海岛篇', '吉伊卡哇 海岛篇', '吉伊卡哇海岛篇']) {
        const { results } = await find(query);
        assert.deepEqual(results.map(item => item.id).sort(), [FILM, 194916].sort(), query);
        assert.equal(shouldConfirmTmdbCandidate(results), true, query);
    }
});

test('films that mention the story come first', async t => {
    mockTmdb(t);
    assert.deepEqual((await find('哆啦A梦 大电影 恐龙篇')).results.map(item => item.id), [3, 2]);
    assert.deepEqual((await find('哆啦A梦 大电影 金银岛篇')).results.map(item => item.id), [2, 3]);
});

test('a translation that drops 之 or 的 still names the film', async t => {
    mockTmdb(t);
    assert.equal((await find('吉伊卡哇人鱼岛的秘密')).results[0].id, FILM);
    const { results, searchMeta } = await find('人鱼岛的秘密');
    assert.equal(results[0].id, FILM);
    assert.ok(searchMeta.matchScore >= 0.72);
});

test('titles that contain these words are still found by their own name', async t => {
    mockTmdb(t);
    const top = async query => (await find(query)).results[0];
    assert.equal((await top('大电影之数百亿')).id, 4);
    assert.equal((await top('喜羊羊与灰太狼大电影之牛气冲天')).id, 5);
    assert.equal((await top('喜羊羊与灰太狼')).id, 6);
    assert.equal((await top('吉伊卡哇')).id, 194916);
    assert.equal((await top('chiikawa')).id, 194916);
    const girl = await top('电影少女');
    assert.equal(girl.id, 8);
    assert.equal(girl.matchConfidence, 'high');
    assert.equal((await top('主编')).id, 9);
});

test('an actor followed by 电影 is not taken for a series', async t => {
    mockTmdb(t);
    assert.deepEqual((await find('刘德华 电影 无间道')).results, []);
});

test('the film prefix is dropped only when a subtitle remains', () => {
    assert.equal(titleWithoutFilmPrefix('超剧场版吉伊卡哇：人鱼之岛的秘密'), '吉伊卡哇：人鱼之岛的秘密');
    assert.equal(titleWithoutFilmPrefix('映画ちいかわ 人魚の島のひみつ'), 'ちいかわ 人魚の島のひみつ');
    for (const title of ['剧场版 紫罗兰永恒花园', '剧场版：名侦探柯南', '名侦探柯南 剧场版', '吉伊卡哇', '电影少女', '映画', '']) {
        assert.equal(titleWithoutFilmPrefix(title), title);
    }
});

test('both resource searches ask for the name that posts use', async t => {
    const title = '超剧场版吉伊卡哇：人鱼之岛的秘密';
    const posted = '吉伊卡哇：人鱼之岛的秘密';
    const calls = mockUpstreams(t, url => {
        if (url.hostname === 'www.pansousuo.com') {
            return Response.json({ items: url.searchParams.get('q') === posted
                ? [{ share_url: 'https://pan.quark.cn/s/0123456789ab', title: `${posted}」[日本 动画][2026]`, pan: 'quark', year: 2026 }] : [] });
        }
        if (url.hostname === 'api.themoviedb.org') return new Response('', { status: 404 });
        if (url.hostname === 'zuidouyin.com') return Response.json([]);
        if (url.hostname === 'wpzy.org') return new Response(WPZY_EMPTY_SEARCH_HTML);
        if (url.hostname === 'by669.org') return Response.json({ data: [], included: [] });
        return new Response('{}', { status: 500 });
    });
    const query = `q=${encodeURIComponent(title)}&id=${FILM}&type=movie&year=2026`;
    const aggregate = await request(`/api/resource/aggregate?${query}`, { PANSOUSUO_SEARCH: '1', PANSOU_API_URL: 'off' });
    assert.equal(aggregate.meta.matched, 1);
    await request(`/api/resource?${query}`);
    assert.equal(calls.find(url => url.hostname === 'zuidouyin.com').searchParams.get('search'), posted);
    assert.equal(calls.find(url => url.hostname === 'by669.org').searchParams.get('filter[q]'), posted);
    // The series' own posts still do not count as the film.
    const matches = createResourceTitleMatcher([title, posted], 'movie', { releaseYear: '2026' });
    assert.equal(matches('吉伊卡哇(2022) 4K 更新至S02E06'), false);
});
