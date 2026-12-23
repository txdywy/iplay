/**
 * API 请求封装 - Cloudflare Worker 版本
 */
import { RELEASE_VERSION } from './release.js?v=1.2.1';
import { rememberPasscodeProofs } from './quark.js?v=1.2.1';

const API_BASE = location.hostname === 'localhost' || location.hostname === '127.0.0.1'
    ? 'http://localhost:8787'
    : 'https://iplayw.hackx64.eu.org';
const DEFAULT_TIMEOUT_MS = 12000;
const RESOURCE_TIMEOUT_MS = 18000;
const RESOURCE_CACHE_TIMEOUT_MS = 2500;
// Reading what each share holds takes a second request per share.
const QUARK_CHECK_TIMEOUT_MS = 20000;
// The aggregate search queries a third-party index, then checks each share.
const RESOURCE_AGGREGATE_TIMEOUT_MS = 32000;
const POSTER_TIMEOUT_MS = 18000;
// Successful TMDB answers are briefly browser-cacheable. Tag them by release so
// a new frontend never reuses a response shaped for the previous Worker.
const RELEASE_PARAM = `v=${encodeURIComponent(RELEASE_VERSION)}`;
// A search answer may embed the TMDB answer this page requests next. Serve
// that identical request from memory, as briefly as a browser would cache it.
const PREFETCH_TTL_MS = 300000;
const PREFETCH_MAX_ENTRIES = 8;
const prefetchedResponses = new Map();

function tmdbDetailUrl(id, type, season) {
    let url = `${API_BASE}/api/tmdb/detail?id=${encodeURIComponent(id)}`;
    if (type !== undefined && type !== null) url += `&type=${encodeURIComponent(type)}`;
    if (season !== undefined && season !== null) url += `&season=${encodeURIComponent(season)}`;
    return `${url}&${RELEASE_PARAM}`;
}

function tmdbPersonUrl(query, { personId, offset, limit, mediaType, sort } = {}) {
    const params = [`q=${encodeURIComponent(query)}`];
    if (personId !== undefined && personId !== null) params.push(`id=${encodeURIComponent(personId)}`);
    if (offset !== undefined && offset !== null) params.push(`offset=${encodeURIComponent(offset)}`);
    if (limit !== undefined && limit !== null) params.push(`limit=${encodeURIComponent(limit)}`);
    if (mediaType) params.push(`mediaType=${encodeURIComponent(mediaType)}`);
    if (sort === 'rating') params.push('sort=rating');
    params.push(RELEASE_PARAM);
    return `${API_BASE}/api/tmdb/person?${params.join('&')}`;
}

