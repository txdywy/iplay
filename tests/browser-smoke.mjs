import assert from 'node:assert/strict';
import { Buffer } from 'node:buffer';

const browserWs = process.env.BROWSER_WS;
const baseUrl = process.env.BASE_URL || 'http://127.0.0.1:4173/';
const canonicalPoster = 'data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7';
const fallbackPoster = 'data:image/gif;base64,R0lGODlhAQABAIAAAP8AAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7';
const heroPoster = 'https://image.tmdb.org/t/p/w500/audit-actor-hero-poster.jpg';
const brokenHeroStill = 'https://image.tmdb.org/t/p/w780/audit-actor-broken-still.jpg';
const heroStill = 'https://image.tmdb.org/t/p/w780/audit-actor-hero-still.jpg';


if (!browserWs) {
    throw new Error('BROWSER_WS is required; connect this script to an isolated Chrome page.');
}

const socket = new globalThis.WebSocket(browserWs);
let nextCommandId = 1;
const pendingCommands = new Map();
const browserExceptions = [];
const actorPosterRequests = [];
let holdHeroArtwork = null;

socket.addEventListener('message', event => {
    const message = JSON.parse(event.data);
    if (message.method === 'Fetch.requestPaused') {
        const { requestId, request } = message.params;
        actorPosterRequests.push(request.url);
        const width = Number(new URL(request.url).pathname.match(/\/w(\d+)\//)?.[1]) || 500;
        const posterBody = `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${width * 1.5}"><rect width="100%" height="100%" fill="#145adc"/></svg>`;
        const respond = () => command('Fetch.fulfillRequest', {
            requestId,
            responseCode: request.url.includes('audit-actor-broken') ? 404 : 200,
            responseHeaders: [
                { name: 'Content-Type', value: 'image/svg+xml' },
                { name: 'Access-Control-Allow-Origin', value: '*' }
            ],
            body: request.url.includes('audit-actor-broken') ? '' : Buffer.from(posterBody).toString('base64')
        }).catch(error => browserExceptions.push(error.message));
        if (holdHeroArtwork && request.url.endsWith('/audit-actor-hero-poster.jpg')
            && request.url.includes('/w92/') === holdHeroArtwork.thumbnail) {
            holdHeroArtwork.request.resolve(respond);
            holdHeroArtwork = null;
        } else {
            void respond();
        }
        return;
    }
    if (message.method === 'Runtime.exceptionThrown') {
        const detail = message.params.exceptionDetails;
        browserExceptions.push(detail.exception?.description || detail.text);
    }
    const pending = pendingCommands.get(message.id);
    if (!pending) return;
    pendingCommands.delete(message.id);
    if (message.error) pending.reject(new Error(message.error.message));
    else pending.resolve(message.result);
});

await new Promise((resolve, reject) => {
    socket.addEventListener('open', resolve, { once: true });
    socket.addEventListener('error', reject, { once: true });
});

function command(method, params = {}) {
    return new Promise((resolve, reject) => {
        const id = nextCommandId++;
        pendingCommands.set(id, { resolve, reject });
        socket.send(JSON.stringify({ id, method, params }));
    });
}

async function evaluate(expression, { awaitPromise = false } = {}) {
    const result = await command('Runtime.evaluate', {
        expression,
        awaitPromise,
        returnByValue: true
    });
    if (result.exceptionDetails) {
        throw new Error(result.exceptionDetails.exception?.description || result.exceptionDetails.text);
    }
    return result.result?.value;
}

async function waitFor(expression, timeoutMs = 5000) {
    const startedAt = Date.now();
    while (Date.now() - startedAt < timeoutMs) {
        if (await evaluate(expression)) return;
        await new Promise(resolve => setTimeout(resolve, 25));
    }
    throw new Error(`Timed out waiting for: ${expression}; browser exceptions: ${JSON.stringify(browserExceptions)}`);
}

// Scroll-driven animations (the section reveal uses animation-timeline:
// view()) refresh only on a rendering update. After a scroll, wait two frames
// before measuring positions so geometry is not read against a stale reveal
// transform from before the scroll.
function nextFrames() {
    return evaluate('new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)))', { awaitPromise: true });
}

await command('Page.enable');
await command('Runtime.enable');
await command('Network.enable');
await command('Fetch.enable', { patterns: [{ urlPattern: 'https://image.tmdb.org/t/p/*/audit-actor-*', resourceType: 'Image' }] });
// Font availability is external to these mocked UI regressions. Blocking it
// keeps cold-browser readiness deterministic when Google's font CDN stalls.
await command('Network.setBlockedURLs', { urls: ['https://fonts.googleapis.com/*', 'https://fonts.gstatic.com/*'] });
await command('Emulation.setDeviceMetricsOverride', {
    width: 390,
    height: 844,
    deviceScaleFactor: 1,
    mobile: true
});
await command('Page.addScriptToEvaluateOnNewDocument', {
    source: `(() => {
        const json = (payload, status = 200) => new Response(JSON.stringify(payload), {
            status,
            headers: { 'Content-Type': 'application/json' }
        });
        const poster = 'data:image/gif;base64,R0lGODlhAQABAAD/ACwAAAAAAQABAAACADs=';
        const canonicalPoster = ${JSON.stringify(canonicalPoster)};
        const fallbackPoster = ${JSON.stringify(fallbackPoster)};
        const heroPoster = ${JSON.stringify(heroPoster)};
        const brokenHeroStill = ${JSON.stringify(brokenHeroStill)};
        const heroStill = ${JSON.stringify(heroStill)};
        const candidate = (title, id) => ({
            id,
            mediaType: 'movie',
            title,
            originalTitle: title,
            year: '2024',
            poster,
            summary: 'A browser smoke test synopsis.',
            tmdbRating: 8.2,
            tmdbVotes: 1200,
            popularity: 20,
            matchScore: 1,
            matchConfidence: 'high'
        });
        const cachedResources = {
            resources: [{ title: 'Previously found source', url: 'https://by669.org/d/previous' }],
            wpzysResources: [{ title: 'Previously found forum post', url: 'https://wpzy.org/thread-700.htm' }],
            quarkUrls: [
                { title: 'Existing share', url: 'https://pan.quark.cn/s/still-present', password: 'keep' },
                { title: 'Deleted share', url: 'https://pan.quark.cn/s/prior-gone' },
                { title: 'Protected share', url: 'https://pan.quark.cn/s/protected', sourceUrl: 'https://t.me/s/Quark_Movies/1234' }
            ]
        };
        window.__smoke = { calls: [], requestOptions: [], resourceCalls: 0, posterCalls: 0, detailCalls: 0, detailResolved: 0, detailAttempts: {}, actorFilterFailures: 0 };
        Object.defineProperty(navigator, 'clipboard', { configurable: true, value: {
            writeText: async text => { window.__smoke.copied = text; }
        } });
        // Read test modes at load: the page may rewrite its address (?q=) later.
        window.__smoke.actorRetry = new URL(location.href).searchParams.has('actor-retry');
        // The page repeats a failed TMDB lookup once by itself. That repeat is
        // part of the same attempt: it gets the same answer and is not counted.
        const failedLookups = new Map();
        window.fetch = async (rawUrl, options = {}) => {
            const url = String(rawUrl);
            const failed = failedLookups.get(url);
            failedLookups.delete(url);
            if (failed && Date.now() - failed.at < 3000) return failed.response;
            const response = await respond(rawUrl, options);
            if (url.includes('/api/tmdb/') && [502, 503].includes(response.status)) {
                failedLookups.set(url, { at: Date.now(), response: response.clone() });
            }
            return response;
        };
        const respond = async (rawUrl, options = {}) => {
            const url = new URL(rawUrl, location.href);
            window.__smoke.calls.push(url.pathname + url.search);
            window.__smoke.requestOptions.push({ path: url.pathname, refresh: url.searchParams.get('refresh'), cache: options.cache });
            if (options.signal?.aborted) throw new DOMException('Aborted', 'AbortError');
            if (url.pathname === '/api/tmdb/search') {
                const query = url.searchParams.get('q') || '';
                window.__smoke.identityMode = query === 'Identity Movie';
                if (query === 'Slow Movie') {
                    await new Promise((resolve, reject) => {
                        const timer = setTimeout(resolve, 250);
                        options.signal?.addEventListener('abort', () => {
                            clearTimeout(timer);
                            reject(new DOMException('Aborted', 'AbortError'));
                        }, { once: true });
                    });
                }
                const ids = {
                    'Friends s99': 118,
                    'Test Movie': 100,
                    'Slow Movie': 101,
                    'Fresh Movie': 102,
                    'No IMDb Movie': 104,
                    'Broken Poster Movie': 105,
                    'Progressive Movie': 106,
                    'Retry Detail Movie': 107,
                    'Unsafe Poster Movie': 108,
                    'Identity Movie': 110,
                    'Changing Metadata Movie': 111,
                    'Updated Poster Movie': 112,
                    'Slow Broken Poster Movie': 113,
                    'Retry Canonical Movie': 114,
                    'Fast Broken Poster Movie': 115,
                    'Retained Enrichment Movie': 116,
                    'No Poster Movie': 117,
                };
                window.__smoke.posterlessMode = ['No Poster Movie'].includes(query) ? query : '';
                if (query === '信号2' || query === 'The Second Signal') {
                    const direct = query === '信号2';
                    return json({
                        results: [
                            { ...candidate('信号', 64840), mediaType: 'tv', year: '2016', season: 2, seasonYear: '2026' },
                            ...(direct ? [] : [{ ...candidate('The Second Signal', 752422), year: '2020' }])
                        ],
                        searchMeta: { matchScore: 1, matchedBy: 'season-alias-exact', season: direct ? 2 : null }
                    });
                }
                if (query === '多季剧集') {
                    return json({ results: [{ ...candidate(query, 64841), mediaType: 'tv', year: '2016' }], searchMeta: { matchScore: 1, matchedBy: 'title-exact' } });
                }
                if (query === 'Friends s99') {
                    return json({
                        results: [{ ...candidate('Friends', 118), mediaType: 'tv' }],
                        searchMeta: { matchScore: 1, matchedBy: 'title-exact', season: 99, mediaType: 'tv' }
                    });
                }
                if (query === 'Overlapping Actor') {
                    // A documentary containing the name clears the title threshold.
                    return json({
                        results: [{ ...candidate('Overlapping Actor Documentary', 330), matchScore: 0.864 }],
                        searchMeta: { matchScore: 0.864, matchedBy: 'title-contains', exactPerson: { id: 930, name: query } }
                    });
                }
                if (query === 'Prefetched Movie') {
                    // The Worker embeds the detail the page opens next.
                    return json({
                        results: [candidate(query, 340)],
                        searchMeta: { matchScore: 1, matchedBy: 'title-exact' },
                        prefetched: { detail: { id: 340, type: 'movie', data: {
                            ...candidate('Prefetched Canonical Movie', 340), genres: ['Drama'], runtime: 118, cast: ['Smoke Actor'],
                            castDetails: [], director: ['Smoke Director'], writer: [], imdbId: 'tt1234567', summary: 'An embedded detail.'
                        } } }
                    });
                }
                if (query === 'Prefetched Actor') {
                    return json({
                        results: [],
                        searchMeta: { matchScore: 0, exactPerson: { id: 940, name: query } },
                        prefetched: { person: { query, data: {
                            person: { id: 940, name: query, matchScore: 1, profile: poster },
                            credits: [candidate('Prefetched Actor Film', 341)],
                            totalResults: 1, offset: 0, limit: 36, hasMore: false, counts: { tv: 0, movie: 1 }
                        } } }
                    });
                }
                if (query === 'Exact Title Actor') {
                    return json({
                        results: [{ ...candidate(query, 331) }],
                        searchMeta: { matchScore: 1, matchedBy: 'title-exact', exactPerson: { id: 931, name: query } }
                    });
                }
                if (['Smoke Actor', 'Clickable Actor', 'Paged Actor', 'Ambiguous Actor', 'Racing Actor', 'Slow Actor', 'Empty Actor', 'Medium Actor', 'Filter Race Actor', 'Responsive Actor', 'No Reliable Match'].includes(query)) {
                    return json({ results: [], searchMeta: { matchScore: 0 } });
                }
                const candidatePoster = query === 'Unsafe Poster Movie'
                        ? 'javascript:alert(1)'
                        : query === 'Slow Broken Poster Movie' ? 'https://image.tmdb.org/t/p/w500/audit-actor-broken.jpg'
                        : query === 'Test Movie' && window.__smoke.heroArtwork ? heroPoster
                        : window.__smoke.posterlessMode || (query === 'Retained Enrichment Movie' && window.__smoke.retentionPosterMode) ? null : poster;
                return json({ results: [{ ...candidate(query, ids[query] || 104), poster: candidatePoster }], searchMeta: { matchScore: 1 } });
            }
            if (url.pathname === '/api/tmdb/trending') return json({ results: ['Weekly One', 'Weekly Two', 'Weekly Three', 'Weekly Low'].map((title, index) => ({
                id: index === 2 ? 100 : 9101 + index, mediaType: 'movie', title, originalTitle: title, year: '2025', poster, summary: 'S'.repeat(120), genres: ['剧情'],
                originalLanguage: 'zh', tmdbRating: index === 3 ? 2 : 7 + index, tmdbVotes: 5000
            })) });
            if (url.pathname === '/api/tmdb/person') {
                const query = url.searchParams.get('q') || '';
                const selectedId = url.searchParams.get('id');
                if (query === 'Responsive Actor') return json({
                    person: { id: 920, name: query, matchScore: 1, profile: poster },
                    credits: [
                        { ...candidate('Responsive Poster Film', 320), poster: ' https://image.tmdb.org/t/p/w500/audit-actor-poster.jpg ' },
                        candidate('External Poster Film', 321),
                        { ...candidate('Broken Poster Film', 322), poster: 'https://image.tmdb.org/t/p/w500/audit-actor-broken.jpg' },
                        { ...candidate('Comma Poster Film', 323), poster: 'https://image.tmdb.org/t/p/w500/audit-actor-comma.jpg,https://unexpected.invalid/tracker' }
                    ],
                    totalResults: 4, offset: 0, limit: 36, hasMore: false, counts: { tv: 0, movie: 4 }
                });
                if (query === 'Overlapping Actor') return json({
                    person: { id: 930, name: query, matchScore: 1, profile: poster },
                    credits: [{ ...candidate('Overlapping Actor Film', 332), mediaType: 'movie' }],
                    totalResults: 1, offset: 0, limit: 36, hasMore: false, counts: { tv: 0, movie: 1 }
                });
                if (query === 'Medium Actor') return json({
                    person: { id: 915, name: 'Medium Actor Match', matchScore: selectedId ? 1 : 0.78, profile: poster },
                    credits: [{ ...candidate('Medium Actor Film', 315), mediaType: 'movie' }],
                    totalResults: 1, offset: 0, limit: 36, hasMore: false, counts: { tv: 0, movie: 1 }
                });
                if (query === 'Filter Race Actor') {
                    const mediaType = url.searchParams.get('mediaType');
                    if (mediaType) await new Promise(resolve => setTimeout(resolve, mediaType === 'tv' ? 300 : 600));
                    return json({
                        person: { id: 916, name: query, matchScore: 1, profile: poster },
                        credits: [{ ...candidate(mediaType === 'tv' ? 'Stale Series' : 'Current Film', mediaType === 'tv' ? 316 : 317), mediaType: mediaType || 'movie' }],
                        totalResults: 1, offset: 0, limit: 36, hasMore: false, counts: { tv: 1, movie: 1 }
                    });
                }
                if (query === 'Slow Actor') {
                    // Deliberately ignore cancellation to verify the UI rejects late responses.
                    await new Promise(resolve => setTimeout(resolve, 250));
                    return json({
                        person: { id: 913, name: 'Slow Actor', matchScore: 1, profile: poster },
                        credits: [{ ...candidate('Stale Film', 313), mediaType: 'movie' }],
                        totalResults: 1,
                        offset: 0,
                        limit: 36,
                        hasMore: false,
                        counts: { tv: 0, movie: 1 }
                    });
                }
                if (query === 'Empty Actor') {
                    return json({
                        person: { id: 914, name: 'Empty Actor', matchScore: 1, profile: poster },
                        credits: [],
                        totalResults: 0,
                        offset: 0,
                        limit: 36,
                        hasMore: false,
                        counts: { tv: 0, movie: 0 }
                    });
                }
                if (selectedId === '911') {
                    await new Promise((resolve, reject) => {
                        const timer = setTimeout(resolve, 250);
                        options.signal?.addEventListener('abort', () => {
                            clearTimeout(timer);
                            reject(new DOMException('Aborted', 'AbortError'));
                        }, { once: true });
                    });
                    return json({
                        person: { id: 911, name: 'Slow Choice', originalName: 'Slow Choice', profile: poster },
                        credits: [{ ...candidate('Slow Film', 311), mediaType: 'movie' }],
                        totalResults: 1,
                        offset: 0,
                        limit: 36,
                        hasMore: false,
                        counts: { tv: 0, movie: 1 }
                    });
                }
                if (selectedId === '912') {
                    return json({
                        person: { id: 912, name: 'Fast Choice', originalName: 'Fast Choice', profile: poster },
                        credits: [{ ...candidate('Fast Film', 312), mediaType: 'movie' }],
                        totalResults: 1,
                        offset: 0,
                        limit: 36,
                        hasMore: false,
                        counts: { tv: 0, movie: 1 }
                    });
                }
                if (url.searchParams.get('id') === '901') {
                    if (window.__smoke.actorRetry) {
                        window.__smoke.actorSelectionAttempts = (window.__smoke.actorSelectionAttempts || 0) + 1;
                        if (window.__smoke.actorSelectionAttempts === 1) return json({ error: 'temporary selected actor outage' }, 503);
                    }
                    return json({
                        person: { id: 901, name: 'Ambiguous Actor', originalName: 'Ambiguous Actor', profile: poster, matchScore: 1, matchConfidence: 'high' },
                        credits: [{ ...candidate('Selected Film', 304), mediaType: 'movie', title: 'Selected Film', originalTitle: 'Selected Film' }],
                        totalResults: 1,
                        offset: 0,
                        limit: 36,
                        hasMore: false,
                        counts: { tv: 0, movie: 1 }
                    });
                }
                if (query === 'Ambiguous Actor') {
                    if (window.__smoke.holdActorCandidates) {
                        await new Promise(resolve => { window.__smoke.finishActorCandidates = resolve; });
                    }
                    return json({
                        person: null,
                        credits: [],
                        personCandidates: [
                            { id: 901, name: 'Ambiguous Actor', originalName: 'Ambiguous Actor', matchScore: 1, profile: poster },
                            { id: 902, name: 'Ambiguous Actor', originalName: 'Ambiguous Actor', matchScore: 1, profile: poster }
                        ],
                        searchMeta: { ambiguous: true, matchScore: 1 }
                    });
                }
                if (query === 'Racing Actor') {
                    return json({
                        person: null,
                        credits: [],
                        personCandidates: [
                            { id: 911, name: 'Slow Choice', originalName: 'Slow Choice', matchScore: 1, profile: poster },
                            { id: 912, name: 'Fast Choice', originalName: 'Fast Choice', matchScore: 1, profile: poster }
                        ],
                        searchMeta: { ambiguous: true, matchScore: 1 }
                    });
                }
                if (query === 'Paged Actor') {
                    const pagedCredits = [
                        { ...candidate('Paged Film 1', 301), mediaType: 'movie', title: 'Paged Film 1', originalTitle: 'Paged Film 1' },
                        { ...candidate('Paged Film 2', 302), mediaType: 'movie', title: 'Paged Film 2', originalTitle: 'Paged Film 2' },
                        { ...candidate('Paged Series', 303), mediaType: 'tv', title: 'Paged Series', originalTitle: 'Paged Series' }
                    ];
                    const offset = Number(url.searchParams.get('offset') || 0);
                    const requestedType = url.searchParams.get('mediaType');
                    if (requestedType === 'movie' && window.__smoke.actorFilterFailures++ === 0) {
                        return json({ error: 'temporary actor filter outage' }, 503);
                    }
                    const filteredCredits = requestedType
                        ? pagedCredits.filter(credit => credit.mediaType === requestedType)
                        : pagedCredits;
                    const limit = 2;
                    const page = filteredCredits.slice(offset, offset + limit);
                    return json({
                        person: { id: 903, name: query, originalName: query, profile: poster, matchScore: 1, matchConfidence: 'high' },
                        credits: page,
                        totalResults: filteredCredits.length,
                        offset,
                        limit,
                        hasMore: offset + page.length < filteredCredits.length,
                        counts: { tv: 1, movie: 2 }
                    });
                }
                if (query !== 'Smoke Actor' && query !== 'Clickable Actor') return json({});
                const allCredits = [
                    { ...candidate('Smoke Series', 201), mediaType: 'tv', title: 'Smoke Series', originalTitle: 'Smoke Series', character: 'Lead' },
                    { ...candidate('Actor Movie', 200), mediaType: 'movie', title: 'Actor Movie', originalTitle: 'Actor Movie', character: 'Guest' }
                ];
                const requestedType = url.searchParams.get('mediaType');
                const filteredCredits = requestedType ? allCredits.filter(credit => credit.mediaType === requestedType) : allCredits;
                const offset = Number(url.searchParams.get('offset') || 0);
                const page = filteredCredits.slice(offset, offset + 36);
                return json({
                    person: {
                        id: 900,
                        name: query,
                        originalName: query,
                        profile: poster,
                        matchScore: 1,
                        matchConfidence: 'high'
                    },
                    credits: page,
                    totalResults: filteredCredits.length,
                    offset,
                    limit: 36,
                    hasMore: offset + page.length < filteredCredits.length,
                    counts: { tv: 1, movie: 1 }
                });
            }
            if (url.pathname === '/api/tmdb/detail') {
                window.__smoke.detailCalls += 1;
                const id = Number(url.searchParams.get('id'));
                if (id === 64840 || id === 752422) {
                    window.__smoke.detailResolved += 1;
                    return json(id === 64840
                        ? { ...candidate('信号', id), mediaType: 'tv', year: '2016',
                            seasons: [{ seasonNumber: 2, name: '信号２', episodeCount: 8 }] }
                        : { ...candidate('The Second Signal', id), year: '2020' });
                }
                if (id === 64841) return json({
                    ...candidate('多季剧集', id), mediaType: 'tv', year: '2016', genres: ['剧情'], totalSeasons: 3, totalEpisodes: 24,
                    seasons: [1, 2, 3].map(number => ({ seasonNumber: number, name: '第 ' + number + ' 季', episodeCount: number === 3 ? 0 : 8 })),
                    recommendations: [['推荐甲', 9.1, '喜剧'], ['推荐乙', 6.1, '恐怖'], ['片名比较长的推荐作品丙', 8.4, '剧情'], ['推荐丁', 7.9, '爱情'],
                        ['推荐戊', 7.5, '科幻'], ['推荐己', 7.2, '悬疑'], ['推荐庚', 5.1, '恐怖']]
                        .map(([title, rating, genre], index) => ({ ...candidate(title, 700 + index), tmdbRating: rating, genres: [genre] }))
                });
                if (id === 990099) return json({ error: 'TMDB entry missing' }, 404);
                if (url.searchParams.get('season') === '99') {
                    return json({ error: '未找到第 99 季，该剧目前有 10 季。', code: 'season_not_found' }, 404);
                }
                const titles = {
                    100: 'Test Movie',
                    101: 'Slow Movie',
                    102: 'Fresh Movie',
                    104: 'No IMDb Movie',
                    105: 'Broken Poster Movie',
                    106: 'Progressive Movie',
                    107: 'Retry Detail Movie',
                    108: 'Unsafe Poster Movie',
                    109: 'Canonical Movie',
                    110: 'Identity Movie',
                    111: 'Canonical Renamed Movie',
                    112: 'Updated Poster Movie',
                    113: 'Slow Broken Poster Movie',
                    114: 'Recovered Canonical Movie',
                    115: 'Fast Broken Poster Movie',
                    116: 'Retained Enrichment Movie',
                    117: 'No Poster Movie',
                    200: 'Actor Movie',
                    331: 'Exact Title Actor',
                    201: 'Smoke Series'
                };
                let title = titles[id] || 'Smoke Movie';
                if (id === 116) {
                    window.__smoke.detailAttempts[id] = (window.__smoke.detailAttempts[id] || 0) + 1;
                    if (window.__smoke.detailAttempts[id] > 1) await new Promise(resolve => setTimeout(resolve, 350));
                    if (window.__smoke.detailAttempts[id] === 1 || !window.__smoke.retentionRecovery) return json({ error: 'continuing detail outage' }, 503);
                    if (window.__smoke.retentionRecovery === 'canonical') title = 'Recovered Retained Movie';
                }
                if (id === 106 || id === 109 || id === 111 || id === 112 || id === 113 || id === 115) {
                    await new Promise(resolve => setTimeout(resolve, 450));
                }
                if (id === 107 || id === 114) {
                    window.__smoke.detailAttempts[id] = (window.__smoke.detailAttempts[id] || 0) + 1;
                    if (window.__smoke.detailAttempts[id] === 1) return json({ error: 'temporary detail outage' }, 503);
                }
                if (id === 108) await new Promise(resolve => setTimeout(resolve, 200));
                const artwork = id === 100 && window.__smoke.heroArtwork;
                const response = json({
                    ...candidate(title, id),
                    year: id === 111 || (id === 116 && window.__smoke.retentionRecovery === 'canonical') ? '2025' : '2024',
                    poster: (id >= 117 && id <= 119) || (id === 116 && window.__smoke.retentionPosterMode) ? null : id === 113 ? 'https://image.tmdb.org/t/p/w500/audit-actor-broken.jpg' : id === 112 ? canonicalPoster : artwork ? heroPoster : poster,
                    backdrop: artwork === 'broken' ? brokenHeroStill : artwork === 'still' ? heroStill : null,
                    genres: ['Drama'],
                    runtime: 120,
                    status: 'Released',
                    originalLanguage: 'en',
                    productionCompanies: ['Smoke Studio'],
                    productionCountries: ['United States'],
                    cast: ['Smoke Actor'],
                    castDetails: [id === 100 && window.__smoke.profileEnrichment
                        ? { id: 900, name: 'Christopher Eccleston', character: 'The Ninth Doctor' }
                        : { id: 900, name: 'Clickable Actor', character: 'Lead' }],
                    director: ['Smoke Director'],
                    writer: ['Smoke Writer'],
                    imdbId: id === 104 || id === 111 ? '' : id === 116 && window.__smoke.retentionRecovery === 'imdb-conflict'
                        ? 'tt7654321' : title === 'Recovered Retained Movie' ? 'tt7654321' : 'tt1234567',
                    summary: id === 106 ? '详情已到达。' : 'A browser smoke test detail.'
                });
                window.__smoke.detailResolved += 1;
                return response;
            }
            if (url.pathname === '/api/douban/search') {
                if (window.__smoke.profileEnrichment && url.searchParams.get('q') === 'Test Movie') {
                    return json([{ id: '414', title: 'Test Movie', year: '2024' }]);
                }
                if (url.searchParams.get('q') === 'Retained Enrichment Movie') return window.__smoke.detailAttempts[116] > 1
                    ? json({ error: 'supplement outage' }, 503)
                    : json([{ id: '413', title: 'Retained Enrichment Movie', year: '2024' }]);
                if (url.searchParams.get('q') === 'Canonical Renamed Movie') return json([
                    { id: '411', title: 'Canonical Renamed Movie', year: '2024' },
                    { id: '410', title: 'Canonical Renamed Movie Returns', year: '2025' },
                    { id: '412', title: 'Canonical Renamed Movie', year: '2025' }
                ]);
                return json([]);
            }
            if (url.pathname === '/api/douban/detail') {
                const id = url.searchParams.get('id');
                if (id === '414') {
                    await new Promise(resolve => { window.__smoke.finishProfileEnrichment = resolve; });
                    return json({ rating: 9.1, imdbId: 'tt1234567', genres: ['战争'] });
                }
                return id === '413' ? json({ rating: 9.1, imdbId: 'tt1234567' }) : json({ rating: 9.1 });
            }
            if (url.pathname === '/api/wiki/zh' && ['Retained Enrichment Movie', 'Recovered Retained Movie'].includes(url.searchParams.get('q')) && window.__smoke.detailAttempts[116] > 1) return json({ error: 'supplement outage' }, 503);
            if (url.pathname === '/api/wiki/zh') return json({ extract: url.searchParams.get('q') === 'Changing Metadata Movie'
                ? '旧片同名作品简介。'
                : url.searchParams.get('q') === 'Canonical Renamed Movie' ? '详情确认后的新版作品简介。' : '中文烟测简介。' });
            if (url.pathname === '/api/resource/cache') {
                if (['cached-refresh', 'cached-detail-retry'].includes(window.__smoke.resourceMode)) {
                    return json(window.__smoke.cachedResources || cachedResources);
                }
                return json({ error: 'cache miss' }, 410);
            }
            if (url.pathname === '/api/resource/aggregate') {
                const aggregateCalls = window.__smoke.aggregateCalls = window.__smoke.aggregateCalls || [];
                aggregateCalls.push(url.search);
                const mode = window.__smoke.aggregateMode;
                if (!mode) return json({ enabled: false, results: [], meta: {} });
                if (mode === 'held') await new Promise(resolve => { window.__smoke.releaseAggregate = resolve; });
                if ((mode === 'error-then-ok' && aggregateCalls.length === 1)
                    || (mode === 'stale-error' && aggregateCalls.length === 3)) return json({ error: 'Aggregate search unavailable' }, 502);
                if (mode === 'pending') return json({ enabled: true, results: [], meta: { found: 8, matched: 3, unchecked: 3 } });
                if (mode === 'thin') return json({ enabled: true, results: [], meta: { provider: 'pansou', found: 1, matched: 0, verified: 0, unknown: 0, unchecked: 0, hidden: {}, hiddenCount: 0 } });
                if (mode === 'verified-duplicate') return json({
                    enabled: true,
                    results: [{ title: 'Agg Verified Duplicate', url: 'https://pan.quark.cn/s/large-3', status: 'available', password: 'new1', passcodeVerified: true }],
                    meta: { found: 5, matched: 1, verified: 1 }
                });
                if (mode === 'duplicates') return json({
                    enabled: true,
                    results: [{ title: 'Agg Duplicate', url: 'https://pan.quark.cn/s/large-3', status: 'available' }],
                    meta: { provider: 'pansou', found: 30, matched: 1, verified: 1, unknown: 0, unchecked: 0, hidden: {}, hiddenCount: 0 }
                });
                return json({
                    enabled: true,
                    results: [
                        { title: 'Agg Post Title', url: 'https://pan.quark.cn/s/agg-one', shareTitle: 'Agg Verified Folder', status: 'available', contentMatch: true,
                            entries: [{ name: 'Agg Verified Folder', dir: true }], totalItems: 3, source: 'tg:chan', datetime: '2025-06-01T00:00:00.000Z' },
                        { title: 'Agg Locked', url: 'https://pan.quark.cn/s/agg-two', password: 'Qx9z', status: 'available', passcodeVerified: true, source: 'index:pansousuo' },
                        { title: 'Agg Needs Code', url: 'https://pan.quark.cn/s/agg-three', status: 'passcode_required' },
                        { title: 'Agg Duplicate', url: 'https://pan.quark.cn/s/large-3', status: 'available' }
                    ],
                    meta: {
                        provider: 'pansou', found: 40, matched: 9, verified: 4, unknown: 0,
                        ...(mode === 'failed-source' ? { providers: {
                            pansou: { status: 'ok' }, pansousuo: { status: aggregateCalls.length === 1 ? 'failed' : 'ok' }
                        } } : {}),
                        unchecked: ['unchecked', 'stale-error'].includes(mode) && aggregateCalls.length <= 2 ? 5 : 0,
                        hidden: { invalid: 3, cancelled: 1, restricted: 1 }, hiddenCount: 5
                    }
                });
            }
            if (url.pathname === '/api/resource/quark-status') {
                const posted = options.method === 'POST' ? JSON.parse(options.body) : null;
                const ids = posted?.ids || url.searchParams.getAll('id');
                const passcodes = posted?.passcodes || [];
                if (window.__smoke.resourceMode === 'sources') {
                    (window.__smoke.quarkStatusCalls ||= []).push({ search: url.search, passcodes, method: options.method || 'GET',
                        content: posted?.content ?? url.searchParams.get('content') === '1' });
                    const content = { forum1: { items: 2, names: ['Forum folder', 'readme.txt'] }, zdy1: { items: 1, names: ['ZDY folder'] }, tg1: { items: 3, names: ['TG folder'] }, tgempty: { items: 0, names: [] } };
                    return json({
                        unavailable: {}, unknown: [], available: ids, passcodeRequired: [],
                        passcodeVerified: passcodes.map(entry => entry.split(':')[0]).filter(id => ids.includes(id)),
                        passcodeMismatch: [],
                        content: Object.fromEntries(ids.filter(id => content[id]).map(id => [id, content[id]]))
                    });
                }
                if (window.__smoke.resourceMode !== 'cached-refresh') return json({
                    unavailable: {}, unknown: [], available: ids, passcodeRequired: []
                });
                const firstProbe = !window.__smoke.releaseQuarkChecks;
                if (firstProbe) {
                    await new Promise(resolve => { window.__smoke.releaseQuarkChecks = resolve; });
                }
                const reasons = { 'prior-gone': 'deleted', 'new-cancelled': 'cancelled' };
                if (!firstProbe) reasons['still-present'] = 'expired';
                (window.__smoke.quarkCheckedIds ||= []).push(...ids);
                const protectedVerified = passcodes.includes('protected:fresh1');
                return json({
                    unavailable: Object.fromEntries(ids.filter(id => reasons[id]).map(id => [id, reasons[id]])),
                    unknown: firstProbe && ids.includes('still-present') ? ['still-present'] : [],
                    available: protectedVerified ? ['protected'] : [],
                    passcodeVerified: protectedVerified ? ['protected'] : [],
                    passcodeRequired: protectedVerified ? [] : ids.filter(id => id === 'protected')
                });
            }
            if (url.pathname === '/api/resource') {
                window.__smoke.resourceCalls += 1;
                if (window.__smoke.resourceMode === 'cached-refresh') {
                    if (window.__smoke.resourceCalls === 1) {
                        await new Promise(resolve => { window.__smoke.releaseResourceRefresh = resolve; });
                        window.__smoke.cachedResources = {
                            resources: [...cachedResources.resources, { title: 'A new source', url: 'https://zuidouyin.com/?p=42' }],
                            wpzysResources: [...cachedResources.wpzysResources, { title: 'A new forum post', url: 'https://wpzy.org/thread-701.htm' }],
                            quarkUrls: [...cachedResources.quarkUrls.map(item => item.url.endsWith('/protected') ? { ...item, password: 'fresh1' } : item), { title: 'A new share', url: 'https://pan.quark.cn/s/new-cancelled' }]
                        };
                    }
                    if (window.__smoke.resourceCalls === 2) {
                        return json({ ...cachedResources, quarkUrls: [], resourceMeta: { stale: true } });
                    }
                    if (window.__smoke.resourceCalls === 3) return json({ ...window.__smoke.cachedResources, partial: true });
                    if (window.__smoke.resourceCalls === 4) return json({ ...window.__smoke.cachedResources, quarkUrls: [] });
                    return json(window.__smoke.cachedResources);
                }
                if (window.__smoke.resourceMode === 'cached-detail-retry') {
                    if (window.__smoke.resourceCalls === 1) {
                        await new Promise((resolve, reject) => options.signal.addEventListener('abort', () => {
                            window.__smoke.firstScanAborted = true;
                            reject(new DOMException('Aborted', 'AbortError'));
                        }, { once: true }));
                    }
                    return json({
                        ...cachedResources,
                        quarkUrls: [...cachedResources.quarkUrls, { title: 'Resumed share', url: 'https://pan.quark.cn/s/resumed' }]
                    });
                }
                if (window.__smoke.resourceMode === 'seasons') return json({
                    resources: [], wpzysResources: [], zuidouyinResources: [],
                    quarkUrls: ['多季剧集 S01 1080P', '多季剧集 高清', '多季剧集 第二季 4K', '多季剧集 1-3季']
                        .map((title, index) => ({ title, url: 'https://pan.quark.cn/s/season-' + index }))
                });
                if (window.__smoke.resourceMode === 'large') return json({
                    resources: Array.from({ length: 20 }, (_, index) => ({ title: 'Source ' + index, url: 'https://by669.org/d/' + index })),
                    wpzysResources: Array.from({ length: 20 }, (_, index) => ({ title: 'Forum ' + index, url: 'https://wpzy.org/thread-' + index + '.htm' })),
                    quarkUrls: Array.from({ length: 100 }, (_, index) => ({ title: 'Share ' + index, url: 'https://pan.quark.cn/s/large-' + index, password: 'abcd' }))
                });
                if (window.__smoke.resourceMode === 'unattempted') {
                    const resources = Array.from({ length: 13 }, (_, index) => ({
                        title: 'Unscanned source ' + index, url: 'https://by669.org/d/unscanned-' + index
                    }));
                    return json({
                        partial: false,
                        resourceMeta: {
                            partial: false, providers: { by669: 'ok', wpzys: 'ok' },
                            selectedPages: 12, attemptedPages: 12, failedPages: 0,
                            pages: resources.map((resource, index) => ({ ...resource, source: 'by669', status: index < 12 ? 'ok' : 'unattempted' }))
                        },
                        resources, wpzysResources: [], quarkUrls: []
                    });
                }
                if (window.__smoke.resourceMode === 'long-titles') {
                    const title = 'UnbrokenReleaseFilename'.repeat(12);
                    return json({
                        resources: Array.from({ length: 8 }, (_, index) => ({ title: title + index, url: 'https://by669.org/d/long-' + index })),
                        wpzysResources: Array.from({ length: 8 }, (_, index) => ({ title: title + index, url: 'https://wpzy.org/thread-long-' + index + '.htm' })),
                        quarkUrls: Array.from({ length: 8 }, (_, index) => ({ title: title + index, sourceTitle: title, url: 'https://pan.quark.cn/s/long-' + index, password: 'abcd' }))
                    });
                }
                if (window.__smoke.resourceMode === 'canonical-retry') return json({
                    resources: [{ title: url.searchParams.get('q'), url: 'https://resource.example/' + (url.searchParams.get('q') === 'Retry Canonical Movie' ? 'old' : 'canonical') }],
                    wpzysResources: [], quarkUrls: []
                });
                if (window.__smoke.resourceMode === 'alternating') {
                    const first = window.__smoke.resourceCalls === 1;
                    const sourceUrl = first ? 'https://by669.com/retained' : 'https://wpzy.org/thread-302.htm';
                    const links = Array.from({ length: first ? 8 : 1 }, (_, index) => ({ title: first ? 'Retained Quark' : 'Recovered Quark', url: 'https://pan.quark.cn/s/' + (first ? 'retained' + (index ? '-' + index : '') : 'recovered'), password: first ? 'keep' : 'new1', passwordRank: 1, sourceUrl }));
                    return json({
                        partial: true,
                        resourceMeta: {
                            partial: true, providers: { by669: first ? 'ok' : 'failed', wpzys: first ? 'failed' : 'ok' }, failedPages: 0,
                            pages: [{ url: sourceUrl, source: first ? 'by669' : 'wpzys', status: 'ok', quarkUrls: links }]
                        },
                        resources: first ? [{ title: 'Retained source', url: 'https://by669.com/retained', source: 'by669' }] : [],
                        wpzysResources: first ? [] : [{ title: 'Recovered source', url: 'https://wpzy.org/thread-302.htm', source: 'wpzys' }],
                        quarkUrls: links
                    });
                }
                if (window.__smoke.resourceMode === 'recovery') {
                    if (window.__smoke.resourceCalls === 2) {
                        await new Promise(resolve => setTimeout(resolve, 350));
                        return json({ error: 'temporary completion outage' }, 502);
                    }
                    const partial = window.__smoke.resourceCalls === 1;
                    return json({
                        partial,
                        resourceMeta: { partial, providers: { by669: 'ok', wpzys: partial ? 'failed' : 'ok' }, failedPages: 0 },
                        resources: [{ title: 'Retained resource', url: 'https://resource.example/retained' }],
                        wpzysResources: [],
                        quarkUrls: Array.from({ length: 8 }, (_, index) => ({
                            title: 'Retained Quark', url: 'https://pan.quark.cn/s/retained' + (index ? '-' + index : ''), password: 'keep'
                        }))
                    });
                }
                if (window.__smoke.resourceMode === 'sources') {
                    const share = (id, title, sourceUrl, extra = {}) => ({ title, url: 'https://pan.quark.cn/s/' + id, sourceUrl, sourceTitle: title + ' 帖', ...extra });
                    const forum = share('forum1', 'Forum share', 'https://by669.org/d/77');
                    const zdy = share('zdy1', 'ZDY share', 'https://zuidouyin.com/?p=9', { password: 'Ab12' });
                    const tg = share('tg1', 'Channel share', 'https://t.me/s/yunpanx/55');
                    const empty = share('tgempty', 'Empty share', 'https://t.me/s/yunpanx/55');
                    return json({
                        resources: [{ title: 'By669 post', url: 'https://by669.org/d/77' }],
                        zuidouyinResources: [{ title: '醉都音帖', url: 'https://zuidouyin.com/?p=9' }, { title: '醉都音无链接帖', url: 'https://zuidouyin.com/?p=10' }],
                        quarkChannelResources: [{ title: '频道帖', url: 'https://t.me/s/yunpanx/55' }],
                        wpzysResources: [],
                        quarkUrls: [forum, zdy, tg, empty],
                        resourceMeta: {
                            providers: { by669: 'ok', wpzys: 'ok', zuidouyin: 'ok', quarkChannel: 'ok' },
                            pages: [
                                { url: 'https://by669.org/d/77', source: 'by669', status: 'ok', title: 'By669 post', quarkUrls: [forum] },
                                { url: 'https://zuidouyin.com/?p=9', source: 'zuidouyin', status: 'ok', title: '醉都音帖', quarkUrls: [zdy] },
                                { url: 'https://t.me/s/yunpanx/55', source: 'quarkChannel', status: 'ok', title: '频道帖', quarkUrls: [tg, empty] }
                            ]
                        }
                    });
                }
                if (window.__smoke.resourceMode) return json({
                    partial: true,
                    resourceMeta: {
                        partial: true, providers: {by669:'ok',wpzys:window.__smoke.resourceMode === 'login' ? 'failed' : 'ok'},
                        providerIssues: window.__smoke.resourceMode === 'login' ? {wpzys:'login_required'} : {},
                        selectedPages: 1, attemptedPages: 1, failedPages: window.__smoke.resourceMode === 'restricted' ? 1 : 0,
                        restrictedPages: window.__smoke.resourceMode === 'restricted' ? 1 : 0, loginRequiredPages: 0
                    },
                    resources: [{title:'Smoke resource',url:'https://resource.example/smoke'}],
                    zuidouyinResources: [{ title: '醉都音原帖', url: 'https://zuidouyin.com/?p=42' }],
                    quarkChannelResources: [{ title: '频道原帖', url: 'https://t.me/s/Quark_Movies/1234' }],
                    wpzysResources: window.__smoke.resourceMode === 'restricted' ? [{title:'Restricted WPZY source',url:'https://wpzy.org/thread-301.htm'}] : [],
                    quarkUrls: []
                });
                if (window.__smoke.resourceCalls === 1) return json({ error: 'temporary resource outage' }, 502);
                if (window.__smoke.resourceCalls === 2) return json({
                    partial: true,
                    resourceMeta: { partial: true, providers: { by669: 'failed', wpzys: 'ok' }, failedPages: 1 },
                    resources: [{ title: 'Smoke resource', url: 'https://resource.example/smoke' }],
                    wpzysResources: [],
                    quarkUrls: []
                });
                return json({
                    resources: [{ title: 'Smoke resource', url: 'https://resource.example/smoke' }],
                    wpzysResources: [{ title: 'Smoke forum', url: 'https://forum.example/smoke' }],
                    quarkUrls: [
                        { title: 'Smoke Quark', url: 'https://pan.quark.cn/s/smoke', password: 'abcd' },
                        { title: 'Smoke Quark second', url: 'https://pan.quark.cn/s/smoke-second', password: 'e5F6' },
                        { title: 'Smoke Quark public', url: 'https://pan.quark.cn/s/smoke-public' }
                    ]
                });
            }
            if (url.pathname === '/api/poster') {
                window.__smoke.posterCalls += 1;
                if (url.searchParams.get('title') === 'Recovered Retained Movie' && window.__smoke.retentionPosterMode) return json({ error: 'supplement outage' }, 503);
                if (url.searchParams.get('title') === 'Retained Enrichment Movie') return window.__smoke.detailAttempts[116] > 1
                    ? json({ error: 'supplement outage' }, 503)
                    : json({ tmdb: true, tmdbId: 116, mediaType: 'movie', poster: window.__smoke.retentionPosterMode ? fallbackPoster : poster });
                if (url.searchParams.get('title') === 'Slow Broken Poster Movie') {
                    await new Promise(resolve => setTimeout(resolve, 650));
                    return json({ tmdb: true, tmdbId: 113, mediaType: 'movie', poster: window.__smoke.heroArtwork ? heroPoster : fallbackPoster });
                }
                if (url.searchParams.get('title') === 'Identity Movie') return json({
                    tmdb: true, tmdbId: new URL(location.href).searchParams.get('poster-mismatch') === 'imdb' ? 110 : 202,
                    mediaType: 'movie', poster: 'https://images.example/wrong.jpg'
                });
                if (url.searchParams.get('title') === 'No IMDb Movie') return json({
                    tmdb: true, tmdbId: 104, mediaType: 'movie', poster
                });
                return json({ tmdb: true, tmdbId: Number(url.searchParams.get('id') || 105), mediaType: 'movie', poster: fallbackPoster });
            }
            return json({});
        };
    })();`
});

async function search(query) {
    await waitFor("document.readyState === 'complete' && history.state?.kind === 'home'");
    await evaluate(`(() => {
        const input = document.querySelector('#searchInput');
        input.value = ${JSON.stringify(query)};
        input.form.requestSubmit();
    })()`);
}

async function assertSearchReady(title) {
    await waitFor(`document.querySelector('#showTitle')?.textContent === ${JSON.stringify(title)}`);
    assert.equal(await evaluate('document.querySelector("#errorState:not(.hidden)") === null'), true);
    assert.equal(await evaluate('document.documentElement.scrollWidth <= window.innerWidth + 1'), true);
}

async function runSearchAndFavoritesControlsFlow({ fallback = false } = {}) {
    const setup = fallback ? await command('Page.addScriptToEvaluateOnNewDocument', {
        source: 'delete HTMLElement.prototype.hidePopover'
    }) : null;
    await command('Page.navigate', { url: baseUrl });
    await waitFor("history.state?.kind === 'home'");
    await evaluate("localStorage.removeItem('iplay_favorites')");
    await command('Page.reload');
    await waitFor("document.readyState === 'complete' && history.state?.kind === 'home'");

    const input = "document.querySelector('#searchInput')";
    const panel = "document.querySelector('#favoritesPanel')";
    const trigger = "document.querySelector('#favoritesTrigger')";
    const open = fallback ? `${panel}.classList.contains('is-open')` : `${panel}.matches(':popover-open')`;
    assert.equal(await evaluate(`getComputedStyle(${panel}).display`), 'none');
    const press = (key, code, windowsVirtualKeyCode, text) => command('Input.dispatchKeyEvent', {
        type: 'keyDown', key, code, windowsVirtualKeyCode, ...(text ? { text, unmodifiedText: text } : {})
    });

    await press('/', 'Slash', 191, '/');
    assert.equal(await evaluate(`document.activeElement === ${input} && ${input}.value === ''`), true);
    await press('/', 'Slash', 191, '/');
    assert.equal(await evaluate(`${input}.value`), '/');
    await evaluate("document.querySelector('#clearSearch').click()");
    assert.equal(await evaluate(`document.activeElement === ${input} && ${input}.value === ''`), true);

    await evaluate(`${trigger}.focus(); ${trigger}.click()`);
    assert.equal(await evaluate(`(${open}) && !document.querySelector('#favoritesEmpty').hidden`), true);
    await press('Escape', 'Escape', 27);
    assert.equal(await evaluate(`!(${open}) && document.activeElement === ${trigger}`), true);

    await search('Test Movie');
    await assertSearchReady('Test Movie');
    await waitFor("!document.querySelector('#favoriteToggle').disabled");
    await evaluate("document.querySelector('#favoriteToggle').click()");
    assert.equal(await evaluate("document.querySelector('#favoriteToggle').getAttribute('aria-pressed')"), 'true');
    assert.equal(await evaluate("document.querySelector('#favoriteCount').textContent"), '1');

    await evaluate("document.querySelector('.site-brand').click()");
    await waitFor("history.state?.kind === 'home' && document.querySelector('#favoriteCount').textContent === '1'");
    await evaluate(`${trigger}.click(); document.querySelector('#favoriteList button').click()`);
    await assertSearchReady('Test Movie');
    assert.equal(await evaluate(open), false);

    // A search that finds nothing records its own entry, so the favorite for
    // the work it replaced still opens and Back returns to that work.
    await evaluate(`(() => {
        const input = document.querySelector('#searchInput');
        input.value = 'No Reliable Match';
        input.form.requestSubmit();
    })()`);
    await waitFor("!document.querySelector('#errorState').classList.contains('hidden')");
    await waitFor("new URL(location.href).searchParams.get('q') === 'No Reliable Match'");
    assert.equal(await evaluate("new URL(location.href).searchParams.has('id')"), false);
    await evaluate(`${trigger}.click(); document.querySelector('#favoriteList button').click()`);
    await assertSearchReady('Test Movie');
    await waitFor("new URL(location.href).searchParams.get('id') === '100'");
    await evaluate('history.back()');
    await waitFor("new URL(location.href).searchParams.get('q') === 'No Reliable Match'");
    await waitFor("!document.querySelector('#errorState').classList.contains('hidden')");
    await evaluate('history.forward()');
    await assertSearchReady('Test Movie');
    await waitFor("!document.querySelector('#favoriteToggle').disabled");
    await evaluate("document.querySelector('#favoriteToggle').click()");
    assert.equal(await evaluate("document.querySelector('#favoriteCount').hidden"), true);
    if (setup) await command('Page.removeScriptToEvaluateOnNewDocument', { identifier: setup.identifier });
}

async function runFavoriteFromStickyHeaderFlow() {
    await command('Page.navigate', { url: baseUrl });
    await waitFor("history.state?.kind === 'home'");
    await evaluate(`localStorage.setItem('iplay_favorites', JSON.stringify([
        { id: 109, mediaType: 'movie', title: 'Canonical Movie', year: '2024' }
    ]))`);
    await command('Page.reload');
    await waitFor("document.readyState === 'complete' && history.state?.kind === 'home'");
    await evaluate("window.__smoke.resourceMode = 'long-titles'");
    await search('Test Movie');
    await waitFor("!document.querySelector('#favoriteToggle').disabled");
    await evaluate("document.querySelector('#jumpToResources').click()");
    await waitFor("document.querySelectorAll('#quarkUrlList a').length === 6");
    // The jump above starts a smooth scroll; an instant scroll issued while it
    // runs can be overtaken, so repeat it until the page is at the bottom.
    await waitFor("(scrollTo({ top: document.body.scrollHeight, behavior: 'instant' }), scrollY > 500)");
    await evaluate("document.querySelector('#favoritesTrigger').click(); document.querySelector('#favoriteList button').click()");
    await waitFor("document.querySelector('#showTitle').textContent === 'Canonical Movie' && !document.querySelector('#favoriteToggle').disabled");
    const result = await evaluate(`(() => {
        const title = document.querySelector('#showTitle').getBoundingClientRect();
        const header = document.querySelector('.site-header').getBoundingClientRect();
        return { visible: title.top >= header.bottom && title.bottom <= innerHeight, focus: document.activeElement.id };
    })()`);
    assert.deepEqual(result, { visible: true, focus: 'showTitle' });
}

async function runHeroArtworkFlow() {
    // Test normal cache reuse between the foreground cover and CSS artwork.
    // DevTools disabling all caching can force a separate CSS fetch in Chromium.
    await command('Network.setCacheDisabled', { cacheDisabled: false });
    await command('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-motion', value: 'reduce' }] });
    const hue = "Number(getComputedStyle(document.documentElement).getPropertyValue('--ambient-h'))";
    const blueTint = `Math.abs(((${hue} + 360) % 360) - 262) < 4`;
    const houseTint = `(${hue} + 360) % 360 === 55`;
    const thumbnailsSince = start => actorPosterRequests.slice(start).filter(url => url.includes('/w92/audit-actor-hero-poster.jpg')).length;
    for (const scenario of ['poster', 'broken', 'still', 'recovered']) {
        await command('Page.navigate', { url: baseUrl });
        await waitFor("history.state?.kind === 'home'");
        await evaluate(`window.__smoke.heroArtwork = ${JSON.stringify(scenario)}`);
        const before = actorPosterRequests.length;
        await search(scenario === 'recovered' ? 'Slow Broken Poster Movie' : 'Test Movie');
        const source = scenario === 'still' ? 'backdrop' : 'poster';
        await waitFor(`document.getElementById('heroBackdrop').dataset.source === '${source}'`);
        if (scenario === 'still') {
            // The still is appended on load; allow the decode to settle instead
            // of sampling the same instant the source flips to "backdrop".
            await waitFor("document.querySelector('.hero-still')?.complete === true");
        } else {
            if (scenario === 'broken') {
                await waitFor(`performance.getEntriesByName(${JSON.stringify(brokenHeroStill)}).length > 0`);
            }
            // A detail update can re-render the poster right after the source
            // first reads "poster"; wait for the background to settle on it.
            await waitFor(`(() => {
                const cover = document.getElementById('showCover');
                const hero = document.getElementById('heroBackdrop');
                return hero.dataset.source === 'poster'
                    && cover.currentSrc.includes('audit-actor-hero-poster')
                    && getComputedStyle(hero, '::before').backgroundImage.includes(cover.currentSrc);
            })()`);
        }
        await waitFor(blueTint);
        const requests = actorPosterRequests.slice(before);
        assert.equal(requests.filter(url => url.endsWith('/audit-actor-hero-poster.jpg') && !url.includes('/w92/')).length, 1);
        assert.equal(thumbnailsSince(before), 1);
        if (scenario === 'still') {
            assert.ok(requests.findIndex(url => url.includes('hero-still')) > requests.findIndex(url => url.includes('hero-poster')));
        }
        if (scenario === 'poster') {
            await evaluate('history.back()');
            await waitFor(`history.state?.kind === 'home' && ${houseTint}`);
            await search('Test Movie');
            await waitFor(`history.state?.kind === 'detail' && ${blueTint}`);
            assert.equal(thumbnailsSince(before), 1, 'reopening a work should reuse its sampled colour');
            await waitFor("document.querySelector('.cast-card')");
            await evaluate("document.querySelector('#profilePanel').open = true; document.querySelector('.cast-card').click()");
            await waitFor(`document.querySelector('#actorResultsArea:not(.hidden)') && ${houseTint}`);
        }
    }

    for (const thumbnail of [false, true]) {
        await command('Page.navigate', { url: baseUrl });
        await waitFor("history.state?.kind === 'home'");
        await evaluate("window.__smoke.heroArtwork = 'poster'");
        const before = actorPosterRequests.length;
        const request = Promise.withResolvers();
        holdHeroArtwork = { thumbnail, request };
        try {
            await search('Test Movie');
            const respond = await Promise.race([
                request.promise,
                new Promise((_, reject) => setTimeout(() => reject(new Error('The poster image was never requested')), 5000).unref())
            ]);
            holdHeroArtwork = null;
            await evaluate('history.back()');
            await waitFor("history.state?.kind === 'home'");
            await respond();
            await waitFor(thumbnail
                ? "performance.getEntriesByType('resource').some(entry => entry.name.includes('/w92/audit-actor-hero-poster.jpg'))"
                : "document.querySelector('#showCover').currentSrc.includes('audit-actor-hero-poster') && document.querySelector('#showCover').complete");
            await nextFrames();
            assert.equal(await evaluate(houseTint), true, 'late artwork must not tint the home page');
            assert.equal(thumbnailsSince(before), Number(thumbnail), 'the home page must not start sampling a late poster');
        } finally {
            holdHeroArtwork = null;
        }
    }
}

