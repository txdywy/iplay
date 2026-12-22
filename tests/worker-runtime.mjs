import assert from 'node:assert/strict';
import { readdir, readFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { Miniflare, convertV4MiniflareOptions } from 'miniflare';
import { RELEASE_VERSION } from '../js/release.js';
import { probeNativeRateLimit } from './helpers/native-rate-limit.js';
import { WPZY_EMPTY_SEARCH_HTML } from './fixtures/wpzy-search.js';
import { tmdbDetail } from './fixtures/tmdb.js';
import { PERFORMANCE_SEARCH_QUERY, searchPerformanceResults, searchPerformanceAlias } from './fixtures/search-performance.js';
import { loadProductionRuntimeConfig } from './helpers/worker-runtime-config.js';
import { getQuarkChannels } from '../worker/resources.js';

const { Response } = globalThis;

// Real workerd execution, real Cache API/HTMLRewriter/rate-limit bindings.
// All upstream requests are intercepted, so CI uses no credentials or network.
const root = fileURLToPath(new URL('..', import.meta.url));
const productionConfig = loadProductionRuntimeConfig(fileURLToPath(new URL('../wrangler.toml', import.meta.url)));
// The entry module imports its sibling Worker modules and the release tag.
const workerDirectory = fileURLToPath(new URL('../worker/', import.meta.url));
const siblingModules = (await readdir(workerDirectory)).filter(name => name.endsWith('.js'))
    .map(name => join(workerDirectory, name)).filter(path => path !== resolve(productionConfig.main));
// The Telegram bot reuses the page's pure scoring, matching and season helpers.
const sharedFrontendModules = ['release.js', 'scorer.js', 'match.js', 'seasons.js', 'quark.js', 'resources.js', 'non-video.js']
    .map(name => fileURLToPath(new URL(`../js/${name}`, import.meta.url)));
const modules = await Promise.all([
    productionConfig.main, ...siblingModules, ...sharedFrontendModules
].map(async path => ({
    type: 'ESModule', path,
    contents: await readFile(path, 'utf8')
})));
const checks = [];
const runtimeCookie = 'bbs_token=runtime-wpzy-secret; bbs_sid=runtime-wpzy-sid';
// Reserved provider bot ID zero plus an explicit mock sentinel; cannot authenticate.
const telegramToken = ['00000', 'MOCK_DO_NOT_USE_'.repeat(2)].join(':');
const telegramCalls = [];
const bindings = { ...productionConfig.bindings, TMDB_ACCESS_TOKEN: 'runtime-test-bearer', WPZY_COOKIE: runtimeCookie, TELEGRAM_BOT_TOKEN: telegramToken };
let wpzyMode = 'public';
let wpzyDetailEntered;
let releaseWpzyDetail;
let personCreditsAvailable = false;
let mediaFieldsAvailable = false;
let wikiRemakeYear = '2005';
let poolFirst;
let poolSeventhStarted;
let poolActive = 0;
let poolPeak = 0;
let searchScoringMode = false;
let scoringAttempts = 0;
let redirectedRequests = 0;
let gatewayRequests = 0;
const wikiIdentityCases = {
    '小说家的电影': { description: '2024年漫画改编电影', extract: '《小说家的电影》是一部2024年电影，改编自同名小说。' },
    '2001太空漫游': { description: '1968年电影', extract: '《2001太空漫游》是一部1968年电影。' },
    'Runtime Adaptation': { description: '根据2024年小说改编的2005年电影', extract: '《Runtime Adaptation》是根据2024年小说改编的2005年电影。' },
    'Runtime Restoration': { description: '美国科幻电影', extract: '《Runtime Restoration》是一部1984年上映、2021年修复重映的美国科幻电影。' },
    'Runtime Award': { description: '美国科幻电影', extract: '《Runtime Award》是一部1984年电影，由2021年获奖的某导演执导。' }
};
const ratelimits = productionConfig.ratelimits;

async function upstream(request) {
    const url = new URL(request.url);
    if (url.origin === 'https://www.pansousuo.com') {
        assert.equal(url.pathname, '/api/search');
        assert.equal(url.searchParams.get('q'), 'Runtime Index Movie');
        assert.equal(url.searchParams.get('pan'), 'quark');
        assert.equal(request.headers.get('authorization'), null);
        assert.equal(request.headers.get('cookie'), null);
        return Response.json({ items: [{ pan: 'quark', title: 'Runtime Index Movie (2023)', share_url: 'https://pan.quark.cn/s/missing' }] });
    }
    if (url.origin === 'https://so.252035.xyz') return new Response(null, { status: 503 });
    if (url.hostname === 't.me') {
        // Every configured channel is answered, so none fails silently.
        assert.ok(getQuarkChannels(bindings).map(name => `/s/${name}`).includes(url.pathname), `unexpected channel ${url.pathname}`);
        assert.equal(request.headers.get('Cookie'), null, 'WPZY cookie leaked to the public channel');
        return new Response('<section class="tgme_channel_history js-message_history"></section>');
    }
    if (url.hostname === 'api.telegram.org') {
        assert.equal(url.pathname.startsWith(`/bot${telegramToken}/`), true);
        const method = url.pathname.split('/').at(-1);
        telegramCalls.push({ method, body: await request.json() });
        return Response.json({ ok: true, result: method === 'sendMessage' || method === 'sendPhoto' ? { message_id: telegramCalls.length } : true });
    }
    if (url.hostname === 'untrusted.example') {
        redirectedRequests++;
        return Response.json(tmdbDetail({ id: 606, title: 'Untrusted Redirect' }));
    }
    if (url.hostname === 'drive-h.quark.cn') {
        assert.equal(url.pathname, '/1/clouddrive/share/sharepage/token');
        assert.equal(request.method, 'POST');
        assert.equal(request.headers.get('cookie'), null);
        const { pwd_id: id, passcode } = await request.json();
        assert.equal(passcode, '');
        if (id === 'redirect') return new Response(null, { status: 302, headers: { Location: 'https://untrusted.example/quark' } });
        assert.equal(id, 'missing');
        return Response.json({ code: 41006 }, { status: 404 });
    }
    if (url.hostname === 'api.themoviedb.org' && url.pathname === '/3/movie/606') {
        assert.equal(request.headers.get('Authorization'), 'Bearer runtime-test-bearer');
        return new Response(null, { status: 302, headers: { Location: 'https://untrusted.example/credentials' } });
    }
    if (url.hostname === 'api.themoviedb.org' && url.searchParams.get('query') === 'Runtime Gateway') {
        gatewayRequests++;
        return new Response('<h1>Too Many Requests</h1>', { status: 429 });
    }
    if (searchScoringMode && url.hostname === 'api.themoviedb.org' && /^\/3\/search\/(multi|movie|tv)$/.test(url.pathname)) {
        return Response.json({ results: searchPerformanceResults(++scoringAttempts) });
    }
    if (searchScoringMode && url.hostname === 'movie.douban.com') {
        return Response.json(searchPerformanceAlias(url.searchParams.get('q')));
    }
    if (url.hostname === 'api.themoviedb.org' && url.pathname === '/3/search/multi') {
        return Response.json({ results: [{ id: 41, media_type: 'movie', title: 'The Truman Show', original_title: 'The Truman Show', release_date: '1998-06-04' }] });
    }
    if (url.hostname === 'api.themoviedb.org' && /^\/3\/(tv|movie)\/101$/.test(url.pathname)) {
        const tv = url.pathname.includes('/tv/');
        return Response.json(tmdbDetail({ id: 101, title: tv ? undefined : 'Shared Title', name: tv ? 'Shared Title' : undefined, poster_path: tv ? '/series.jpg' : '/movie.jpg' }));
    }
    if (url.hostname === 'api.themoviedb.org' && url.pathname === '/3/movie/603') {
        return Response.json(tmdbDetail({ id: 603, title: 'Runtime Movie', overview: 'Verified movie overview.' }));
    }
    if (url.hostname === 'api.themoviedb.org' && url.pathname === '/3/movie/604') {
        return Response.json({ status_message: 'Fetch failed for https://api.themoviedb.org/?api_key=runtime-test; Bearer runtime-private-token' }, { status: 503 });
    }
    if (url.hostname === 'api.themoviedb.org' && url.pathname === '/3/movie/605') {
        return Response.json({ id: 605, title: 'Recovered Movie', ...(mediaFieldsAvailable ? {
            external_ids: { imdb_id: 'tt1234567' }, credits: { cast: [{ id: 31, name: 'Runtime Actor' }], crew: [] }
        } : {}) });
    }
    if (url.hostname === 'api.themoviedb.org' && url.pathname === '/3/person/31') {
        return Response.json({ id: 31, name: 'Runtime Actor', ...(personCreditsAvailable ? { combined_credits: { cast: [] } } : {}) });
    }
    if (url.hostname === 'zuidouyin.com') {
        assert.equal(request.headers.get('Cookie'), null, 'WPZY cookie leaked to another provider');
        assert.equal(url.searchParams.get('rest_route'), '/wp/v2/posts');
        if (url.searchParams.get('search') === 'Runtime Index') return Response.json([
            { id: 42, title: { rendered: 'Runtime Index (2006)' },
                content: { protected: false, rendered: '<p>https://pan.quark.cn/s/runtime-index?pwd=A1b2</p>' } }
        ]);
        return Response.json([]);
    }
    if (url.hostname === 'by669.org') {
        assert.equal(request.headers.get('Cookie'), null, 'WPZY cookie leaked to another provider');
        if (wpzyMode === 'scheduling') {
            if (url.pathname === '/api/discussions') return Response.json({ data: Array.from({ length: 12 }, (_, i) => ({ id: String(i + 1), attributes: { title: 'Runtime Movie 夸克' } })) });
            const page = Number(url.pathname.split('/').at(-1));
            poolPeak = Math.max(poolPeak, ++poolActive);
            try {
                if (page === 1) await poolFirst;
                if (page === 7) poolSeventhStarted(true);
                return new Response(`https://pan.quark.cn/s/runtime-pool-${page}`);
            } finally { poolActive--; }
        }
        await new Promise(resolve => setTimeout(resolve, 30));
        return url.pathname === '/api/discussions'
            ? Response.json({ data: [{ id: '42', attributes: { title: 'Runtime Movie 夸克' } }] })
            : wpzyMode === 'oversized' ? new Response(`https://pan.quark.cn/s/${'a'.repeat(1900000)}`)
            : wpzyMode === 'conflict' ? new Response('https://pan.quark.cn/s/runtime-shared?pwd=AAAA')
            : wpzyMode === 'foreign-links' ? new Response('https://x '.repeat(200000)
                + '<p>提取码：a1B2 https://pan.quark.cn/s/runtime-late</p>'
                + '<p>https://pan.baidu.com/s/foreign 提取码：bad1</p>'
                + '<p>https://pan.quark.cn/s/runtime-public</p>')
            : new Response('<p>链接：https://pan.quark.cn/s/runtime42 提取码：abcd</p>'
                + '<p>链接：<a href="https://pan.quark.cn/s/runtime-formatted">夸克资源</a><b>提取码：</b><span>e5F6</span></p>'
                + '<p>夸克：https://pan.quark.cn/s/runtime-public 百度：https://pan.baidu.com/s/foreign?pwd=6868 提取码：6868</p>');
    }
    if (url.hostname === 'wpzy.org') {
        assert.equal(request.headers.get('Cookie'), runtimeCookie);
        assert.equal(request.method, 'GET');
        if (url.pathname === '/search.htm') {
            if (wpzyMode === 'login') return new Response(null, {status:302,headers:{Location:'user-login.htm'}});
            if (wpzyMode === 'maintenance') return new Response('<title>网站维护</title><p>请求过于频繁，请稍后重试</p>');
            if (['empty', 'scheduling', 'foreign-links'].includes(wpzyMode)) return new Response(WPZY_EMPTY_SEARCH_HTML);
            return new Response('<li data-href="thread-100.htm"><a href="thread-100.htm">Runtime Movie (2019) 夸克</a></li>');
        }
        assert.equal(url.pathname, '/thread-100.htm', 'Non-resource WPZY path must not be fetched');
        if (wpzyMode === 'delayed-detail') {
            await new Promise(resolve => {
                releaseWpzyDetail = resolve;
                wpzyDetailEntered();
            });
            return new Response('<p>https://pan.quark.cn/s/old-wpzy?pwd=abcd</p>');
        }
        if (wpzyMode === 'oversized') return new Response(`https://pan.quark.cn/s/${'b'.repeat(1900000)}`);
        if (wpzyMode === 'detail-maintenance') return new Response('<title>Service unavailable</title><h1>Maintenance in progress</h1>');
        if (wpzyMode === 'conflict') return new Response('https://pan.quark.cn/s/runtime-shared?pwd=BBBB');
        if (wpzyMode === 'pairing') return new Response('<p>链接：https://pan.quark.cn/s/wpzy-private 提取码：w7P8</p>'
            + '<p>夸克：https://pan.quark.cn/s/wpzy-public 百度：https://pan.baidu.com/s/wpzy-foreign 提取码：6868</p>');
        return new Response(wpzyMode === 'restricted'
            ? '<h3>【待操作】点击&lt;立即回复&gt;查看资源（开通VIP会员无需操作）</h3>'
            : '<p>https://pan.quark.cn/s/runtime-wpzy</p>');
    }
    if (url.hostname === 'movie.douban.com' && url.pathname === '/subject/42/') {
        return new Response('<strong property="v:average">8.5</strong><span property="v:votes">12345</span><span property="v:genre">喜剧</span><span property="v:summary">A complete runtime synopsis.</span>');
    }
    if (url.hostname === 'zh.wikipedia.org') {
        const title = url.pathname.includes('/summary/') ? decodeURIComponent(url.pathname.split('/summary/')[1]) : url.searchParams.get('srsearch');
        if (wikiIdentityCases[title]) return url.pathname.includes('/summary/')
            ? Response.json({ title, ...wikiIdentityCases[title] })
            : Response.json({ query: { search: [{ title }] } });
        if (url.pathname.endsWith('/summary/Runtime%20Remake')) {
            return Response.json({ title: 'Runtime Remake', description: '电影', extract: `Runtime Remake（Mr. Bean）是一部${wikiRemakeYear}年上映的电影。` });
        }
        if (url.searchParams.get('srsearch') === 'Runtime Remake') {
            return Response.json({ query: { search: [{ title: 'Runtime Remake' }] } });
        }
        return url.pathname.includes('/summary/')
            ? Response.json({ title: '三体 (电视剧)', description: '2023年电视剧', extract: '三体是一部电视剧。' })
            : Response.json({ query: { search: [{ title: '三体' }, { title: '三体 (电视剧)' }] } });
    }
    throw new Error(`Unexpected runtime-test upstream: ${url.hostname}${url.pathname}`);
}

// The shared Durable Object class on native SQLite storage. The probe moves
// its isolate's clock to each scheduled alarm and runs it at once.
const storageProbe = { type: 'ESModule', path: join(workerDirectory, 'runtime-storage-probe.js'), contents: `
import { WpzyCacheSession } from './wpzy-cache.js';
const realNow = Date.now.bind(Date);
let offset = 0;
Date.now = () => realNow() + offset;
export class RuntimeStorageProbe extends WpzyCacheSession {
    async fetch(request) {
        const url = new URL(request.url);
        if (url.hostname !== 'probe.internal') return super.fetch(request);
        if (url.pathname === '/alarm') {
            const at = await this.state.storage.getAlarm();
            if (at === null) return new Response('no alarm', { status: 409 });
            if (!url.searchParams.has('early')) offset += Math.max(0, at - Date.now());
            await this.alarm();
        }
        const tables = this.state.storage.sql.exec("SELECT name FROM sqlite_master WHERE type = 'table'").toArray()
            .map(row => row.name).filter(name => !name.startsWith('_cf_')).sort();
        return Response.json({ tables, alarm: await this.state.storage.getAlarm(), now: Date.now() });
    }
}
export default { fetch: () => new Response(null, { status: 404 }) };
` };

async function checkNativeStorageCleanup() {
    const probeRuntime = new Miniflare(convertV4MiniflareOptions({
        modules: [storageProbe, ...modules], modulesRoot: root,
        compatibilityDate: productionConfig.compatibilityDate, compatibilityFlags: productionConfig.compatibilityFlags,
        durableObjects: { PROBE: { className: 'RuntimeStorageProbe', useSQLite: true } }
    }));
    try {
        const namespace = await probeRuntime.getDurableObjectNamespace('PROBE');
        const object = name => {
            const stub = namespace.get(namespace.idFromName(name));
            const call = async (url, method = 'GET', body) => {
                const response = await stub.fetch(url, { method, body: body === undefined ? undefined : JSON.stringify(body) });
                assert.ok(response.ok, `${method} ${url}: ${response.status}`);
                return response.status === 204 ? null : response.json();
            };
            return {
                call,
                state: () => call('https://probe.internal/'),
                // Runs alarms until the object's storage is gone.
                async drain() {
                    for (let round = 0; round < 5 && (await this.state()).tables.length; round += 1) await call('https://probe.internal/alarm');
                    const { tables, alarm } = await this.state();
                    return { tables, alarm };
                }
            };
        };
        const snapshotUrl = 'https://aggregate-snapshot.internal/snapshot';

        const readOnly = object('aggregate:runtime-read-only');
        await readOnly.call(snapshotUrl);
        const touched = await readOnly.state();
        assert.deepEqual(touched.tables, ['aggregate_snapshot']);
        assert.ok(touched.alarm > touched.now, 'a read alone arms the cleanup');
        assert.deepEqual(await readOnly.drain(), { tables: [], alarm: null });

        const published = object('aggregate:runtime-published');
        const { revision } = await published.call(snapshotUrl);
        const ticket = await published.call('https://aggregate-snapshot.internal/begin', 'POST');
        assert.equal(await published.call(snapshotUrl, 'PUT', { generation: ticket, expectedRevision: revision, expiresAt: (await published.state()).now + 60_000, snapshot: { unchecked: 0 } }), true);
        const stale = await published.call('https://aggregate-snapshot.internal/begin', 'POST');
        assert.deepEqual((await published.call('https://probe.internal/alarm?early')).tables, ['aggregate_snapshot'], 'a live snapshot is kept');
        assert.deepEqual(await published.drain(), { tables: [], alarm: null });
        assert.ok((await published.call(snapshotUrl)).revision > stale, 'a recreated object starts above every earlier ticket');
        assert.equal(await published.call(snapshotUrl, 'PUT', { generation: stale, expectedRevision: null, expiresAt: (await published.state()).now + 600_000, snapshot: {} }), false);

        const share = object('quark-share:runtime-cleanup');
        const { reservation } = await share.call('https://quark-attempts.internal/reserve', 'POST', { code: 'a1b2c3d4e5f6', listed: true });
        await share.call('https://quark-attempts.internal/settle', 'POST', { reservation, code: 'a1b2c3d4e5f6', listed: true, outcome: 'refused' });
        assert.deepEqual((await share.call('https://probe.internal/alarm?early')).tables, ['attempts', 'listed_attempts', 'outcomes'], 'live attempts are kept');
        assert.deepEqual(await share.drain(), { tables: [], alarm: null });
    } finally {
        await probeRuntime.dispose();
    }
}

const options = {
    modules, modulesRoot: root, bindings, ratelimits, outboundService: upstream,
    durableObjects: productionConfig.durableObjects,
    compatibilityDate: productionConfig.compatibilityDate,
    compatibilityFlags: productionConfig.compatibilityFlags
};
const runtime = new Miniflare(convertV4MiniflareOptions(options));
const request = (path, ip = 'runtime-core') => runtime.dispatchFetch(`https://worker.test${path}`, {
    headers: { Origin: 'https://iplay.hackx64.eu.org', 'cf-connecting-ip': ip }
});

try {
    const detail = await request('/api/tmdb/detail?id=603&type=movie');
    assert.equal(detail.status, 200);
    assert.equal(detail.headers.get('x-iplay-version'), RELEASE_VERSION);
    assert.equal(detail.headers.get('access-control-allow-origin'), 'https://iplay.hackx64.eu.org');
    assert.equal((await detail.json()).id, 603);
    checks.push('production-bindings-and-release');

    const attempts = await runtime.getDurableObjectNamespace('QUARK_PASSCODE_ATTEMPTS');
    const share = attempts.get(attempts.idFromName('quark-share:runtime-share'));
    const reserve = async () => (await (await share.fetch('https://quark-attempts.internal/', { method: 'POST' })).json()).reservation;
    const reservations = await Promise.all([reserve(), reserve(), reserve()]);
    assert.equal(reservations.filter(Boolean).length, 2);
    await share.fetch('https://quark-attempts.internal/settle', { method: 'POST', body: JSON.stringify({ reservation: reservations.find(Boolean), outcome: 'release' }) });
    assert.equal(typeof await reserve(), 'string');
    checks.push('native-quark-attempt-coordination');


    const aggregate = await request('/api/resource/aggregate?q=Runtime%20Index%20Movie&type=movie&year=2023&id=603', 'runtime-aggregate-index');
    assert.equal(aggregate.status, 200);
    const indexed = await aggregate.json();
    assert.deepEqual(indexed.meta.providers, { pansou: { status: 'failed', found: 0 }, pansousuo: { status: 'ok', found: 1 } });
    assert.deepEqual(indexed.meta.hidden, { missing: 1 });
    assert.deepEqual(indexed.results, []);
    checks.push('native-pansousuo-fallback-and-quark-verification');

    const { createHash } = await import('node:crypto');
    const telegramSecret = createHash('sha256').update(`iplay-telegram-webhook:${telegramToken}`).digest('hex');
    const webhook = (secret, update) => runtime.dispatchFetch('https://worker.test/telegram/webhook', {
        method: 'POST',
        headers: { 'content-type': 'application/json', 'X-Telegram-Bot-Api-Secret-Token': secret, 'cf-connecting-ip': '149.154.167.1' },
        body: JSON.stringify(update)
    });
    assert.equal((await webhook('wrong-secret', {})).status, 401);
    const helpUpdate = { update_id: 1, message: { message_id: 1, text: '/help', chat: { id: 42, type: 'private' }, from: { id: 42 } } };
    assert.equal((await webhook(telegramSecret, helpUpdate)).status, 200);
    for (let waited = 0; !telegramCalls.some(call => call.method === 'sendMessage') && waited < 5000; waited += 50) {
        await new Promise(resolve => setTimeout(resolve, 50));
    }
    assert.equal((await (await webhook(telegramSecret, helpUpdate)).json()).duplicate, true);
    const help = telegramCalls.find(call => call.method === 'sendMessage');
    assert.ok(help, 'the durable alarm sends the accepted update');
    assert.match(help.body.text, /iPlay 追剧助手/);
    assert.equal(help.body.chat_id, 42);
    assert.equal(telegramCalls.filter(call => call.method === 'sendMessage').length, 1, 'persisted update ID is deduplicated');
    const snapshots = await runtime.getDurableObjectNamespace('AGGREGATE_SNAPSHOT');
    const snap = snapshots.get(snapshots.idFromName('runtime-snapshot-cas'));
    const snapshotUrl = 'https://aggregate-snapshot.internal/snapshot';
    const issue = async () => (await snap.fetch('https://aggregate-snapshot.internal/begin', { method: 'POST' })).json();
    const [earlier, later] = [await issue(), await issue()];
    const publish = (generation, unchecked, expectedRevision = null) => snap.fetch(snapshotUrl, { method: 'PUT',
        body: JSON.stringify({ generation, expectedRevision, expiresAt: Date.now() + 60_000, snapshot: { unchecked } }) });
    assert.equal(await (await publish(later, 0)).json(), true);
    assert.equal(await (await publish(earlier, 4)).json(), false);
    assert.equal(await (await publish(await issue(), 3, earlier)).json(), false, 'a later worker may not use a stale base');
    assert.deepEqual(await (await snap.fetch(snapshotUrl)).json(), { revision: later, snapshot: { unchecked: 0 } });
    checks.push('native-aggregate-generation-fences-stale-writes');
    checks.push('telegram-webhook-secret-and-reply');

    const redirect = await request('/api/tmdb/detail?id=606&type=movie', 'runtime-tmdb-redirect');
    assert.equal(redirect.status, 502);
    assert.deepEqual(await redirect.json(), { error: 'TMDB unavailable' });
    assert.equal(redirectedRequests, 0, 'native fetch must not send bearer credentials to a redirected host');
    checks.push('tmdb-redirect-credential-isolation');

    const quarkStatus = await request('/api/resource/quark-status?id=missing&id=redirect', 'runtime-quark-status');
    assert.equal(quarkStatus.status, 200);
    assert.deepEqual(await quarkStatus.json(), {
        unavailable: { missing: 'missing' }, unknown: ['redirect'], available: [], passcodeRequired: []
    });
    assert.equal(redirectedRequests, 0, 'Quark redirects must not reach other hosts');
    checks.push('native-quark-status-and-redirect-handling');

    const gateway = await request('/api/tmdb/search?q=Runtime%20Gateway', 'runtime-tmdb-gateway');
    // TMDB throttling the Worker reaches the visitor as an outage, not as their own limit.
    assert.equal(gateway.status, 503);
    assert.equal(gateway.headers.get('retry-after'), '60');
    assert.equal(gateway.headers.get('cache-control'), 'no-store');
    await gateway.json();
    assert.equal(gatewayRequests, 3, 'a rate limit is asked again twice, then stops the native fallback chain');
    checks.push('tmdb-non-json-status-and-fallback-policy');

    const incompleteMedia = await request('/api/tmdb/detail?id=605&type=movie');
    assert.equal(incompleteMedia.status, 502);
    assert.equal(incompleteMedia.headers.get('cache-control'), 'no-store');
    await incompleteMedia.json();
    mediaFieldsAvailable = true;
    const recoveredMedia = await request('/api/tmdb/detail?id=605&type=movie');
    assert.equal(recoveredMedia.status, 200, 'incomplete appended media fields must not poison native caches');
    const recoveredMediaData = await recoveredMedia.json();
    assert.deepEqual(recoveredMediaData.cast, ['Runtime Actor']);
    assert.equal(recoveredMediaData.imdbId, 'tt1234567');
    checks.push('appended-media-fields-validation-and-recovery');

    const malformedPerson = await request('/api/tmdb/person?id=31&q=Runtime%20Actor');
    assert.equal(malformedPerson.status, 502);
    assert.equal(malformedPerson.headers.get('cache-control'), 'no-store');
    await malformedPerson.json();
    personCreditsAvailable = true;
    const recoveredPerson = await request('/api/tmdb/person?id=31&q=Runtime%20Actor');
    assert.equal(recoveredPerson.status, 200, 'incomplete appended data must not poison native actor caches');
    assert.deepEqual((await recoveredPerson.json()).credits, []);
    checks.push('appended-actor-credits-validation-and-recovery');

    const literalTitle = await request('/api/tmdb/search?q=The%20Truman%20Show');
    const literalTitleData = await literalTitle.json();
    assert.equal(literalTitle.status, 200);
    assert.equal(literalTitleData.results[0]?.id, 41);
    assert.equal(literalTitleData.searchMeta.mediaType, null);
    checks.push('literal-title-over-inferred-type');

    for (const query of ['The Truman Show 1998', 'The Truman Show 1998 movie']) {
        const response = await request(`/api/tmdb/search?q=${encodeURIComponent(query)}`, 'runtime-year-qualified-title');
        assert.equal(response.status, 200);
        const data = await response.json();
        assert.equal(data.results[0]?.id, 41);
        assert.equal(data.results[0]?.mediaType, 'movie');
        assert.equal(data.searchMeta.year, '1998');
    }
    checks.push('year-qualified-literal-title-and-type-hints');

    searchScoringMode = true;
    try {
        const response = await request(`/api/tmdb/search?q=${encodeURIComponent(PERFORMANCE_SEARCH_QUERY)}`, 'runtime-search-scoring');
        assert.equal(response.status, 200);
        const data = await response.json();
        assert.equal(data.searchMeta.attempts, 6);
        assert.equal(scoringAttempts, 6);
        assert.equal(data.results.length, 20);
        assert.ok(data.results.every(item => item.matchScore < 0.72));
        assert.equal(data.searchMeta.year, '2023');
    } finally { searchScoringMode = false; }
    checks.push('bounded-request-local-search-scoring');

    for (const path of ['/api/tmdb/detail?id=101&type=', '/api/tmdb/person?id=&q=Runtime%20Actor']) {
        const response = await request(path, 'runtime-explicit-empty-identity');
        assert.equal(response.status, 400, path);
        assert.equal(response.headers.get('cache-control'), 'no-store');
        await response.json();
    }
    checks.push('explicit-empty-identity-rejected-without-fallback');

    for (const mediaType of ['tv', 'movie', 'tv']) {
        const poster = await request(`/api/poster?title=Shared%20Title&id=101&type=${mediaType}`);
        const posterData = await poster.json();
        assert.equal(poster.status, 200);
        assert.equal(posterData.tmdbId, 101);
        assert.equal(posterData.mediaType, mediaType);
        assert.ok(posterData.poster.endsWith(mediaType === 'tv' ? '/series.jpg' : '/movie.jpg'));
    }
    checks.push('selected-poster-and-native-cache-identity-isolation');

    for (const phase of ['cold', 'cached']) {
        const responses = await Promise.all(Array.from({ length: 5 }, (_, i) => request('/api/resource?q=Runtime%20Movie', `runtime-${phase}-${i}`)));
        for (const response of responses) {
            assert.equal(response.status, 200);
            const data = await response.json();
            assert.equal(data.partial, false);
            assert.equal(data.resourceMeta.providers.quarkChannel, 'ok');
            assert.equal(data.quarkUrls[0]?.password, 'abcd');
            assert.equal(data.quarkUrls[0]?.url, 'https://pan.quark.cn/s/runtime42');
            assert.equal(data.quarkUrls.find(item => item.url === 'https://pan.quark.cn/s/runtime-formatted')?.password, 'e5F6');
            const publicShare = data.quarkUrls.find(item => item.url === 'https://pan.quark.cn/s/runtime-public');
            assert.ok(publicShare);
            assert.equal(publicShare.password, undefined, 'Baidu password must not leak into a Quark share');
            assert.ok(data.quarkUrls.every(item => Object.keys(item).every(key => !key.startsWith('_'))));
            assert.equal(data.resourceMeta.pages.length, 2);
            assert.ok(data.resourceMeta.pages.every(page => page.status === 'ok' && Array.isArray(page.quarkUrls)));
            assert.equal(data.resourceMeta.pages.find(page => page.source === 'by669')?.quarkUrls[0]?.passwordRank, 1);
            assert.equal(data.wpzysResources[0]?.url, 'https://wpzy.org/thread-100.htm');
            assert.ok(data.quarkUrls.some(item => item.url === 'https://pan.quark.cn/s/runtime-wpzy'));
            assert.ok(!JSON.stringify(data).includes('runtime-wpzy-secret'));
        }
        checks.push(`${phase}-concurrent-resource-streams`);
        checks.push(`${phase}-quark-password-pairing-and-foreign-provider-isolation`);
    }

    wpzyMode = 'restricted';
    const restricted = await request('/api/resource?q=Runtime%20Movie&refresh=1', 'runtime-wpzy-restricted');
    const restrictedData = await restricted.json();
    assert.equal(restricted.status, 200);
    assert.equal(restrictedData.partial, true);
    assert.equal(restrictedData.resourceMeta.restrictedPages, 1);
    assert.equal(restrictedData.wpzysResources.length, 1);
    assert.equal(restrictedData.quarkUrls.length, 3);
    assert.ok(restrictedData.quarkUrls.every(item => item.sourceUrl.startsWith('https://by669.org/')));
    const restrictedPage = restrictedData.resourceMeta.pages.find(page => page.source === 'wpzys');
    assert.equal(restrictedPage.status, 'restricted');
    assert.equal(restrictedPage.quarkUrls, undefined);
    checks.push('authenticated-wpzy-and-restricted-posts');

    wpzyMode = 'pairing';
    const wpzyPairing = await request('/api/resource?q=Runtime%20Movie&refresh=1', 'runtime-wpzy-pairing');
    const wpzyPairingData = await wpzyPairing.json();
    assert.equal(wpzyPairing.status, 200);
    assert.equal(wpzyPairingData.partial, false);
    const wpzyPrivate = wpzyPairingData.quarkUrls.find(item => item.url === 'https://pan.quark.cn/s/wpzy-private');
    assert.equal(wpzyPrivate?.password, 'w7P8');
    assert.equal(wpzyPrivate?.sourceUrl, 'https://wpzy.org/thread-100.htm');
    const wpzyPublic = wpzyPairingData.quarkUrls.find(item => item.url === 'https://pan.quark.cn/s/wpzy-public');
    assert.ok(wpzyPublic);
    assert.equal(wpzyPublic.password, undefined);
    checks.push('authenticated-wpzy-quark-password-pairing');

    wpzyMode = 'conflict';
    for (const refresh of ['&refresh=1', '']) {
        const conflict = await request(`/api/resource?q=Runtime%20Movie${refresh}`, `runtime-conflict-${refresh ? 'cold' : 'cached'}`);
        assert.equal(conflict.status, 200);
        const data = await conflict.json();
        const shared = data.quarkUrls.find(item => item.url === 'https://pan.quark.cn/s/runtime-shared');
        assert.equal(shared?.passwordConflict, true);
        assert.equal(shared?.password, undefined);
        const by669Evidence = data.resourceMeta.pages.find(page => page.source === 'by669').quarkUrls[0];
        const wpzyEvidence = data.resourceMeta.pages.find(page => page.source === 'wpzys').quarkUrls[0];
        assert.equal(by669Evidence.password, 'AAAA', 'global conflict reconciliation must not mutate page evidence');
        assert.equal(wpzyEvidence.password, 'BBBB');
        assert.equal(by669Evidence.passwordRank, 2);
        assert.equal(wpzyEvidence.passwordRank, 2);
        assert.ok(data.resourceMeta.pages.every(page => page.quarkUrls.every(item => Object.keys(item).every(key => !key.startsWith('_')))));
    }
    checks.push('resource-page-password-evidence-and-cache-serialization');

    const otherWork = '/api/resource?q=Runtime%20Movie&year=2019';
    assert.equal((await request(otherWork, 'runtime-wpzy-other')).status, 200);
    assert.equal((await request(otherWork.replace('/api/resource?', '/api/resource/cache?'), 'runtime-wpzy-other')).status, 200);
    wpzyMode = 'delayed-detail';
    const detailEntered = new Promise(resolve => { wpzyDetailEntered = resolve; });
    const delayedScan = request(otherWork + '&refresh=1', 'runtime-wpzy-other');
    await Promise.race([detailEntered, delayedScan.then(() => {
        throw new Error('The delayed WPZY detail request did not start');
    })]);
    wpzyMode = 'login';
    const expired = await request('/api/resource?q=Runtime%20Movie&refresh=1', 'runtime-wpzy-expired');
    const expiredData = await expired.json();
    releaseWpzyDetail();
    assert.equal(expired.status, 200, JSON.stringify(expiredData));
    assert.equal(expiredData.partial, true);
    assert.equal(expiredData.resourceMeta.providerIssues.wpzys, 'login_required');
    assert.equal(expired.headers.get('cache-control'), 'no-store');
    assert.equal((await request(otherWork.replace('/api/resource?', '/api/resource/cache?'), 'runtime-wpzy-other')).status, 410);
    const delayedData = await (await delayedScan).json();
    assert.equal(delayedData.resourceMeta.providerIssues.wpzys, 'login_required');
    assert.ok(!delayedData.quarkUrls.some(share => share.url.includes('old-wpzy')));
    assert.equal((await request(otherWork.replace('/api/resource?', '/api/resource/cache?'), 'runtime-wpzy-other')).status, 410);
    checks.push('wpzy-login-expiry-fails-closed-across-works-and-in-flight-scans');

    wpzyMode = 'maintenance';
    const maintenance = await request('/api/resource?q=Runtime%20Movie&refresh=1', 'runtime-wpzy-maintenance');
    const maintenanceData = await maintenance.json();
    assert.equal(maintenance.status, 200);
    assert.equal(maintenanceData.partial, true);
    assert.equal(maintenanceData.resourceMeta.providers.wpzys, 'failed');
    assert.equal(maintenanceData.resourceMeta.providerIssues.wpzys, 'upstream_unavailable');
    assert.equal(maintenance.headers.get('cache-control'), 'no-store');
    checks.push('wpzy-maintenance-fails-closed');

    wpzyMode = 'detail-maintenance';
    const detailMaintenance = await request('/api/resource?q=Runtime%20Movie&refresh=1', 'runtime-wpzy-detail-maintenance');
    const detailMaintenanceData = await detailMaintenance.json();
    assert.equal(detailMaintenance.status, 200);
    assert.equal(detailMaintenanceData.partial, true);
    assert.equal(detailMaintenanceData.resourceMeta.failedPages, 1);
    assert.equal(detailMaintenanceData.wpzysResources.length, 1);
    assert.equal(detailMaintenance.headers.get('cache-control'), 'no-store');
    checks.push('detail-maintenance-keeps-source-and-short-cache');

    wpzyMode = 'empty';
    const empty = await request('/api/resource?q=Runtime%20Movie&refresh=1', 'runtime-wpzy-empty');
    const emptyData = await empty.json();
    assert.equal(emptyData.partial, false);
    assert.equal(emptyData.resourceMeta.providers.wpzys, 'ok');
    assert.deepEqual(emptyData.wpzysResources, []);
    assert.equal(empty.headers.get('cache-control'), 'no-store');
    checks.push('wpzy-recognized-empty-search');

    wpzyMode = 'oversized';
    const boundedResource = await request('/api/resource?q=Runtime%20Movie&refresh=1', 'runtime-bounded-response');
    assert.equal(boundedResource.status, 200);
    assert.equal(boundedResource.headers.get('cache-control'), 'no-store');
    const boundedText = await boundedResource.text();
    assert.ok(new globalThis.TextEncoder().encode(boundedText).byteLength < 10000, 'oversized upstream URLs must not amplify the aggregate response');
    const boundedData = JSON.parse(boundedText);
    assert.deepEqual(boundedData.quarkUrls, []);
    assert.equal(boundedData.resources.length, 1);
    assert.equal(boundedData.wpzysResources.length, 1);
    assert.ok(boundedData.resourceMeta.pages.every(page => page.quarkUrls.length === 0));
    checks.push('bounded-resource-response-and-preserved-sources');
    wpzyMode = 'public';

    wpzyMode = 'foreign-links';
    try {
        const response = await request('/api/resource?q=Runtime%20Movie&refresh=1', 'runtime-resource-foreign-links');
        assert.equal(response.status, 200);
        const data = await response.json();
        const late = data.quarkUrls.find(item => item.url.endsWith('/runtime-late'));
        assert.equal(late?.password, 'a1B2');
        const publicShare = data.quarkUrls.find(item => item.url.endsWith('/runtime-public'));
        assert.ok(publicShare);
        assert.equal(publicShare.password, undefined, 'foreign password must not cross URL boundaries on a large page');
    } finally { wpzyMode = 'public'; }
    checks.push('streaming-resource-url-boundaries-on-near-limit-body');

    let releasePoolFirst;
    poolFirst = new Promise(resolve => { releasePoolFirst = resolve; });
    const seventhStarted = new Promise(resolve => { poolSeventhStarted = resolve; });
    wpzyMode = 'scheduling';
    const poolRequest = request('/api/resource?q=Runtime%20Movie&refresh=1', 'runtime-resource-pool');
    let poolData;
    let poolTimer;
    try {
        const refilled = await Promise.race([seventhStarted, new Promise(resolve => {
            poolTimer = setTimeout(() => resolve(false), 3000);
        })]);
        assert.equal(refilled, true, 'native fetches must refill a free slot before the slow first page finishes');
    } finally {
        globalThis.clearTimeout(poolTimer);
        releasePoolFirst();
        const response = await poolRequest;
        assert.equal(response.status, 200);
        poolData = await response.json();
        wpzyMode = 'public';
    }
    assert.ok(poolPeak <= 6);
    assert.equal(poolData.resourceMeta.attemptedPages, 12);
    assert.deepEqual(poolData.quarkUrls.map(item => item.url), Array.from({ length: 12 }, (_, i) => `https://pan.quark.cn/s/runtime-pool-${i + 1}`));
    checks.push('refilling-resource-pool-and-deterministic-order');

    const indexResponse = await request('/api/resource?q=Runtime%20Index&id=42&type=tv&year=2006', 'runtime-public-index');
    assert.equal(indexResponse.status, 200);
    const indexData = await indexResponse.json();
    assert.equal(indexData.resourceMeta.providers.zuidouyin, 'ok');
    assert.equal(indexData.quarkUrls[0]?.sourceUrl, 'https://zuidouyin.com/?p=42');
    assert.equal(indexData.quarkUrls[0]?.password, 'A1b2');
    checks.push('public-index-resource-and-release-year');

    const failedDetail = await request('/api/tmdb/detail?id=604&type=movie', 'runtime-safe-errors');
    assert.equal(failedDetail.status, 503);
    assert.equal(failedDetail.headers.get('cache-control'), 'no-store');
    assert.deepEqual(await failedDetail.json(), { error: 'TMDB unavailable' });
    checks.push('safe-public-error-boundary');

    const douban = await request('/api/douban/detail?id=42');
    assert.equal(douban.status, 200);
    const doubanData = await douban.json();
    assert.equal(doubanData.rating, 8.5);
    assert.equal(doubanData.votes, 12345);
    assert.deepEqual(doubanData.genres, ['喜剧']);
    assert.equal(doubanData.summary, 'A complete runtime synopsis.');
    checks.push('native-html-rewriter');

    const wiki = await request('/api/wiki/zh?q=三体&type=tv&year=2023');
    assert.equal(wiki.status, 200);
    assert.equal((await wiki.json()).title, '三体 (电视剧)');
    checks.push('typed-wiki-summary');

    const wrongRemake = await request('/api/wiki/zh?q=Runtime%20Remake&type=movie&year=2024');
    assert.equal(wrongRemake.status, 404);
    assert.equal(wrongRemake.headers.get('cache-control'), 'no-store');
    await wrongRemake.json();
    wikiRemakeYear = '2024';
    const matchingRemake = await request('/api/wiki/zh?q=Runtime%20Remake&type=movie&year=2024');
    assert.equal(matchingRemake.status, 200, 'a wrong-year summary must not poison the native cache');
    assert.ok((await matchingRemake.json()).extract.includes('2024'));
    checks.push('wiki-introduction-year-validation-and-recovery');

    for (const [title, year] of [['小说家的电影', '2024'], ['2001太空漫游', '1968'], ['Runtime Adaptation', '2005']]) {
        const response = await request(`/api/wiki/zh?q=${encodeURIComponent(title)}&type=movie&year=${year}`, `runtime-wiki-identity-${year}`);
        assert.equal(response.status, 200, title);
        assert.equal((await response.json()).title, title);
    }
    const wrongAdaptation = await request('/api/wiki/zh?q=Runtime%20Adaptation&type=movie&year=2024', 'runtime-wiki-adaptation-wrong-year');
    assert.equal(wrongAdaptation.status, 404);
    assert.equal(wrongAdaptation.headers.get('cache-control'), 'no-store');
    await wrongAdaptation.json();
    checks.push('wiki-title-words-and-adapted-source-year-isolation');

    for (const title of ['Runtime Restoration', 'Runtime Award']) {
        for (const [year, expectedStatus] of [['1984', 200], ['2021', 404]]) {
            const response = await request(`/api/wiki/zh?q=${encodeURIComponent(title)}&type=movie&year=${year}`, 'runtime-wiki-incidental-years');
            assert.equal(response.status, expectedStatus, `${title}: ${year}`);
            await response.json();
        }
    }
    checks.push('wiki-restoration-and-award-year-isolation');

    const limited = await probeNativeRateLimit(ip => request('/not-found', ip), {
        limit: ratelimits.API_RATE_LIMITER.simple.limit,
        periodSeconds: ratelimits.API_RATE_LIMITER.simple.period
    });
    assert.equal(limited.headers.get('retry-after'), '60');
    checks.push('native-rate-limiter');

    await runtime.setOptions(convertV4MiniflareOptions({ ...options, ratelimits: {} }));
    const unavailable = await request('/api/tmdb/detail?id=603&type=movie');
    assert.equal(unavailable.status, 503);
    assert.equal(unavailable.headers.get('cache-control'), 'no-store');
    checks.push('production-fails-closed-without-bindings');

    await checkNativeStorageCleanup();
    checks.push('native-durable-storage-cleanup');

    console.log(JSON.stringify({ workerRuntime: 'passed', release: RELEASE_VERSION, checks }));
} finally {
    await runtime.dispose();
}
