import { createNonVideoCheck } from '../js/non-video.js';
import {
    cacheJson, createDeadline, createHttpError, errorResponse, fetchUpstream, forEachWithConcurrency,
    isDeadlineExpired, isObject, jsonResponse, logErrorMessage, logEvent, readJsonWithLimit,
    releaseUpstreamResponse, remainingDeadlineMs, serveCachedJson, withInFlight
} from './core.js';
import { openAggregateSnapshot } from './aggregate-snapshot.js';
import { probeQuarkShare } from './quark-share.js';
import {
    createResourceTitleMatcher, getResourceTitleContext, isValidQuarkPassword, parseQuarkUrl,
    resourceTitleHasYear, validateResourceRequest
} from './resources.js';
import { titleWithoutFilmPrefix } from './related-titles.js';

/**
 * Aggregated Quark search: a separate module from the forum scan.
 *
 * It queries PanSou and the 盘搜索 public index for Quark shares,
 * keeps the ones whose title names this work and year, then checks
 * each share on Quark itself. Aggregators list many dead links, so only
 * shares that are verifiably reachable are returned, with the passcode check
 * and the share's top-level folder names that show what is inside.
 */

// A public community instance. Self-hosting is easy and more dependable:
// point PANSOU_API_URL at your own. "off" disables that provider.
const DEFAULT_PANSOU_URL = 'https://so.252035.xyz';
const PANSOUSUO_SEARCH_URL = 'https://www.pansousuo.com/api/search';
const PANSOUSUO_SOURCE = 'index:pansousuo';
const PANSOUSUO_TIMEOUT_MS = 8000;
const MAX_PANSOUSUO_BYTES = 512 * 1024;
const MAX_PANSOUSUO_QUERY_LENGTH = 60;
// The community instance sometimes stalls. A second, narrower attempt (the
// Telegram channels alone answer in about two seconds) rescues most stalls.
const PANSOU_ATTEMPT_TIMEOUT_MS = 7000;
const TOTAL_TIMEOUT_MS = 28000;
// Quark is slow from the edge on some days; the module has a long deadline.
const QUARK_CHECK_TIMEOUT_MS = 6000;
const MAX_PANSOU_BYTES = 4 * 1024 * 1024;
const MAX_ITEMS_SCANNED = 3000;
const MAX_CANDIDATES = 60;
const CHECK_CONCURRENCY = 4;
// Requests to Quark per invocation (token, passcode retry and folder listing).
// A Worker on the free plan makes at most 50 requests per invocation, Cache
// API reads and writes included. The searches, title aliases and this
// module's own cache take up to about 17 of them, so the share checks get 32
// (about 16 shares) and skip the per-share cache: this answer is cached whole.
const QUARK_REQUEST_BUDGET = 32;
const CACHE_SECONDS_VERIFIED = 600;
const CACHE_SECONDS_PARTIAL = 120;
// After the index fails, visitors in the next minute and a half are told at
// once instead of each waiting out the timeouts. A retry still tries again.
const INDEX_DOWN_SECONDS = 90;
const INDEX_DOWN_QUERIES = 2;
const INDEX_RETRY_DELAY_MS = 500;
const INDEX_RETRY_MIN_REMAINING_MS = 9000;

async function readIndexFailures(key) {
    const cached = await serveCachedJson(key);
    const failures = (await cached?.json().catch(() => null))?.failures;
    const cutoff = Date.now() - INDEX_DOWN_SECONDS * 1000;
    return Array.isArray(failures) ? failures.filter(entry => typeof entry?.query === 'string' && entry.at > cutoff) : [];
}
// The index sometimes answers with a fraction of its usual results; such a
// thin answer is not worth keeping for long.
const THIN_INDEX_RESPONSE = 5;
const MAX_TITLE_LENGTH = 160;
const SOURCE_PATTERN = /^(?:tg|plugin):[\w.-]{1,64}$/;

export function getPansouBase(env) {
    const raw = typeof env?.PANSOU_API_URL === 'string' ? env.PANSOU_API_URL.trim() : '';
    if (/^(?:off|false|0|disabled)$/i.test(raw) || String(env?.AGGREGATE_SEARCH ?? '').trim() === '0') return null;
    try {
        const url = new URL(raw || DEFAULT_PANSOU_URL);
        if (url.protocol !== 'https:' || url.username || url.password || url.search || url.hash) throw new Error('unsupported URL');
        return `${url.origin}${url.pathname.replace(/\/+$/, '')}`;
    } catch {
        logEvent('warn', 'aggregate_config_invalid', { reason: 'PANSOU_API_URL must be an https URL without credentials, query or fragment' });
        return null;
    }
}

