import test from 'node:test';
import assert from 'node:assert/strict';
import { handleResourceSearch } from '../worker/resources.js';
import { WPZY_EMPTY_SEARCH_HTML } from './fixtures/wpzy-search.js';

const tick = () => new Promise(resolve => globalThis.setImmediate(resolve));
const sleep = ms => new Promise(resolve => globalThis.setTimeout(resolve, ms));

// Real time, not Date.now: a test may freeze or advance the mocked clock.
async function until(condition, message) {
    const start = globalThis.performance.now();
    while (!condition() && globalThis.performance.now() - start < 2000) await tick();
    assert.ok(condition(), typeof message === 'function' ? message() : message);
}

// Counts every upstream request, searches included, from start to response.
function mockUpstreams(t, handler) {
    const previous = { fetch: globalThis.fetch, caches: globalThis.caches };
    const requests = [];
    let active = 0;
    let peak = 0;
    globalThis.caches = { default: { match: async () => null, put: async () => {}, delete: async () => true } };
    globalThis.fetch = async input => {
        const url = new URL(input);
        requests.push(url);
        peak = Math.max(peak, ++active);
        try {
            return await handler(url);
        } finally {
            active -= 1;
        }
    };
    t.after(() => Object.assign(globalThis, previous));
    return { requests, peak: () => peak };
}

async function search(query, env = {}) {
    const response = await handleResourceSearch(query, env, { waitUntil() {} }, { refresh: true });
    assert.equal(response.status, 200);
    return response.json();
}

const by669Threads = (count, title) => ({
    data: Array.from({ length: count }, (_, index) => ({ id: String(index + 1), attributes: { title } }))
});

const wpzyThreads = (ids, title) => ids
    .map(id => `<li data-href="thread-${id}.htm"><a href="thread-${id}.htm">${title}</a></li>`).join('');

const pageId = url => url.pathname.match(/^\/(?:d\/|thread-)(\d+)/)?.[1];

test('By669 threads without replies use the first post from the search response', async t => {
    const thread = (id, title, commentCount, postId) => ({
        id, attributes: { title, commentCount }, relationships: { firstPost: { data: { type: 'posts', id: postId } } }
    });
    const { requests } = mockUpstreams(t, async url => {
        if (url.hostname === 'zuidouyin.com') return Response.json([]);
        if (url.hostname === 'wpzy.org') return new Response(WPZY_EMPTY_SEARCH_HTML);
        if (url.pathname === '/api/discussions') return Response.json({
            data: [
                thread('107768', 'Included Movie 夸克', 1, '901'),
                thread('57936', 'Included Movie 合集 夸克', 2, '902'),
                thread('300', 'Included Movie 4K 夸克', 1, '903')
            ],
            included: [
                { type: 'posts', id: '901', attributes: {
                    contentHtml: '<p>链接：<a href="https://pan.quark.cn/s/included901">https://pan.quark.cn/s/included901</a> <br>\n提取码：DtEN</p>'
                } },
                { type: 'posts', id: '902', attributes: { contentHtml: '<p>https://pan.quark.cn/s/firstonly902</p>' } },
                // Only posts carry a thread's content.
                { type: 'users', id: '903', attributes: { contentHtml: '<p>https://pan.quark.cn/s/notapost</p>' } }
            ]
        });
        if (url.pathname === '/d/57936') {
            return new Response('<p>https://pan.quark.cn/s/firstonly902</p><p>https://pan.quark.cn/s/reply57936 提取码：rp12</p>');
        }
        if (url.pathname === '/d/300') return new Response('<p>https://pan.quark.cn/s/fetched300</p>');
        throw new Error(`Unexpected fetch: ${url.href}`);
    });

    const data = await search('Included Movie');
    assert.deepEqual(requests.filter(url => url.pathname.startsWith('/d/')).map(url => url.pathname).sort(), ['/d/300', '/d/57936'],
        'a thread with replies, or without its post in the response, still loads its page');
    assert.deepEqual(data.quarkUrls.map(({ url, password, sourceUrl }) => ({ url, ...(password ? { password } : {}), sourceUrl })), [
        { url: 'https://pan.quark.cn/s/included901', password: 'DtEN', sourceUrl: 'https://by669.org/d/107768' },
        { url: 'https://pan.quark.cn/s/firstonly902', sourceUrl: 'https://by669.org/d/57936' },
        { url: 'https://pan.quark.cn/s/reply57936', password: 'rp12', sourceUrl: 'https://by669.org/d/57936' },
        { url: 'https://pan.quark.cn/s/fetched300', sourceUrl: 'https://by669.org/d/300' }
    ]);
    assert.equal(data.partial, false);
    assert.equal(data.resourceMeta.attemptedPages, 3);
    assert.deepEqual(data.resourceMeta.pages.map(page => [page.url, page.status]), [
        ['https://by669.org/d/107768', 'ok'], ['https://by669.org/d/57936', 'ok'], ['https://by669.org/d/300', 'ok']
    ]);
    assert.equal(data.resources.length, 3);
    assert.ok(data.resources.every(resource => !('text' in resource)), 'post bodies stay out of the response and cache');
});