async function runDesktopSearchPopupFlow() {
    await command('Emulation.setDeviceMetricsOverride', { width: 1024, height: 850, deviceScaleFactor: 1, mobile: false });
    await command('Page.navigate', { url: baseUrl });
    await waitFor("history.state?.kind === 'home'");
    await command('Page.bringToFront');
    await command('Emulation.setFocusEmulationEnabled', { enabled: true });
    const recents = Array.from({ length: 6 }, (_, index) => `A long title in the list of previous searches ${index}`);
    await evaluate(`localStorage.setItem('iplay_recent_searches', ${JSON.stringify(JSON.stringify(recents))})`);
    await search('Test Movie');
    await assertSearchReady('Test Movie');
    await waitFor("!document.querySelector('#favoriteToggle').disabled && document.activeElement.id === 'showTitle'");

    const visible = "getComputedStyle(document.querySelector('#quickSearches')).visibility === 'visible'";
    const press = async (key, windowsVirtualKeyCode, text) => {
        const keyEvent = { key, code: key, windowsVirtualKeyCode };
        await command('Input.dispatchKeyEvent', { ...keyEvent, type: 'keyDown', ...(text ? { text, unmodifiedText: text } : {}) });
        await command('Input.dispatchKeyEvent', { ...keyEvent, type: 'keyUp' });
    };
    await evaluate("document.querySelector('#searchInput').focus()");
    await waitFor(visible);
    await evaluate("document.querySelector('#quickSearches .quick-chip').focus()");
    await press('Escape', 27);
    assert.equal(await evaluate(`!(${visible}) && document.activeElement.id === 'searchInput'`), true);
    await evaluate("document.querySelector('#searchInput').click()");
    await waitFor(visible);

    await evaluate("document.querySelector('#searchInput').value = 'Ambiguous Actor'");
    await press('Enter', 13, '\r');
    await waitFor("document.querySelector('#actorCandidatePicker:not(.hidden)') && document.activeElement.id === 'actorCandidatePickerTitle'");
    assert.equal(await evaluate('document.title'), '「Ambiguous Actor」的演员搜索结果 · iPlay');
    assert.equal(await evaluate(visible), false, 'keyboard submission must uncover the candidate picker');

    await evaluate("window.__smoke.holdActorCandidates = true; document.querySelector('#searchInput').focus()");
    await press('Enter', 13, '\r');
    await waitFor('window.__smoke.finishActorCandidates');
    await evaluate("document.querySelector('#favoritesTrigger').focus(); window.__smoke.finishActorCandidates()");
    await waitFor("document.querySelector('#actorCandidatePicker:not(.hidden)')");
    assert.equal(await evaluate('document.activeElement.id'), 'favoritesTrigger', 'a delayed search must respect focus moved elsewhere');

    await evaluate("document.querySelector('#searchInput').focus(); document.querySelector('#searchInput').value = 'No Reliable Match'");
    await press('Enter', 13, '\r');
    await waitFor("document.querySelector('#errorState:not(.hidden)')");
    assert.equal(await evaluate(visible), false, 'keyboard submission must uncover the no-match message');
}