// Sources to try in order. PANSOU_SOURCE (all, tg or plugin) pins a single one.
function getPansouSources(env) {
    const value = typeof env?.PANSOU_SOURCE === 'string' ? env.PANSOU_SOURCE.trim().toLowerCase() : '';
    return ['all', 'tg', 'plugin'].includes(value) ? [value] : ['all', 'tg'];
}

function cleanText(value, maxLength) {
    return typeof value === 'string'
        // eslint-disable-next-line no-control-regex
        ? value.replace(/[\u0000-\u001f\u007f]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, maxLength)
        : '';
}

async function fetchPansouOnce(base, query, source, deadline, signal) {
    const url = new URL(`${base}/api/search`);
    url.searchParams.set('kw', query);
    url.searchParams.set('cloud_types', 'quark');
    url.searchParams.set('res', 'merge');
    url.searchParams.set('src', source);
    const response = await fetchUpstream(url.href, {
        headers: { Accept: 'application/json' },
        redirect: 'manual',
        ...(signal ? { signal } : {})
    }, remainingDeadlineMs(deadline, PANSOU_ATTEMPT_TIMEOUT_MS));
    if (!response.ok) {
        await releaseUpstreamResponse(response);
        throw Object.assign(createHttpError(`PanSou rejected with status ${response.status}`, 502, 'Aggregate search unavailable'), { upstreamStatus: response.status });
    }
    const body = await readJsonWithLimit(response, MAX_PANSOU_BYTES);
    const items = body?.data?.merged_by_type?.quark;
    // An empty result omits the key; a malformed body is a provider fault.
    if (items === undefined && isObject(body?.data)) return [];
    if (!Array.isArray(items)) throw createHttpError('PanSou returned an invalid response', 502, 'Aggregate search unavailable');
    return items.map(item => item?.source === PANSOUSUO_SOURCE ? { ...item, source: '' } : item);
}

async function fetchPansousuo(query, deadline) {
    if ([...query].length > MAX_PANSOUSUO_QUERY_LENGTH) return [];
    const url = new URL(PANSOUSUO_SEARCH_URL);
    url.searchParams.set('q', query);
    url.searchParams.set('pan', 'quark');
    const response = await fetchUpstream(url.href, {
        headers: { Accept: 'application/json' },
        redirect: 'manual'
    }, remainingDeadlineMs(deadline, PANSOUSUO_TIMEOUT_MS));
    if (!response.ok) {
        await releaseUpstreamResponse(response);
        throw Object.assign(createHttpError(`盘搜索 returned HTTP ${response.status}`, 502, 'Aggregate search unavailable'), { upstreamStatus: response.status });
    }
    const body = await readJsonWithLimit(response, MAX_PANSOUSUO_BYTES);
    if (!Array.isArray(body?.items)) throw createHttpError('盘搜索 returned invalid JSON', 502, 'Aggregate search unavailable');
    if (body.blocked === true) return [];
    return body.items.slice(0, 30).filter(item => item?.pan === 'quark').map(item => ({
        url: item.share_url,
        password: item.access_code,
        note: item.title,
        workTitle: item.work_title,
        year: Number.isInteger(item.year) && item.year >= 1800 && item.year <= 2100 ? item.year : null,
        datetime: item.published_at || item.created_at,
        source: PANSOUSUO_SOURCE
    }));
}

// The fuller source (all indexes) goes first. The Telegram-only source,
// which usually answers in about two seconds, is added only when the fuller
// one has failed or not answered within HEDGE_AFTER_MS, so a healthy index is
// asked once and a stalled one does not cost a whole timeout.
const HEDGE_AFTER_MS = 2500;
const THIN_ANSWER_WAIT_MS = 1000;

