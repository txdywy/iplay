import test from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { setTimeout as sleep } from 'node:timers/promises';
import { TelegramInbox } from '../worker/telegram-inbox.js';
import { WpzyCacheSession } from '../worker/wpzy-cache.js';
import worker from '../worker/_worker.js';
import { logErrorMessage } from '../worker/core.js';
import {
    buildAggregatePage,
    buildQuarkPage,
    callbackData,
    buildPostPage,
    escapeHtml,
    escapeTruncated,
    getTelegramWebhookSecret,
    parseCommand
} from '../worker/telegram.js';
import { tmdbDetail } from './fixtures/tmdb.js';
import { SIGNAL, SIGNAL_FILM } from './fixtures/signal.js';
import { WPZY_EMPTY_SEARCH_HTML } from './fixtures/wpzy-search.js';

// Reserved provider bot ID zero plus an explicit mock sentinel; cannot authenticate.
const TOKEN = ['00000', 'MOCK_DO_NOT_USE_'.repeat(2)].join(':');
const testAttempts = { getByName: () => ({
    fetch: async url => new URL(url).pathname === '/reserve' ? Response.json({ reservation: 'test-reservation' }) : new Response(null, { status: 204 })
}) };
const ENV = { QUARK_PASSCODE_ATTEMPTS: testAttempts, TMDB_API_KEY: 'test', TELEGRAM_BOT_TOKEN: TOKEN };

const FANHUA = tmdbDetail({
    id: 106841,
    name: '繁花',
    original_name: '繁花',
    first_air_date: '2023-12-27',
    overview: '1990年代的上海，阿宝<从>一无所有到成为商界新贵。',
    poster_path: '/fanhua.jpg',
    vote_average: 8.1,
    vote_count: 120,
    genres: [{ id: 18, name: '剧情' }, { id: 10768, name: 'War & Politics' }],
    number_of_seasons: 1,
    number_of_episodes: 30,
    seasons: [{ season_number: 1, name: '第 1 季', episode_count: 30 }],
    credits: { cast: [{ id: 1001, name: '胡歌', character: '阿宝' }], crew: [{ name: '王家卫', job: 'Director' }] }
});

let clientCounter = 0;

function setup(t, { tmdb = {}, resources = null, telegramFailures = {} } = {}) {
    const previous = { fetch: globalThis.fetch, caches: globalThis.caches };
    const telegram = [];
    const entries = new Map();
    globalThis.caches = { default: {
        match: async key => entries.get(String(key.url || key))?.clone() ?? null,
        put: async (key, response) => { entries.set(String(key.url || key), response); },
        delete: async key => entries.delete(String(key.url || key))
    } };
    globalThis.fetch = async (url, options = {}) => {
        const parsed = new URL(String(url));
        if (parsed.hostname === 'api.telegram.org') {
            const method = parsed.pathname.split('/').at(-1);
            const body = options.body ? JSON.parse(options.body) : {};
            const call = { method, body, path: parsed.pathname };
            telegram.push(call);
            if (typeof telegramFailures[method] === 'function') {
                const failed = telegramFailures[method](call);
                if (failed) return failed;
            } else if (telegramFailures[method]) {
                return Response.json({ ok: false, description: telegramFailures[method] }, { status: 400 });
            }
            const result = call.result = method === 'getMe' ? { username: 'iplay_test_bot' }
                : method === 'getWebhookInfo' ? { url: 'https://worker.test/telegram/webhook', pending_update_count: 0 }
                    : method === 'sendMessage' || method === 'sendPhoto' ? { message_id: 100 + telegram.length }
                        : true;
            return Response.json({ ok: true, result });
        }
        if (parsed.hostname === 'api.themoviedb.org') {
            const path = parsed.pathname.replace(/^\/3/, '');
            const handler = tmdb[path];
            if (handler) return Response.json(typeof handler === 'function' ? handler(parsed) : handler);
            if (path === '/tv/106841') return Response.json(FANHUA);
            if (path.startsWith('/search/')) return Response.json({ page: 1, results: [], total_results: 0 });
            return Response.json({ status_message: 'not found' }, { status: 404 });
        }
        if (resources) return resources(parsed);
        if (parsed.hostname === 'movie.douban.com') return Response.json([]);
        return new Response('not mocked', { status: 404 });
    };
    t.after(() => Object.assign(globalThis, previous));
    t.mock.method(console, 'warn', () => {});
    t.mock.method(console, 'error', () => {});
    return { telegram, sent: () => telegram.filter(call => !['sendChatAction', 'answerCallbackQuery'].includes(call.method)) };
}

async function deliver(update, env = ENV, secretOverride = null) {
    const work = [];
    const secret = secretOverride ?? await getTelegramWebhookSecret(env);
    clientCounter += 1;
    const response = await worker.fetch(new Request('https://worker.test/telegram/webhook', {
        method: 'POST',
        headers: { 'content-type': 'application/json', 'X-Telegram-Bot-Api-Secret-Token': secret, 'cf-connecting-ip': `tg-${clientCounter}` },
        body: JSON.stringify(update)
    }), env, { waitUntil(promise) { work.push(promise); } });
    // Cache writes may enqueue more work while updates are processed.
    while (work.length) await Promise.all(work.splice(0));
    return response;
}

// Each delivery is a new update: the webhook drops a repeated update_id.
let nextUpdateId = 1000;

function textMessage(text, { userId = 42, chatType = 'private' } = {}) {
    return { update_id: nextUpdateId++, message: { message_id: 1, text, chat: { id: userId, type: chatType }, from: { id: userId } } };
}

function callback(data, { userId = 42, message = { message_id: 7, caption: 'detail' } } = {}) {
    return { update_id: nextUpdateId++, callback_query: { id: 'cb1', data, from: { id: userId }, message: { chat: { id: userId, type: 'private' }, ...message } } };
}

function allCallbackData(markup) {
    return (markup?.inline_keyboard || []).flat().map(entry => entry.callback_data).filter(Boolean);
}

test('the webhook is disabled without a bot token and rejects a wrong secret', async t => {
    setup(t);
    const disabled = await worker.fetch(new Request('https://worker.test/telegram/webhook', { method: 'POST', body: '{}' }), { TMDB_API_KEY: 'x' }, { waitUntil() {} });
    assert.equal(disabled.status, 404);
    const wrong = await deliver(textMessage('繁花'), ENV, 'not-the-secret');
    assert.equal(wrong.status, 401);
});