async function runCastAccessibilityAndFocusFlow() {
    await command('Emulation.setDeviceMetricsOverride', { width: 1024, height: 850, deviceScaleFactor: 1, mobile: false });
    await command('Page.navigate', { url: baseUrl });
    await waitFor("history.state?.kind === 'home'");
    await evaluate('window.__smoke.profileEnrichment = true');
    await search('Test Movie');
    await waitFor("window.__smoke.finishProfileEnrichment && document.querySelector('#profileFields a[href*=imdb]') && document.activeElement.id === 'showTitle'");

    const { nodes } = await command('Accessibility.getFullAXTree');
    const castHeading = nodes.filter(node => !node.ignored && node.name?.value === '演职员与作品资料');
    assert.ok(castHeading.some(node => node.role?.value === 'heading'));
    assert.ok(castHeading.every(node => node.role?.value !== 'DisclosureTriangle'));
    assert.equal(await evaluate(`['.cast-name', '.cast-role'].every(selector => {
        const text = document.querySelector(selector);
        const style = getComputedStyle(text);
        return style.whiteSpace !== 'nowrap' && text.scrollWidth <= text.clientWidth + 1;
    })`), true, 'full actor and role names must fit at the desktop breakpoint');

    await evaluate("document.querySelector('#profileFields a[href*=imdb]').focus(); window.__smoke.finishProfileEnrichment()");
    await waitFor("document.querySelector('#showTags').textContent.includes('战争')");
    assert.equal(await evaluate("document.activeElement === document.querySelector('#profileFields a[href*=imdb]')"), true,
        'an unrelated genre update must preserve focus in the cast and facts section');

    await command('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 1, mobile: true });
    await waitFor("!document.querySelector('#profilePanel').open && document.querySelector('#profilePanel summary').getClientRects().length");
    await evaluate("document.querySelector('#profilePanel summary').click()");
    assert.equal(await evaluate("document.querySelector('#profilePanel').open"), true);
}

async function runRecentWorksFlow() {
    const entries = Array.from({ length: 7 }, (_, index) => ({
        id: 140 + index, mediaType: 'tv', title: '长片名'.repeat(20), season: 2
    }));
    entries.unshift(null, { ...entries[0], id: -1 }, { ...entries[0], id: '140' });
    await evaluate(`localStorage.setItem('iplay_recent_works', ${JSON.stringify(JSON.stringify(entries))})`);
    await command('Page.navigate', { url: baseUrl });
    await waitFor("history.state?.kind === 'home' && document.querySelector('#recentList a')");
    assert.deepEqual(await evaluate(`(() => {
        const links = document.querySelectorAll('#recentList a');
        const params = new URL(links[0].href).searchParams;
        return [links.length, params.get('season'), params.get('id'), new URL(links[1].href).searchParams.get('id'),
            document.documentElement.scrollWidth <= innerWidth + 1];
    })()`), [5, '2', '140', '141', true]);

    await search('Test Movie');
    await assertSearchReady('Test Movie');
    await waitFor("!document.querySelector('#favoriteToggle').disabled && document.querySelector('#recentList a span').textContent === 'Test Movie'");
    // The page focuses the new title on its next frame; let that happen first.
    await nextFrames();
    await evaluate("document.querySelector('#scoreShortcut').click()");
    assert.equal(await evaluate('document.activeElement.id'), 'recommendationHeading');
    await evaluate('history.back()');
    await waitFor("history.state?.kind === 'home' && document.querySelector('#recentList a').offsetHeight > 0");
    assert.equal(await evaluate("new URL(document.querySelector('#recentList a').href).searchParams.get('id')"), '100');
    assert.deepEqual(await evaluate(`(() => {
        const searches = localStorage.getItem('iplay_recent_searches');
        document.querySelector('#clearRecentWorks').focus();
        document.querySelector('#clearRecentWorks').click();
        return [document.querySelector('#recentWorks').hidden, document.activeElement.id,
            localStorage.getItem('iplay_recent_works'), searches === localStorage.getItem('iplay_recent_searches')];
    })()`), [true, 'searchInput', null, true]);
}

async function runWeeklyWorksFlow() {
    await command('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 1, mobile: true });
    await command('Page.navigate', { url: baseUrl });
    await waitFor("history.state?.kind === 'home' && document.querySelectorAll('#weeklyList button').length > 0");
    assert.deepEqual(await evaluate(`(() => [
        [...document.querySelectorAll('#weeklyList .actor-work-title')].map(title => title.textContent),
        document.querySelector('#weeklyWorks').hidden, document.documentElement.scrollWidth <= innerWidth + 1
    ])()`), [['Weekly Three', 'Weekly Two', 'Weekly One'], false, true], 'best match first, without what the page advises against');
    await evaluate("document.querySelector('#weeklyList button').click()");
    await assertSearchReady('Test Movie');
    assert.equal(await evaluate("document.querySelector('#weeklyWorks').offsetHeight"), 0);
    await evaluate('history.back()');
    await waitFor("history.state?.kind === 'home' && document.querySelector('#weeklyWorks').offsetHeight > 0");
    await command('Emulation.clearDeviceMetricsOverride');
}

async function runNarrowDetailFlow() {
    await command('Page.setFontSizes', { fontSizes: { standard: 20 } });
    await command('Emulation.setDeviceMetricsOverride', { width: 320, height: 740, deviceScaleFactor: 1, mobile: true });
    await command('Page.navigate', { url: baseUrl });
    await search('Test Movie');
    await waitFor("!document.querySelector('#favoriteToggle').disabled");
    await evaluate("document.querySelector('#favoriteToggle').click()");
    assert.equal(await evaluate(`(() => {
        const hero = document.querySelector('.work-hero').getBoundingClientRect();
        return ['#tmdbRatingBox', '#jumpToResources', '#favoriteToggle', '#resultsArea [data-share-current]'].every(selector => {
            const element = document.querySelector(selector);
            const rect = element.getBoundingClientRect();
            return rect.right <= hero.right && rect.left >= hero.left && element.scrollWidth <= element.clientWidth + 1;
        });
    })()`), true, 'rating and actions must fit inside the card at 320px with a larger default font');
    assert.equal(await evaluate(`(() => {
        const heading = document.querySelector('#showTitle');
        heading.textContent = '一部拥有超长片名的电影 · A Very Long Movie Title';
        const title = heading.getBoundingClientRect();
        const poster = document.querySelector('#showCover').getBoundingClientRect();
        return title.height > poster.height && title.left >= poster.right && Math.abs(title.top - poster.top) < 1;
    })()`), true, 'a tall title must start beside the poster even when fonts wrap differently');
    await command('Page.setFontSizes', { fontSizes: { standard: 16 } });
}

async function runPreferencePanelFlow() {
    await command('Page.navigate', { url: baseUrl });
    await waitFor("document.readyState === 'complete' && history.state?.kind === 'home'");
    await evaluate("localStorage.removeItem('iplay_preference_weights')");
    // Install the listener before any page script or stylesheet loads.
    await command('Page.addScriptToEvaluateOnNewDocument', { source: `
        window.__cspViolations = [];
        document.addEventListener('securitypolicyviolation', event => window.__cspViolations.push(event.violatedDirective + ' ' + event.blockedURI));
    ` });
    await command('Page.reload');
    await waitFor('Array.isArray(window.__cspViolations)');
    await waitFor("document.readyState === 'complete' && history.state?.kind === 'home'");
    const state = await evaluate(`(() => {
        const inputs = [...document.querySelectorAll('#preferenceFields input[type=number]')];
        const comedy = inputs.find(input => input.name === '喜剧');
        comedy.value = '-4';
        document.getElementById('preferenceForm').requestSubmit();
        const saved = JSON.parse(localStorage.getItem('iplay_preference_weights'));
        document.getElementById('preferenceReset').click();
        return {
            count: inputs.length,
            saved,
            afterReset: localStorage.getItem('iplay_preference_weights'),
            resetValue: document.querySelector('#preferenceFields input[name="喜剧"]').value,
            fontsMedia: document.querySelector('link[data-deferred-style]').media,
            csp: Boolean(document.querySelector('meta[http-equiv="Content-Security-Policy"]'))
        };
    })()`);
    assert.equal(state.count, 10);
    // The toast must slide into the viewport (Tailwind 4 uses the translate property).
    await waitFor("getComputedStyle(document.getElementById('toast')).opacity === '1' && document.getElementById('toast').getBoundingClientRect().bottom <= innerHeight");
    const toast = await evaluate(`(() => {
        const toast = document.getElementById('toast');
        const rect = toast.getBoundingClientRect();
        return { text: toast.textContent, bottom: rect.bottom, viewport: innerHeight, opacity: getComputedStyle(toast).opacity };
    })()`);
    assert.equal(toast.text, '已恢复默认偏好');
    assert.ok(toast.bottom <= toast.viewport, `toast is below the viewport (${toast.bottom} > ${toast.viewport})`);
    assert.equal(toast.opacity, '1');
    assert.deepEqual(state.saved, { '喜剧': { score: -4, reason: '符合喜剧偏好' } }, 'only changed genres are stored');
    assert.equal(state.afterReset, null);
    assert.equal(state.resetValue, '2.5');
    assert.equal(state.fontsMedia, 'all', 'the deferred font stylesheet is enabled without an inline handler');
    assert.ok(state.csp);
}

async function runImmediateResourceScanFlow() {
    await command('Page.navigate', { url: baseUrl });
    await search('Test Movie');
    await assertSearchReady('Test Movie');
    await new Promise(resolve => setTimeout(resolve, 300));
    assert.equal(await evaluate("getComputedStyle(document.querySelector('#doubanBackupBox')).display"), 'none');
    // The scan starts once the details are shown, with no viewport or timer
    // gate: the old 800 ms auto-start could not meet this bound.
    await waitFor('window.__smoke.resourceCalls === 1', 300);

    await evaluate("document.querySelector('#jumpToResources').click()");
    assert.equal(await evaluate("document.activeElement.id"), 'resourcesSection');
    await waitFor("document.querySelector('#resourcesSection .link-list button')?.textContent.includes('重试资源扫描')");
    assert.match(await evaluate('document.querySelector("#resourcesStatus")?.textContent || ""'), /失败/);

    await evaluate("document.querySelector('#resourcesSection .link-list button')?.click()");
    await waitFor('window.__smoke.resourceCalls === 2');
    await waitFor("document.querySelector('#resourcesNotice')?.textContent.includes('部分完成')");
    await evaluate("document.querySelector('#resourcesNotice button')?.click()");
    await waitFor('window.__smoke.resourceCalls === 3');
    await waitFor("Boolean(document.querySelector('#resourceList a[href=\\\"https://resource.example/smoke\\\"]'))");
    assert.equal(await evaluate('document.querySelector("#quarkUrlList a")?.getAttribute("href")'), 'https://pan.quark.cn/s/smoke');
    await waitFor("document.querySelector('#quarkUrlList .link-tag-available')?.textContent === '分享可访问'");
    assert.deepEqual(await evaluate("Array.from(document.querySelectorAll('#quarkUrlList li')).map(card => ({ url: card.querySelector('a')?.getAttribute('href'), passwordText: card.innerText.match(/提取码：[a-z0-9]+/i)?.[0] || '', buttons: card.querySelectorAll('.link-copy').length }))"), [
        { url: 'https://pan.quark.cn/s/smoke', passwordText: '提取码：abcd', buttons: 1 },
        { url: 'https://pan.quark.cn/s/smoke-second', passwordText: '提取码：e5F6', buttons: 1 },
        { url: 'https://pan.quark.cn/s/smoke-public', passwordText: '', buttons: 0 }
    ]);
    await evaluate("document.querySelectorAll('#quarkUrlList .link-copy')[1].click()");
    await waitFor("window.__smoke.copied === 'e5F6'");
    assert.equal(await evaluate('window.__smoke.copied'), 'e5F6');
    const calls = await evaluate('window.__smoke.calls');
    assert.ok(calls.some(call => call.includes('/api/resource?q=Test%20Movie&id=') && call.includes('&refresh=1')));
    assert.deepEqual(await evaluate("window.__smoke.requestOptions.filter(call => call.path === '/api/resource' && call.refresh === '1').map(call => call.cache)"), ['no-store', 'no-store', 'no-store']);
}

async function runStaleSearchFlow() {
    await command('Page.navigate', { url: baseUrl });
    await search('Slow Movie');
    await new Promise(resolve => setTimeout(resolve, 25));
    await search('Fresh Movie');
    await assertSearchReady('Fresh Movie');
    assert.equal(await evaluate('document.querySelector("#showTitle")?.textContent'), 'Fresh Movie');
}

async function runWpzyAccessFlow(mode) {
    await command('Page.navigate', {url:baseUrl});
    await waitFor("document.readyState === 'complete' && history.state?.kind === 'home'");
    await evaluate(`window.__smoke.resourceMode = ${JSON.stringify(mode)}`);
    await search('Test Movie');
    await assertSearchReady('Test Movie');
    await evaluate("document.querySelector('#resourcesSection').scrollIntoView({block:'start'})");
    await waitFor("document.querySelector('#resourcesNotice')?.textContent.includes('部分完成')");
    assert.equal(await evaluate("document.querySelector('#sourceHeading').textContent"), '网盘资源社 · By669');
    assert.equal(await evaluate("document.querySelector('#resourceList a[href*=\"zuidouyin\"]') === null"), true);
    assert.equal(await evaluate("document.querySelector('#zuidouyinResourceList a')?.href"), 'https://zuidouyin.com/?p=42');
    assert.equal(await evaluate("document.querySelector('#quarkChannelResourceList a')?.href"), 'https://t.me/s/Quark_Movies/1234');
    assert.equal(await evaluate("document.querySelector('#quarkChannelResourceList').closest('section').hidden"), false);
    if (mode === 'restricted') {
        assert.match(await evaluate("document.querySelector('#resourcesNotice').textContent"), /回复或 VIP/);
        assert.equal(await evaluate("document.querySelector('#resourcesNotice button') === null"), true, 'Retry cannot unlock reply/VIP restrictions');
        assert.equal(await evaluate("document.querySelector('#wpzysResourceList a')?.getAttribute('href')"), 'https://wpzy.org/thread-301.htm');
    } else {
        assert.match(await evaluate("document.querySelector('#resourcesNotice').textContent"), /维护者更新登录/);
        assert.match(await evaluate("document.querySelector('#wpzysResourceList').textContent"), /登录需要维护/);
        assert.equal(await evaluate("document.querySelector('#resourceList a')?.getAttribute('href')"), 'https://resource.example/smoke');
    }
    assert.equal(await evaluate('window.__smoke.resourceCalls'), 1);
}

async function runStaleActorSearchFlow() {
    await command('Page.navigate', { url: baseUrl });
    await search('Slow Actor');
    await new Promise(resolve => setTimeout(resolve, 25));
    await search('Fresh Movie');
    await assertSearchReady('Fresh Movie');
    await new Promise(resolve => setTimeout(resolve, 300));
    assert.equal(await evaluate("document.querySelector('#showTitle')?.textContent"), 'Fresh Movie');
    assert.equal(await evaluate("document.querySelector('#actorResultsArea')?.classList.contains('hidden')"), true);
}

async function runEmptyActorFlow() {
    await command('Page.navigate', { url: baseUrl });
    await search('Empty Actor');
    await waitFor("document.querySelector('#actorResultsTitle')?.textContent === 'Empty Actor'");
    assert.equal(await evaluate("document.querySelectorAll('#actorCreditList button[data-media-id]').length"), 0);
    assert.equal(await evaluate("document.querySelector('#actorNotice')?.textContent.includes('没有可显示')"), true);
}

async function runProgressiveFlow() {
    await command('Page.navigate', { url: baseUrl });
    await search('Progressive Movie');
    await assertSearchReady('Progressive Movie');
    assert.equal(await evaluate('document.querySelector("#loadingState")?.classList.contains("hidden")'), true);
    assert.equal(await evaluate('window.__smoke.detailResolved'), 0, 'the base result should render before slow detail resolves');
    await waitFor('window.__smoke.detailResolved === 1');
    await waitFor("document.querySelector('#profileFields')?.textContent.includes('Smoke Studio')");
}

async function runDetailRetryFlow() {
    await command('Page.navigate', { url: baseUrl });
    await search('Retry Detail Movie');
    await assertSearchReady('Retry Detail Movie');
    await waitFor("document.querySelector('#dataNotice button')?.textContent.includes('重试详情')");
    await evaluate("document.querySelector('#dataNotice button')?.click()");
    await waitFor('window.__smoke.detailAttempts[107] === 2');
    await waitFor("document.querySelector('#dataNotice')?.classList.contains('hidden')");
}

async function runResourceRetryAfterDetailRetryFlow() {
    await command('Page.navigate', { url: baseUrl });
    await search('Retry Detail Movie');
    await assertSearchReady('Retry Detail Movie');
    await waitFor("document.querySelector('#dataNotice button')?.textContent.includes('重试详情')");
    await evaluate("document.querySelector('#resourcesSection').scrollIntoView({ block: 'start' })");
    await waitFor("document.querySelector('#resourcesSection .link-list button')?.textContent.includes('重试资源扫描')");
    await evaluate("document.querySelector('#resourcesSection .link-list button').click()");
    await waitFor("document.querySelector('#resourcesNotice')?.textContent.includes('部分完成')");
    assert.equal(await evaluate('window.__smoke.resourceCalls'), 2);

    await evaluate("document.querySelector('#dataNotice button').click()");
    await waitFor('window.__smoke.detailAttempts[107] === 2');
    await waitFor("document.querySelector('#dataNotice')?.classList.contains('hidden')");
    assert.equal(await evaluate('window.__smoke.resourceCalls'), 2, 'detail retry must retain completed resource scans');
    assert.equal(await evaluate("document.querySelector('#resourceList a')?.getAttribute('href')"), 'https://resource.example/smoke');

    await evaluate("document.querySelector('#resourcesNotice button').click()");
    await waitFor('window.__smoke.resourceCalls === 3');
    await waitFor("document.querySelector('#quarkUrlList a')?.getAttribute('href') === 'https://pan.quark.cn/s/smoke'");
    assert.equal(await evaluate("document.querySelector('#resourcesNotice').classList.contains('hidden')"), true);
    assert.ok((await evaluate('window.__smoke.calls')).some(call => call.includes('/api/resource?q=Retry%20Detail%20Movie&id=') && call.includes('&refresh=1')));
}

async function runPosterIdentityFlow(mismatch) {
    await command('Page.navigate', { url: `${baseUrl}?poster-mismatch=${mismatch}` });
    await search('Identity Movie');
    await assertSearchReady('Identity Movie');
    await waitFor("window.__smoke.detailResolved === 1 && document.querySelector('#posterStatus').getAttribute('aria-busy') !== 'true'");
    await evaluate("document.querySelector('#showCover').dispatchEvent(new Event('error'))");
    await waitFor("window.__smoke.posterCalls === 1 && document.querySelector('#posterStatus').getAttribute('aria-busy') !== 'true'");
    assert.equal(await evaluate("document.querySelector('#showCover').getAttribute('src').includes('wrong.jpg')"), false);
    const calls = await evaluate('window.__smoke.calls');
    const params = new URL(calls.find(call => call.startsWith('/api/poster?')), baseUrl).searchParams;
    assert.equal(params.get('id'), '110');
    assert.equal(params.get('type'), 'movie');
    assert.equal(params.get('imdb'), 'tt1234567');
}

async function runActorResponsivePosterFlow() {
    await command('Network.setCacheDisabled', { cacheDisabled: true });
    try {
        for (const [width, deviceScaleFactor, expectedSourceWidth, standardFontSize = 16, scrollbarWidth = 0] of [
            [390, 1, 185], [390, 2, 342], [640, 1, 185], [768, 1, 185],
            [1024, 1, 185], [1280, 1, 342], [1472, 1, 342], [1472, 2, 500],
            [320, 1, 185, 20], [640, 1, 342, 20], [900, 1, 342, 20], [768, 1, 185, 16, 16]
        ]) {
            // Resize an empty document so the previous page cannot start an
            // image request for its new DPR while the next navigation begins.
            await command('Page.navigate', { url: 'about:blank' });
            await waitFor("location.href === 'about:blank' && document.readyState === 'complete'");
            // Change the browser preference so media-query rem units use the
            // same initial font size as Tailwind, rather than an HTML override.
            await command('Page.setFontSizes', { fontSizes: { standard: standardFontSize } });
            await command('Emulation.setDeviceMetricsOverride', { width, height: 1000, deviceScaleFactor, mobile: width < 768 });
            await command('Page.navigate', { url: baseUrl });
            await waitFor("history.state?.kind === 'home'");
            if (scrollbarWidth) {
                await evaluate(`(() => {
                    // The page CSP forbids inline <style>; constructed sheets are CSSOM.
                    const sheet = new CSSStyleSheet();
                    sheet.replaceSync('html { overflow-y: scroll; } ::-webkit-scrollbar { width: ${scrollbarWidth}px; }');
                    document.adoptedStyleSheets = [...document.adoptedStyleSheets, sheet];
                })()`);
                await waitFor(`innerWidth - document.documentElement.clientWidth === ${scrollbarWidth}`);
            }
            const requestsBefore = actorPosterRequests.length;
            await search('Responsive Actor');
            await waitFor("document.querySelectorAll('#actorCreditList button[data-media-id]').length === 4");
            await evaluate("document.querySelector('#actorCreditList button[data-media-id=\"320\"] img').scrollIntoView({block:'center'})");
            await waitFor("document.querySelector('#actorCreditList button[data-media-id=\"320\"] img').complete && document.querySelector('#actorCreditList button[data-media-id=\"320\"] img').naturalWidth > 0");
            const image = await evaluate(`(() => {
                const image = document.querySelector('#actorCreditList button[data-media-id="320"] img');
                const external = document.querySelector('#actorCreditList button[data-media-id="321"] img');
                const comma = document.querySelector('#actorCreditList button[data-media-id="323"] img');
                const declaredSize = image.sizes.split(/, (?=\\(min-width|calc)/).find(size => {
                    const media = size.match(/^\\(min-width: [^)]*\\)/)?.[0];
                    return !media || matchMedia(media).matches;
                }).replace(/^\\(min-width: [^)]*\\) /, '');
                const probe = document.createElement('div');
                probe.style.position = 'absolute';
                probe.style.width = declaredSize;
                document.body.append(probe);
                const declaredWidth = probe.getBoundingClientRect().width;
                probe.remove();
                return { currentSrc: image.currentSrc, width: image.getBoundingClientRect().width, declaredWidth,
                    viewportGutter: innerWidth - document.documentElement.clientWidth,
                    rootFontSize: Number.parseFloat(getComputedStyle(document.documentElement).fontSize), rootInlineFontSize: document.documentElement.style.fontSize,
                    threeColumnBreakpoint: matchMedia('(min-width: 40rem)').matches,
                    srcset: image.srcset, sizes: image.sizes, externalSrcset: external.getAttribute('srcset'), externalSizes: external.getAttribute('sizes'), commaSrcset: comma.getAttribute('srcset'), commaSizes: comma.getAttribute('sizes') };
            })()`);
            assert.match(image.currentSrc, new RegExp('/w' + expectedSourceWidth + '/audit-actor-poster\\.jpg$'), `${width}px DPR ${deviceScaleFactor}, browser font ${standardFontSize}px`);
            assert.equal(image.rootFontSize, standardFontSize, 'the browser preference must change the initial font size');
            assert.equal(image.rootInlineFontSize, '', 'the font-size regression must not be simulated by an HTML style override');
            assert.equal(image.threeColumnBreakpoint, width >= 40 * standardFontSize);
            assert.match(image.srcset, /185w.*342w.*500w/u);
            assert.equal(image.externalSrcset, null, 'non-TMDB poster sources retain their original URL');
            assert.equal(image.externalSizes, null);
            assert.equal(image.commaSrcset, null, 'a standalone URL containing srcset separators must not introduce extra candidates');
            assert.equal(image.commaSizes, null);
            // vw includes classic scrollbar space, while the grid is capped
            // at the width of the main content container.
            const columns = width >= 80 * standardFontSize ? 6 : width >= 64 * standardFontSize ? 5
                : width >= 48 * standardFontSize ? 4 : width >= 40 * standardFontSize ? 3 : 2;
            const mainCap = (74 + (width >= 40 * standardFontSize ? 4 : 2.25)) * standardFontSize;
            const gutterPerColumn = (Math.min(width, mainCap) - Math.min(width - image.viewportGutter, mainCap)) / columns;
            assert.ok(Math.abs(image.declaredWidth - gutterPerColumn - image.width) < 1,
                `declared image width does not match the grid after its ${image.viewportGutter}px gutter: ${image.declaredWidth} vs ${image.width}`);
            assert.equal(actorPosterRequests.slice(requestsBefore).filter(url => url.includes('/audit-actor-poster.jpg')).length, 1,
                'setting responsive attributes before src must issue only the selected request');
            await evaluate("document.querySelector('#actorCreditList button[data-media-id=\"322\"] img').scrollIntoView({block:'center'})");
            await waitFor("document.querySelector('#actorCreditList button[data-media-id=\"322\"] img').getAttribute('src').startsWith('data:image/svg+xml')");
            assert.equal(await evaluate("document.querySelector('#actorCreditList button[data-media-id=\"322\"] img').hasAttribute('srcset') || document.querySelector('#actorCreditList button[data-media-id=\"322\"] img').hasAttribute('sizes')"), false,
                'a failed responsive image must clear all candidates before displaying the placeholder');
        }
    } finally {
        await command('Page.setFontSizes', { fontSizes: { standard: 16 } });
        await command('Network.setCacheDisabled', { cacheDisabled: false });
        await command('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 1, mobile: true });
    }
}

async function runBrokenPosterFlow() {
    await command('Page.navigate', { url: baseUrl });
    await search('Broken Poster Movie');
    await assertSearchReady('Broken Poster Movie');
    await evaluate("document.querySelector('#showCover')?.dispatchEvent(new Event('error'))");
    await waitFor('window.__smoke.posterCalls === 1');
    await waitFor(`document.querySelector('#showCover')?.getAttribute('src') === ${JSON.stringify(fallbackPoster)}`);
    const calls = await evaluate('window.__smoke.calls');
    const params = new URL(calls.find(call => call.startsWith('/api/poster?')), baseUrl).searchParams;
    assert.equal(params.get('id'), '105');
    assert.equal(params.get('type'), 'movie');
    assert.equal(params.get('imdb'), 'tt1234567');
    assert.equal(params.get('refresh'), '1');
    assert.equal(await evaluate("window.__smoke.requestOptions.find(call => call.path === '/api/poster' && call.refresh === '1')?.cache"), 'no-store');
}

async function runExhaustedPosterFlow() {
    await command('Page.navigate', { url: baseUrl });
    await search('Broken Poster Movie');
    await assertSearchReady('Broken Poster Movie');
    await waitFor('window.__smoke.detailResolved === 1');
    await evaluate("document.querySelector('#showCover').dispatchEvent(new Event('error'))");
    await waitFor(`document.querySelector('#showCover').getAttribute('src') === ${JSON.stringify(fallbackPoster)}`);
    await evaluate("document.querySelector('#showCover').dispatchEvent(new Event('error'))");
    await waitFor("document.querySelector('#showCover').getAttribute('src').startsWith('data:image/svg+xml')");
    assert.equal(await evaluate("document.querySelector('#posterStatus').textContent"), '暂无可用海报',
        'a failed fallback must not keep claiming a usable poster was found');
    assert.equal(await evaluate("document.querySelector('#posterStatus').getAttribute('aria-busy')"), 'false');
    assert.equal(await evaluate('window.__smoke.posterCalls'), 1, 'exhausted poster fallback must not loop');
}

async function runUnsafePosterFlow() {
    await command('Page.navigate', { url: baseUrl });
    await search('Unsafe Poster Movie');
    await assertSearchReady('Unsafe Poster Movie');
    assert.equal(
        await evaluate("document.querySelector('#showCover')?.getAttribute('src')?.startsWith('javascript:')"),
        false,
        'unsafe poster URLs must never reach the image element'
    );
}

async function runActorFlow() {
    await command('Page.navigate', { url: baseUrl });
    await waitFor("document.readyState === 'complete' && history.state?.kind === 'home'");
    // History traversal must start from a document activated by real input;
    // synthetic submits can be skipped by the browser's history intervention.
    // https://chromium.googlesource.com/chromium/src/+/main/docs/history_manipulation_intervention.md
    await evaluate("document.querySelector('#searchInput').value = 'Smoke Actor'; document.querySelector('#searchInput').focus()");
    await command('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Enter', code: 'Enter', windowsVirtualKeyCode: 13, text: '\r', unmodifiedText: '\r' });
    await command('Input.dispatchKeyEvent', { type: 'keyUp', key: 'Enter', code: 'Enter', windowsVirtualKeyCode: 13 });
    await waitFor("document.querySelector('#actorResultsArea:not(.hidden)')");
    assert.equal(await evaluate("document.querySelector('#actorResultsTitle')?.textContent"), 'Smoke Actor');
    assert.equal(await evaluate("document.querySelector('#actor-tv-title')?.textContent.includes('电视剧')"), true);
    assert.equal(await evaluate("document.querySelector('#actor-movie-title')?.textContent.includes('电影')"), true);
    assert.equal(await evaluate("document.querySelectorAll('#actorCreditList button[data-media-id]').length"), 2);
    assert.equal(await evaluate('document.documentElement.scrollWidth <= window.innerWidth + 1'), true);
    assert.equal(await evaluate("new URL(location.href).searchParams.get('actor') === 'Smoke Actor'"), true);

    await evaluate("document.querySelector('#actorFilterTv')?.click()");
    await waitFor("document.querySelector('#actor-tv-title') && document.querySelectorAll('#actorCreditList button[data-media-id]').length === 1");
    assert.equal(await evaluate('window.__smoke.calls.some(call => call.includes("mediaType=tv"))'), true);
    assert.equal(await evaluate("document.querySelector('#actorFilterAll span').textContent"), '(2)');
    assert.equal(await evaluate("document.querySelector('#actorFilterAll').getAttribute('aria-label')"), '全部 2 部');
    await evaluate("document.querySelector('#actorFilterAll')?.click()");
    await waitFor("document.querySelectorAll('#actorCreditList button[data-media-id]').length === 2");

    await evaluate("document.querySelector('#actorCreditList button[data-media-id=\\\"200\\\"]')?.click()");
    await waitFor("document.querySelector('#showTitle')?.textContent === 'Actor Movie'");
    assert.equal(await evaluate("location.search.includes('id=200') && location.search.includes('type=movie')"), true);
    await waitFor("document.querySelector('#profileFields button[data-actor-name=\\\"Clickable Actor\\\"]')");
    await evaluate("document.querySelector('#profilePanel summary').click()");

    await evaluate("document.querySelector('#profileFields button[data-actor-name=\\\"Clickable Actor\\\"]')?.click()");
    await waitFor("document.querySelector('#actorResultsTitle')?.textContent === 'Clickable Actor'");
    assert.equal(await evaluate("window.__smoke.calls.some(call => call.startsWith('/api/tmdb/search?q=Clickable%20Actor'))"), false,
        'cast controls should use their known person ID instead of repeating a name search');
    assert.equal(await evaluate("window.__smoke.calls.some(call => call.includes('q=Clickable%20Actor&id=900'))"), true);
    assert.equal(await evaluate("document.querySelector('#actorResultsArea:not(.hidden)') !== null"), true);
    assert.equal(await evaluate("new URL(location.href).searchParams.get('actor') === 'Clickable Actor'"), true);
    assert.match(await evaluate("document.querySelector('#searchStatus').textContent"), /已找到演员.*Clickable Actor.*已加载 2 \/ 2 部作品/u,
        'direct cast navigation must finish its live loading status');

    await evaluate('history.back()');
    await waitFor("history.state?.kind === 'detail' && new URL(location.href).searchParams.get('id') === '200' && document.querySelector('#resultsArea:not(.hidden) #showTitle')?.textContent === 'Actor Movie' && document.querySelector('#searchStatus').textContent.includes('详情已加载')");
    // Fragment navigation fires popstate too; it must not reload the view.
    const callsBeforeSkipLink = await evaluate('window.__smoke.detailCalls');
    await evaluate("document.querySelector('a[href=\"#mainContent\"]').click()");
    assert.equal(await evaluate('location.hash'), '#mainContent');
    await evaluate('new Promise(resolve => setTimeout(resolve, 300))', { awaitPromise: true });
    await evaluate('history.back()');
    await waitFor("location.hash === ''");
    await evaluate('new Promise(resolve => setTimeout(resolve, 300))', { awaitPromise: true });
    assert.equal(await evaluate('window.__smoke.detailCalls'), callsBeforeSkipLink, 'the skip link must not refetch the current detail');
    assert.equal(await evaluate("document.querySelector('#resultsArea:not(.hidden) #showTitle')?.textContent"), 'Actor Movie');
    await evaluate('history.back()');
    await waitFor("history.state?.kind === 'actor' && new URL(location.href).searchParams.get('actor') === 'Smoke Actor' && document.querySelector('#actorResultsArea:not(.hidden) #actorResultsTitle')?.textContent === 'Smoke Actor' && document.querySelectorAll('#actorCreditList button[data-media-id]').length === 2");
    await evaluate('history.back()');
    await waitFor("history.state?.kind === 'home' && location.search === '' && document.querySelector('#actorResultsArea')?.classList.contains('hidden') && document.querySelector('#resultsArea')?.classList.contains('hidden') && document.querySelector('#searchInput')?.value === ''");
}

async function runSameUrlHistoryFlow() {
    await command('Page.navigate', { url: baseUrl });
    await search('Test Movie');
    await assertSearchReady('Test Movie');
    const firstEntry = await evaluate('history.state.entryId');
    const firstUrl = await evaluate('location.href');
    await evaluate("document.querySelector('#searchInput').form.requestSubmit()");
    await waitFor(`history.state.entryId !== ${JSON.stringify(firstEntry)}`);
    await waitFor("document.querySelector('#searchStatus').textContent.includes('详情已加载')");
    assert.equal(await evaluate('location.href'), firstUrl);
    await evaluate("document.querySelector('#searchInput').value = ''; document.querySelector('#searchInput').form.requestSubmit()");
    // An empty search keeps the page it was typed on.
    await waitFor("document.querySelector('#searchStatus').textContent.includes('当前页面已保留')");
    assert.equal(await evaluate("document.querySelector('#errorState').classList.contains('hidden') && !document.querySelector('#resultsArea').classList.contains('hidden')"), true,
        'an empty search must not replace a result page with an error');
    await evaluate('history.back()');
    await waitFor("!document.querySelector('#resultsArea').classList.contains('hidden') && document.querySelector('#errorState').classList.contains('hidden')");
    assert.equal(await evaluate('history.state.entryId'), firstEntry);
    assert.equal(await evaluate("document.querySelector('#showTitle').textContent"), 'Test Movie');
}

async function runExactActorIntentFlow() {
    await command('Page.navigate', { url: baseUrl });
    await search('Overlapping Actor');
    await waitFor("document.querySelector('#actorResultsTitle')?.textContent === 'Overlapping Actor'");
    assert.equal(await evaluate("document.querySelectorAll('#actorCreditList button[data-media-id=\\\"332\\\"]').length"), 1);
    assert.equal(await evaluate("document.querySelector('#resultsArea').classList.contains('hidden')"), true);
    assert.equal(await evaluate('window.__smoke.detailCalls'), 0, 'a documentary containing an actor name must not open as the result');
    assert.equal(await evaluate("new URL(location.href).searchParams.get('person')"), '930');

    await command('Page.navigate', { url: baseUrl });
    await search('Exact Title Actor');
    await assertSearchReady('Exact Title Actor');
    assert.equal(await evaluate("window.__smoke.calls.some(call => call.startsWith('/api/tmdb/person'))"), false,
        'an exact title keeps title intent even when an actor shares its name');

    // Restoring a shared actor link that resolves to a title replaces its entry;
    // pushing would make Back restore the same link and push it again.
    await command('Page.navigate', { url: baseUrl });
    await waitFor("history.state?.kind === 'home'");
    await command('Page.navigate', { url: `${baseUrl}?actor=Exact%20Title%20Actor` });
    await waitFor("history.state?.kind === 'detail' && new URL(location.href).searchParams.has('id')");
    await evaluate('history.back()');
    await waitFor("history.state?.kind === 'home' && location.search === ''");
}

async function runPrefetchedFollowUpFlow() {
    await command('Page.navigate', { url: baseUrl });
    await search('Prefetched Movie');
    await assertSearchReady('Prefetched Canonical Movie');
    await waitFor("document.querySelector('#searchStatus').textContent.includes('详情已加载')");
    assert.equal(await evaluate("window.__smoke.calls.some(call => call.startsWith('/api/tmdb/detail'))"), false,
        'the embedded detail replaces the detail request');
    await waitFor("window.__smoke.calls.some(call => call.startsWith('/api/wiki/zh?q=Prefetched%20Canonical%20Movie'))");

    await command('Page.navigate', { url: baseUrl });
    await search('Prefetched Actor');
    await waitFor("document.querySelector('#actorResultsTitle')?.textContent === 'Prefetched Actor'");
    assert.equal(await evaluate("document.querySelectorAll('#actorCreditList button[data-media-id=\\\"341\\\"]').length"), 1);
    assert.equal(await evaluate("window.__smoke.calls.some(call => call.startsWith('/api/tmdb/person'))"), false,
        'the embedded person answer replaces the person request');
}

async function runActorCandidateFlow() {
    await command('Page.navigate', { url: baseUrl });
    await search('Ambiguous Actor');
    await waitFor("document.querySelector('#actorCandidatePicker:not(.hidden)')");
    assert.equal(await evaluate("document.querySelectorAll('#actorCandidateList button[data-person-id]').length"), 2);
    await evaluate("document.querySelector('#actorCandidateList button[data-person-id=\\\"901\\\"]')?.click()");
    await waitFor("document.querySelector('#actorResultsTitle')?.textContent === 'Ambiguous Actor'");
    assert.equal(await evaluate("document.querySelectorAll('#actorCreditList button[data-media-id=\\\"304\\\"]').length"), 1);
    assert.equal(await evaluate("new URL(location.href).searchParams.get('person')"), '901');
    assert.match(await evaluate("document.querySelector('#searchStatus').textContent"), /已找到演员.*Ambiguous Actor/u,
        'confirming an actor candidate must finish its live loading status');
    const shareUrl = await evaluate('location.href');
    await command('Page.navigate', { url: shareUrl });
    await waitFor("document.querySelectorAll('#actorCreditList button[data-media-id=\\\"304\\\"]').length === 1");
    assert.equal(await evaluate("document.querySelector('#actorCandidatePicker').classList.contains('hidden')"), true);
    assert.equal(await evaluate("window.__smoke.calls.some(call => call.startsWith('/api/tmdb/search'))"), false);
}

// A result that arrives while the visitor is typing a new query leaves the
// focus in the search box.
async function runTypingDuringSearchFlow() {
    await command('Page.navigate', { url: baseUrl });
    await search('Slow Movie');
    await evaluate(`(() => {
        const input = document.querySelector('#searchInput');
        input.focus();
        input.value = 'Slow Movie 2';
        input.dispatchEvent(new Event('input', { bubbles: true }));
    })()`);
    await assertSearchReady('Slow Movie');
    await new Promise(resolve => setTimeout(resolve, 100));
    assert.equal(await evaluate("document.activeElement === document.querySelector('#searchInput')"), true,
        'a late result must not take focus from someone typing');
    await command('Page.navigate', { url: baseUrl });
    await search('Slow Movie');
    await evaluate("document.querySelector('#clearSearch').click()");
    await assertSearchReady('Slow Movie');
    await new Promise(resolve => setTimeout(resolve, 100));
    assert.equal(await evaluate("document.activeElement === document.querySelector('#searchInput')"), true,
        'a late result must not take focus after a user clears the search');

}

// The aggregate module loads beside the forum scan: verified shares with what
// is inside, the ones already listed above removed, and its own retry.
async function runAggregateModuleFlow() {
    const open = async (mode, title, resourceMode = 'large') => {
        await command('Page.navigate', { url: baseUrl });
        await waitFor("document.readyState === 'complete' && history.state?.kind === 'home'");
        await evaluate(`window.__smoke.resourceMode = ${JSON.stringify(resourceMode)}; window.__smoke.aggregateMode = ${JSON.stringify(mode)}; window.__smoke.aggregateCalls = []`);
        await search(title);
        await assertSearchReady(title);
        await evaluate("document.querySelector('#resourcesSection').scrollIntoView({ block: 'start' })");
    };

    await open('verified-duplicate', 'Test Movie');
    await waitFor("document.querySelectorAll('#quarkUrlList .link-item').length > 0");
    await waitFor("document.querySelector('#aggregateList').textContent.includes('提取码：new1')");
    await open('unchecked', 'Test Movie');
    await waitFor("document.querySelectorAll('#aggregateList .link-item').length === 3");
    // What one call could not check is continued once without being asked.
    await waitFor('window.__smoke.aggregateCalls.length === 2');
    assert.match((await evaluate('window.__smoke.aggregateCalls'))[1], /resume=1/);
    await nextFrames();
    assert.equal(await evaluate("!document.getElementById('aggregatePanel').hidden"), true);
    assert.equal(await evaluate("document.getElementById('aggregateCount').textContent"), '3');
    assert.equal(await evaluate("[...document.querySelectorAll('#aggregateList .link-index')].map(node => node.textContent).join()"), '01,02,03');
    const rows = await evaluate("[...document.querySelectorAll('#aggregateList .link-item')].map(row => row.textContent)");
    // The same wording as every other Quark link: reachable, and how much the share holds.
    assert.ok(rows[0].includes('Agg Verified Folder') && rows[0].includes('分享可访问 · 3 项内容') && rows[0].includes('内容匹配'));
    assert.ok(rows[0].includes('内容：Agg Verified Folder') && !rows[0].includes('Agg Verified Folder/') && rows[0].includes('频道 @chan') && rows[0].includes('2025-06-01'));
    assert.ok(rows[1].includes('提取码可用') && rows[1].includes('提取码：Qx9z') && rows[1].includes('盘搜索'));
    assert.ok(rows[2].includes('需要提取码'));
    assert.ok(!rows.some(text => text.includes('Agg Duplicate')), 'a share already listed as a direct link is not repeated');
    const summary = await evaluate("document.getElementById('aggregateSummary').textContent");
    assert.ok(summary.includes('聚合源返回 40 条') && summary.includes('标题匹配 9 条') && summary.includes('核验可用 3 条') && summary.includes('1 条需要提取码') && summary.includes('1 条已在上方其他来源中'));
    assert.ok(summary.includes('失效或已取消 4') && summary.includes('分享者受限 1') && summary.includes('5 条待核验'));
    assert.equal(await evaluate("document.getElementById('aggregateList').closest('#resourcesSection') !== null"), true);
    await evaluate("document.querySelector('#aggregateList .link-item:nth-child(2) .link-copy').click()");
    await waitFor("window.__smoke.copied === 'Qx9z'");

    // A star change rebuilds the aggregate list once, not once per pass, and
    // keeps the pressed star focused.
    await waitFor("document.querySelector('#resourcesStatus').getAttribute('aria-busy') === 'false'");
    await evaluate(`(() => {
        const list = document.getElementById('aggregateList');
        const batches = window.__smoke.aggregateRowBatches = [];
        window.__smoke.aggregateRowObserver = new MutationObserver(records => {
            batches.push(records.reduce((count, record) => count + [...record.addedNodes].filter(node => node.nodeName === 'LI').length, 0));
        });
        window.__smoke.aggregateRowObserver.observe(list, { childList: true });
        const star = list.querySelector('.link-item:nth-child(3) .link-star');
        star.focus();
        star.click();
    })()`);
    await waitFor("window.__smoke.aggregateRowBatches.length > 0 && document.activeElement?.matches('#aggregateList .link-star[aria-pressed=\"true\"]')");
    await evaluate('window.__smoke.aggregateRowObserver.disconnect()');
    assert.equal(await evaluate('window.__smoke.aggregateRowBatches[0]'), 3, 'a star change must render the aggregate rows once');
    await evaluate("document.activeElement.click()");
    await waitFor("document.querySelector('#aggregateList .link-star[aria-pressed=\"true\"]') === null");

    // Opening a result counts in the shared filter bar.
    assert.match(await evaluate("document.getElementById('resourceOpenedSummary').textContent"), /^已打开 0 \/ \d+$/u);

    assert.equal(await evaluate("document.querySelector('#aggregateActions button').textContent"), '继续核验（5 条）');
    await evaluate("document.querySelector('#aggregateActions button').click()");
    await waitFor("window.__smoke.aggregateCalls.length === 3 && document.querySelector('#aggregateActions button') === null");
    assert.ok((await evaluate('window.__smoke.aggregateCalls'))[2].includes('resume=1'));
    assert.equal(await evaluate("document.getElementById('aggregateSummary').textContent.includes('待核验')"), false);
    assert.equal(await evaluate("document.querySelectorAll('#aggregateList .link-item').length"), 3);

    await open('failed-source', 'Test Movie');
    await waitFor("document.querySelector('#aggregateActions button')?.textContent === '重试聚合来源'");
    await evaluate("document.querySelector('#aggregateActions button').click()");
    await waitFor("window.__smoke.aggregateCalls.length === 2 && document.querySelector('#aggregateActions button') === null");
    const retryQuery = (await evaluate('window.__smoke.aggregateCalls'))[1];
    assert.match(retryQuery, /resume=1/);
    assert.doesNotMatch(retryQuery, /refresh=1/);
    assert.equal(await evaluate("document.querySelectorAll('#aggregateList .link-item').length"), 3);

    await open('pending', 'Test Movie');
    await waitFor("document.querySelector('#aggregateList').textContent.includes('有候选分享待核验')");
    assert.equal(await evaluate("document.querySelector('#aggregateList').textContent.includes('都无法访问')"), false);

    await open('stale-error', 'Test Movie');
    await waitFor("window.__smoke.aggregateCalls.length === 2 && document.querySelector('#aggregateActions button')?.textContent.includes('继续核验')");
    await evaluate("document.querySelector('#aggregateActions button').click()");
    await waitFor("document.querySelector('#aggregateSummary').textContent.includes('本次聚合更新失败，显示上次结果')");
    assert.equal(await evaluate("document.querySelectorAll('#aggregateList .link-item').length"), 3);
    await evaluate("document.querySelector('#aggregateActions button').click()");
    await waitFor("window.__smoke.aggregateCalls.length === 4 && !document.querySelector('#aggregateSummary').textContent.includes('本次聚合更新失败')");

    await open('error-then-ok', 'Fresh Movie');
    await waitFor("document.querySelector('#aggregateList')?.textContent.includes('聚合搜索暂时不可用')");
    assert.equal(await evaluate("document.querySelector('#aggregateList button').textContent"), '重试聚合搜索');
    assert.equal(await evaluate("document.querySelector('#resourceList a, #quarkUrlList a') !== null"), true,
        'the forum scan is unaffected by an unavailable aggregate source');
    await evaluate("document.querySelector('#aggregateList button').click()");
    await waitFor("document.querySelectorAll('#aggregateList .link-item').length === 3");

    // A scan retry while the aggregate search is still running waits for that
    // answer instead of starting the same search again.
    await open('held', 'Test Movie', 'alternating');
    await waitFor("window.__smoke.releaseAggregate && window.__smoke.resourceCalls === 1 && document.querySelector('#resourcesNotice button')");
    await evaluate("document.querySelector('#resourcesNotice button').click()");
    await waitFor("window.__smoke.resourceCalls === 2 && document.querySelector('#resourcesStatus').getAttribute('aria-busy') === 'false'");
    assert.equal(await evaluate('window.__smoke.aggregateCalls.length'), 1, 'a scan retry reuses the aggregate request in flight');
    await evaluate('window.__smoke.releaseAggregate()');
    await waitFor("document.querySelectorAll('#aggregateList .link-item').length === 4");
    assert.equal(await evaluate('window.__smoke.aggregateCalls.length'), 1);

    // After the aggregate search failed, a scan retry asks it again.
    await open('error-then-ok', 'Test Movie', 'alternating');
    await waitFor("document.querySelector('#aggregateList')?.textContent.includes('聚合搜索暂时不可用') && document.querySelector('#resourcesNotice button')");
    await evaluate("document.querySelector('#resourcesNotice button').click()");
    await waitFor("window.__smoke.aggregateCalls.length === 2 && document.querySelectorAll('#aggregateList .link-item').length === 4");

    await open('duplicates', 'Test Movie');
    await waitFor("document.querySelector('#aggregateList')?.textContent.includes('都已在上方其他来源中')");
    assert.equal(await evaluate("document.querySelector('#aggregateActions button') === null"), true);

    // A thin answer from the index offers a fresh search.
    await open('thin', 'Fresh Movie');
    await waitFor("document.querySelector('#aggregateActions button')?.textContent === '聚合源返回偏少，重新搜索'");
    assert.ok((await evaluate("document.querySelector('#aggregateList').textContent")).includes('暂未找到'));
    await evaluate("document.querySelector('#aggregateActions button').click()");
    await waitFor("window.__smoke.aggregateCalls.length === 2 && window.__smoke.aggregateCalls[1].includes('refresh=1')");

    await open('', 'Retry Detail Movie');
    await waitFor("document.querySelector('#quarkUrlList a')");
    await new Promise(resolve => setTimeout(resolve, 150));
    assert.equal(await evaluate("document.getElementById('aggregatePanel').hidden"), true, 'a disabled module leaves no empty panel');
}

// Each source lists the Quark links its own posts held; every link is checked
// for reachability, a listed passcode and whether the share holds anything.
async function runSourceColumnsFlow() {
    await command('Page.navigate', { url: baseUrl });
    await waitFor("document.readyState === 'complete' && history.state?.kind === 'home'");
    await evaluate("window.__smoke.resourceMode = 'sources'; window.__smoke.quarkStatusCalls = []");
    await search('Test Movie');
    await assertSearchReady('Test Movie');
    await evaluate("document.querySelector('#resourcesSection').scrollIntoView({ block: 'start' })");
    await waitFor("document.querySelector('#quarkChannelResourceList [data-link-url=\"https://pan.quark.cn/s/tgempty\"] .link-tag-warn')");
    const urls = id => evaluate(`[...document.querySelectorAll('#${id} .link-item')].map(row => row.dataset.linkUrl)`);
    assert.deepEqual(await urls('quarkUrlList'), ['https://pan.quark.cn/s/forum1'], '夸克直链 keeps the forum links');
    assert.deepEqual(await urls('zuidouyinResourceList'), ['https://pan.quark.cn/s/zdy1', 'https://zuidouyin.com/?p=10'],
        'a source column lists its shares, then its posts that held none');
    assert.deepEqual(await urls('quarkChannelResourceList'), ['https://pan.quark.cn/s/tg1', 'https://pan.quark.cn/s/tgempty']);
    const badge = (list, id) => evaluate(`document.querySelector('#${list} [data-link-url="https://pan.quark.cn/s/${id}"] .link-tag-status')?.textContent`);
    assert.equal(await badge('quarkUrlList', 'forum1'), '分享可访问 · 2 项内容');
    assert.equal(await badge('zuidouyinResourceList', 'zdy1'), '提取码可用 · 1 项内容');
    assert.equal(await badge('quarkChannelResourceList', 'tg1'), '分享可访问 · 3 项内容');
    assert.equal(await badge('quarkChannelResourceList', 'tgempty'), '分享可访问 · 无内容');
    assert.ok((await evaluate("document.querySelector('#quarkChannelResourceList .link-item').textContent")).includes('频道 @yunpanx'));
    assert.ok((await evaluate("document.querySelector('#zuidouyinResourceList [data-link-url=\"https://zuidouyin.com/?p=10\"]').textContent")).includes('原帖 · zuidouyin.com'));
    const calls = await evaluate('window.__smoke.quarkStatusCalls');
    assert.ok(calls.every(call => call.content), 'every check also reads the share contents');
    assert.ok(calls.some(call => call.method === 'POST' && call.passcodes.includes('zdy1:Ab12')), 'a listed passcode is posted as JSON');
    assert.ok(calls.every(call => !call.search.includes('pwd=')), 'no passcodes are in request URLs');
    // Desktop: the second row of sources lines up with the first.
    const aligned = await evaluate(`(() => {
        if (window.innerWidth < 1024) return true;
        const left = id => Math.round(document.getElementById(id).closest('section').getBoundingClientRect().left);
        return left('zuidouyinResourceList') === left('quarkUrlList') && left('quarkChannelResourceList') === left('resourceList');
    })()`);
    assert.equal(aligned, true);
    assert.equal(await evaluate("(document.querySelectorAll('#resourcesSection .res-badge').length)"), 6);

    // Starring a channel share keeps it in its own column, not back in 夸克直链.
    await evaluate("document.querySelector('#quarkChannelResourceList [data-link-url=\"https://pan.quark.cn/s/tg1\"] .link-star').click()");
    await waitFor("document.querySelector('#quarkChannelResourceList [data-link-url=\"https://pan.quark.cn/s/tg1\"] .link-star')?.getAttribute('aria-pressed') === 'true'");
    assert.deepEqual(await urls('quarkUrlList'), ['https://pan.quark.cn/s/forum1']);
    const filterBy = key => evaluate(`document.querySelector('[data-resource-filter="${key}"]').click()`);
    await filterBy('starred');
    assert.deepEqual(await urls('quarkUrlList'), []);
    assert.deepEqual(await urls('quarkChannelResourceList'), ['https://pan.quark.cn/s/tg1']);
    await filterBy('available');
    assert.deepEqual(await urls('quarkChannelResourceList'), ['https://pan.quark.cn/s/tg1']);
    assert.deepEqual(await urls('quarkUrlList'), ['https://pan.quark.cn/s/forum1']);
    await filterBy('all');
    await evaluate("document.querySelector('#quarkChannelResourceList [data-link-url=\"https://pan.quark.cn/s/tg1\"] .link-star').click()");
    await waitFor("document.querySelector('#quarkChannelResourceList [data-link-url=\"https://pan.quark.cn/s/tg1\"] .link-star')?.getAttribute('aria-pressed') === 'false'");
}

async function runDeepLinkFlow() {
    await command('Page.navigate', { url: `${baseUrl}?id=109&type=movie&title=Wrong%20Title` });
    await waitFor("window.__smoke?.detailCalls === 1");
    assert.equal(await evaluate("window.__smoke.calls.some(call => /wiki|douban|omdb|resource/.test(call))"), false,
        'unverified URL titles must not initiate supplementary searches');
    await assertSearchReady('Canonical Movie');
    await waitFor("document.querySelector('#posterStatus').getAttribute('aria-busy') === 'false'");
    assert.equal(await evaluate("document.querySelector('#tmdbOverview').textContent"), 'A browser smoke test detail.');
    assert.equal(await evaluate("document.querySelector('#wikiSummary').textContent.includes('中文烟测简介')"), true);
    assert.equal(await evaluate("new URL(location.href).searchParams.get('title')"), 'Canonical Movie');
    assert.equal(await evaluate("document.querySelector('#searchInput').value"), 'Canonical Movie');
    await evaluate("document.querySelector('#resultsArea [data-share-current]').click()");
    assert.equal(await evaluate('window.__smoke.copied'), await evaluate('location.href'));
    await waitFor('window.__smoke.resourceCalls === 1');
    const calls = await evaluate('window.__smoke.calls');
    assert.ok(calls.some(call => call.includes('/api/wiki/zh?q=Canonical%20Movie')));
    assert.ok(calls.some(call => call.includes('/api/resource?q=Canonical%20Movie&id=')));
    assert.equal(calls.some(call => call.includes('Wrong%20Title')), false);
}

async function runDesktopReducedMotionFlow() {
    await command('Emulation.setDeviceMetricsOverride', { width: 1280, height: 900, deviceScaleFactor: 1, mobile: false });
    await command('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-motion', value: 'reduce' }] });
    await command('Page.navigate', { url: baseUrl });
    await search('Test Movie');
    await assertSearchReady('Test Movie');
    assert.equal(await evaluate("getComputedStyle(document.querySelector('#resultsArea .fade-up')).animationName"), 'none');
    await assertResultLayout(true);
}