async function fetchPansou(base, query, sources, deadline) {
    // Each attempt can be cancelled: the one that loses the race would
    // otherwise keep downloading (up to MAX_PANSOU_BYTES) and parsing.
    const controllers = new Map();
    const attempt = source => {
        const controller = new AbortController();
        controllers.set(source, controller);
        return fetchPansouOnce(base, query, source, deadline, controller.signal).then(
        items => ({ source, items }),
        error => {
            if (!controller.signal.aborted) logEvent('warn', 'aggregate_source_attempt_failed', { source, error: logErrorMessage(error) });
            throw error;
        }
    );
    };
    const fuller = attempt(sources[0]);
    fuller.catch(() => {});
    if (sources.length === 1) return (await fuller).items;
    let timer;
    const early = await Promise.race([
        fuller.catch(() => null),
        new Promise(resolve => {
            timer = setTimeout(resolve, Math.min(HEDGE_AFTER_MS, remainingDeadlineMs(deadline, HEDGE_AFTER_MS)), 'stalled');
        })
    ]);
    clearTimeout(timer);
    if (early && early !== 'stalled') return early.items;
    const faster = attempt(sources[1]);
    faster.catch(() => {});
    try {
        let winner = await Promise.any([fuller, faster]);
        // The narrow source may answer first with nothing or next to nothing
        // while the full one is about to list dozens. Nothing is worth the full
        // wait; a few are worth a moment.
        if (winner.source === sources[1] && winner.items.length < THIN_INDEX_RESPONSE) {
            let waitTimer;
            const waitMs = winner.items.length === 0 ? PANSOU_ATTEMPT_TIMEOUT_MS : THIN_ANSWER_WAIT_MS;
            const other = await Promise.race([
                fuller.catch(() => null),
                new Promise(resolve => { waitTimer = setTimeout(resolve, remainingDeadlineMs(deadline, waitMs), null); })
            ]);
            clearTimeout(waitTimer);
            if (other && other.items.length > winner.items.length) winner = other;
        }
        for (const [source, controller] of controllers) if (source !== winner.source) controller.abort();
        return winner.items;
    } catch (failure) {
        throw failure.errors?.[0] || createHttpError('Aggregate search timed out', 504, 'Upstream request timed out');
    }
}

// Keeps shares whose own title names this work (and year) and removes
// duplicates; the newest posts come first because they are likelier to live.
function selectCandidates(items, matchesTitle, { year, mediaType }, isNonVideo) {
    const byId = new Map();
    for (const item of items) {
        if (!isObject(item)) continue;
        const note = typeof item.note === 'string' ? item.note : '';
        if (!note || note.length > 4000) continue;
        const parsed = parseQuarkUrl(typeof item.url === 'string' ? item.url : '');
        if (!parsed) continue;
        const fromPansousuo = item.source === PANSOUSUO_SOURCE;
        const workTitle = fromPansousuo && typeof item.workTitle === 'string' ? item.workTitle.trim() : '';
        if (workTitle && (workTitle.length > 400 || !matchesTitle(workTitle))) continue;
        const yearEvidence = fromPansousuo && item.year ? `${note}\n${item.year}` : note;
        if (!matchesTitle(note)) continue;
        const hasYear = resourceTitleHasYear(yearEvidence, year, mediaType, { names: matchesTitle.names });
        // Many film posts state no year at all. Check those last, and list one
        // only when the share itself names the right year.
        const needsYear = !hasYear && resourceTitleHasYear(yearEvidence, year, mediaType, { names: matchesTitle.names, allowMissing: true });
        if (!hasYear && !needsYear) continue;
        const title = cleanText(note.split(/\r?\n/).find(line => line.trim()) || note, MAX_TITLE_LENGTH);
        if (isNonVideo(title)) continue;
        const id = parsed.url.slice(parsed.url.lastIndexOf('/') + 1);
        const listed = typeof item.password === 'string' ? item.password.trim() : '';
        const password = fromPansousuo
            ? parsed.password || (!parsed._passwordConflict && isValidQuarkPassword(listed) ? listed : '')
            : isValidQuarkPassword(listed) ? listed : parsed.password;
        const date = Date.parse(item.datetime);
        const time = Number.isFinite(date) ? date : 0;
        const source = fromPansousuo || SOURCE_PATTERN.test(item.source) ? item.source : '';
        const candidate = {
            id,
            url: parsed.url,
            title,
            source,
            time,
            ...(needsYear ? { needsYear: true } : {}),
            credential: password ? { password, source, time } : undefined
        };
        const existing = byId.get(id);
        if (!existing) {
            byId.set(id, candidate);
            continue;
        }
        // Keep the newest post, but preserve a distinct passcode from the
        // other index in case the preferred credential is explicitly rejected.
        const [newer, older] = candidate.time > existing.time ? [candidate, existing] : [existing, candidate];
        const credential = newer.credential || older.credential;
        const alternate = credential && [older.credential, existing.alternate, newer.credential].find(item => item
            && item.password !== credential.password
            && (item.source === PANSOUSUO_SOURCE) !== (credential.source === PANSOUSUO_SOURCE));
        // One dated post is enough evidence for the share both posts list.
        const merged = { ...newer, credential, alternate };
        if (!(newer.needsYear && older.needsYear)) delete merged.needsYear;
        byId.set(id, merged);
    }
    const ranked = [...byId.values()].sort((a, b) => Number(Boolean(a.needsYear)) - Number(Boolean(b.needsYear)) || b.time - a.time);
    // The check budget is shared. Give each index a turn even when one has
    // enough newer reposts to consume all available checks on its own.
    const primary = ranked.filter(item => item.source !== PANSOUSUO_SOURCE);
    const supplemental = ranked.filter(item => item.source === PANSOUSUO_SOURCE);
    const candidates = [];
    for (let i = 0; candidates.length < MAX_CANDIDATES && i < Math.max(primary.length, supplemental.length); i++) {
        if (primary[i]) candidates.push(primary[i]);
        if (supplemental[i] && candidates.length < MAX_CANDIDATES) candidates.push(supplemental[i]);
    }
    return candidates.sort((a, b) => Number(Boolean(a.needsYear)) - Number(Boolean(b.needsYear)));
}