test('By669 threads with included posts still count toward the detail-page budget', async t => {
    const { requests } = mockUpstreams(t, async url => {
        if (url.hostname === 'zuidouyin.com') return Response.json([]);
        if (url.hostname === 'wpzy.org') return new Response(WPZY_EMPTY_SEARCH_HTML);
        if (url.pathname === '/api/discussions') return Response.json({
            data: Array.from({ length: 30 }, (_, index) => ({
                id: String(index + 1),
                attributes: { title: 'Budget Movie 夸克', commentCount: 1 },
                relationships: { firstPost: { data: { type: 'posts', id: `p${index + 1}` } } }
            })),
            included: Array.from({ length: 30 }, (_, index) => ({
                type: 'posts', id: `p${index + 1}`, attributes: { contentHtml: `<p>https://pan.quark.cn/s/budget-${index + 1}</p>` }
            }))
        });
        throw new Error(`Unexpected fetch: ${url.href}`);
    });

    const data = await search('Budget Movie');
    assert.equal(requests.filter(url => url.pathname.startsWith('/d/')).length, 0);
    assert.equal(data.resourceMeta.selectedPages, 12);
    assert.equal(data.resourceMeta.attemptedPages, 12);
    assert.equal(data.partial, false, 'the selection stays within the pages a scan can read');
    assert.deepEqual(data.quarkUrls.map(item => item.url), Array.from({ length: 12 }, (_, index) => `https://pan.quark.cn/s/budget-${index + 1}`));
    assert.equal(data.resourceMeta.pages.filter(page => page.status === 'unattempted').length, 18);
});

test('a short status page padded with markup and entities is still a failure page, a long post is not', async t => {
    mockUpstreams(t, async url => {
        if (url.hostname === 'zuidouyin.com') return Response.json([]);
        if (url.hostname === 'wpzy.org') return new Response(WPZY_EMPTY_SEARCH_HTML);
        if (url.pathname === '/api/discussions') return Response.json({ data: [
            { id: '1', attributes: { title: 'Status Movie 夸克' } },
            { id: '2', attributes: { title: 'Status Movie 4K 夸克' } }
        ] });
        // Raw length is far beyond 500 characters, the visible text is not.
        if (url.pathname === '/d/1') {
            return new Response(`<div class="status">${'&nbsp;'.repeat(200)}</div><p>维护中</p>${'&#0000000065;'.repeat(60)}`);
        }
        return new Response(`<p>维护中的老剧也能看 ${'资源说明'.repeat(130)}</p><p>https://pan.quark.cn/s/longpage123</p>`);
    });

    const data = await search('Status Movie');
    assert.deepEqual(data.resourceMeta.pages.map(page => page.status), ['failed', 'ok']);
    assert.equal(data.partial, true);
    assert.deepEqual(data.quarkUrls.map(item => item.url), ['https://pan.quark.cn/s/longpage123']);
});

test('By669 detail pages start before a slow WPZY search resolves', async t => {
    let releaseWpzy;
    const wpzyBody = new Promise(resolve => { releaseWpzy = resolve; });
    let wpzyPending = true;
    const detailsBeforeWpzy = [];
    const { peak } = mockUpstreams(t, async url => {
        if (url.hostname === 'zuidouyin.com') return Response.json([]);
        if (url.pathname === '/search.htm') {
            const body = await wpzyBody;
            wpzyPending = false;
            return new Response(body);
        }
        if (url.pathname === '/api/discussions') return Response.json(by669Threads(8, 'Early Movie 夸克'));
        if (url.pathname.startsWith('/d/') && wpzyPending) detailsBeforeWpzy.push(Number(pageId(url)));
        return new Response(`https://pan.quark.cn/s/early-${pageId(url)}`);
    });

    const pending = search('Early Movie');
    await until(() => detailsBeforeWpzy.length === 6, `By669 pages must not wait for WPZY; started ${detailsBeforeWpzy}`);
    for (let index = 0; index < 20; index += 1) await tick();
    assert.deepEqual(detailsBeforeWpzy, [1, 2, 3, 4, 5, 6], 'only the threads the selection always keeps start early');
    releaseWpzy(wpzyThreads([101, 102], 'Early Movie 夸克'));

    const data = await pending;
    assert.equal(data.partial, false);
    assert.equal(data.resourceMeta.attemptedPages, 10);
    assert.deepEqual(data.quarkUrls.map(item => item.url.split('/').at(-1)), [
        'early-1', 'early-101', 'early-2', 'early-102', 'early-3', 'early-4', 'early-5', 'early-6', 'early-7', 'early-8'
    ], 'early completion does not change the selection order');
    assert.ok(peak() <= 6);
});

