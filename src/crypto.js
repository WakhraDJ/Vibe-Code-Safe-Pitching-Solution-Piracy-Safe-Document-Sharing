// HMAC-signed links and small crypto helpers. Uses Web Crypto only, so it runs
// in Workers and in Node 20+ tests.

const enc = new TextEncoder();

export function b64url(bytes) {
  let s = '';
  for (const b of new Uint8Array(bytes)) s += String.fromCharCode(b);
  return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

export function randomId(bytes = 16) {
  return b64url(crypto.getRandomValues(new Uint8Array(bytes)));
}

async function hmacKey(secret) {
  return crypto.subtle.importKey('raw', enc.encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
}

export async function hmac(secret, message) {
  const key = await hmacKey(secret);
  return b64url(await crypto.subtle.sign('HMAC', key, enc.encode(message)));
}

function safeEqual(a, b) {
  if (typeof a !== 'string' || typeof b !== 'string' || a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

// A link URL is /v/<linkId>.<expiresAt>.<sig>; the signature covers id + expiry,
// so neither can be edited, and expired links fail before any database lookup.
export async function signLink(secret, linkId, expiresAt) {
  const sig = await hmac(secret, `link:${linkId}:${expiresAt}`);
  return `${linkId}.${expiresAt}.${sig}`;
}

export async function verifyLink(secret, token, now = Date.now()) {
  const parts = String(token || '').split('.');
  if (parts.length !== 3) return null;
  const [linkId, expRaw, sig] = parts;
  const expiresAt = Number(expRaw);
  if (!/^[A-Za-z0-9_-]{8,64}$/.test(linkId) || !Number.isFinite(expiresAt)) return null;
  const expected = await hmac(secret, `link:${linkId}:${expiresAt}`);
  if (!safeEqual(sig, expected)) return null;
  if (expiresAt < now) return null;
  return { linkId, expiresAt };
}

// Proof of work: the browser must find a nonce so that SHA-256(challenge + ":" + nonce)
// starts with `bits` zero bits. Cheap for one real viewer, costly for a scraper farm.
export async function sha256(text) {
  return new Uint8Array(await crypto.subtle.digest('SHA-256', enc.encode(text)));
}

export function leadingZeroBits(bytes) {
  let n = 0;
  for (const b of bytes) {
    if (b === 0) { n += 8; continue; }
    return n + Math.clz32(b) - 24;
  }
  return n;
}

export async function verifyPow(challenge, nonce, bits) {
  if (typeof nonce !== 'string' || nonce.length > 32) return false;
  return leadingZeroBits(await sha256(`${challenge}:${nonce}`)) >= bits;
}