// Whether a resume has anything left to do: an index that failed, or a share
// not checked, inconclusive or with its folder still unread.
function snapshotNeedsWork(state) {
    if (!state || !Array.isArray(state.candidates)) return true;
    if (Object.values(state.providers || {}).some(provider => provider.status !== 'ok')) return true;
    const checked = new Map(state.checked || []);
    return state.candidates.some(({ id }) => {
        const result = checked.get(id);
        return !result || result.status === undefined || result.contentPending;
    });
}

const STATUS_RANK = { available: 0, unknown: 1, passcode_required: 2 };

async function verifyCandidates(candidates, ctx, deadline, attempts, previous, budget) {
    const checked = new Map(previous);
    const pending = candidates.filter(({ id }) => !checked.has(id));
    const retries = candidates.filter(({ id }) => checked.has(id)
        && (checked.get(id).status === undefined || checked.get(id).contentPending));
    const check = async candidate => {
        const probe = (passcode, needsPasscode = false) => probeQuarkShare(candidate.id, ctx, {
            // The index listed these codes; the Worker read them itself.
            passcode, listed: true, listing: true, needsPasscode, attempts, budget, timeoutMs: QUARK_CHECK_TIMEOUT_MS, deadline, cache: false
        });
        const previousCredential = checked.get(candidate.id)?.credential;
        if (previousCredential && previousCredential.password === candidate.alternate?.password) {
            return { ...await probe(previousCredential.password), credential: candidate.alternate };
        }
        const result = await probe(candidate.credential?.password);
        if (result.status !== 'passcode_mismatch' || !candidate.alternate) return result;
        // Quark has just asked this share for a passcode: submit the other one at once.
        const alternate = budget.remaining <= 0 || isDeadlineExpired(deadline)
            ? { failure: 'budget' } : await probe(candidate.alternate.password, true);
        if (alternate.passcodeVerified) return { ...alternate, credential: candidate.alternate };
        if (alternate.status === undefined || alternate.status === 'passcode_required') {
            return { failure: alternate.failure || 'passcode_limit', credential: candidate.alternate };
        }
        return alternate.status === 'passcode_mismatch' ? result : alternate;
    };
    await forEachWithConcurrency([...pending, ...retries], CHECK_CONCURRENCY, async candidate => {
        if (isDeadlineExpired(deadline) || budget.remaining <= 0) return;
        const result = await check(candidate);
        // A check cut short by the budget is not evidence about the share.
        if (result.status !== undefined || (!checked.has(candidate.id) && budget.remaining > 0)) checked.set(candidate.id, result);
    }, 'aggregate_check_failed');
    // Quark answers a share now and then with a timeout or a limit. One more
    // pass, with whatever budget is left, settles most of those. When most of
    // the first pass failed, Quark is struggling: more requests would only
    // wait longer and add load.
    const inconclusive = candidates.filter(candidate => checked.has(candidate.id) && checked.get(candidate.id).status === undefined);
    if (inconclusive.length * 2 > checked.size) return checked;
    await forEachWithConcurrency(inconclusive, CHECK_CONCURRENCY, async candidate => {
        if (isDeadlineExpired(deadline) || budget.remaining <= 0) return;
        const result = await check(candidate);
        if (result.status !== undefined) checked.set(candidate.id, result);
    }, 'aggregate_check_failed');
    return checked;
}

// Does what is inside the share name the work? A post may mention a title in
// passing, so the share's own title and folder names are the better evidence.
// Releases that deliberately garble names ("流#浪#地#球") cannot be matched
// and are kept without the badge.
function contentNamesWork(result, matchesTitle, { year, mediaType }, { explicitYear = false } = {}) {
    const titles = [result.shareTitle, ...(result.entries || []).map(entry => entry.name)]
        .filter(text => text && matchesTitle(text));
    const { names } = matchesTitle;
    return titles.some(text => resourceTitleHasYear(text, year, mediaType, { strict: true, names }))
        || (!explicitYear && titles.length > 0 && titles.every(text =>
            resourceTitleHasYear(text, year, mediaType, { strict: true, allowMissing: true, names })));
}