test('early detail pages keep every upstream request within six connections and start before the channel searches end', async t => {
    let releaseWpzy;
    const wpzyBody = new Promise(resolve => { releaseWpzy = resolve; });
    let wpzyPending = true;
    let detailsActive = 0;
    let detailsPeakWhileWpzyPending = 0;
    let detailsDone = 0;
    const order = [];
    const { peak } = mockUpstreams(t, async url => {
        if (url.hostname === 't.me') {
            order.push('channel');
            await sleep(20);
            return new Response('<section class="tgme_channel_history js-message_history"></section>');
        }
        if (url.hostname === 'zuidouyin.com') return Response.json([]);
        if (url.pathname === '/search.htm') {
            const body = await wpzyBody;
            wpzyPending = false;
            return new Response(body);
        }
        if (url.pathname === '/api/discussions') return Response.json(by669Threads(12, 'Limit Movie 夸克'));
        order.push('detail');
        detailsActive += 1;
        if (wpzyPending) detailsPeakWhileWpzyPending = Math.max(detailsPeakWhileWpzyPending, detailsActive);
        try {
            await sleep(10);
            return new Response(`https://pan.quark.cn/s/limit-${pageId(url)}`);
        } finally {
            detailsActive -= 1;
            detailsDone += 1;
        }
    });

    const pending = search('Limit Movie', {
        QUARK_CHANNEL_SEARCH: '1', QUARK_CHANNELS: 'chanAlpha,chanBravo,chanCharlie,chanDelta,chanEcho'
    });
    await until(() => detailsDone === 6, 'early By669 pages complete while WPZY is still searching');
    releaseWpzy(wpzyThreads([101, 102, 103, 104, 105, 106], 'Limit Movie 夸克'));

    const data = await pending;
    assert.ok(peak() <= 6, `peak upstream connections ${peak()}`);
    assert.ok(detailsPeakWhileWpzyPending >= 1 && detailsPeakWhileWpzyPending <= 5, 'the pending WPZY search keeps one of the six connections');
    assert.equal(order.filter(kind => kind === 'channel').length, 5);
    assert.ok(order.indexOf('detail') < order.lastIndexOf('channel'), 'By669 pages do not wait for the slowest channel');
    assert.equal(data.resourceMeta.selectedPages, 12);
    assert.equal(data.resourceMeta.attemptedPages, 12);
    assert.equal(data.partial, false);
});

test('a deadline that expires during early detail pages leaves queued pages unattempted', async t => {
    let now = 1700000000000;
    t.mock.method(Date, 'now', () => now);
    let releaseWpzy;
    const wpzyBody = new Promise(resolve => { releaseWpzy = resolve; });
    const detailRequests = [];
    const { requests } = mockUpstreams(t, async url => {
        if (url.hostname === 'zuidouyin.com') return Response.json([]);
        if (url.pathname === '/search.htm') return new Response(await wpzyBody);
        if (url.pathname === '/api/discussions') return Response.json(by669Threads(12, 'Deadline Movie 夸克'));
        detailRequests.push(Number(pageId(url)));
        await Promise.resolve();
        now += 16000;
        return new Response(`https://pan.quark.cn/s/deadline-${pageId(url)}`);
    });

    const pending = search('Deadline Movie');
    await until(() => detailRequests.length === 5,
        () => `five early pages start while WPZY holds one connection; requested ${requests.map(url => url.href)}`);
    for (let index = 0; index < 20; index += 1) await tick();
    assert.deepEqual(detailRequests, [1, 2, 3, 4, 5], 'the sixth early page was still queued when the deadline expired');
    releaseWpzy(wpzyThreads([101, 102], 'Deadline Movie 夸克'));

    const data = await pending;
    assert.deepEqual(detailRequests, [1, 2, 3, 4, 5]);
    assert.ok(!requests.some(url => url.pathname.startsWith('/thread-')), 'expired WPZY pages are never requested');
    assert.equal(data.resourceMeta.selectedPages, 12);
    assert.equal(data.resourceMeta.attemptedPages, 5, 'pages started before the deadline count as attempted');
    assert.equal(data.partial, true);
    const selected = data.resourceMeta.pages.slice(0, 12);
    assert.equal(selected.filter(page => page.status === 'ok').length, 5);
    assert.equal(selected.filter(page => page.status === 'unattempted').length, 7);
});