// Opening a link numbers and marks it; "只看未打开" hides it but keeps the
// other links' numbers.
async function assertOpenedLinkFilter() {
    await evaluate("localStorage.removeItem('iplay_opened_links'); localStorage.removeItem('iplay_opened_link_counts_v1'); localStorage.removeItem('iplay_resource_filter')");
    await waitFor("document.querySelectorAll('#quarkUrlList .link-index').length >= 2");
    const before = await evaluate("[...document.querySelectorAll('#quarkUrlList .link-index')].map(node => node.textContent)");
    assert.deepEqual(before.slice(0, 2), ['01', '02']);
    await evaluate(`(() => {
        const otherPage = document.createElement('iframe');
        otherPage.hidden = true;
        document.body.appendChild(otherPage);
        const link = document.querySelector('#quarkUrlList .link-item a');
        otherPage.contentWindow.localStorage.setItem('iplay_opened_links', JSON.stringify([link.href]));
        otherPage.remove();
    })()`);
    await waitFor("document.querySelector('#quarkUrlList .link-opened')?.textContent === '已打开 1 次'");
    const accentBefore = await evaluate("getComputedStyle(document.querySelector('#quarkUrlList .link-index')).backgroundColor");
    await evaluate(`(() => {
        const link = document.querySelector('#quarkUrlList .link-item a');
        link.addEventListener('click', event => event.preventDefault(), { once: true });
        link.click();
        link.dispatchEvent(new MouseEvent('auxclick', { button: 1, bubbles: true }));
    })()`);
    await waitFor("document.querySelector('#quarkUrlList .link-opened')?.textContent === '已打开 3 次'");
    assert.notEqual(await evaluate("getComputedStyle(document.querySelector('#quarkUrlList .link-index')).backgroundColor"), accentBefore);
    assert.equal(await evaluate("JSON.parse(localStorage.getItem('iplay_opened_link_counts_v1'))[0][1]"), 3);
    assert.match(await evaluate("document.getElementById('resourceOpenedSummary').textContent"), /^已打开 1 \/ \d+$/u);
    assert.match(await evaluate("document.querySelector('#scoreShortcut').textContent"), /iPlay 推荐/);
    await evaluate("document.querySelector('[data-resource-filter=\"unopened\"]').click()");
    await waitFor("document.querySelector('#quarkUrlList .link-index')?.textContent === '02'");
    assert.equal(await evaluate("document.querySelector('[data-resource-filter=\"unopened\"]').getAttribute('aria-pressed')"), 'true');
    await evaluate("document.querySelector('[data-resource-filter=\"all\"]').click()");
    await evaluate(`(() => {
        const otherPage = document.createElement('iframe');
        otherPage.hidden = true;
        document.body.appendChild(otherPage);
        const storage = otherPage.contentWindow.localStorage;
        const key = 'iplay_opened_links';
        // v1.0.61 filters out non-string entries before rewriting the history.
        const olderMarks = JSON.parse(storage.getItem(key)).filter(value => typeof value === 'string');
        storage.setItem(key, JSON.stringify([...olderMarks, 'https://pan.quark.cn/s/other-work']));
        otherPage.remove();
    })()`);
    await waitFor("JSON.parse(localStorage.getItem('iplay_opened_links')).includes('https://pan.quark.cn/s/other-work')");
    await waitFor("document.querySelector('#quarkUrlList .link-opened')?.textContent === '已打开 3 次'");
    await evaluate("document.getElementById('resourceClearOpened').click()");
    await waitFor("document.querySelectorAll('#quarkUrlList .is-opened').length === 0");
    assert.deepEqual(await evaluate("JSON.parse(localStorage.getItem('iplay_opened_links'))"), ['https://pan.quark.cn/s/other-work']);
    assert.deepEqual(await evaluate("JSON.parse(localStorage.getItem('iplay_opened_link_counts_v1')).filter(([url]) => url)"), [['https://pan.quark.cn/s/other-work', 1]]);
    await evaluate("localStorage.removeItem('iplay_opened_links'); localStorage.removeItem('iplay_opened_link_counts_v1'); localStorage.removeItem('iplay_resource_filter')");
}