// Does the share's own title or a folder in it name the work at all? Loose on
// purpose: releases garble names ("测L试Z剧", "庆余N"), so a name passes when
// its characters appear with a little noise between them, or when the text
// holds any two adjacent Han characters of it. An index listing a reused or
// edited share under this work's name fails: 「密室逃生2」 names none of 庆余年.
// Do the characters appear in order with at most two others between each
// pair? Tracks the positions each prefix can end at, so a long name against a
// repetitive title takes linear time; a backtracking regex took seconds.
const LOOSE_NAME_GAP = 2;
function hasLooseSequence(chars, text) {
    let ends = [];
    for (let index = 0; index < text.length; index += 1) if (text[index] === chars[0]) ends.push(index);
    for (let next = 1; next < chars.length && ends.length; next += 1) {
        const reached = new Set();
        for (const end of ends) {
            for (let index = end + 1; index <= end + 1 + LOOSE_NAME_GAP && index < text.length; index += 1) {
                if (text[index] === chars[next]) reached.add(index);
            }
        }
        ends = [...reached];
    }
    return ends.length > 0;
}

export function createLooseNameCheck(names) {
    const letters = name => Array.from(String(name || '').normalize('NFKC').toLowerCase()).filter(char => /[\p{L}\p{N}]/u.test(char));
    const patterns = [];
    const bigrams = new Set();
    for (const chars of names.map(letters).filter(chars => chars.length >= 2)) {
        patterns.push(chars);
        for (let index = 1; index < chars.length; index += 1) {
            if (/\p{Script=Han}/u.test(chars[index - 1]) && /\p{Script=Han}/u.test(chars[index])) bigrams.add(chars[index - 1] + chars[index]);
        }
    }
    // A one-character name cannot be told apart from noise; keep everything.
    if (patterns.length === 0) return () => true;
    return text => {
        const value = String(text || '').normalize('NFKC').toLowerCase();
        const valueChars = Array.from(value);
        if (patterns.some(chars => hasLooseSequence(chars, valueChars))) return true;
        for (const bigram of bigrams) if (value.includes(bigram)) return true;
        return false;
    };
}

// A share is not the work when its own title says so, or when everything in
// it is a book or soundtrack. A stray readme or poster beside the episodes
// does not make it one.
function isNonVideoShare(result, isNonVideo) {
    if (result.shareTitle && isNonVideo(result.shareTitle)) return true;
    const entries = result.entries || [];
    return entries.length > 0 && entries.every(entry => isNonVideo(entry.name));
}