test('setup requires POST and an independent operator secret', async t => {
    const { telegram } = setup(t);
    const secret = 'independent-operator-secret';
    const env = { ...ENV, TELEGRAM_SETUP_SECRET: secret };
    const ctx = { waitUntil() {} };
    const url = 'https://worker.test/telegram/setup';
    const post = credential => new Request(url, {
        method: 'POST',
        headers: { Authorization: `Bearer ${credential}`, 'cf-connecting-ip': 'setup-test' }
    });
    assert.equal((await worker.fetch(new Request(`${url}?token=${encodeURIComponent(TOKEN)}`), env, ctx)).status, 405);
    assert.equal((await worker.fetch(post(secret), ENV, ctx)).status, 503);
    assert.equal((await worker.fetch(post(TOKEN), env, ctx)).status, 401);
    assert.equal(telegram.length, 0);

    const response = await worker.fetch(post(secret), env, ctx);
    assert.equal(response.status, 200);
    const body = await response.json();
    assert.equal(body.bot, '@iplay_test_bot');
    assert.equal(body.access, 'public');
    const setWebhook = telegram.find(call => call.method === 'setWebhook');
    assert.equal(setWebhook.body.url, 'https://worker.test/telegram/webhook');
    assert.equal(setWebhook.body.secret_token, await getTelegramWebhookSecret(ENV));
    assert.deepEqual(setWebhook.body.allowed_updates, ['message', 'callback_query']);
    assert.ok(telegram.some(call => call.method === 'setMyCommands'));
});

test('a confident title search sends the detail card with poster, score and actions', async t => {
    const { sent } = setup(t, { tmdb: {
        '/search/multi': { page: 1, total_results: 1, results: [{ ...FANHUA, media_type: 'tv' }] }
    } });
    const response = await deliver(textMessage('繁花'));
    assert.equal(response.status, 200);
    const [photo] = sent();
    assert.equal(photo.method, 'sendPhoto');
    assert.equal(photo.body.photo, 'https://image.tmdb.org/t/p/w500/fanhua.jpg');
    assert.match(photo.body.caption, /<b>繁花<\/b> \(2023\)/);
    assert.match(photo.body.caption, /剧情 \/ 战争 \/ 政治/, 'TMDB TV genres are normalized');
    assert.match(photo.body.caption, /推荐指数 <b>\d+<\/b>/);
    assert.match(photo.body.caption, /阿宝&lt;从&gt;/, 'summaries are HTML-escaped');
    const data = allCallbackData(photo.body.reply_markup);
    assert.ok(data.includes('ro|tv|106841'));
    assert.ok(data.includes('ao|1001'));
    const urls = photo.body.reply_markup.inline_keyboard.flat().map(entry => entry.url).filter(Boolean);
    assert.deepEqual(urls, ['https://iplay.hackx64.eu.org/?id=106841&type=tv&title=%E7%B9%81%E8%8A%B1']);
});

test('a confident title search fetches its TMDB detail once while cache writes are pending', async t => {
    const movie = tmdbDetail({ id: 11, title: '单次详情', release_date: '2020-01-01', poster_path: '/once.jpg' });
    setup(t, { tmdb: {
        '/search/multi': { page: 1, total_results: 1, results: [{ ...movie, media_type: 'movie' }] },
        '/movie/11': movie
    } });
    const cache = globalThis.caches.default;
    const put = cache.put;
    cache.put = async (key, response) => {
        await sleep(20);
        return put(key, response);
    };
    const mockedFetch = globalThis.fetch;
    const tmdbPaths = [];
    globalThis.fetch = async (url, options) => {
        const parsed = new URL(String(url));
        if (parsed.hostname === 'api.themoviedb.org') tmdbPaths.push(parsed.pathname);
        return mockedFetch(url, options);
    };

    await deliver(textMessage('单次详情'));
    assert.equal(tmdbPaths.filter(path => path === '/3/movie/11').length, 1, 'the bot skips the page-only prefetch');
});

test('ambiguous titles become candidate buttons and a selected candidate opens its card', async t => {
    const { sent } = setup(t, { tmdb: {
        '/search/multi': { page: 1, total_results: 2, results: [
            { id: 1, media_type: 'movie', title: '英雄', release_date: '2002-12-19', vote_average: 7.2 },
            { id: 2, media_type: 'movie', title: '英雄', release_date: '1993-01-01', vote_average: 6 }
        ] },
        '/movie/1': tmdbDetail({ id: 1, title: '英雄', release_date: '2002-12-19' })
    } });
    await deliver(textMessage('英雄'));
    const [picker] = sent();
    assert.equal(picker.method, 'sendMessage');
    assert.match(picker.body.text, /找到 2 个结果/);
    assert.deepEqual(allCallbackData(picker.body.reply_markup), ['d|movie|1|', 'd|movie|2|']);

    await deliver(callback('d|movie|1|'));
    const card = sent().at(-1);
    assert.equal(card.method, 'sendMessage', 'a card without a poster falls back to text');
    assert.match(card.body.text, /<b>英雄<\/b> \(2002\)/);
});

test('Signal alias opens season two and the ambiguous English title offers both works', async t => {
    const { sent } = setup(t, { tmdb: { '/tv/64840': SIGNAL, '/movie/752422': SIGNAL_FILM } });
    await deliver(textMessage('信号2'));
    const links = card => card.body.reply_markup.inline_keyboard.flat().flatMap(entry => entry.url ? [new URL(entry.url)] : []);
    const opened = links(sent().at(-1)).find(url => url.searchParams.get('id') === '64840');
    assert.equal(opened.searchParams.get('season'), '2');

    await deliver(textMessage('The Second Signal'));
    const picker = sent().at(-1);
    assert.deepEqual(allCallbackData(picker.body.reply_markup), ['d|tv|64840|2', 'd|movie|752422|']);
    const labels = picker.body.reply_markup.inline_keyboard.flat().map(button => button.text);
    assert.match(labels[0], /2026.*第 2 季/);
    assert.match(labels[1], /2020/);
    await deliver(callback('d|tv|64840|2'));
    assert.equal(links(sent().at(-1)).find(url => url.searchParams.get('id') === '64840').searchParams.get('season'), '2');
});