async function runActorCandidateRaceFlow() {
    await command('Page.navigate', { url: baseUrl });
    await search('Racing Actor');
    await waitFor("document.querySelector('#actorCandidatePicker:not(.hidden)')");
    await evaluate(`(() => {
        document.querySelector('#actorCandidateList button[data-person-id="911"]')?.click();
        document.querySelector('#actorCandidateList button[data-person-id="912"]')?.click();
    })()`);
    await waitFor("document.querySelector('#actorResultsTitle')?.textContent === 'Fast Choice'");
    await new Promise(resolve => setTimeout(resolve, 300));
    assert.equal(await evaluate("document.querySelector('#actorResultsTitle')?.textContent"), 'Fast Choice');
    assert.equal(await evaluate("document.querySelectorAll('#actorCreditList button[data-media-id=\"312\"]').length"), 1);
}

async function runActorPaginationFlow() {
    await command('Page.navigate', { url: baseUrl });
    await search('Paged Actor');
    await waitFor("document.querySelector('#actorResultsArea:not(.hidden)')");
    assert.equal(await evaluate("document.querySelectorAll('#actorCreditList button[data-media-id]').length"), 2);
    assert.equal(await evaluate("document.querySelector('#actorLoadMore:not(.hidden)') !== null"), true);
    await evaluate("window.__smoke.initialActorCards = Array.from(document.querySelectorAll('#actorCreditList button[data-media-id]'))");
    await evaluate("document.querySelector('#actorLoadMore')?.click()");
    await waitFor("document.querySelectorAll('#actorCreditList button[data-media-id]').length === 3");
    assert.equal(await evaluate("window.__smoke.initialActorCards.every(card => card.isConnected && document.querySelector('#actorCreditList').contains(card))"), true,
        'pagination must preserve existing cards, image state and listeners instead of rebuilding the whole filmography');
    assert.deepEqual(await evaluate("Array.from(document.querySelectorAll('#actorCreditList h3')).map(heading => heading.id)"), ['actor-tv-title', 'actor-movie-title'],
        'a TV group introduced by a later page must still precede the existing movie group');
    assert.equal(await evaluate("document.querySelector('#actor-tv-title span').textContent"), '1 / 1');
    assert.equal(await evaluate("document.querySelector('#actor-movie-title span').textContent"), '2 / 2');
    assert.equal(await evaluate("document.querySelector('#actorLoadMore.hidden') !== null"), true);

    await evaluate("document.querySelector('#actorFilterMovie')?.click()");
    await waitFor("document.querySelector('#actorLoadMore')?.textContent.includes('重试')");
    assert.equal(await evaluate("document.querySelectorAll('#actorCreditList button[data-media-id]').length"), 0);
    await evaluate("document.querySelector('#actorLoadMore')?.click()");
    await waitFor("document.querySelectorAll('#actorCreditList button[data-media-id]').length === 2");
    assert.equal(await evaluate("document.querySelector('#actorLoadMore.hidden') !== null"), true);
}

