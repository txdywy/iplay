import { isQuarkShareId, quarkShareId } from '../js/quark.js';
import { isValidQuarkPassword } from './resources.js';

// The Worker signs every passcode it lists for a Quark share. The page sends
// the signature back with the passcode, and a signed passcode is checked from
// its own allowance: anyone may still post made-up codes to the public check,
// but those draw on the guess allowance only and cannot use up the checks of
// the codes the indexes actually list.
//
// The key is QUARK_PASSCODE_PROOF_KEY when set, otherwise derived from the
// TMDB credential the Worker already needs, so no new secret is required.
// Without either, nothing is signed and every code uses the guess allowance.

const PROOF_BYTES = 12;
const MAX_WALK_DEPTH = 8;
const keys = new Map();

function keyMaterial(env = {}) {
    const value = env.QUARK_PASSCODE_PROOF_KEY || env.TMDB_ACCESS_TOKEN || env.TMDB_API_KEY;
    return typeof value === 'string' && value.length >= 16 ? value : '';
}

async function proofKey(env) {
    const material = keyMaterial(env);
    if (!material) return null;
    if (!keys.has(material)) {
        const subtle = globalThis.crypto.subtle;
        const encoder = new globalThis.TextEncoder();
        // Domain-separated: the derived key is not the credential itself.
        const base = await subtle.importKey('raw', encoder.encode(material), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
        const derived = await subtle.sign('HMAC', base, encoder.encode('iplay:quark-passcode-proof:v1'));
        keys.clear();
        keys.set(material, subtle.importKey('raw', derived, { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']));
    }
    return keys.get(material);
}

function toBase64Url(bytes) {
    let binary = '';
    for (const byte of bytes) binary += String.fromCharCode(byte);
    return globalThis.btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

async function sign(key, id, code) {
    const mac = await globalThis.crypto.subtle.sign('HMAC', key, new globalThis.TextEncoder().encode(`${id}:${code}`));
    return toBase64Url(new Uint8Array(mac).slice(0, PROOF_BYTES));
}

export async function signPasscode(env, id, code) {
    if (!isQuarkShareId(id) || !isValidQuarkPassword(code)) return '';
    const key = await proofKey(env);
    return key ? sign(key, id, code) : '';
}

// Constant-time over the proof's characters.
export async function verifyPasscodeProof(env, id, code, proof) {
    if (typeof proof !== 'string' || !proof) return false;
    const expected = await signPasscode(env, id, code);
    if (!expected || expected.length !== proof.length) return false;
    let difference = 0;
    for (let index = 0; index < expected.length; index++) difference |= expected.charCodeAt(index) ^ proof.charCodeAt(index);
    return difference === 0;
}

// Adds `passwordProof` beside every Quark link's `password` in a JSON payload.
// The same share and code repeat across the combined list and every page
// snapshot, so each pair is signed once per payload.
async function attachProofs(value, key, depth = 0, signatures = new Map()) {
    if (depth > MAX_WALK_DEPTH || value === null || typeof value !== 'object') return;
    if (Array.isArray(value)) {
        for (const item of value) await attachProofs(item, key, depth + 1, signatures);
        return;
    }
    if (typeof value.url === 'string' && typeof value.password === 'string') {
        const id = quarkShareId(value.url);
        if (id && isQuarkShareId(id) && isValidQuarkPassword(value.password)) {
            const pair = `${id}:${value.password}`;
            if (!signatures.has(pair)) signatures.set(pair, sign(key, id, value.password));
            value.passwordProof = await signatures.get(pair);
        }
    }
    for (const [name, child] of Object.entries(value)) {
        if (name !== 'passwordProof' && child && typeof child === 'object') await attachProofs(child, key, depth + 1, signatures);
    }
}

export async function withPasscodeProofs(response, env) {
    if (!response?.ok || !(response.headers.get('content-type') || '').includes('application/json')) return response;
    const key = await proofKey(env);
    if (!key) return response;
    let payload;
    try {
        payload = await response.clone().json();
    } catch {
        return response;
    }
    await attachProofs(payload, key);
    const headers = new Headers(response.headers);
    headers.delete('content-length');
    return new Response(JSON.stringify(payload), { status: response.status, statusText: response.statusText, headers });
}