test('resource buttons scan Quark links with copyable passwords and page in place', async t => {
    const shares = Array.from({ length: 8 }, (_, index) => `<p>链接：https://pan.quark.cn/s/fanhua${index} 提取码：ab${index}${index}</p>`).join('');
    const { sent } = setup(t, { resources: parsed => {
        const value = parsed.toString();
        if (value.startsWith('https://by669.org/api/discussions')) {
            return Response.json({ data: [{ id: '1', attributes: { title: '《繁花》2023 全30集 夸克' } }] });
        }
        if (value === 'https://by669.org/d/1') return new Response(shares);
        if (value.startsWith('https://wpzy.org/search.htm')) return new Response(WPZY_EMPTY_SEARCH_HTML);
        if (parsed.hostname === 'movie.douban.com') return Response.json([]);
        return Response.json([]);
    } });

    await deliver(callback('ro|tv|106841'));
    const messages = sent();
    assert.match(messages[0].body.text, /正在扫描/);
    assert.deepEqual(allCallbackData(messages[0].body.reply_markup), ['rf|tv|106841'], 'the placeholder can always be rescanned');
    const page = messages.at(-1);
    assert.equal(page.method, 'editMessageText');
    assert.equal(page.body.message_id, messages[0].result.message_id, 'the scan result replaces its placeholder');
    assert.match(page.body.text, /共 8 个分享链接/);
    assert.match(page.body.text, /<a href="https:\/\/pan\.quark\.cn\/s\/fanhua0">https:\/\/pan\.quark\.cn\/s\/fanhua0<\/a>/);
    assert.match(page.body.text, /提取码：<code>ab00<\/code>/);
    const copy = page.body.reply_markup.inline_keyboard.flat().filter(entry => entry.copy_text);
    assert.equal(copy.length, 6, 'one copy button per password on the page');
    assert.equal(copy[0].copy_text.text, 'ab00');
    assert.ok(allCallbackData(page.body.reply_markup).includes('r|tv|106841|1'));

    await deliver(callback('r|tv|106841|1', { message: { message_id: 55, text: '繁花 · 夸克资源' } }));
    const second = sent().at(-1);
    assert.equal(second.method, 'editMessageText');
    assert.equal(second.body.message_id, 55);
    assert.match(second.body.text, /7\. /);
    assert.match(second.body.text, /fanhua7/);
});

test('an actor name opens the actor\'s works with filters and paging', async t => {
    const credits = Array.from({ length: 10 }, (_, index) => ({
        id: 500 + index, media_type: index % 2 ? 'tv' : 'movie', title: `作品${index}`, name: `作品${index}`,
        release_date: '2020-01-01', first_air_date: '2020-01-01', character: `角色${index}`
    }));
    const { sent } = setup(t, { tmdb: {
        '/search/person': { results: [{ id: 1001, name: '胡歌', known_for_department: 'Acting', popularity: 10 }] },
        '/person/1001': { id: 1001, name: '胡歌', combined_credits: { cast: credits } }
    } });
    await deliver(textMessage('/actor@iplay_test_bot 胡歌'));
    const list = sent().at(-1);
    assert.match(list.body.text, /👤 <b>胡歌<\/b>/);
    const data = allCallbackData(list.body.reply_markup);
    assert.ok(data.some(value => /^d\|(movie|tv)\|5\d\d$/.test(value)));
    assert.ok(data.includes('a|1001|8|'), 'next page');
    assert.ok(data.includes('a|1001|0|tv'), 'TV filter');

    await deliver(callback('a|1001|0|tv', { message: { message_id: 9, text: '👤 胡歌' } }));
    const filtered = sent().at(-1);
    assert.equal(filtered.method, 'editMessageText');
    assert.match(filtered.body.text, /剧集：第 1–5 部，共 5 部/);
});

test('an allow-list blocks other users and tells them their id', async t => {
    const { sent } = setup(t);
    await deliver(textMessage('繁花', { userId: 777 }), { ...ENV, TELEGRAM_ALLOWED_USERS: '42, 43' });
    assert.match(sent()[0].body.text, /<code>777<\/code>/);
    await deliver(textMessage('繁花', { userId: 778 }), { ...ENV, TELEGRAM_ALLOWED_USERS: 'invalid' });
    assert.match(sent().at(-1).body.text, /<code>778<\/code>/);
});

test('group chats only answer commands', async t => {
    const { sent } = setup(t);
    await deliver(textMessage('随便聊聊', { chatType: 'group' }));
    assert.equal(sent().length, 0);
    await deliver(textMessage('/ban someone', { chatType: 'group' }));
    await deliver(textMessage('/help@another_bot', { chatType: 'group' }));
    assert.equal(sent().filter(call => call.method !== 'getMe').length, 0, 'unknown commands and other bots\' commands are ignored');
    await deliver(textMessage('/help@iplay_test_bot', { chatType: 'group' }));
    const help = sent().filter(call => call.method !== 'getMe')[0];
    assert.match(help.body.text, /iPlay 追剧助手/);
    assert.equal(help.body.reply_parameters.message_id, 1, 'group answers reply to the asking message');
});

test('helpers keep callback data within Telegram limits and escape HTML', () => {
    assert.throws(() => callbackData('q', 'x'.repeat(70)));
    assert.equal(callbackData('r', 'tv', 123456789012, 99), 'r|tv|123456789012|99');
    assert.equal(escapeHtml('<a href="x">&</a>'), '&lt;a href=&quot;x&quot;&gt;&amp;&lt;/a&gt;');
    assert.deepEqual(parseCommand('/search@Bot 繁花 第二季'), { command: 'search', mention: 'bot', argument: '繁花 第二季' });
    assert.deepEqual(parseCommand('繁花'), { command: null, mention: null, argument: '繁花' });
    assert.equal(logErrorMessage(`fetch https://api.telegram.org/bot${TOKEN}/sendMessage failed`), 'fetch https://api.telegram.org/bot[REDACTED]/sendMessage failed');
});

test('a resource page reports provider failures and stale rescans', () => {
    const { text, markup } = buildQuarkPage({ id: 1, mediaType: 'movie', title: '测试', year: '2024' }, {
        quarkUrls: [{ title: 'x', url: 'javascript:alert(1)' }],
        resources: [{ title: '帖子', url: 'https://by669.org/d/1' }],
        resourceMeta: { providers: { by669: 'ok', wpzys: 'failed', zuidouyin: 'ok' } }
    }, 0, { stale: true });
    assert.match(text, /暂未提取到夸克链接，但找到 1 个资源帖/);
    assert.match(text, /WPZY 暂时不可用/);
    assert.match(text, /之前的结果/);
    assert.ok(allCallbackData(markup).includes('rp|movie|1|0'));
});