function buildResponse(candidates, checked, { found, matched, providers }, matchesTitle, identity, isNonVideo, namesWorkLoosely = () => true) {
    const results = [];
    const hidden = {};
    // Why the checks left unconfirmed came out that way, counted by reason.
    const checkFailures = {};
    let unchecked = 0;
    for (const candidate of candidates) {
        const result = checked.get(candidate.id);
        if (!result) {
            unchecked += 1;
            continue;
        }
        const { status } = result;
        if (status === undefined) {
            const reason = result.failure || 'error';
            checkFailures[reason] = (checkFailures[reason] || 0) + 1;
        }
        // Reachable but holding nothing is as useless as a dead link.
        if (status === 'available' && result.totalItems === 0) {
            hidden.empty = (hidden.empty || 0) + 1;
            continue;
        }
        if (status === 'available' && isNonVideoShare(result, isNonVideo)) {
            hidden.not_video = (hidden.not_video || 0) + 1;
            continue;
        }
        // The share's own names are a spin-off's or a film's: "鱿鱼游戏：真人挑战赛".
        const ownNames = [result.shareTitle, ...(result.entries || []).map(entry => entry.name)].filter(Boolean);
        if (status === 'available' && ownNames.some(matchesTitle.namesRelated) && !ownNames.some(matchesTitle)
            && (matchesTitle.namesRelated(result.shareTitle) || result.entries.every(entry => matchesTitle.namesRelated(entry.name)))) {
            hidden.other_work = (hidden.other_work || 0) + 1;
            continue;
        }
        // The index named this work, but Quark says the share holds another:
        // a share title that states a year is a full release name, and when
        // neither it nor any folder names this work it is some other title.
        // Year-less nicknames ("qyn2 4K", a character's name) are kept, and so
        // is a release name in Latin letters alone ("Joy.of.Life.S02.2024"):
        // TMDB does not list every English or pinyin title, so only a year
        // that contradicts this work's speaks against it.
        if (status === 'available' && /(?:^|\D)(?:19|20)\d{2}(?!\d)/.test(result.shareTitle || '')
            && !ownNames.some(namesWorkLoosely)
            && (ownNames.some(name => /\p{Script=Han}/u.test(name))
                || !resourceTitleHasYear(result.shareTitle, identity.year, identity.mediaType))) {
            hidden.other_work = (hidden.other_work || 0) + 1;
            continue;
        }
        if (candidate.needsYear && (status === undefined || status === 'available' || status === 'passcode_required')
            && !contentNamesWork(result, matchesTitle, identity, { explicitYear: true })) {
            // Until the share itself has answered, nothing says which film this
            // is: leave it for the next check instead of listing it.
            if (status === undefined || result.contentPending) {
                unchecked += 1;
                continue;
            }
            hidden.year_unconfirmed = (hidden.year_unconfirmed || 0) + 1;
            continue;
        }
        if (status !== undefined && status !== 'available' && status !== 'passcode_required') {
            hidden[status] = (hidden[status] || 0) + 1;
            continue;
        }
        // The post that supplied the passcode is the one named as the source.
        const shown = result.credential || candidate.credential || candidate;
        const password = shown.password;
        const { source, time } = shown;
        results.push({
            title: candidate.title,
            url: candidate.url,
            ...(password ? { password } : {}),
            ...(source ? { source } : {}),
            ...(time ? { datetime: new Date(time).toISOString() } : {}),
            status: status ?? 'unknown',
            ...(result.contentPending ? { contentPending: true } : {}),
            ...(result.passcodeVerified ? { passcodeVerified: true } : {}),
            ...(result.shareTitle ? { shareTitle: result.shareTitle } : {}),
            ...(result.entries?.length ? { entries: result.entries, totalItems: result.totalItems } : {}),
            ...(contentNamesWork(result, matchesTitle, identity) ? { contentMatch: true } : {}),
            _time: time
        });
    }
    results.sort((a, b) => (STATUS_RANK[a.status] ?? 1) - (STATUS_RANK[b.status] ?? 1)
        || Number(Boolean(b.contentMatch)) - Number(Boolean(a.contentMatch)) || b._time - a._time);
    for (const result of results) delete result._time;
    const unknown = results.filter(result => result.status === 'unknown').length;
    return {
        enabled: true,
        results,
        meta: {
            provider: Object.keys(providers).length > 1 ? 'multiple' : Object.keys(providers)[0],
            providers,
            found,
            matched,
            // Preserve the older verified total; an openable share and one
            // that still needs an unknown passcode are distinct user outcomes.
            verified: results.length - unknown,
            available: results.filter(result => result.status === 'available').length,
            passcodeRequired: results.filter(result => result.status === 'passcode_required').length,
            unknown,
            contentPending: results.filter(result => result.contentPending).length,
            unchecked,
            ...(Object.keys(checkFailures).length ? { checkFailures } : {}),
            hidden,
            hiddenCount: Object.values(hidden).reduce((sum, count) => sum + count, 0)
        }
    };
}