async function runMediumActorFlow() {
    await command('Page.navigate', { url: baseUrl });
    await search('Medium Actor');
    await waitFor("document.querySelector('#actorCandidatePicker:not(.hidden)')");
    assert.equal(await evaluate("document.querySelector('#errorState.hidden') !== null"), true);
    await evaluate("document.querySelector('#actorCandidateList button[data-person-id=\"915\"]').click()");
    await waitFor("document.querySelector('#actorResultsArea:not(.hidden)')");
    assert.equal(await evaluate("document.querySelector('#actorResultsTitle').textContent"), 'Medium Actor Match');
    assert.match(await evaluate("document.querySelector('#searchStatus').textContent"), /已找到演员.*Medium Actor Match.*已加载 1 \/ 1 部作品/u);
}

async function runActorFilterRaceFlow() {
    await command('Page.navigate', { url: baseUrl });
    await search('Filter Race Actor');
    await waitFor("document.querySelector('#actorResultsArea:not(.hidden)')");
    await evaluate("document.querySelector('#actorFilterTv').click(); document.querySelector('#actorFilterMovie').click()");
    await new Promise(resolve => setTimeout(resolve, 350));
    assert.equal(await evaluate("document.querySelector('#actorFilterMovie').getAttribute('aria-pressed')"), 'true');
    assert.equal(await evaluate("document.querySelector('#actorCreditList').getAttribute('aria-busy')"), 'true',
        'the cancelled TV response must not finish the newer movie load');
    // The previous filter's cards stay, dimmed, until the new list arrives.
    assert.equal(await evaluate("document.querySelector('#actorCreditList').classList.contains('is-refreshing')"), true);
    await waitFor("document.querySelector('#actorCreditList').getAttribute('aria-busy') === 'false' && document.querySelector('#actorCreditList button[data-media-id=\"317\"]')");
    assert.equal(await evaluate("document.querySelector('#actorCreditList').classList.contains('is-refreshing')"), false);
    assert.equal(await evaluate("document.querySelector('#actorCreditList button[data-media-id=\"316\"]') === null"), true);
    assert.equal(await evaluate("document.querySelector('#actorCreditList').getAttribute('aria-busy')"), 'false');
}

async function runResourceRetryPreservationFlow() {
    await command('Page.navigate', { url: baseUrl });
    await waitFor("document.readyState === 'complete' && history.state?.kind === 'home'");
    await evaluate("window.__smoke.resourceMode = 'recovery'");
    await search('Test Movie');
    await assertSearchReady('Test Movie');
    await evaluate("document.querySelector('#resourcesSection').scrollIntoView({ block: 'start' })");
    await waitFor("document.querySelector('#resourcesNotice button') && window.__smoke.resourceCalls === 1");
    await evaluate("Array.from(document.querySelectorAll('#quarkUrlList button')).find(button => button.textContent.startsWith('显示更多')).click()");
    assert.equal(await evaluate("document.querySelectorAll('#quarkUrlList a').length"), 8);

    await evaluate("document.querySelector('#resourcesNotice button').click()");
    await waitFor('window.__smoke.resourceCalls === 2');
    assert.equal(await evaluate("document.querySelector('#resourceList a')?.getAttribute('href')"), 'https://resource.example/retained',
        'resource completion must keep usable source cards visible while loading');
    assert.equal(await evaluate("document.querySelector('#quarkUrlList a')?.getAttribute('href')"), 'https://pan.quark.cn/s/retained');
    assert.equal(await evaluate("document.querySelector('#resourcesNotice button')?.disabled"), true,
        'completion cannot be submitted repeatedly while the request is pending');
    await evaluate("document.querySelector('#quarkUrlList .link-copy').click()");
    await waitFor("window.__smoke.copied === 'keep'");

    await waitFor("document.querySelector('#resourcesStatus').getAttribute('aria-busy') === 'false'");
    assert.match(await evaluate("document.querySelector('#resourcesStatus').textContent"), /失败.*保留/);
    assert.equal(await evaluate("document.querySelector('#quarkUrlList a')?.getAttribute('href')"), 'https://pan.quark.cn/s/retained',
        'a failed completion must not remove already-extracted share links');
    assert.equal(await evaluate("document.querySelectorAll('#quarkUrlList a').length"), 8,
        'a failed completion must preserve the expanded resource list');
    await evaluate("document.querySelector('#resourcesNotice button').click()");
    await waitFor("window.__smoke.resourceCalls === 3 && document.querySelector('#resourcesNotice').classList.contains('hidden')");
    assert.equal(await evaluate("document.querySelector('#resourcesStatus').textContent"), '资源扫描完成，暂无新增');
}

async function runFreshResourceCacheFlow() {
    await command('Page.navigate', { url: baseUrl });
    await waitFor("document.readyState === 'complete' && history.state?.kind === 'home'");
    await evaluate(`(() => {
        window.__smoke.resourceMode = 'cached-refresh';
        // Incomplete only because a forum post is restricted to replies.
        const fresh = { resources: [], wpzysResources: [], partial: true,
            quarkUrls: [{ title: 'Fresh share', url: 'https://pan.quark.cn/s/fresh-one' }],
            resourceMeta: { partial: true, providers: { by669: 'ok', wpzys: 'ok' }, providerIssues: {}, scannedAt: Date.now() - 60000,
                selectedPages: 2, attemptedPages: 2, failedPages: 1, restrictedPages: 1, loginRequiredPages: 0 } };
        window.__smoke.cachedResources = fresh;
    })()`);
    await search('Test Movie');
    await assertSearchReady('Test Movie');
    await evaluate("document.querySelector('#resourcesSection').scrollIntoView({ block: 'start' })");
    await waitFor("document.querySelector('#quarkUrlList [data-link-url]')?.dataset.linkUrl === 'https://pan.quark.cn/s/fresh-one'");
    await new Promise(resolve => setTimeout(resolve, 400));
    assert.equal(await evaluate('window.__smoke.resourceCalls'), 0, 'a complete scan from a minute ago is not repeated');
    await evaluate('window.__smoke.cachedResources = undefined; window.__smoke.resourceMode = undefined');
}

async function runResourceCacheAndQuarkStatusFlow() {
    await command('Page.navigate', { url: baseUrl });
    await waitFor("document.readyState === 'complete' && history.state?.kind === 'home'");
    await evaluate("window.__smoke.resourceMode = 'cached-refresh'");
    await search('Test Movie');
    await assertSearchReady('Test Movie');
    await evaluate("document.querySelector('#resourcesSection').scrollIntoView({ block: 'start' })");
    await waitFor("window.__smoke.releaseResourceRefresh && window.__smoke.releaseQuarkChecks");
    assert.equal(await evaluate("document.querySelectorAll('#quarkUrlList a').length"), 3);
    assert.equal(await evaluate("document.querySelector('#resourcesStatus').textContent.includes('先显示上次')"), true);
    assert.equal(await evaluate("document.querySelectorAll('#resourcesSection .link-tag-new').length"), 0);
    assert.equal(await evaluate("document.querySelectorAll('#quarkUrlList .link-tag-unavailable:not([hidden])').length"), 0);

    await evaluate("window.__smoke.releaseQuarkChecks()");
    await waitFor("document.querySelector('#quarkUrlList .link-tag-unavailable:not([hidden])')?.textContent === '分享已删除'");
    await waitFor("document.querySelector('[data-link-url=\"https://pan.quark.cn/s/still-present\"] .link-tag-status')?.textContent === '未能确认'");
    assert.match(await evaluate("document.querySelector('[data-link-url=\"https://pan.quark.cn/s/protected\"]').textContent"), /需要提取码.*频道 @Quark_Movies/s);
    const copy = "document.querySelector('#quarkUrlList [data-link-url=\"https://pan.quark.cn/s/still-present\"] .link-copy')";
    await evaluate(copy + '.focus(); window.__smoke.releaseResourceRefresh()');
    await waitFor("document.querySelector('#resourcesStatus').textContent.includes('本次新增 3 条')");
    assert.equal(await evaluate('document.activeElement === ' + copy), true);
    // Check results never move rows while the keyboard focus is in the list;
    // the new order is applied once it leaves.
    await new Promise(resolve => setTimeout(resolve, 900));
    assert.equal(await evaluate('document.activeElement === ' + copy), true, 'a background re-rank keeps the focused control');
    await command('Input.dispatchMouseEvent', { type: 'mouseMoved', x: 1, y: 1 });
    await evaluate('document.activeElement.blur()');
    await waitFor("document.querySelector('#quarkUrlList [data-link-url]')?.dataset.linkUrl === 'https://pan.quark.cn/s/protected'");
    assert.equal(await evaluate("document.querySelectorAll('#resourcesSection .link-tag-new').length"), 3);
    await waitFor("document.querySelector('#quarkUrlList .link-tag-unavailable:not([hidden])')?.textContent === '分享已取消'");
    await waitFor("document.querySelector('[data-link-url=\"https://pan.quark.cn/s/still-present\"] .link-tag-unavailable')?.textContent === '分享已过期'");
    assert.equal(await evaluate("document.querySelector('[data-link-url=\"https://pan.quark.cn/s/protected\"] .link-tag-unavailable')"), null);
    await waitFor("document.querySelector('[data-link-url=\"https://pan.quark.cn/s/protected\"] .link-tag-status')?.textContent === '提取码可用'");
    assert.equal(await evaluate("window.__smoke.quarkCheckedIds.filter(id => id === 'prior-gone').length"), 1);

    const queries = await evaluate("window.__smoke.requestOptions.filter(call => ['/api/resource/cache', '/api/resource'].includes(call.path))");
    assert.deepEqual(queries, [
        { path: '/api/resource/cache', refresh: null, cache: 'no-store' },
        { path: '/api/resource', refresh: '1', cache: 'no-store' }
    ]);

    await evaluate("document.querySelector('#searchForm').requestSubmit()");
    await waitFor("window.__smoke.resourceCalls === 2 && document.querySelector('#resourcesNotice button')");
    assert.match(await evaluate("document.querySelector('#resourcesNotice').textContent"), /资源刷新失败/);
    assert.equal(await evaluate("document.querySelectorAll('#quarkUrlList a').length"), 4);
    await evaluate(copy + '.click()');
    await waitFor("window.__smoke.copied === 'keep'");
    await evaluate("document.querySelector('#resourcesNotice button').click()");
    await waitFor("window.__smoke.resourceCalls === 3 && document.querySelector('#resourcesStatus').textContent.includes('暂无新增')");
    await evaluate(copy + ".focus(); document.querySelector('#resourcesNotice button').click()");
    await waitFor("window.__smoke.resourceCalls === 4 && !document.querySelector('#quarkUrlList a')");
    assert.equal(await evaluate("document.activeElement === document.querySelector('#quarkUrlList li')"), true);
}