test('a requested season is never attached to a movie', async t => {
    const { sent } = setup(t, { tmdb: {
        '/search/multi': { page: 1, total_results: 2, results: [
            { id: 11, media_type: 'movie', title: '英雄', release_date: '2002-12-19' },
            { id: 12, media_type: 'tv', name: '英雄', first_air_date: '2006-01-01' }
        ] },
        '/search/tv': { page: 1, total_results: 1, results: [{ id: 12, name: '英雄', first_air_date: '2006-01-01' }] },
        '/movie/11': tmdbDetail({ id: 11, title: '英雄', release_date: '2002-12-19' })
    } });
    await deliver(textMessage('英雄 第二季'));
    const data = sent().flatMap(call => allCallbackData(call.body.reply_markup));
    assert.ok(!data.some(value => /^d\|movie\|\d+\|\d/.test(value)), `movie buttons carry no season: ${data}`);

    // A stale button from an older release still opens the movie.
    await deliver(callback('d|movie|11|2'));
    assert.match(sent().at(-1).body.text, /<b>英雄<\/b> \(2002\)/);
});

test('a failed scan turns its placeholder into a retry, not a dead end', async t => {
    const { sent } = setup(t, { resources: () => new Response('down', { status: 503 }) });
    await deliver(callback('ro|tv|106841'));
    const last = sent().at(-1);
    assert.equal(last.method, 'editMessageText');
    assert.match(last.body.text, /资源扫描失败/);
    assert.deepEqual(allCallbackData(last.body.reply_markup), ['rf|tv|106841']);
    assert.equal(sent().filter(call => call.method === 'sendMessage').length, 1, 'no separate error message');
});

test('posts and Quark links switch inside one message', async t => {
    const { sent } = setup(t, { resources: parsed => {
        const value = parsed.toString();
        if (value.startsWith('https://by669.org/api/discussions')) {
            return Response.json({ data: [{ id: '1', attributes: { title: '《繁花》2023 全30集' } }] });
        }
        if (value === 'https://by669.org/d/1') return new Response('<p>no links here</p>');
        if (value.startsWith('https://wpzy.org/search.htm')) return new Response(WPZY_EMPTY_SEARCH_HTML);
        return Response.json([]);
    } });
    const resourceMessage = { message_id: 70, text: '繁花 · 夸克资源' };
    await deliver(callback('ro|tv|106841'));
    await deliver(callback('rp|tv|106841|0', { message: resourceMessage }));
    const posts = sent().at(-1);
    assert.equal(posts.method, 'editMessageText');
    assert.equal(posts.body.message_id, 70);
    assert.match(posts.body.text, /资源帖（1）/);
    assert.ok(allCallbackData(posts.body.reply_markup).includes('r|tv|106841|0'));

    await deliver(callback('r|tv|106841|0', { message: { message_id: 70, text: '繁花 · 资源帖（1）' } }));
    const back = sent().at(-1);
    assert.equal(back.method, 'editMessageText', 'going back edits in place instead of posting a new scan');
    assert.equal(back.body.message_id, 70);
});

test('long URLs and escaped text never cut the HTML markup', () => {
    const longUrl = `https://pan.quark.cn/s/${'a'.repeat(1900)}`;
    const detail = { id: 1, mediaType: 'movie', title: '测试', year: '2024' };
    const { text, markup } = buildQuarkPage(detail, {
        quarkUrls: Array.from({ length: 6 }, (_, index) => ({ title: `分享${index}`, url: `${longUrl}${index}`, password: 'ab12', sourceUrl: `${longUrl}src` }))
    }, 0);
    assert.ok(text.length <= 4096);
    assert.equal((text.match(/<a /g) || []).length, (text.match(/<\/a>/g) || []).length, 'every link is closed');
    for (let index = 0; index < 6; index++) {
        const page = buildQuarkPage(detail, { quarkUrls: Array.from({ length: 6 }, (_, key) =>
            ({ title: `分享${key}`, url: `${longUrl}${key}`, password: 'ab12', sourceUrl: `${longUrl}src` })) }, index);
        assert.ok(page.text.includes(`分享${index}`));
        assert.ok(page.text.includes(`${longUrl}${index}`));
    }
    const shownLinks = (text.match(/🔗/g) || []).length;
    assert.equal(markup.inline_keyboard.flat().filter(entry => entry.copy_text).length, shownLinks, 'copy buttons match the links shown');

    const posts = buildPostPage(detail, { resources: Array.from({ length: 8 }, (_, index) => ({ title: `帖${index}`, url: `${longUrl}${index}` })) }, 0);
    assert.ok(posts.text.length <= 4096);

    const allPosts = Array.from({ length: 9 }, (_, i) => ({ title: `条目${i + 1}`, url: `https://example.test/${'p'.repeat(1000)}/${i + 1}` }));
    const shown = [0, 1, 2].flatMap(n => [...buildPostPage(detail, { resources: allPosts }, n).text
        .matchAll(/>条目(\d+)<\/a>/g)].map(match => Number(match[1])));
    assert.deepEqual(shown, [1, 2, 3, 4, 5, 6, 7, 8, 9]);
    const escaped = escapeTruncated('"&<>'.repeat(2000), 3600);
    assert.ok(escaped.length <= 3600);
    assert.doesNotMatch(escaped, /&[a-z]*$/, 'no entity is cut in half');
    assert.equal(escapeTruncated('短文本', 100), '短文本');
});

test('internal and Telegram errors are not shown to users', async t => {
    const { sent } = setup(t, { telegramFailures: { sendPhoto: 'Bad Request: wrong file identifier/HTTP URL specified' }, tmdb: {
        '/search/multi': { page: 1, total_results: 1, results: [{ ...FANHUA, media_type: 'tv' }] }
    } });
    await deliver(textMessage('繁花'));
    const messages = sent();
    assert.equal(messages.at(-1).method, 'sendMessage', 'a rejected photo falls back to a text card');
    assert.ok(!messages.some(call => /Bad Request|Telegram/.test(call.body.text || '')));
});

test('non-text private messages get a hint and bots are ignored', async t => {
    const { sent } = setup(t);
    await deliver({ update_id: nextUpdateId++, message: { message_id: 3, photo: [{}], chat: { id: 42, type: 'private' }, from: { id: 42 } } });
    assert.match(sent()[0].body.text, /请发送文字/);
    await deliver({ update_id: nextUpdateId++, message: { message_id: 4, text: '繁花', chat: { id: 42, type: 'private' }, from: { id: 99, is_bot: true } } });
    assert.equal(sent().length, 1);
});

