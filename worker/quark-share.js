import { reserveQuarkAttempt } from './quark-attempts.js';
import {
    cacheJson, fetchUpstream, isDeadlineExpired, readJsonWithLimit, releaseUpstreamResponse, remainingDeadlineMs, serveCachedJson
} from './core.js';

// Quark's public share client asks these two endpoints when a visitor opens a
// share link: one issues a short-lived share token, the other lists a folder.
// Both work without an account, and neither is used to download anything.
const SHARE_TOKEN_URL = 'https://drive-h.quark.cn/1/clouddrive/share/sharepage/token?pr=ucpro&fr=pc&uc_param_str=';
const SHARE_DETAIL_URL = 'https://drive-h.quark.cn/1/clouddrive/share/sharepage/detail';
// Quark answers in two to three seconds from the edge on a slow day, so the
// default leaves room; a caller with a longer deadline can allow more.
const CHECK_TIMEOUT_MS = 4500;
const CHECK_CACHE_SECONDS = 300;
const MAX_TOKEN_RESPONSE_BYTES = 24 * 1024;
const MAX_DETAIL_RESPONSE_BYTES = 128 * 1024;
const LISTING_PAGE_SIZE = 8;
const MAX_LISTED_ENTRIES = 4;
const MAX_NAME_LENGTH = 120;

// Definitive failures used by Quark's public share client. Account and visit
// limits are inconclusive, while a passcode prompt has its own status.
export const UNAVAILABLE_BY_CODE = new Map([
    [41004, 'missing_files'],
    [41006, 'missing'],
    [41009, 'deleted'],
    [41010, 'blocked'],
    [41011, 'invalid'],
    [41012, 'cancelled'],
    [41019, 'expired'],
    // The sharer's account is banned: the link exists but cannot be viewed.
    [41031, 'restricted']
]);

const REQUEST_HEADERS = {
    'Accept': 'application/json',
    'Origin': 'https://pan.quark.cn',
    'Referer': 'https://pan.quark.cn/',
    'User-Agent': 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/125.0.0.0 Safari/537.36'
};

// `budget` ({ remaining }) bounds how many requests one Worker invocation
// spends on Quark; a spent budget makes the check inconclusive.
function spend(budget) {
    if (!budget) return true;
    if (budget.remaining <= 0) return false;
    budget.remaining -= 1;
    return true;
}

// Why a check came out inconclusive, in a few fixed words: enough to tell a
// slow Quark from a throttled one or from this Worker's own limits.
export function describeCheckFailure(error) {
    const message = String(error?.message || '');
    if (error?.status === 504 || error?.name === 'TimeoutError' || /timed out/i.test(message)) return 'timeout';
    if (/subrequest/i.test(message)) return 'subrequest_limit';
    if (/connection|network|socket|reset/i.test(message)) return 'network';
    return 'error';
}

async function requestShareToken(id, passcode, budget, timeoutMs) {
    if (!spend(budget)) return { failure: 'budget' };
    const response = await fetchUpstream(SHARE_TOKEN_URL, {
        method: 'POST',
        redirect: 'manual',
        headers: { ...REQUEST_HEADERS, 'Content-Type': 'application/json' },
        body: JSON.stringify({ pwd_id: id, passcode, support_visit_limit_private_share: true })
    }, timeoutMs);
    if (!response.ok && ![400, 403, 404, 410].includes(response.status)) {
        await releaseUpstreamResponse(response);
        return { failure: `http_${response.status}` };
    }
    return { ok: response.ok, data: await readJsonWithLimit(response, MAX_TOKEN_RESPONSE_BYTES) };
}

function tokenFailure(result) {
    if (result?.failure) return result.failure;
    const code = result?.data?.code;
    return Number.isInteger(code) ? `code_${code}` : 'unreadable';
}

function classifyToken(result) {
    const data = result?.data;
    if (UNAVAILABLE_BY_CODE.has(data?.code)) return UNAVAILABLE_BY_CODE.get(data.code);
    if (data?.code === 41008) return 'passcode_required';
    const tokenIssued = result?.ok && data?.code === 0 && typeof data.data?.stoken === 'string' && data.data.stoken.length > 0;
    return tokenIssued ? 'available' : undefined;
}