async function runCachedResourceDetailRetryFlow() {
    await command('Page.navigate', { url: baseUrl });
    await waitFor("document.readyState === 'complete' && history.state?.kind === 'home'");
    await evaluate("window.__smoke.resourceMode = 'cached-detail-retry'");
    await search('Retry Detail Movie');
    await waitFor("document.querySelector('#dataNotice button')?.textContent === '重试详情'");
    await evaluate("document.querySelector('#resourcesSection').scrollIntoView({ block: 'start' })");
    await waitFor("window.__smoke.resourceCalls === 1 && document.querySelector('#quarkUrlList a')");
    await evaluate("document.querySelector('#dataNotice button').click()");
    await waitFor("document.querySelector('#quarkUrlList .link-tag-new')?.textContent === '本次新增'");
    assert.equal(await evaluate('window.__smoke.firstScanAborted'), true);
    assert.equal(await evaluate('window.__smoke.resourceCalls'), 2);
    assert.equal(await evaluate("window.__smoke.calls.filter(call => call.startsWith('/api/resource/cache?')).length"), 1);
    assert.equal(await evaluate("document.querySelector('#quarkUrlList a').href"), 'https://pan.quark.cn/s/resumed');
}

async function runActorIdentityRetryFlow(shared) {
    await command('Page.navigate', { url: `${baseUrl}?actor-retry=1${shared ? '&actor=Ambiguous%20Actor&person=901' : ''}` });
    if (!shared) {
        await search('Ambiguous Actor');
        await waitFor("document.querySelector('#actorCandidatePicker:not(.hidden)')");
        await evaluate("document.querySelector('#actorCandidateList button[data-person-id=\"901\"]').click()");
    }
    await waitFor("document.querySelector('#errorState:not(.hidden)') && window.__smoke.actorSelectionAttempts === 1");
    const callsBeforeRetry = await evaluate('window.__smoke.calls.length');
    await evaluate("document.querySelector('#retrySearchButton').click()");
    await waitFor("document.querySelector('#actorResultsArea:not(.hidden)')");
    assert.equal(await evaluate('window.__smoke.actorSelectionAttempts'), 2);
    assert.equal(await evaluate("document.querySelector('#actorCreditList button[data-media-id=\"304\"]') !== null"), true);
    assert.equal(await evaluate("new URL(location.href).searchParams.get('person')"), '901');
    const retryCalls = await evaluate(`window.__smoke.calls.slice(${callsBeforeRetry})`);
    assert.equal(retryCalls.length, 1, 'selected actor recovery must use a single exact-ID request');
    assert.equal(new URL(retryCalls[0], baseUrl).searchParams.get('id'), '901');
    assert.equal(await evaluate("document.querySelector('#errorState').classList.contains('hidden')"), true);
}

async function runSharedTypeValidationFlow() {
    for (const type of ['book', '']) {
        await command('Page.navigate', { url: `${baseUrl}?id=109&type=${type}&title=Shared%20Title` });
        await waitFor("document.querySelector('#errorState:not(.hidden)')");
        assert.match(await evaluate("document.querySelector('#errorMsg').textContent"), /类型.*无效/);
        assert.deepEqual(await evaluate('window.__smoke.calls'), [], 'invalid explicit media types must never probe another ID namespace');
    }
    await command('Page.navigate', { url: `${baseUrl}?id=109&type=MOVIE&title=Shared%20Title` });
    await assertSearchReady('Canonical Movie');
    assert.equal(await evaluate("new URL(location.href).searchParams.get('type')"), 'movie');
    assert.ok((await evaluate('window.__smoke.calls')).some(call => call.includes('/api/tmdb/detail?id=109&type=movie')));
}

async function runSharedIdentityValidationFlow() {
    for (const person of ['', '0', '-1', '901x', '1234567890123']) {
        await command('Page.navigate', { url: `${baseUrl}?actor=Ambiguous%20Actor&person=${person}` });
        await waitFor("document.readyState === 'complete' && document.querySelector('#errorState:not(.hidden)')");
        assert.deepEqual(await evaluate('window.__smoke.calls'), [], 'an invalid explicit person ID must never fall back to a same-name actor');
        assert.equal(await evaluate("document.querySelector('#errorState:not(.hidden)') !== null"), true);
        assert.match(await evaluate("document.querySelector('#errorMsg').textContent"), /人物.*ID.*无效/);
    }
    for (const id of ['', '0', '-1', '109x', '1234567890123']) {
        await command('Page.navigate', { url: `${baseUrl}?id=${id}&type=movie&title=Shared%20Title` });
        await waitFor("document.querySelector('#errorState:not(.hidden)')");
        assert.match(await evaluate("document.querySelector('#errorMsg').textContent"), /影视.*ID.*无效/);
        assert.deepEqual(await evaluate('window.__smoke.calls'), []);
    }
    await command('Page.navigate', { url: `${baseUrl}?actor=Smoke%20Actor` });
    await waitFor("document.querySelector('#actorResultsArea:not(.hidden)')");
    assert.equal(await evaluate("document.querySelector('#actorResultsTitle').textContent"), 'Smoke Actor', 'legacy name-only actor links remain supported');
    await command('Page.navigate', { url: `${baseUrl}?actor=Ambiguous%20Actor&person=%20901%20` });
    await waitFor("document.querySelector('#actorCreditList button[data-media-id=\"304\"]')");
    assert.equal((await evaluate('window.__smoke.calls')).length, 1, 'valid trimmed person IDs use exact selection');
}

async function runCanonicalEnrichmentFlow() {
    await command('Page.navigate', { url: baseUrl });
    await search('Changing Metadata Movie');
    await assertSearchReady('Changing Metadata Movie');
    assert.equal(await evaluate('window.__smoke.detailResolved'), 0, 'search metadata remains immediately visible');
    await evaluate("document.querySelector('#resourcesSection').scrollIntoView({ block: 'start' })");
    await new Promise(resolve => setTimeout(resolve, 100));
    assert.equal(await evaluate('window.__smoke.resourceCalls'), 0, 'early resource visibility must wait for the confirmed title');
    assert.equal(await evaluate("window.__smoke.calls.some(call => ['/api/wiki/', '/api/douban/', '/api/omdb', '/api/poster'].some(path => call.startsWith(path)))"), false,
        'identity-sensitive enrichment waits for canonical details');
    await assertSearchReady('Canonical Renamed Movie');
    await waitFor("document.querySelector('#wikiStatus').getAttribute('aria-busy') === 'false'");
    const calls = (await evaluate('window.__smoke.calls')).map(call => new URL(call, baseUrl));
    for (const path of ['/api/wiki/zh', '/api/douban/search']) {
        const enrichment = calls.find(url => url.pathname === path);
        assert.equal(enrichment?.searchParams.get('q'), 'Canonical Renamed Movie', path);
    }
    assert.equal(calls.find(url => url.pathname === '/api/wiki/zh')?.searchParams.get('year'), '2025');
    await waitFor("window.__smoke.calls.some(call => call.includes('/api/douban/detail?id=412'))");
    assert.equal(await evaluate("window.__smoke.calls.some(call => call.includes('/api/douban/detail?id=411'))"), false);
    assert.equal(await evaluate("window.__smoke.calls.some(call => call.includes('/api/douban/detail?id=410'))"), false,
        'a same-year title prefix must not receive the confirmed title\'s supplementary rating');
    assert.equal(await evaluate("window.__smoke.calls.some(call => call.includes('/api/poster?'))"), false,
        'confirmed detail posters need no supplementary request');
    assert.equal(await evaluate("document.body.textContent.includes('旧片同名作品简介。')"), false);
    assert.equal(await evaluate("document.body.textContent.includes('详情确认后的新版作品简介。')"), true);
    assert.equal(await evaluate("new URL(location.href).searchParams.get('title')"), 'Canonical Renamed Movie');
    await waitFor('window.__smoke.resourceCalls === 1');
    const resourceCalls = (await evaluate("window.__smoke.calls.filter(call => call.startsWith('/api/resource?'))")).map(call => new URL(call, baseUrl));
    assert.deepEqual(resourceCalls.map(url => url.searchParams.get('q')), ['Canonical Renamed Movie']);
    assert.equal(resourceCalls[0].searchParams.get('id'), '111');
    assert.equal(resourceCalls[0].searchParams.get('type'), 'movie');
    assert.equal(resourceCalls[0].searchParams.get('year'), '2025');
}

async function runSeasonAliasFlow() {
    await command('Page.navigate', { url: baseUrl });
    await waitFor("document.readyState === 'complete' && history.state?.kind === 'home'");
    await search('信号2');
    await waitFor("window.__smoke.calls.some(call => call.includes('/api/tmdb/detail?id=64840&type=tv&season=2'))");
    assert.equal(await evaluate("new URL(location.href).searchParams.get('season')"), '2');

    await command('Page.navigate', { url: baseUrl });
    await search('The Second Signal');
    await waitFor("document.querySelectorAll('#candidateList button').length === 2");
    const labels = await evaluate("Array.from(document.querySelectorAll('#candidateList button'), button => button.textContent)");
    assert.match(labels[0], /2026.*剧集.*第 2 季/);
    assert.match(labels[1], /2020.*电影/);
    await evaluate("document.querySelectorAll('#candidateList button')[1].click()");
    await waitFor("window.__smoke.calls.some(call => call.includes('/api/tmdb/detail?id=752422&type=movie'))");
    assert.equal(await evaluate("new URL(location.href).searchParams.get('season')"), null);
}

async function runSeasonPickerFlow() {
    await command('Page.navigate', { url: baseUrl });
    await waitFor("document.readyState === 'complete' && history.state?.kind === 'home'");
    await evaluate("window.__smoke.resourceMode = 'seasons'");
    await search('多季剧集');
    await waitFor("document.querySelector('#seasonPicker')?.hidden === false && document.querySelector('#moreWorks')?.hidden === false");
    assert.deepEqual(await evaluate("Array.from(document.querySelectorAll('#seasonSelect option'), option => option.textContent)"),
        ['全部季', '第 1 季（8 集）', '第 2 季（8 集）', '第 3 季']);
    const suggested = await evaluate("Array.from(document.querySelectorAll('#moreWorksList .actor-work-title'), title => title.textContent)");
    assert.equal(suggested.length, 5);
    assert.equal(suggested[0], '推荐甲', 'the best match to the preferences comes first');
    assert.equal(suggested.some(title => ['推荐乙', '推荐庚'].includes(title)), false, 'titles the score advises against are left out');
    await evaluate("document.querySelector('#resourcesSection').scrollIntoView({ block: 'start' })");
    await waitFor("document.querySelectorAll('#quarkUrlList .link-item').length === 4");
    await evaluate("const select = document.querySelector('#seasonSelect'); select.value = '2'; select.dispatchEvent(new Event('change', { bubbles: true }))");
    await waitFor("document.querySelector('#quarkUrlList .link-title').textContent === '多季剧集 第二季 4K'");
    assert.deepEqual(await evaluate("Array.from(document.querySelectorAll('#quarkUrlList .link-title'), title => title.textContent)"),
        ['多季剧集 第二季 4K', '多季剧集 1-3季', '多季剧集 高清', '多季剧集 S01 1080P']);
    assert.equal(await evaluate("new URL(location.href).searchParams.get('season')"), '2');
    assert.match(await evaluate("document.querySelector('#workDuration').textContent"), /第 2 季/);
    assert.equal(await evaluate('document.documentElement.scrollWidth <= window.innerWidth'), true, 'the new sections fit a phone');
    await evaluate("document.querySelector('#moreWorksList button').click()");
    await waitFor("new URL(location.href).searchParams.get('id') === '700'");
    assert.equal(await evaluate("new URL(location.href).searchParams.get('season')"), null, 'a season never follows the visitor to another title');
}

async function runMissingSeasonFlow() {
    await command('Page.navigate', { url: `${baseUrl}?id=990099&type=tv&season=2&title=Missing` });
    await waitFor("document.querySelector('#dataNotice[role=alert]')?.textContent.includes('条目不存在')");
    assert.equal(await evaluate("document.querySelector('#dataNotice button')"), null);
    assert.equal(await evaluate('window.__smoke.resourceCalls'), 0);
    await command('Page.navigate', { url: baseUrl });
    await waitFor("history.state?.kind === 'home'");
    await evaluate("localStorage.setItem('iplay_favorites', JSON.stringify([{ id: 118, mediaType: 'tv', title: 'Friends', year: '2024' }]))");
    await command('Page.reload');
    await waitFor("history.state?.kind === 'home' && document.querySelector('#favoriteList button')");
    await search('Friends s99');
    await waitFor("document.querySelector('#dataNotice[role=alert]')?.textContent.includes('未找到第 99 季')");
    const detailCall = (await evaluate("window.__smoke.calls.find(call => call.startsWith('/api/tmdb/detail'))"));
    assert.equal(new URL(detailCall, baseUrl).searchParams.get('season'), '99');
    assert.equal(await evaluate('window.__smoke.resourceCalls'), 0, 'an unverified season must not trigger media enrichments');
    assert.equal(new URL(await evaluate('location.href')).searchParams.get('season'), '99', 'the selected season remains shareable');
    await evaluate("document.querySelector('#favoritesTrigger').click(); document.querySelector('#favoriteList button').click()");
    await waitFor("new URL(location.href).searchParams.get('id') === '118' && !new URL(location.href).searchParams.has('season')");
    await waitFor("window.__smoke.detailCalls === 2 && document.querySelector('#dataNotice').classList.contains('hidden')");
    await evaluate("localStorage.removeItem('iplay_favorites')");
}

async function runAlternatingResourceRetryFlow() {
    await command('Page.navigate', { url: baseUrl });
    await waitFor("document.readyState === 'complete' && history.state?.kind === 'home'");
    await evaluate("window.__smoke.resourceMode = 'alternating'");
    await search('Test Movie');
    await assertSearchReady('Test Movie');
    await evaluate("document.querySelector('#resourcesSection').scrollIntoView({ block: 'start' })");
    await waitFor("document.querySelector('#resourcesNotice button') && window.__smoke.resourceCalls === 1");
    await evaluate("Array.from(document.querySelectorAll('#quarkUrlList button')).find(button => button.textContent.startsWith('显示更多')).click()");
    assert.equal(await evaluate("document.querySelectorAll('#quarkUrlList a').length"), 8);
    await evaluate("document.querySelector('#resourcesNotice button').click()");
    await waitFor("window.__smoke.resourceCalls === 2 && document.querySelector('#resourcesStatus').getAttribute('aria-busy') === 'false'");
    assert.equal(await evaluate("document.querySelector('#resourceList a')?.getAttribute('href')"), 'https://by669.com/retained');
    assert.equal(await evaluate("document.querySelector('#wpzysResourceList a')?.getAttribute('href')"), 'https://wpzy.org/thread-302.htm');
    assert.equal(await evaluate("document.querySelectorAll('#quarkUrlList a').length"), 9, 'partial completion preserves the expanded list');
    assert.equal(await evaluate("document.querySelector('#quarkUrlList a[href=\"https://pan.quark.cn/s/recovered\"]') !== null"), true);
    await evaluate("Array.from(document.querySelectorAll('#quarkUrlList .link-copy')).find(button => button.closest('li')?.textContent.includes('Retained Quark'))?.click()");
    await waitFor("window.__smoke.copied === 'keep'");
}

async function runCanonicalDetailRetryResourceFlow() {
    await command('Page.navigate', { url: baseUrl });
    await waitFor("document.readyState === 'complete' && history.state?.kind === 'home'");
    await evaluate("window.__smoke.resourceMode = 'canonical-retry'");
    await search('Retry Canonical Movie');
    await assertSearchReady('Retry Canonical Movie');
    await waitFor("document.querySelector('#dataNotice button')?.textContent.includes('重试详情')");
    await evaluate("document.querySelector('#resourcesSection').scrollIntoView({ block: 'start' })");
    await waitFor("document.querySelector('#resourceList a')?.getAttribute('href') === 'https://resource.example/old'");
    await evaluate("document.querySelector('#dataNotice button').click()");
    await assertSearchReady('Recovered Canonical Movie');
    await waitFor("document.querySelector('#resourceList a')?.getAttribute('href') === 'https://resource.example/canonical'");
    const queries = (await evaluate("window.__smoke.calls.filter(call => call.startsWith('/api/resource?'))")).map(call => new URL(call, baseUrl).searchParams.get('q'));
    assert.deepEqual(queries, ['Retry Canonical Movie', 'Recovered Canonical Movie']);
    assert.equal(await evaluate("document.querySelector('#resourceList a[href=\"https://resource.example/old\"]') === null"), true);
}

async function runUpdatedPosterFlow() {
    await command('Page.navigate', { url: baseUrl });
    await search('Updated Poster Movie');
    await assertSearchReady('Updated Poster Movie');
    await waitFor('window.__smoke.detailResolved === 1');
    await waitFor("document.querySelector('#searchStatus').textContent.includes('详情已加载')");
    assert.equal(await evaluate("document.querySelector('#showCover').getAttribute('src')"), canonicalPoster, 'confirmed detail poster must replace the search candidate poster');
}

async function runPosterFallbackDetailRaceFlow() {
    await command('Page.navigate', { url: baseUrl });
    await search('Slow Broken Poster Movie');
    await assertSearchReady('Slow Broken Poster Movie');
    await evaluate("document.querySelector('#showCover').dispatchEvent(new Event('error'))");
    await waitFor('window.__smoke.posterCalls === 1');
    await waitFor('window.__smoke.detailResolved === 1');
    await evaluate("document.querySelector('#showCover').dispatchEvent(new Event('error'))");
    await waitFor(`document.querySelector('#showCover').getAttribute('src') === ${JSON.stringify(fallbackPoster)}`);
    assert.equal(await evaluate('window.__smoke.posterCalls'), 1, 'detail repaint must not discard an in-flight verified fallback');
    await command('Page.navigate', { url: baseUrl });
    await search('Fast Broken Poster Movie');
    await assertSearchReady('Fast Broken Poster Movie');
    await evaluate("document.querySelector('#showCover').dispatchEvent(new Event('error'))");
    await waitFor(`document.querySelector('#showCover').getAttribute('src') === ${JSON.stringify(fallbackPoster)}`);
    assert.equal(await evaluate('window.__smoke.detailResolved'), 0);
    await waitFor('window.__smoke.detailResolved === 1');
    assert.equal(await evaluate("document.querySelector('#showCover').getAttribute('src')"), fallbackPoster, 'detail repaint must keep an already-verified fallback for the failed primary image');
}

// 已核验可用 shows only checked links, so it must check the links it hides.
async function runAvailableFilterChecksHiddenLinksFlow() {
    await command('Page.navigate', { url: baseUrl });
    await waitFor("document.readyState === 'complete' && history.state?.kind === 'home'");
    await evaluate("window.__smoke.resourceMode = 'large'");
    await search('Test Movie');
    await assertSearchReady('Test Movie');
    await waitFor("document.querySelectorAll('#quarkUrlList .link-tag-available').length === 6");
    await evaluate("document.querySelector('[data-resource-filter=\"available\"]').click()");
    await waitFor("document.querySelector('#quarkUrlList')?.lastElementChild?.textContent.includes('剩余 94 条')", 15000);
    assert.match(await evaluate("document.querySelector('#resourceList').textContent"), /帖子链接/);
    assert.notEqual(await evaluate("localStorage.getItem('iplay_resource_filter')"), 'available', '已核验可用 is not saved for the next visit');
    await evaluate("document.querySelector('[data-resource-filter=\"all\"]').click()");
}