test('buttons on photo cards from older releases still work', async t => {
    const { sent } = setup(t, { resources: () => Response.json([]), tmdb: {
        '/person/1001': { id: 1001, name: '胡歌', combined_credits: { cast: [] } }
    } });
    await deliver(callback('a|1001|0|', { message: { message_id: 7, caption: 'card' } }));
    assert.equal(sent().at(-1).method, 'sendMessage', 'a photo card is never edited into text');
    await deliver(callback('r|tv|106841|0', { message: { message_id: 7, caption: 'card' } }));
    assert.ok(!sent().some(call => call.method === 'editMessageText' && call.body.message_id === 7));
});

test('the card score counts a Chinese Wikipedia article and follow-ups lead back to the card', async t => {
    let wikiAvailable = true;
    const { sent } = setup(t, { resources: parsed => {
        if (parsed.hostname !== 'zh.wikipedia.org') return Response.json([]);
        if (!wikiAvailable) return Response.json({ query: { search: [] } });
        return parsed.pathname.endsWith('/w/api.php')
            ? Response.json({ query: { search: [{ title: '繁花 (电视剧)' }] } })
            : Response.json({ title: '繁花 (电视剧)', description: '2023年中国电视剧', extract: '《繁花》是2023年播出的中国电视剧。' });
    } });
    const score = text => Number(/推荐指数 <b>(\d+)<\/b>/.exec(text)[1]);
    await deliver(callback('d|tv|106841|'));
    const withWiki = score(sent().at(-1).body.caption);

    await deliver(callback('w|tv|106841'));
    const synopsis = sent().at(-1);
    assert.match(synopsis.body.text, /中文 Wikipedia/);
    assert.deepEqual(allCallbackData(synopsis.body.reply_markup), ['ro|tv|106841', 'go|tv|106841', 'd|tv|106841|']);

    await deliver(callback('ss|106841'));
    assert.ok(allCallbackData(sent().at(-1).body.reply_markup).includes('d|tv|106841|'));

    wikiAvailable = false;
    globalThis.caches.default.match = async () => null;
    await deliver(callback('d|tv|106841|'));
    assert.equal(withWiki - score(sent().at(-1).body.caption), 5, 'the article is worth the same 5 points as on the page');
});

test('resource pagination on a cold cache offers a rescan without contacting providers', async t => {
    let providerCalls = 0;
    const { sent } = setup(t, { resources: () => {
        providerCalls += 1;
        return Response.json([]);
    } });
    const message = { message_id: 70, text: '资源' };
    const cases = [
        ['r|tv|106841|0', /还没有夸克扫描结果，或结果已过期/, ['rf|tv|106841']],
        // Back from the aggregate list keeps a way back to it.
        ['r|tv|106841|0|g', /还没有夸克扫描结果，或结果已过期/, ['rf|tv|106841', 'g|tv|106841|0']],
        ['rp|tv|106841|0', /请重新扫描/, ['rf|tv|106841']]
    ];
    for (const [data, text, buttons] of cases) {
        await deliver(callback(data, { message }));
        const page = sent().at(-1);
        assert.equal(page.method, 'editMessageText');
        assert.match(page.body.text, text);
        assert.deepEqual(allCallbackData(page.body.reply_markup), buttons);
    }
    assert.equal(providerCalls, 0);
});

test('a redelivered update is answered once', async t => {
    const { telegram } = setup(t);
    const update = textMessage('/help');
    await deliver(update);
    const sent = telegram.length;
    assert.ok(sent > 0);
    const again = await deliver(update);
    assert.equal(again.status, 200);
    assert.equal(telegram.length, sent, 'a repeated update_id must not reply twice');
});

test('setup refuses a guessable operator secret', async t => {
    setup(t);
    const response = await worker.fetch(new Request('https://worker.test/telegram/setup', {
        method: 'POST', headers: { Authorization: 'Bearer admin', 'cf-connecting-ip': 'setup-weak' }
    }), { ...ENV, TELEGRAM_SETUP_SECRET: 'admin' }, { waitUntil() {} });
    assert.equal(response.status, 503);
    assert.match((await response.json()).error, /at least 16 characters/);
});

test('callback queries from users outside the allow list are refused', async t => {
    const { telegram } = setup(t);
    await deliver(callback('d|movie|1'), { ...ENV, TELEGRAM_ALLOWED_USERS: '7' });
    const methods = telegram.map(call => call.method);
    assert.ok(methods.includes('answerCallbackQuery'));
    assert.ok(!methods.includes('sendPhoto') && !methods.includes('editMessageText'), 'no detail is shown to a blocked user');
});

test('an old actor pagination button reopens the last available page', async t => {
    const { sent } = setup(t, { tmdb: {
        '/person/1001': { id: 1001, name: '胡歌', combined_credits: {
            cast: [{ id: 31, media_type: 'movie', title: 'Available credit', release_date: '2024-01-01' }]
        } }
    } });
    await deliver(callback(callbackData('a', 1001, 16, 'movie'), { message: { message_id: 7, text: '旧作品页' } }));
    const page = sent().find(call => call.method === 'editMessageText');
    assert.ok(page);
    assert.match(page.body.text, /第 1–1 部/);
    assert.ok(page.body.reply_markup.inline_keyboard.flat().some(button => button.text.includes('Available credit')));
});

// The aggregate index and Quark, as the bot sees them.
function aggregateWorld(shares, { items = null, indexStatus = 200 } = {}) {
    const posts = items || Object.keys(shares).map((id, index) => ({
        url: `https://pan.quark.cn/s/${id}`, password: shares[id].password || '', note: `繁花 (2023) 4K 版本${index}`,
        datetime: `2025-0${(index % 9) + 1}-01T00:00:00Z`, source: 'tg:chan'
    }));
    return parsed => {
        if (parsed.hostname === 'so.252035.xyz') {
            if (indexStatus !== 200) return new Response('down', { status: indexStatus });
            return Response.json({ code: 0, data: { total: posts.length, merged_by_type: { quark: posts } } });
        }
        if (parsed.hostname === 'drive-h.quark.cn') return null;
        return Response.json([]);
    };
}

function quarkAnswers(shares) {
    // Quark's endpoints, keyed by share id.
    return async (url, options = {}) => {
        const parsed = new URL(String(url));
        if (parsed.pathname.endsWith('/token')) {
            const { pwd_id: id, passcode } = JSON.parse(options.body);
            const share = shares[id];
            if (!share || share.dead) return Response.json({ code: 41011 }, { status: 400 });
            if (share.code && share.code !== 0 && passcode !== share.password) return Response.json({ code: 41008 }, { status: 400 });
            return Response.json({ code: 0, data: { stoken: 'tok', title: share.title } });
        }
        const id = parsed.searchParams.get('pwd_id');
        return Response.json({ code: 0, data: { list: (shares[id].entries || []).map(name => ({ file_name: name, dir: true })) }, metadata: { _total: (shares[id].entries || []).length } });
    };
}