function cleanName(value) {
    return typeof value === 'string'
        // eslint-disable-next-line no-control-regex
        ? value.replace(/[\u0000-\u001f\u007f]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, MAX_NAME_LENGTH)
        : '';
}

// The top level of a share is enough to tell whether it holds the work it is
// advertised as: a folder named after the series, or a few video files.
async function listShareTopLevel(id, stoken, budget, timeoutMs) {
    if (!spend(budget)) return null;
    const url = new URL(SHARE_DETAIL_URL);
    for (const [key, value] of Object.entries({
        pr: 'ucpro', fr: 'pc', uc_param_str: '', pwd_id: id, stoken, pdir_fid: '0', force: '0',
        _page: '1', _size: String(LISTING_PAGE_SIZE), _fetch_banner: '0', _fetch_share: '0', _fetch_total: '1',
        _sort: 'file_type:asc,updated_at:desc'
    })) url.searchParams.set(key, value);
    const response = await fetchUpstream(url.href, { redirect: 'manual', headers: REQUEST_HEADERS }, timeoutMs);
    if (!response.ok) {
        await releaseUpstreamResponse(response);
        return null;
    }
    const data = await readJsonWithLimit(response, MAX_DETAIL_RESPONSE_BYTES);
    if (data?.code !== 0 || !Array.isArray(data.data?.list)) return null;
    const entries = data.data.list
        .map(entry => ({ name: cleanName(entry?.file_name), dir: entry?.dir === true }))
        .filter(entry => entry.name)
        .slice(0, MAX_LISTED_ENTRIES);
    const total = Number(data.metadata?._total);
    return { entries, totalItems: Number.isSafeInteger(total) && total >= entries.length ? total : entries.length };
}

async function passcodeKey(passcode) {
    if (!passcode) return '';
    const digest = await globalThis.crypto.subtle.digest('SHA-256', new globalThis.TextEncoder().encode(`quark-passcode:${passcode}`));
    return [...new Uint8Array(digest).slice(0, 6)].map(byte => byte.toString(16).padStart(2, '0')).join('');
}

/**
 * Checks a Quark share the way a visitor's browser would.
 *
 * `status` is one of: available, passcode_required, passcode_mismatch, an
 * unavailable reason (see UNAVAILABLE_BY_CODE), or undefined when the check
 * was inconclusive, with `failure` naming why in a fixed word (timeout,
 * http_429, code_<n>, budget, deadline, subrequest_limit, ...). When the share asks for a passcode and one is supplied,
 * it is submitted once, unless the share has already refused
 * the allowed passcodes this hour; success is `passcodeVerified`. `listed`
 * marks a passcode the Worker itself listed for the share, which is checked
 * from its own allowance (see quark-attempts.js). `needsPasscode` says Quark
 * has just asked for a passcode for this share in the same check, so the
 * passwordless token request is not repeated before submitting `passcode`.
 * Every request is bounded by `deadline` when one is given; a step that would
 * start after it is skipped and the check is inconclusive.
 * `cache: false` skips the per-share cache, for a caller that caches its own
 * answer and cannot spare the extra platform requests.
 * Only the status and a few folder names are cached or returned, and only
 * from a complete check. The token response (author, credential) never
 * leaves this function.
 */
export async function probeQuarkShare(id, ctx, options = {}) {
    const result = await probeQuarkShareOnce(id, ctx, options);
    // The platform refuses every further request in this invocation: stop
    // spending, so the rest are left unchecked rather than each failing.
    if (result.failure === 'subrequest_limit' && options.budget) options.budget.remaining = 0;
    return result;
}