function isPlainObject(value) {
    return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

function isPrefetchedPerson(value) {
    return isPlainObject(value) && Number.isSafeInteger(value.id) && value.id > 0
        && typeof value.name === 'string' && Boolean(value.name.trim());
}

function rememberPrefetched(prefetched) {
    if (!isPlainObject(prefetched)) return;
    const { detail, person } = prefetched;
    const entries = [];
    if (isPlainObject(detail?.data) && Number.isSafeInteger(detail.id) && detail.id > 0
        && (detail.type === 'movie' || detail.type === 'tv')
        && detail.data.id === detail.id && detail.data.mediaType === detail.type
        && typeof detail.data.title === 'string' && detail.data.title.trim()) {
        // A season search embeds the answer to its "detail&season=N" request.
        const season = Number.isSafeInteger(detail.season) && detail.season > 0 && detail.season <= 99 ? detail.season : undefined;
        entries.push([tmdbDetailUrl(detail.id, detail.type, season), detail.data]);
    }
    if (isPlainObject(person?.data) && typeof person.query === 'string' && person.query.trim()
        && Array.isArray(person.data.credits)
        && (person.data.person === null || isPrefetchedPerson(person.data.person))
        && (!person.data.searchMeta?.ambiguous || (Array.isArray(person.data.personCandidates)
            && person.data.personCandidates.length > 0 && person.data.personCandidates.every(isPrefetchedPerson)))) {
        entries.push([tmdbPersonUrl(person.query), person.data]);
    }
    const expiresAt = Date.now() + PREFETCH_TTL_MS;
    for (const [url, data] of entries) {
        prefetchedResponses.delete(url);
        prefetchedResponses.set(url, { expiresAt, data });
    }
    while (prefetchedResponses.size > PREFETCH_MAX_ENTRIES) {
        prefetchedResponses.delete(prefetchedResponses.keys().next().value);
    }
}

function readPrefetched(url, options = {}) {
    if (options.signal?.aborted) throw new DOMException('Aborted', 'AbortError');
    // A caller explicitly requesting revalidation must reach fetch. Invalidate
    // the local answer as well so a later read cannot resurrect stale data.
    if (['no-store', 'reload', 'no-cache'].includes(options.cache)) {
        prefetchedResponses.delete(url);
        return null;
    }
    if (options.method && options.method.toUpperCase() !== 'GET') return null;
    const entry = prefetchedResponses.get(url);
    if (!entry) return null;
    if (entry.expiresAt <= Date.now()) {
        prefetchedResponses.delete(url);
        return null;
    }
    // Callers extend credit lists in place; each read gets its own copy.
    return structuredClone(entry.data);
}

async function fetchWithTimeout(url, options = {}, timeoutMs = DEFAULT_TIMEOUT_MS) {
    if (options.signal?.aborted) throw new DOMException('Aborted', 'AbortError');
    const controller = new AbortController();
    let timedOut = false;
    const id = setTimeout(() => {
        timedOut = true;
        controller.abort();
    }, timeoutMs);
    let abortListener = null;

    if (options.signal) {
        if (options.signal.aborted) controller.abort();
        else {
            abortListener = () => controller.abort();
            options.signal.addEventListener('abort', abortListener, { once: true });
        }
    }

    try {
        const response = await fetch(url, {
            ...options,
            signal: controller.signal
        });
        if (controller.signal.aborted) throw new DOMException('Aborted', 'AbortError');

        let data;
        try {
            data = await response.json();
        } catch (error) {
            if (controller.signal.aborted || error.name === 'AbortError') throw new DOMException('Aborted', 'AbortError');
            if (!response.ok) {
                const httpError = new Error(`HTTP error! status: ${response.status}`);
                httpError.status = response.status;
                throw httpError;
            }
            // A 200 HTML page (proxy or challenge) must not surface as a raw SyntaxError.
            const invalidError = new Error('数据服务返回了无效响应，请稍后重试');
            invalidError.status = 502;
            throw invalidError;
        }
        if (controller.signal.aborted) throw new DOMException('Aborted', 'AbortError');

        if (!response.ok) {
            const error = new Error(data && data.error ? data.error : `HTTP error! status: ${response.status}`);
            error.status = response.status;
            if (typeof data?.code === 'string') error.code = data.code;
            throw error;
        }
        return data;
    } catch (error) {
        if (error.name === 'AbortError') {
            if (!timedOut && options.signal && options.signal.aborted) {
                throw new DOMException('Aborted', 'AbortError');
            }
            throw new Error('Request timed out. Please try again.', { cause: error });
        }
        throw error;
    } finally {
        clearTimeout(id);
        if (options.signal && abortListener) {
            options.signal.removeEventListener('abort', abortListener);
        }
    }
}

// TMDB limits requests per address, and the Worker shares its addresses with
// others. It already retried for a second or two; a new request a moment later
// usually leaves from another address. Only gateway errors and dropped
// connections are asked again, once.
const TMDB_RETRY_DELAY_MS = 1200;

function pause(delayMs, signal) {
    return new Promise((resolve, reject) => {
        const timer = setTimeout(() => {
            signal?.removeEventListener('abort', cancel);
            resolve();
        }, delayMs);
        function cancel() {
            clearTimeout(timer);
            reject(new DOMException('Aborted', 'AbortError'));
        }
        signal?.addEventListener('abort', cancel, { once: true });
    });
}

async function fetchTmdb(url, options = {}) {
    try {
        return await fetchWithTimeout(url, options);
    } catch (error) {
        const dropped = error instanceof TypeError;
        if (error?.name === 'AbortError' || !(dropped || error?.status === 502 || error?.status === 503)) throw error;
        await pause(TMDB_RETRY_DELAY_MS, options.signal);
        return fetchWithTimeout(url, options);
    }
}

export const TmdbAPI = {
    async search(query, options = {}) {
        const data = await fetchTmdb(`${API_BASE}/api/tmdb/search?q=${encodeURIComponent(query)}&${RELEASE_PARAM}`, options);
        if (isPlainObject(data) && 'prefetched' in data) {
            rememberPrefetched(data.prefetched);
            delete data.prefetched;
        }
        return data;
    },
    async trending(options = {}) {
        return fetchWithTimeout(`${API_BASE}/api/tmdb/trending?${RELEASE_PARAM}`, options);
    },

    async searchPerson(query, options = {}) {
        const {
            personId,
            offset,
            limit,
            mediaType,
            sort,
            ...requestOptions
        } = options;
        const url = tmdbPersonUrl(query, { personId, offset, limit, mediaType, sort });
        return readPrefetched(url, requestOptions) || fetchTmdb(url, requestOptions);
    },
    async getDetail(id, type, options = {}) {
        const { season, ...requestOptions } = options;
        const url = tmdbDetailUrl(id, type, season);
        return readPrefetched(url, requestOptions) || fetchTmdb(url, requestOptions);
    }
};

// The Worker answers 503 while Douban blocks its subject pages. Skip both
// Douban requests for a while instead of waiting on them for every title.
const DOUBAN_UNAVAILABLE_MS = 30 * 60 * 1000;
// Remember the outage across reloads, new tabs and shared links too.
const DOUBAN_UNAVAILABLE_KEY = 'iplay_douban_unavailable_until';
let doubanUnavailableUntil = (() => {
    try {
        const until = Number(window.localStorage.getItem(DOUBAN_UNAVAILABLE_KEY));
        // A clock moved back must not stretch the outage past one window.
        return Number.isFinite(until) ? Math.min(until, Date.now() + DOUBAN_UNAVAILABLE_MS) : 0;
    } catch {
        return 0;
    }
})();

function doubanUnavailableError() {
    const error = new Error('Douban detail temporarily unavailable');
    error.status = 503;
    return error;
}

export const DoubanAPI = {
    isAvailable() {
        return Date.now() >= doubanUnavailableUntil;
    },
    async search(query, options = {}) {
        if (!DoubanAPI.isAvailable()) return [];
        return fetchWithTimeout(`${API_BASE}/api/douban/search?q=${encodeURIComponent(query)}`, options);
    },
    async getDetail(id, options = {}) {
        if (!DoubanAPI.isAvailable()) throw doubanUnavailableError();
        try {
            return await fetchWithTimeout(`${API_BASE}/api/douban/detail?id=${encodeURIComponent(id)}`, options);
        } catch (error) {
            if (error?.status === 503) {
                doubanUnavailableUntil = Date.now() + DOUBAN_UNAVAILABLE_MS;
                try {
                    window.localStorage.setItem(DOUBAN_UNAVAILABLE_KEY, String(doubanUnavailableUntil));
                } catch {
                    // This page still skips Douban until the outage window ends.
                }
            }
            throw error;
        }
    }
};

/**
 * 中文 Wikipedia API (通过 Worker 代理)
 */
export const WikiAPI = {
    async getSummary(query, options = {}) {
        const { mediaType, year, mediaId, ...requestOptions } = options;
        const typeParam = mediaType ? `&type=${encodeURIComponent(mediaType)}` : '';
        const yearParam = year ? `&year=${encodeURIComponent(year)}` : '';
        const idParam = mediaId ? `&id=${encodeURIComponent(mediaId)}` : '';
        try {
            return await fetchWithTimeout(`${API_BASE}/api/wiki/zh?q=${encodeURIComponent(query)}${typeParam}${yearParam}${idParam}&v=${encodeURIComponent(RELEASE_VERSION)}`, requestOptions);
        } catch (e) {
            if (e.name === 'AbortError') throw e;
            console.debug("Wiki zh fetch failed:", e);
            return null;
        }
    }
};

export const ResourceAPI = {
    async search(query, options = {}, { refresh = false, cacheOnly = false, identity = null } = {}) {
        const path = cacheOnly ? '/api/resource/cache' : '/api/resource';
        const refreshParam = refresh && !cacheOnly ? '&refresh=1' : '';
        const identityParams = identity ? [
            `&id=${encodeURIComponent(identity.mediaId)}`,
            `&type=${encodeURIComponent(identity.mediaType)}`,
            `&year=${encodeURIComponent(identity.year || '')}`
        ].join('') : '';
        // The Worker cache is scoped to its current provider credentials. Always
        // reach it so a browser cannot reuse results from a revoked session.
        const requestOptions = { ...options, cache: 'no-store' };
        const data = await fetchWithTimeout(`${API_BASE}${path}?q=${encodeURIComponent(query)}${identityParams}${refreshParam}&${RELEASE_PARAM}`,
            requestOptions, cacheOnly ? RESOURCE_CACHE_TIMEOUT_MS : RESOURCE_TIMEOUT_MS);
        rememberPasscodeProofs(data);
        return data;
    },

    // Quark shares from a public search index, verified on Quark itself.
    async aggregate(query, options = {}, { refresh = false, resume = false, identity = null } = {}) {
        const identityParams = identity ? [
            `&id=${encodeURIComponent(identity.mediaId)}`,
            `&type=${encodeURIComponent(identity.mediaType)}`,
            `&year=${encodeURIComponent(identity.year || '')}`
        ].join('') : '';
        const data = await fetchWithTimeout(`${API_BASE}/api/resource/aggregate?q=${encodeURIComponent(query)}${identityParams}${refresh ? '&refresh=1' : resume ? '&resume=1' : ''}&${RELEASE_PARAM}`,
            { ...options, cache: 'no-store' }, RESOURCE_AGGREGATE_TIMEOUT_MS);
        rememberPasscodeProofs(data);
        return data;
    },

    // `passcodes` ("id:code", or "id:code:proof" when the Worker signed the
    // code) are the codes the page listed; `content` also
    // reads each share's top level so an empty share can be told apart.
    async checkQuarkLinks(ids, options = {}, { passcodes = [], content = false } = {}) {
        if (passcodes.length) {
            return fetchWithTimeout(`${API_BASE}/api/resource/quark-status`, {
                ...options, method: 'POST', cache: 'no-store',
                headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ ids, content, passcodes })
            }, QUARK_CHECK_TIMEOUT_MS);
        }
        const params = new globalThis.URLSearchParams([
            ...ids.map(id => ['id', id]),
            ...(content ? [['content', '1']] : [])
        ]);
        return fetchWithTimeout(`${API_BASE}/api/resource/quark-status?${params}`, { ...options, cache: 'no-store' }, QUARK_CHECK_TIMEOUT_MS);
    }
};

/**
 * 海报专用接口：从 TMDB 获取已确认作品的海报
 */
export const PosterAPI = {
    async getPoster(title, year, options = {}, { refresh = false } = {}) {
        if (!title) return null;
        try {
            const { mediaId, mediaType, imdbId, ...fetchOptions } = options;
            const identityParams = [
                mediaId !== undefined && mediaId !== null ? `&id=${encodeURIComponent(mediaId)}` : '',
                mediaType !== undefined && mediaType !== null ? `&type=${encodeURIComponent(mediaType)}` : '',
                imdbId !== undefined && imdbId !== null ? `&imdb=${encodeURIComponent(imdbId)}` : ''
            ].join('');
            const refreshParam = refresh ? '&refresh=1' : '';
            const requestOptions = refresh ? { ...fetchOptions, cache: 'no-store' } : fetchOptions;
            return await fetchWithTimeout(`${API_BASE}/api/poster?title=${encodeURIComponent(title)}&year=${encodeURIComponent(year || '')}${identityParams}${refreshParam}`, requestOptions, POSTER_TIMEOUT_MS);
        } catch (e) {
            if (e.name === 'AbortError') throw e;
            console.debug("Poster fetch failed:", e);
            return null;
        }
    }
};