test('the aggregate button lists verified shares with their content, copyable passcodes and paging from the cache', async t => {
    const shares = {
        live0: { title: '繁花 (2023) 4K', entries: ['繁花 (2023) 4K'] },
        live1: { title: '繁花 全30集', entries: ['繁花 S01'], code: 41008, password: 'Ab12' },
        dead1: { dead: true },
        live2: { title: '繁花 HDR', entries: ['繁花 HDR <b>x</b>'] },
        live3: { title: '繁花 4K 内封', entries: ['繁花 内封'] },
        live4: { title: '繁花 国语', entries: ['繁花 国语'] },
        live5: { title: '繁花 1080P', entries: ['繁花 1080P'] },
        live6: { title: '繁花 蓝光', entries: ['繁花 蓝光'] }
    };
    const { sent } = setup(t, { resources: aggregateWorld(shares) });
    const base = globalThis.fetch;
    const answer = quarkAnswers(shares);
    globalThis.fetch = async (url, options) => (new URL(String(url)).hostname === 'drive-h.quark.cn' ? answer(url, options) : base(url, options));

    await deliver(callback('go|tv|106841'));
    const messages = sent();
    assert.match(messages[0].body.text, /正在聚合搜索/);
    assert.deepEqual(allCallbackData(messages[0].body.reply_markup), ['gf|tv|106841', 'r|tv|106841|0'], 'the placeholder can always be retried');
    const page = messages.at(-1);
    assert.equal(page.method, 'editMessageText');
    assert.equal(page.body.message_id, messages[0].result.message_id, 'the result replaces its placeholder');
    assert.match(page.body.text, /聚合搜索/);
    assert.match(page.body.text, /标题匹配 8 条，通过核验 7 条/);
    assert.match(page.body.text, /已隐藏 1 条/);
    assert.match(page.body.text, /✅ 分享可访问 · 内容匹配/);
    assert.match(page.body.text, /📁 繁花/);
    // Whichever page holds that share, its folder name arrives escaped.
    assert.ok(!page.body.text.includes('<b>x</b>'), 'a folder name is never raw HTML');
    assert.ok(allCallbackData(page.body.reply_markup).includes('g|tv|106841|1'));
    await deliver(callback('g|tv|106841|1', { message: { message_id: 55, text: '繁花 · 聚合搜索（已核验）' } }));
    const second = sent().at(-1);
    assert.equal(second.method, 'editMessageText');
    assert.equal(second.body.message_id, 55, 'paging edits the message in place');
    assert.match(second.body.text, /\n6\. /);
    // The share that needs a passcode shows the one Quark accepted, on one page or the other.
    assert.match(page.body.text + second.body.text, /🔑 提取码：<code>Ab12<\/code>（已核验）/);
    const copied = [page, second].flatMap(call => call.body.reply_markup.inline_keyboard.flat()).filter(entry => entry.copy_text);
    assert.deepEqual(copied.map(entry => entry.copy_text.text), ['Ab12']);

    // Back to Quark links before any Quark scan ran: nothing claims the list
    // expired, and the verified shares stay one tap away.
    assert.ok(allCallbackData(second.body.reply_markup).includes('r|tv|106841|0|g'));
    await deliver(callback('r|tv|106841|0|g', { message: { message_id: 55, text: second.body.text } }));
    const back = sent().at(-1);
    assert.equal(back.body.message_id, 55);
    assert.match(back.body.text, /还没有夸克扫描结果/);
    assert.deepEqual(allCallbackData(back.body.reply_markup), ['rf|tv|106841', 'g|tv|106841|0']);
    await deliver(callback('g|tv|106841|0', { message: { message_id: 55, text: back.body.text } }));
    assert.equal(sent().at(-1).body.message_id, 55);
    assert.match(sent().at(-1).body.text, /标题匹配 8 条，通过核验 7 条/);
});

test('a passcode that Quark accepts is shown as verified and can be copied', () => {
    const detail = { id: 106841, mediaType: 'tv', title: '繁花', year: 2023 };
    const data = {
        enabled: true,
        results: [
            { title: '帖子', url: 'https://pan.quark.cn/s/aaa111', password: 'Ab12', status: 'available', passcodeVerified: true, contentMatch: true,
                shareTitle: '繁花 <全集>', entries: [{ name: '繁花', dir: true }, { name: 'readme.txt', dir: false }], totalItems: 5, source: 'tg:chan', datetime: '2025-06-01T00:00:00.000Z' },
            { title: '需要码', url: 'https://pan.quark.cn/s/bbb222', status: 'passcode_required' },
            { title: '未确认', url: 'javascript:alert(1)', status: 'unknown' }
        ],
        meta: { found: 40, matched: 9, verified: 2, unknown: 1, unchecked: 3, hiddenCount: 6 }
    };
    const { text, markup } = buildAggregatePage(detail, data, 0);
    assert.match(text, /聚合源返回 40 条，标题匹配 9 条，通过核验 1 条；1 条需要提取码；已隐藏 6 条失效、受限或非影视的分享；1 条暂未确认；3 条待核验/);
    assert.match(text, /1\. 繁花 &lt;全集&gt;/);
    assert.match(text, /🔑 提取码：<code>Ab12<\/code>（已核验）/);
    assert.match(text, /🔒 需要提取码/);
    assert.match(text, /📁 繁花\/、readme\.txt 等 5 项/);
    assert.match(text, /📌 Telegram chan · 2025-06-01/);
    assert.ok(!text.includes('javascript:'), 'only http(s) links are shown');
    const copy = markup.inline_keyboard.flat().filter(entry => entry.copy_text);
    assert.deepEqual(copy.map(entry => entry.copy_text.text), ['Ab12']);
    assert.ok(allCallbackData(markup).includes('gc|tv|106841'), 'unchecked shares offer to continue checking');
    for (const data of allCallbackData(markup)) assert.ok(new globalThis.TextEncoder().encode(data).length <= 64);
});