async function probeQuarkShareOnce(id, ctx, { passcode = '', listed = false, listing = false, needsPasscode = false, budget = null, attempts, timeoutMs = CHECK_TIMEOUT_MS, deadline = null, cache = true } = {}) {
    const extended = Boolean(passcode) || listing;
    const passwordHash = await passcodeKey(passcode);
    const cacheKey = extended
        ? new Request(`https://quark-share-verify-v2-cache.local/${id}?pw=${passwordHash}&list=${listing ? 1 : 0}`)
        : new Request('https://quark-share-status-v2-cache.local/' + id);
    // The time a step may take, or null once the deadline has passed.
    const stepTimeout = () => (deadline ? (isDeadlineExpired(deadline) ? null : remainingDeadlineMs(deadline, timeoutMs)) : timeoutMs);
    try {
        const cached = cache ? await serveCachedJson(cacheKey) : null;
        if (cached) return await cached.json();

        const firstTimeout = stepTimeout();
        if (firstTimeout === null) return { status: undefined, failure: 'deadline' };
        const first = needsPasscode && passcode ? { ok: false, data: { code: 41008 } }
            : await requestShareToken(id, '', budget, firstTimeout).catch(error => ({ failure: describeCheckFailure(error) }));
        let status = classifyToken(first);
        let tokenData = first?.data;
        let passcodeVerified = false;
        let complete = true;
        if (status === 'passcode_required' && passcode) {
            const reserveTimeout = stepTimeout();
            if (reserveTimeout === null) return { status: undefined, failure: 'deadline' };
            if (budget?.remaining === 0) return { status: undefined, failure: 'budget' };
            const reservation = await reserveQuarkAttempt(attempts, id, reserveTimeout, passwordHash, { listed });
            if (reservation?.known === 'refused') {
                // Quark refused this very passcode within the hour.
                status = 'passcode_mismatch';
            } else if (!reservation) {
                // Not tried: report what Quark said, and do not remember it.
                complete = false;
            } else {
                const secondTimeout = budget?.remaining === 0 ? null : stepTimeout();
                const second = secondTimeout === null
                    ? undefined
                    : await requestShareToken(id, passcode, budget, secondTimeout).catch(error => ({ failure: describeCheckFailure(error) }));
                const retried = classifyToken(second);
                // A refusal keeps its slot for the hour and is remembered; an
                // accepted passcode is remembered and gives its slot back, as
                // does an attempt that never went out or settled the share
                // otherwise; one without an answer keeps it for ten minutes.
                const refused = retried === 'passcode_required' || second?.data?.code === 41007;
                const settle = retried === 'available' ? reservation.verified
                    : refused ? reservation.refused
                        : secondTimeout === null || retried ? reservation.release : reservation.unanswered;
                if (settle) {
                    const settled = settle().catch(() => {});
                    if (ctx?.waitUntil) ctx.waitUntil(settled);
                    else await settled;
                }
                if (retried === 'available') {
                    status = 'available';
                    tokenData = second.data;
                    passcodeVerified = true;
                } else if (refused) {
                    status = 'passcode_mismatch';
                } else if (retried) {
                    status = retried;
                } else {
                    // The passcode was never answered for: no conclusion.
                    return { status: undefined, failure: secondTimeout === null ? (budget?.remaining === 0 ? 'budget' : 'deadline') : tokenFailure(second) };
                }
            }
        }
        if (!status) return { status: undefined, failure: tokenFailure(first) };

        const result = { status };
        if (passcodeVerified) result.passcodeVerified = true;
        if (status === 'available') {
            const title = cleanName(tokenData?.data?.title);
            if (title) result.shareTitle = title;
            if (listing) {
                const listTimeout = stepTimeout();
                const top = listTimeout === null ? null : await listShareTopLevel(id, tokenData.data.stoken, budget, listTimeout).catch(error => {
                    if (budget && describeCheckFailure(error) === 'subrequest_limit') budget.remaining = 0;
                    return null;
                });
                if (top) Object.assign(result, top);
                else {
                    complete = false;
                    result.contentPending = true;
                }
            }
        }
        // Cache only what is safe to show (a status, a title and folder
        // names), and only when every step it depends on was answered.
        if (complete && cache) cacheJson(ctx, cacheKey, result, CHECK_CACHE_SECONDS);
        return result;
    } catch (error) {
        return { status: undefined, failure: describeCheckFailure(error) };
    }
}