// `cacheOnly` answers 410 instead of searching (paging a result already shown);
// `timeoutMs` lets a caller with less time, such as the Telegram bot, shorten the deadline.
export async function handleAggregateSearch(rawQuery, env, ctx, { refresh = false, resume = false, cacheOnly = false, timeoutMs = TOTAL_TIMEOUT_MS, quarkBudget = QUARK_REQUEST_BUDGET, id = null, mediaType = null, year = null } = {}) {
    const request = validateResourceRequest(rawQuery, id, mediaType, year);
    if (request.error) return request.error;
    const { query, identity } = request;

    const base = getPansouBase(env);
    const usePansousuo = String(env?.PANSOUSUO_SEARCH ?? '').trim() === '1';
    if (String(env?.AGGREGATE_SEARCH ?? '').trim() === '0' || (!base && !usePansousuo)) {
        return jsonResponse({ enabled: false, results: [], meta: {} }, 200, { 'Cache-Control': 'no-store' });
    }
    const sources = getPansouSources(env);
    const cacheKey = new Request(`https://aggregate-search-v7-cache.local/?base=${encodeURIComponent(base || '')}&src=${sources.join('+')}&q=${encodeURIComponent(query)}&id=${identity.id || ''}&type=${identity.mediaType || ''}&year=${identity.year || ''}${usePansousuo ? '&pansousuo=1' : ''}`);
    const coordinator = await openAggregateSnapshot(env?.AGGREGATE_SNAPSHOT, cacheKey.url);
    let snapshot = null;
    let revision = null;
    if (!refresh) {
        if (coordinator) ({ revision, snapshot } = await coordinator.read().catch(() => ({ revision: null, snapshot: null })));
        else snapshot = await (await serveCachedJson(cacheKey))?.json().catch(() => null);
    }
    if (cacheOnly && !snapshot) {
        return jsonResponse({ error: '聚合结果已过期，请重新搜索。' }, 410, { 'Cache-Control': 'no-store' });
    }
    if (snapshot && (cacheOnly || !resume || !snapshotNeedsWork(snapshot.state))) {
        return jsonResponse(snapshot.body, 200, { 'Cache-Control': 'no-store' });
    }
    const response = await withInFlight(ctx, `aggregate:${cacheKey.url}:${refresh ? 'refresh' : resume ? 'resume' : ''}`, async () => {
        try {
            const deadline = createDeadline(Math.min(timeoutMs, TOTAL_TIMEOUT_MS));
            const generation = coordinator ? await coordinator.begin().catch(() => null) : null;
            let state = snapshot?.state;
            let shareBudget = quarkBudget;
            const failedNames = state && Object.keys(state.providers).filter(name => state.providers[name].status !== 'ok');
            if (!state || failedNames.length) {
                const previous = state;
                const searchName = titleWithoutFilmPrefix(query);
                const indexes = {
                    ...(base ? { pansou: { key: base, fetch: () => fetchPansou(base, searchName, sources, deadline) } } : {}),
                    ...(usePansousuo ? { pansousuo: { key: PANSOUSUO_SEARCH_URL, fetch: () => fetchPansousuo(searchName, deadline) } } : {})
                };
                // The alias lookup is bounded and cached; it must not delay the search.
                // A resume already carries them; looking them up again only spends subrequests.
                const titlesTask = previous?.aliases ? Promise.resolve({ aliases: previous.aliases, related: previous.related || [], seasons: previous.seasons || [] })
                    : getResourceTitleContext(query, identity, env, ctx).catch(() => ({ aliases: [], related: [], seasons: [] }));
                const askIndex = async ([name, index]) => {
                    // An index counts as down after two different searches failed
                    // within the window, so one hard query cannot block everyone.
                    const downKey = new Request(`https://aggregate-index-down-v3.local/?base=${encodeURIComponent(index.key)}`);
                    const failures = await readIndexFailures(downKey);
                    if (!refresh && !resume && failures.length >= INDEX_DOWN_QUERIES) return { name, status: 'cooldown' };
                    const startedWith = remainingDeadlineMs(deadline, Number.POSITIVE_INFINITY);
                    try {
                        return { name, status: 'ok', items: await index.fetch() };
                    } catch (error) {
                        // Only the index's own failures count toward the shared
                        // cooldown: a request it refused (4xx other than 429) or a
                        // timeout under a caller's shortened deadline says nothing
                        // about whether it is up.
                        const httpStatus = Number(error?.upstreamStatus) || 0;
                        const refused = httpStatus >= 400 && httpStatus < 500 && httpStatus !== 429;
                        const counted = !refused
                            && startedWith >= (name === 'pansousuo' ? PANSOUSUO_TIMEOUT_MS : PANSOU_ATTEMPT_TIMEOUT_MS);
                        return { name, status: 'failed', error, refused, counted, downKey, failures };
                    }
                };
                const wantedIndexes = Object.entries(indexes).filter(([name]) => !previous || failedNames.includes(name));
                let indexesResult = await Promise.all(wantedIndexes.map(askIndex));
                // A public index often stalls on the first, uncached query and
                // answers the next one from what it fetched meanwhile. When none
                // answered, ask again here instead of leaving that to the visitor.
                const canAskAgain = index => index.status === 'failed' && !index.refused && index.error?.upstreamStatus !== 429;
                if (!previous && !indexesResult.some(index => index.status === 'ok') && indexesResult.some(canAskAgain)
                    && remainingDeadlineMs(deadline, Number.POSITIVE_INFINITY) >= INDEX_RETRY_MIN_REMAINING_MS) {
                    await new Promise(resolve => { setTimeout(resolve, INDEX_RETRY_DELAY_MS); });
                    const again = new Set(indexesResult.filter(canAskAgain).map(index => index.name));
                    // The extra requests come out of the share checks' allowance.
                    shareBudget -= again.size * 3;
                    const second = await Promise.all(wantedIndexes.filter(([name]) => again.has(name)).map(askIndex));
                    indexesResult = indexesResult.map(index => second.find(item => item.name === index.name) || index);
                }
                for (const { name, status, error, counted, downKey, failures } of indexesResult) {
                    if (status !== 'failed') continue;
                    logEvent('warn', 'aggregate_index_failed', { provider: name, error: logErrorMessage(error), ...(counted ? {} : { counted: false }) });
                    if (!counted) continue;
                    const canonical = query.normalize('NFKC').trim().toLowerCase();
                    const failedQueries = failures.filter(item => item.query !== canonical);
                    failedQueries.push({ query: canonical, at: Date.now() });
                    cacheJson(ctx, downKey, { failures: failedQueries.slice(-INDEX_DOWN_QUERIES * 2) }, INDEX_DOWN_SECONDS);
                }
                const successful = indexesResult.filter(index => index.status === 'ok');
                if (!successful.length && !previous) {
                    if (indexesResult.every(index => index.status === 'cooldown')) {
                        return jsonResponse({ error: '聚合源刚刚没有响应，请稍后重试。' }, 503, { 'Cache-Control': 'no-store', 'Retry-After': '60' });
                    }
                    throw indexesResult.find(index => index.error).error;
                }
                const providers = { ...previous?.providers, ...Object.fromEntries(indexesResult.map(({ name, status, items }) => [name, { status, found: items?.length ?? 0 }])) };
                const items = successful.flatMap(index => index.items.slice(0, MAX_ITEMS_SCANNED));
                const { aliases, related, seasons } = await titlesTask;
                const matchesTitle = createResourceTitleMatcher([query, ...aliases], identity.mediaType, { related, seasons, releaseYear: identity.year });
                const added = selectCandidates(items, matchesTitle, identity, createNonVideoCheck([query, ...aliases]));
                const byId = new Map((previous?.candidates || []).map(item => [item.id, item]));
                const priorChecks = new Map(previous?.checked || []);
                for (const item of added) {
                    const old = byId.get(item.id);
                    // Another index states the year this post left out.
                    if (old?.needsYear && !item.needsYear) delete old.needsYear;
                    if (!old && byId.size >= MAX_CANDIDATES) continue;
                    if (!old) byId.set(item.id, item);
                    else if (item.credential && !old.credential) {
                        byId.set(item.id, { ...old, credential: item.credential, alternate: item.alternate });
                        priorChecks.delete(item.id);
                    } else if (item.credential && old.credential
                        && item.credential.password !== old.credential.password && !old.alternate) {
                        byId.set(item.id, { ...old, alternate: item.credential });
                        if (priorChecks.get(item.id)?.status === 'passcode_mismatch') priorChecks.delete(item.id);
                    }
                }
                const found = Object.values(providers).reduce((sum, provider) => sum + provider.found, 0);
                state = { candidates: [...byId.values()], providers, found, aliases, related, seasons,
                    createdAt: previous?.createdAt || Date.now(), checked: [...priorChecks] };
            }
            const { candidates, providers, found, aliases, related, seasons } = state;
            const matchesTitle = createResourceTitleMatcher([query, ...aliases], identity.mediaType, { related, seasons, releaseYear: identity.year });
            const budget = { remaining: Math.max(0, shareBudget) };
            const checked = await verifyCandidates(candidates, ctx, deadline, env?.QUARK_PASSCODE_ATTEMPTS, state.checked, budget);
            const body = buildResponse(candidates, checked, { found, matched: candidates.length, providers }, matchesTitle, identity, createNonVideoCheck([query, ...aliases]), createLooseNameCheck([query, ...aliases]));
            // Shares left for want of this invocation's request budget are the same
            // ones a new search would leave; only a resume reaches them.
            const cutShort = budget.remaining > 0 && (body.meta.contentPending > 0 || body.meta.unchecked > 0);
            const partial = body.meta.unknown > 0 || cutShort || found < THIN_INDEX_RESPONSE
                || Object.values(providers).some(provider => provider.status !== 'ok');
            if (body.meta.checkFailures) logEvent('warn', 'aggregate_checks_inconclusive', { reasons: body.meta.checkFailures, candidates: candidates.length });
            // Resuming continues a search; it does not extend the life of the
            // verdicts it carries beyond what a fresh search would give them.
            const age = Math.max(0, Math.floor((Date.now() - (Number(state.createdAt) || Date.now())) / 1000));
            const seconds = Math.min(partial ? CACHE_SECONDS_PARTIAL : CACHE_SECONDS_VERIFIED, CACHE_SECONDS_VERIFIED - age);
            if (seconds > 0) {
                body.meta.cacheExpiresAt = Date.now() + seconds * 1000;
                const next = { body, state: { ...state, checked: [...checked] } };
                if (coordinator && generation !== null && (refresh || revision !== null)) {
                    // Ordinary and resumed requests amend only the exact snapshot
                    // they read; a competing successor wins even if this run
                    // obtained a later ticket while still basing work on old data.
                    await coordinator.publish(generation, revision, body.meta.cacheExpiresAt, next).catch(error =>
                        logEvent('warn', 'aggregate_snapshot_publish_failed', { error: logErrorMessage(error) }));
                } else if (!coordinator) cacheJson(ctx, cacheKey, next, seconds);
            }
            return jsonResponse(body);
        } catch (error) {
            logEvent('warn', 'aggregate_search_failed', { error: logErrorMessage(error) });
            return errorResponse(error, 502);
        }
    });

    const clientResponse = response.clone();
    const headers = new Headers(clientResponse.headers);
    headers.set('Cache-Control', 'no-store');
    return new Response(clientResponse.body, { status: clientResponse.status, statusText: clientResponse.statusText, headers });
}