test('an empty or unavailable aggregate search says so and can be retried', async t => {
    const empty = buildAggregatePage({ id: 1, mediaType: 'movie', title: 'X' }, { enabled: true, results: [], meta: { found: 12, matched: 4, hiddenCount: 4 } }, 0);
    assert.match(empty.text, /匹配到的分享不符合展示条件/);
    const none = buildAggregatePage({ id: 1, mediaType: 'movie', title: 'X' }, { enabled: true, results: [], meta: { found: 0, matched: 0 } }, 0);
    assert.match(none.text, /聚合源暂未找到/);
    assert.ok(allCallbackData(none.markup).includes('gf|movie|1'));

    const { sent } = setup(t, { resources: aggregateWorld({}, { indexStatus: 502 }) });
    t.mock.method(console, 'warn', () => {});
    await deliver(callback('go|tv|106841'));
    const failure = sent().at(-1);
    assert.match(failure.body.text, /聚合搜索失败/);
    // No aggregate list exists after a failure, so its back press offers none.
    assert.deepEqual(allCallbackData(failure.body.reply_markup), ['gf|tv|106841', 'r|tv|106841|0']);

    // Paging an expired result asks for a new search instead of running one.
    await deliver(callback('g|tv|106841|0', { message: { message_id: 60, text: '繁花 · 聚合搜索（已核验）' } }));
    assert.match(sent().at(-1).body.text, /聚合结果已过期/);
});

test('opening or re-checking the aggregate search counts as a resource scan', async t => {
    const { sent } = setup(t, { resources: aggregateWorld({}) });
    const limits = [];
    const limiter = { async limit({ key }) { limits.push(key); return { success: true }; } };
    const env = { ...ENV, API_RATE_LIMITER: limiter, RESOURCE_RATE_LIMITER: limiter };
    await deliver(callback('go|tv|106841'), env);
    await deliver(callback('gf|tv|106841'), env);
    await deliver(callback('g|tv|106841|0', { message: { message_id: 61, text: '聚合搜索' } }), env);
    assert.ok(sent().length >= 3);
    // Paging reads the cache, so it only needs the ordinary limit.
    assert.deepEqual(limits.map(key => key.split(':').at(-1)), ['resource', 'resource', 'api']);
});


function alarmStorage(t) {
    const db = new DatabaseSync(':memory:');
    t.after(() => db.close());
    let alarm = null;
    const kv = new Map();
    return {
        async get(key) { return kv.get(key); },
        async put(key, value) { kv.set(key, value); },
        sql: { exec(query, ...params) {
            const statement = db.prepare(query);
            if (/^SELECT\b|\bRETURNING\b/i.test(query.trim())) {
                const rows = statement.all(...params);
                return { toArray: () => rows, one: () => rows[0], *[Symbol.iterator]() { yield* rows; } };
            }
            statement.run(...params);
            return [];
        } },
        transactionSync(run) { return run(); },
        async getAlarm() { return alarm; },
        async setAlarm(when) { alarm = when; },
        async deleteAlarm() { alarm = null; },
        trigger() { alarm = null; }
    };
}

test('durable Telegram retry edits the original placeholder after a restart', async t => {
    let now = Date.now();
    t.mock.method(Date, 'now', () => now);
    let edits = 0;
    const { sent } = setup(t, { telegramFailures: {
        editMessageText() {
            if (++edits <= 1) throw new Error('temporary failure editing a message');
            return null;
        }
    } });
    const storage = alarmStorage(t);
    const waits = [];
    const ctx = { storage, waitUntil(promise) { waits.push(promise); } };
    const update = callback('ro|tv|106841');
    let inbox = new WpzyCacheSession(ctx, ENV);
    const binding = { getByName: () => ({ fetch(url, options) { return inbox.fetch(new Request(url, options)); } }) };
    const env = { ...ENV, TELEGRAM_INBOX: binding, ENVIRONMENT: 'production' };

    assert.deepEqual(await (await deliver(update, env)).json(), { ok: true, duplicate: false });
    assert.deepEqual(await (await deliver(update, env)).json(), { ok: true, duplicate: true });
    assert.equal(sent().length, 0, 'webhook acknowledges receipt without sending the reply');
    now = await storage.getAlarm();
    storage.trigger();
    await inbox.alarm();
    await Promise.all(waits.splice(0));
    assert.equal(sent().filter(call => call.method === 'sendMessage').length, 1);
    assert.equal(edits, 1);

    // The brand-new shared wrapper must recover the Telegram alarm route
    // from storage, before receiving another internal /enqueue request.
    inbox = new WpzyCacheSession(ctx, ENV);
    now = await storage.getAlarm();
    storage.trigger();
    await inbox.alarm();
    await Promise.all(waits.splice(0));
    assert.equal(sent().filter(call => call.method === 'sendMessage').length, 1, 'the pending placeholder is not sent again');
    assert.equal(edits, 2, 'the retry edited the original message instead');
    assert.equal(new Set(sent().filter(call => call.method === 'editMessageText').map(call => call.body.message_id)).size, 1);
    assert.deepEqual(await (await deliver(update, env)).json(), { ok: true, duplicate: true });
});

test('a possibly delivered Telegram send is never repeated automatically', async t => {
    let now = Date.now();
    t.mock.method(Date, 'now', () => now);
    const { sent } = setup(t, { telegramFailures: {
        sendMessage() { throw new Error('socket closed after submitting a message'); }
    } });
    const storage = alarmStorage(t);
    const ctx = { storage, waitUntil() {} };
    const inbox = new TelegramInbox(ctx, ENV);
    const update = textMessage('/help');
    const binding = { getByName: () => ({ fetch(url, options) { return inbox.fetch(new Request(url, options)); } }) };
    const env = { ...ENV, TELEGRAM_INBOX: binding, ENVIRONMENT: 'production' };
    assert.equal((await deliver(update, env)).status, 200);
    now = await storage.getAlarm();
    storage.trigger();
    await inbox.alarm();
    assert.equal(sent().length, 1);
    assert.equal(await storage.getAlarm(), null, 'no retry for a possibly delivered send, and no wake just to drop the dedupe marker');
    assert.equal((await (await deliver(update, env)).json()).duplicate, true);
    assert.equal(sent().length, 1);
});

test('production webhook does not acknowledge an unpersisted update', async () => {
    const update = textMessage('/help');
    const env = { ...ENV, ENVIRONMENT: 'production' };
    assert.equal((await deliver(update, env)).status, 503);
    const failed = { getByName: () => ({ fetch: async () => new Response(null, { status: 503 }) }) };
    assert.equal((await deliver(update, { ...env, TELEGRAM_INBOX: failed })).status, 503);
});


