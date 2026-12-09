export const QUARK_CHECK_BATCH_SIZE = 12;
// What the page sends at once. A check with its folder listing costs a Worker
// up to four platform requests (cache read, token, listing, cache write), and
// a free-plan Worker gets 50 per invocation; the Worker still accepts twelve
// from a page loaded before this change.
export const QUARK_CHECK_REQUEST_SIZE = 8;

export function isQuarkShareId(id) {
    return typeof id === 'string' && /^[a-z0-9_-]{1,128}$/i.test(id);
}

export function quarkShareId(url) {
    const id = /^https?:\/\/(?:pan|drive)\.quark\.cn\/s\/([^/?#]+)$/i.exec(url)?.[1];
    return isQuarkShareId(id) ? id : null;
}

// The Worker signs each passcode it lists (`passwordProof`). Sending the
// signature back lets the Worker check that code from the allowance for
// listed codes, which made-up codes posted by others cannot use up.
const PASSCODE_PROOFS = new Map();
const MAX_PASSCODE_PROOFS = 2000;
const MAX_PROOF_WALK_DEPTH = 8;

function rememberProof(item) {
    const id = typeof item.url === 'string' ? quarkShareId(item.url) : null;
    if (!id || typeof item.password !== 'string' || !/^[a-z0-9]{2,12}$/i.test(item.password)) return;
    if (typeof item.passwordProof !== 'string' || !/^[A-Za-z0-9_-]{8,64}$/.test(item.passwordProof)) return;
    const key = `${id}:${item.password}`;
    PASSCODE_PROOFS.delete(key);
    PASSCODE_PROOFS.set(key, item.passwordProof);
    if (PASSCODE_PROOFS.size > MAX_PASSCODE_PROOFS) PASSCODE_PROOFS.delete(PASSCODE_PROOFS.keys().next().value);
}

export function rememberPasscodeProofs(payload, depth = 0) {
    if (depth > MAX_PROOF_WALK_DEPTH || payload === null || typeof payload !== 'object') return;
    if (Array.isArray(payload)) {
        for (const item of payload) rememberPasscodeProofs(item, depth + 1);
        return;
    }
    rememberProof(payload);
    for (const value of Object.values(payload)) {
        if (value && typeof value === 'object') rememberPasscodeProofs(value, depth + 1);
    }
}

// `id:code`, or `id:code:proof` when the Worker signed that code.
export function quarkPasscodeEntry(id, code) {
    const proof = PASSCODE_PROOFS.get(`${id}:${code}`);
    return proof ? `${id}:${code}:${proof}` : `${id}:${code}`;
}

export function formatQuarkCopyText({ password }) {
    return typeof password === 'string' ? password.trim() : '';
}

export async function copyQuarkShare(item, writeText) {
    await writeText(formatQuarkCopyText(item));
}