async function runCompleteResourceVisibilityFlow() {
    await command('Page.navigate', { url: baseUrl });
    await waitFor("document.readyState === 'complete' && history.state?.kind === 'home'");
    await evaluate("window.__smoke.resourceMode = 'large'");
    await search('Test Movie');
    await assertSearchReady('Test Movie');
    await evaluate("document.querySelector('#resourcesSection').scrollIntoView({ block: 'start' })");
    await waitFor("document.querySelector('#quarkUrlList a')");
    for (const [selector, total] of [['#quarkUrlList', 100], ['#resourceList', 20], ['#wpzysResourceList', 20]]) {
        assert.equal(await evaluate(`document.querySelectorAll('${selector} a').length`), 6, 'initial rendering remains bounded');
        await evaluate(`Array.from(document.querySelectorAll('${selector} button')).find(button => button.textContent.startsWith('显示更多')).click()`);
        assert.equal(await evaluate(`document.querySelectorAll('${selector} a').length`), total, 'every returned result must remain accessible');
    }
    assert.equal(await evaluate("document.querySelector('#quarkUrlList a[href=\"https://pan.quark.cn/s/large-99\"]') !== null"), true);
    await evaluate("document.querySelector('#quarkUrlList a[href=\"https://pan.quark.cn/s/large-99\"]').closest('li').querySelector('.link-copy').click()");
    await waitFor("window.__smoke.copied === 'abcd'");
    await assertOpenedLinkFilter();
    const firstUrl = "document.querySelector('#quarkUrlList a')?.href";
    const firstStar = "document.querySelector('#quarkUrlList .link-star')";
    const pinnedUrl = 'https://pan.quark.cn/s/large-99';
    await evaluate(`(() => {
        const button = document.querySelector('#quarkUrlList [data-link-url="${pinnedUrl}"] .link-star');
        button.scrollIntoView({ block: 'center' });
        button.focus();
        button.click();
    })()`);
    await waitFor(firstUrl + " === " + JSON.stringify(pinnedUrl));
    assert.equal(await evaluate(firstStar + ".getAttribute('aria-pressed')"), 'true');
    assert.equal(await evaluate('document.activeElement === ' + firstStar), true, 'pinning keeps focus on the star');
    const focusInView = "document.activeElement.getBoundingClientRect().top >= 0 && document.activeElement.getBoundingClientRect().bottom <= innerHeight";
    await waitFor(focusInView);
    assert.equal(await evaluate("localStorage.getItem('iplay_opened_links')"), null, 'pinning does not open a link');
    const invalidButton = `document.querySelector('#quarkUrlList [data-link-url="${pinnedUrl}"] .link-invalid')`;
    await evaluate(invalidButton + '.focus(); ' + invalidButton + '.click()');
    await waitFor(firstUrl + " === 'https://pan.quark.cn/s/large-0'");
    assert.equal(await evaluate(invalidButton + ".getAttribute('aria-pressed')"), 'true');
    assert.equal(await evaluate("[...document.querySelectorAll('#quarkUrlList .link-item')].at(-1)?.dataset.linkUrl"), pinnedUrl);
    assert.match(await evaluate(invalidButton + ".closest('li').textContent"), /已标记失效/);
    assert.equal(await evaluate('document.activeElement === ' + invalidButton), true);
    assert.deepEqual(await evaluate("JSON.parse(localStorage.getItem('iplay_invalid_links')).map(key => JSON.parse(key)[0])"), ['large-99']);
    await evaluate(invalidButton + '.click()');
    await waitFor(firstUrl + " === " + JSON.stringify(pinnedUrl));
    assert.equal(await evaluate(invalidButton + ".getAttribute('aria-pressed')"), 'false');

    // v1.0.62 and v1.0.63 persisted URL/count pairs in the original key.
    await evaluate("localStorage.setItem('iplay_opened_links', JSON.stringify([['https://pan.quark.cn/s/older-tuple', 7]]))");
    await command('Page.navigate', { url: baseUrl });
    await waitFor("document.readyState === 'complete' && history.state?.kind === 'home'");
    await waitFor("JSON.parse(localStorage.getItem('iplay_opened_links'))?.[0] === 'https://pan.quark.cn/s/older-tuple'");
    assert.deepEqual(await evaluate("JSON.parse(localStorage.getItem('iplay_opened_link_counts_v1')).filter(([url]) => url)"), [['https://pan.quark.cn/s/older-tuple', 7]]);
    await evaluate("window.__smoke.resourceMode = 'large'");
    await search('Test Movie');
    await assertSearchReady('Test Movie');
    await waitFor(firstUrl + " === " + JSON.stringify(pinnedUrl));
    await evaluate(firstStar + '.focus(); ' + firstStar + '.click()');
    await waitFor(firstUrl + " === 'https://pan.quark.cn/s/large-0'");
    assert.equal(await evaluate("document.querySelectorAll('#quarkUrlList a').length"), 6);
    // It can stay on the first page because its link has already been verified.
    await waitFor(`document.activeElement === document.querySelector('#quarkUrlList [data-link-url="${pinnedUrl}"] .link-star')
        || document.activeElement === document.querySelector('#quarkUrlList button[aria-expanded]')`);
    await waitFor(focusInView);
    assert.deepEqual(await evaluate("JSON.parse(localStorage.getItem('iplay_starred_links'))"), []);
    await evaluate(`(() => {
        document.querySelector('#quarkUrlList button[aria-expanded]').click();
        const button = document.querySelector('#quarkUrlList [data-link-url="${pinnedUrl}"] .link-star');
        button.scrollIntoView({ block: 'center' });
        button.focus();
        const tab = document.createElement('iframe');
        tab.hidden = true;
        document.body.append(tab);
        tab.contentWindow.localStorage.setItem('iplay_starred_links', JSON.stringify(['${pinnedUrl}']));
        tab.remove();
    })()`);
    await waitFor(firstUrl + " === " + JSON.stringify(pinnedUrl));
    assert.equal(await evaluate('document.activeElement === ' + firstStar), true);
    await waitFor(focusInView);
    await evaluate(firstStar + '.click()');
    await waitFor(firstUrl + " === 'https://pan.quark.cn/s/large-0'");

    await evaluate(`(() => {
        const setItem = Storage.prototype.setItem;
        Storage.prototype.setItem = function(key, value) {
            if (['iplay_opened_link_counts_v1', 'iplay_starred_links'].includes(key)) {
                throw new DOMException('Test storage quota', 'QuotaExceededError');
            }
            return setItem.call(this, key, value);
        };
        const link = document.querySelector('#quarkUrlList a');
        link.addEventListener('click', event => event.preventDefault());
        link.click();
        link.click();
    })()`);
    await waitFor("document.querySelector('#quarkUrlList .link-opened')?.textContent === '已打开 2 次'");
    await evaluate(firstStar + '.click()');
    await waitFor(firstStar + ".getAttribute('aria-pressed') === 'true'");
    await evaluate(firstStar + '.click()');
    await waitFor(firstStar + ".getAttribute('aria-pressed') === 'false'");
}

async function runUnscannedResourceStatusFlow() {
    await command('Page.navigate', { url: baseUrl });
    await waitFor("document.readyState === 'complete' && history.state?.kind === 'home'");
    await evaluate("window.__smoke.resourceMode = 'unattempted'");
    await search('Test Movie');
    await assertSearchReady('Test Movie');
    await evaluate("document.querySelector('#resourcesSection').scrollIntoView({ block: 'start' })");
    await waitFor('window.__smoke.resourceCalls === 1');
    await waitFor("document.querySelector('#resourcesStatus').textContent.includes('12/13')");
    assert.equal(await evaluate("document.querySelector('#resourcesNotice').classList.contains('hidden')"), true,
        'a fixed scan limit should explain unscanned sources without offering a retry that repeats the same limit');
    await evaluate("Array.from(document.querySelectorAll('#resourceList button')).find(button => button.textContent.startsWith('显示更多')).click()");
    assert.equal(await evaluate("Array.from(document.querySelectorAll('#resourceList a')).some(link => link.href === 'https://by669.org/d/unscanned-12')"), true,
        'sources beyond the detail-page scan limit must remain available as original links');
}

async function assertResultLayout(wide) {
    const state = await evaluate(`(() => {
        const find = id => document.getElementById(id);
        const details = find('workDetails');
        const resources = find('resourcesSection');
        const profile = find('profilePanel');
        const title = find('showTitle').getBoundingClientRect();
        const poster = find('showCover').getBoundingClientRect();
        const direct = find('quarkUrlList').closest('section').getBoundingClientRect();
        const posts = find('resourceList').closest('section').getBoundingClientRect();
        return {
            titleBesidePoster: title.left >= poster.right && title.top >= poster.top - 1 && title.top < poster.bottom,
            resourcesLast: details.nextElementSibling === resources && [find('moreWorks'), null].includes(resources.nextElementSibling),
            detailsAboveResources: details.getBoundingClientRect().bottom <= resources.getBoundingClientRect().top,
            // Desktop keeps the cast and facts open; phones fold them away.
            profileWithSynopsis: details.contains(profile) && profile.open === ${wide},
            directBeforePosts: ${wide} ? direct.right <= posts.left && Math.abs(direct.top - posts.top) < 2 : direct.bottom <= posts.top,
            naturalScroll: ['quarkUrlList', 'resourceList', 'wpzysResourceList'].every(id => getComputedStyle(find(id)).overflowY === 'visible'),
            pageFits: document.documentElement.scrollWidth <= document.documentElement.clientWidth + 1,
            // Desktop shows the three sources as side-by-side columns.
            threeColumns: !${wide} || (() => {
                const forum = find('wpzysResourceList').closest('section').getBoundingClientRect();
                return direct.right <= posts.left && posts.right <= forum.left
                    && Math.abs(direct.top - forum.top) < 2;
            })(),
            // Desktop grid: the poster lines up with the side card's text and
            // the title with the main card's text.
            gridAligned: !${wide} || (() => {
                const textLeft = element => element.getBoundingClientRect().left + Number.parseFloat(getComputedStyle(element).paddingLeft);
                const side = document.querySelector('.score-panel');
                const main = document.querySelector('.work-main');
                return Math.abs(poster.left - textLeft(side)) < 1.5 && Math.abs(title.left - textLeft(main)) < 1.5;
            })()
        };
    })()`);
    assert.deepEqual(state, {
        titleBesidePoster: true, resourcesLast: true, detailsAboveResources: true, profileWithSynopsis: true,
        directBeforePosts: true, naturalScroll: true, pageFits: true, gridAligned: true, threeColumns: true
    });
}

async function runResourceKeyboardAndLongTitleFlow() {
    await command('Page.navigate', { url: baseUrl });
    // This is the first cold document/module navigation; later business-state
    // waits retain their shorter timeout and report application exceptions.
    await waitFor("document.readyState === 'complete' && history.state?.kind === 'home'", 15000);
    await evaluate("window.__smoke.resourceMode = 'long-titles'");
    await search('Test Movie');
    await assertSearchReady('Test Movie');
    await evaluate("document.querySelector('#resourcesSection').scrollIntoView({ block: 'start' })");
    await waitFor("document.querySelectorAll('#quarkUrlList a').length === 6");
    await assertResultLayout(false);
    const layout = await evaluate(`(() => {
        const lists = ['#resourceList', '#wpzysResourceList', '#quarkUrlList'];
        return {
            viewport: document.documentElement.clientWidth,
            pageWidth: document.documentElement.scrollWidth,
            cards: lists.flatMap(selector => Array.from(document.querySelectorAll(selector + ' li a')).map(link => ({
                right: link.getBoundingClientRect().right,
                textRight: link.querySelector('div > div').getBoundingClientRect().right,
                text: link.textContent
            })))
        };
    })()`);
    assert.equal(layout.viewport, 390);
    assert.ok(layout.pageWidth <= layout.viewport + 1, `long release titles must wrap within the ${layout.viewport}px viewport (actual page width ${layout.pageWidth}px)`);
    assert.ok(layout.cards.every(card => card.right <= layout.viewport + 1 && card.textRight <= card.right + 1));
    assert.ok(layout.cards.every(card => card.text.includes('UnbrokenReleaseFilename'.repeat(12))), 'wrapping must preserve the complete title');

    // The scan can finish first: let the synopsis above settle before the
    // scroll positions below are compared.
    await waitFor("document.querySelector('#wikiStatus').getAttribute('aria-busy') === 'false'");
    await evaluate(`(() => {
        const button = Array.from(document.querySelectorAll('#quarkUrlList button')).find(item => item.textContent.startsWith('显示更多'));
        button.scrollIntoView({ block: 'center' });
        button.focus({ preventScroll: true });
    })()`);
    await nextFrames();
    const beforeExpand = await evaluate('scrollY');
    await command('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Enter', code: 'Enter', windowsVirtualKeyCode: 13, text: '\r', unmodifiedText: '\r' });
    await command('Input.dispatchKeyEvent', { type: 'keyUp', key: 'Enter', code: 'Enter', windowsVirtualKeyCode: 13 });
    await waitFor("document.querySelectorAll('#quarkUrlList a').length === 8");
    assert.equal(await evaluate("document.activeElement === document.querySelectorAll('#quarkUrlList a')[6]"), true,
        'keyboard expansion must focus the first newly revealed share');
    const afterExpand = await evaluate('scrollY');
    assert.ok(Math.abs(afterExpand - beforeExpand) <= 1, 'expansion must preserve the current scroll position');
    await command('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Tab', code: 'Tab', windowsVirtualKeyCode: 9 });
    await command('Input.dispatchKeyEvent', { type: 'keyUp', key: 'Tab', code: 'Tab', windowsVirtualKeyCode: 9 });
    assert.equal(await evaluate("document.activeElement === document.querySelectorAll('#quarkUrlList a')[6].closest('li').querySelector('.link-copy')"), true,
        'the next Tab must reach the new share password control in reading order');

    await evaluate("Array.from(document.querySelectorAll('#quarkUrlList button')).find(item => item.textContent === '收起列表').scrollIntoView({ block: 'center' })");
    await nextFrames();
    const collapseTop = await evaluate(`(() => {
        const button = Array.from(document.querySelectorAll('#quarkUrlList button')).find(item => item.textContent === '收起列表');
        button.focus({ preventScroll: true });
        return button.getBoundingClientRect().top;
    })()`);
    await command('Input.dispatchKeyEvent', { type: 'keyDown', key: ' ', code: 'Space', windowsVirtualKeyCode: 32 });
    await command('Input.dispatchKeyEvent', { type: 'keyUp', key: ' ', code: 'Space', windowsVirtualKeyCode: 32 });
    await waitFor("document.querySelectorAll('#quarkUrlList a').length === 6");
    assert.match(await evaluate('document.activeElement.textContent'), /^显示更多/u, 'collapse must return focus to the surviving expansion control');
    // The rebuilt list is shorter: the page must not leave the visitor (and
    // the focused control) far below it.
    const expandTop = await evaluate('document.activeElement.getBoundingClientRect().top');
    assert.ok(Math.abs(expandTop - collapseTop) <= 1, `collapse must keep the list control where it was pressed (${collapseTop}px -> ${expandTop}px)`);

    const togglePoint = await evaluate(`(() => {
        const button = document.activeElement;
        button.scrollIntoView({ block: 'center' });
        const rect = button.getBoundingClientRect();
        return { x: rect.left + rect.width / 2, y: rect.top + rect.height / 2, scroll: scrollY };
    })()`);
    await command('Input.dispatchMouseEvent', { type: 'mousePressed', x: togglePoint.x, y: togglePoint.y, button: 'left', clickCount: 1 });
    await command('Input.dispatchMouseEvent', { type: 'mouseReleased', x: togglePoint.x, y: togglePoint.y, button: 'left', clickCount: 1 });
    await waitFor("document.querySelectorAll('#quarkUrlList a').length === 8");
    assert.ok(Math.abs(await evaluate('scrollY') - togglePoint.scroll) <= 1, 'pointer expansion must not jump to the end of the list');
    assert.notEqual(await evaluate('document.activeElement.textContent'), '收起列表');
    await evaluate(`(() => {
        document.querySelector('#searchInput').focus({ preventScroll: true });
        Array.from(document.querySelectorAll('#quarkUrlList button')).find(button => button.textContent === '收起列表').click();
    })()`);
    assert.equal(await evaluate("document.activeElement === document.querySelector('#searchInput')"), true,
        'an activation without control focus must preserve the existing input focus');
    await evaluate("Array.from(document.querySelectorAll('#quarkUrlList button')).find(button => button.textContent.startsWith('显示更多')).click()");
    assert.equal(await evaluate("document.activeElement === document.querySelector('#searchInput')"), true);
}

async function runDetailRetryPreservesEnrichmentFlow() {
    await command('Page.navigate', { url: baseUrl });
    await search('Retained Enrichment Movie');
    await assertSearchReady('Retained Enrichment Movie');
    await waitFor("document.querySelector('#dataNotice button') && !document.querySelector('#doubanBackupBox').classList.contains('hidden') && document.querySelector('#wikiSummary').textContent.includes('中文烟测简介')");
    const retained = await evaluate("({ synopsis: document.querySelector('#wikiSummary').textContent, score: document.querySelector('#recScore').textContent })");
    await evaluate("document.querySelector('#dataNotice button').click()");
    assert.equal(await evaluate("document.querySelector('#wikiSummary').textContent"), retained.synopsis, 'pending detail retry must preserve the loaded synopsis');
    assert.equal(await evaluate("document.querySelector('#doubanBackupBox').classList.contains('hidden')"), false);
    await waitFor("window.__smoke.detailAttempts[116] === 2 && document.querySelector('#dataNotice button')?.textContent.includes('重试详情')");
    await waitFor("document.querySelector('#wikiStatus').getAttribute('aria-busy') === 'false'");
    assert.equal(await evaluate("document.querySelector('#wikiSummary').textContent"), retained.synopsis, 'failed refreshes retain the prior synopsis');
    assert.equal(await evaluate("document.querySelector('#recScore').textContent"), retained.score);
    assert.equal(await evaluate("document.querySelector('#doubanBackupRating').textContent"), '9.1');
    await evaluate("document.querySelector('#searchInput').value = 'Fresh Movie'; document.querySelector('#searchForm').requestSubmit()");
    await assertSearchReady('Fresh Movie');
    assert.equal(await evaluate("document.querySelector('#doubanBackupBox').classList.contains('hidden')"), true, 'a different work must not inherit the retained rating');
}


async function runDetailRetryRecoveryIdentityFlow() {
    for (const recovery of ['same', 'canonical', 'imdb-conflict']) {
        await command('Page.navigate', { url: baseUrl });
        await search('Retained Enrichment Movie');
        await assertSearchReady('Retained Enrichment Movie');
        await waitFor("document.querySelector('#dataNotice button') && !document.querySelector('#doubanBackupBox').classList.contains('hidden') && document.querySelector('#wikiSummary').textContent.includes('中文烟测简介')");
        await evaluate(`window.__smoke.retentionRecovery = ${JSON.stringify(recovery)}; document.querySelector('#dataNotice button').click()`);
        await waitFor("window.__smoke.detailAttempts[116] === 2 && document.querySelector('#dataNotice').classList.contains('hidden') && document.querySelector('#wikiStatus').getAttribute('aria-busy') === 'false' && document.querySelector('#posterStatus').getAttribute('aria-busy') === 'false'");
        const sameIdentity = recovery === 'same';
        const changedTitle = recovery === 'canonical';
        assert.equal(await evaluate("document.querySelector('#wikiSummary').textContent.includes('中文烟测简介')"), !changedTitle, 'retained synopsis must belong to the confirmed title and year');
        assert.equal(await evaluate("document.querySelector('#doubanBackupBox').classList.contains('hidden')"), !sameIdentity, 'a rating with a conflicting confirmed IMDb ID must be cleared');
        if (changedTitle) assert.equal(await evaluate("document.querySelector('#showTitle').textContent"), 'Recovered Retained Movie');
    }
}


try {
    await runResourceKeyboardAndLongTitleFlow();
    await runAggregateModuleFlow();
    await runSourceColumnsFlow();
    await runTypingDuringSearchFlow();
    await runCompleteResourceVisibilityFlow();
    await runAvailableFilterChecksHiddenLinksFlow();
    await runUnscannedResourceStatusFlow();
    await runActorResponsivePosterFlow();
    await runDetailRetryRecoveryIdentityFlow();
    await runDetailRetryPreservesEnrichmentFlow();
    await runSharedIdentityValidationFlow();
    await runCanonicalEnrichmentFlow();
    await runSeasonAliasFlow();
    await runSeasonPickerFlow();
    await runWeeklyWorksFlow();
    await runMissingSeasonFlow();
    await runAlternatingResourceRetryFlow();
    await runCanonicalDetailRetryResourceFlow();
    await runUpdatedPosterFlow();
    await runPosterFallbackDetailRaceFlow();
    await runResourceRetryPreservationFlow();
    await runFreshResourceCacheFlow();
    await runResourceCacheAndQuarkStatusFlow();
    await runCachedResourceDetailRetryFlow();
    await runActorIdentityRetryFlow(false);
    await runActorIdentityRetryFlow(true);
    await runSharedTypeValidationFlow();
    await runImmediateResourceScanFlow();
    await runWpzyAccessFlow('restricted');
    await runWpzyAccessFlow('login');
    await runStaleSearchFlow();
    await runStaleActorSearchFlow();
    await runEmptyActorFlow();
    await runProgressiveFlow();
    await runDetailRetryFlow();
    await runResourceRetryAfterDetailRetryFlow();
    await runPosterIdentityFlow('tmdb');
    await runExhaustedPosterFlow();
    await runBrokenPosterFlow();
    await runUnsafePosterFlow();
    await runActorFlow();
    await runSameUrlHistoryFlow();
    await runExactActorIntentFlow();
    await runPrefetchedFollowUpFlow();
    await runActorCandidateFlow();
    await runActorCandidateRaceFlow();
    await runActorPaginationFlow();
    await runMediumActorFlow();
    await runActorFilterRaceFlow();
    await runDeepLinkFlow();
    await runDesktopReducedMotionFlow();
    await runFavoriteFromStickyHeaderFlow();
    await runPreferencePanelFlow();
    await runSearchAndFavoritesControlsFlow();
    await runSearchAndFavoritesControlsFlow({ fallback: true });
    await runDesktopSearchPopupFlow();
    await runCastAccessibilityAndFocusFlow();
    await runNarrowDetailFlow();
    await runRecentWorksFlow();
    await runHeroArtworkFlow();
    assert.deepEqual(await evaluate('window.__cspViolations || []'), [], 'the page must not trigger CSP violations');
    assert.deepEqual(browserExceptions, [], 'browser flows must complete without uncaught application exceptions');
    console.log(JSON.stringify({ browserSmoke: 'passed', viewports: ['390x844', '1024x850', '1280x900'], flows: ['recent-works-and-score-shortcut', 'same-url-history-restoration', 'long-resource-titles-and-keyboard-expansion', 'complete-resource-visibility', 'unscanned-resource-status', 'actor-responsive-posters', 'detail-retry-preserves-enrichment', 'detail-retry-recovery-identity', 'shared-identity-validation', 'canonical-enrichment', 'requested-season-validation', 'alternating-provider-retry', 'canonical-detail-retry-resources', 'updated-poster', 'poster-fallback-detail-races', 'resource-retry-preserves-links', 'fresh-resource-cache-skips-rescan', 'resource-cache-refresh-and-quark-status', 'selected-actor-retry', 'shared-actor-retry', 'shared-type-validation', 'immediate-resource-scan-and-rating-visibility', 'resource-partial-retry', 'wpzy-reply-vip-restrictions', 'wpzy-login-maintenance', 'stale-search', 'stale-actor-search', 'empty-actor', 'progressive-detail', 'detail-retry', 'resource-retry-after-detail-retry', 'poster-tmdb-identity', 'broken-poster', 'exhausted-poster', 'unsafe-poster', 'actor-search-and-id-navigation', 'exact-actor-intent', 'prefetched-follow-up', 'actor-candidate-picker-and-reload', 'actor-candidate-race', 'actor-pagination-and-filter-retry', 'medium-actor-confirmation', 'rapid-actor-filter-switch', 'canonical-deep-link-and-sharing', 'desktop-reduced-motion', 'result-layout-order-and-scroll', 'preference-panel-and-csp', 'search-shortcut-clear-and-favorites', 'desktop-search-popup-and-focus', 'cast-accessibility-and-focus', 'hero-artwork-and-ambient-navigation'] }));
} finally {
    socket.close();
}