test('durable search waits for Telegram retry_after and sends the original answer once', async t => {
    let now = Date.now(), attempted = 0;
    t.mock.method(Date, 'now', () => now);
    const { sent } = setup(t, { telegramFailures: { sendMessage() {
        if (++attempted === 1) return Response.json({
            ok: false, description: 'Too Many Requests', parameters: { retry_after: 20 }
        }, { status: 429 });
        return null;
    } } });
    const storage = alarmStorage(t);
    const ctx = { storage, waitUntil() {} };
    let inbox = new TelegramInbox(ctx, ENV);
    const binding = { getByName: () => ({ fetch: (url, options) => inbox.fetch(new Request(url, options)) }) };
    assert.equal((await deliver(textMessage('示例'), { ...ENV, TELEGRAM_INBOX: binding })).status, 200);
    now = await storage.getAlarm();
    storage.trigger();
    await inbox.alarm();
    assert.equal(sent().length, 1, 'the flood-limited send does not trigger a generic second message');
    assert.equal(await storage.getAlarm() - now, 20_000);
    inbox = new TelegramInbox(ctx, ENV);
    now += 19_999;
    await inbox.alarm();
    assert.equal(sent().length, 1, 'a retry cannot run before retry_after');
    now++;
    storage.trigger();
    await inbox.alarm();
    assert.equal(sent().length, 2);
    assert.equal(sent()[1].body.text, sent()[0].body.text);
    assert.doesNotMatch(sent()[1].body.text, /搜索失败/);
    assert.equal(await storage.getAlarm(), null, 'a finished row does not wake the object again');
});

test('aggregate waiting results are not represented as inaccessible and retry failed sources incrementally', () => {
    const detail = { id: 106841, mediaType: 'tv', title: '繁花' };
    const waiting = buildAggregatePage(detail, { results: [], meta: { found: 12, matched: 2, unchecked: 2 } }, 0);
    assert.match(waiting.text, /有候选分享待核验/);
    assert.doesNotMatch(waiting.text, /都无法访问/);
    const partial = buildAggregatePage(detail, { results: [], meta: { providers: { pansousuo: { status: 'failed' } } } }, 0);
    assert.ok(allCallbackData(partial.markup).includes('gc|tv|106841'));
});

test('a button whose work fails in the durable inbox reports the error at once instead of retrying silently', async t => {
    let now = Date.now();
    t.mock.method(Date, 'now', () => now);
    const { telegram, sent } = setup(t);
    const storage = alarmStorage(t);
    const inbox = new TelegramInbox({ storage, waitUntil() {} }, ENV);
    const binding = { getByName: () => ({ fetch: (url, options) => inbox.fetch(new Request(url, options)) }) };
    const env = { ...ENV, TELEGRAM_INBOX: binding, ENVIRONMENT: 'production' };
    // TMDB answers 404 for this title; an invalid media type fails before any lookup.
    for (const data of ['d|movie|999999|', 'd|xxx|1|']) {
        const before = sent().length;
        const answers = telegram.filter(call => call.method === 'answerCallbackQuery').length;
        assert.equal((await deliver(callback(data), env)).status, 200);
        now = await storage.getAlarm();
        storage.trigger();
        await inbox.alarm();
        const replies = sent().slice(before);
        assert.equal(replies.length, 1, data);
        assert.match(replies[0].body.text, /😵 操作失败/);
        assert.equal(telegram.filter(call => call.method === 'answerCallbackQuery').length - answers, 1, 'the query is answered once');
        assert.equal(await storage.getAlarm(), null, 'nothing is left to retry');
    }
});

test('updates the bot never answers are acknowledged without entering the inbox', async t => {
    const { sent } = setup(t);
    const enqueued = [];
    const binding = { getByName: () => ({ fetch: async (url, options) => {
        enqueued.push(JSON.parse(options.body).update_id);
        return Response.json({ ok: true, duplicate: false });
    } }) };
    const env = { ...ENV, TELEGRAM_INBOX: binding, ENVIRONMENT: 'production' };
    const group = { id: -1001, type: 'supergroup' };
    const groupMessage = (fields, from = { id: 42 }) => ({ update_id: nextUpdateId++, message: { message_id: 9, chat: group, from, ...fields } });
    const ignored = [
        groupMessage({ text: '哈哈 好的' }),
        groupMessage({ text: '/ban someone' }),
        groupMessage({ new_chat_members: [{ id: 7 }] }),
        groupMessage({ pinned_message: { message_id: 3 } }),
        groupMessage({ text: '/search 繁花' }, { id: 99, is_bot: true }),
        { update_id: nextUpdateId++, message: { message_id: 4, text: '繁花', chat: { id: 42, type: 'private' }, from: { id: 99, is_bot: true } } }
    ];
    for (const update of ignored) {
        const response = await deliver(update, env);
        assert.equal(response.status, 200);
        assert.deepEqual(await response.json(), { ok: true, ignored: true });
    }
    assert.deepEqual(enqueued, []);

    // A command addressed by name still reaches the inbox; the name is
    // checked against getMe when the update is processed.
    const actionable = [
        groupMessage({ text: '/search@iplay_test_bot 繁花' }),
        groupMessage({ text: '/a 胡歌' }),
        textMessage('繁花'),
        { update_id: nextUpdateId++, message: { message_id: 5, photo: [{}], chat: { id: 42, type: 'private' }, from: { id: 42 } } },
        callback('r|tv|106841|0')
    ];
    for (const update of actionable) assert.equal((await deliver(update, env)).status, 200);
    assert.deepEqual(enqueued, actionable.map(update => update.update_id));
    assert.equal(sent().length, 0, 'nothing is processed outside the inbox');
});

test('a group command addressed to this bot by name is answered', async t => {
    const { sent } = setup(t, { tmdb: {
        '/search/multi': { page: 1, total_results: 1, results: [{ ...FANHUA, media_type: 'tv' }] }
    } });
    await deliver(textMessage('/search@iplay_test_bot 繁花', { chatType: 'group' }));
    const replies = sent().filter(call => call.method !== 'getMe');
    assert.ok(replies.length > 0);
    assert.equal(replies[0].body.reply_parameters.message_id, 1);
});

test('the bot scores a Chinese title on the Chinese TMDB scale', async () => {
    const { buildDetailCaption } = await import('../worker/telegram.js');
    const detail = { title: '繁花', mediaType: 'tv', year: '2023', genres: ['剧情'], tmdbRating: 8.0, tmdbVotes: 71, summary: '一部讲述上海往事的电视剧，故事完整。' };
    const score = text => Number(/推荐指数 <b>(\d+)<\/b>/.exec(text)[1]);
    const chinese = score(buildDetailCaption({ ...detail, originalLanguage: 'zh' }, null, { hasWiki: true }));
    const unknown = score(buildDetailCaption(detail, null, { hasWiki: true }));
    assert.ok(chinese > unknown, `${chinese} should beat ${unknown}`);
});
