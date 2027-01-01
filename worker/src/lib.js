// hypechess — Worker helpers: responses, cookies, crypto, keys, rate limits (AGPL-3.0-or-later)
import { DurableObject } from 'cloudflare:workers';

export const now = () => Date.now();
export function json(data, status = 200, headers = {}) {
  return new Response(JSON.stringify(data), { status, headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', ...headers } });
}
export const bad = (msg, status = 400) => json({ error: msg }, status);
export async function body(req, max = 8192) {
  if (!/^application\/json\b/.test(req.headers.get('content-type') || '')) throw new HttpError(415, 'JSON only');
  const t = await req.text(); if (t.length > max) throw new HttpError(413, 'Too large');
  let v; try { v = JSON.parse(t || '{}'); } catch (e) { throw new HttpError(400, 'Bad JSON'); }
  if (!v || typeof v !== 'object' || Array.isArray(v)) throw new HttpError(400, 'Bad JSON'); return v;
}
export class HttpError extends Error { constructor(status, msg) { super(msg); this.status = status; } }
export function cookies(req) { const out = {}; for (const p of (req.headers.get('cookie') || '').split(/;\s*/)) { const i = p.indexOf('='); if (i > 0) { try { out[p.slice(0, i)] = decodeURIComponent(p.slice(i + 1)); } catch (e) { /* not one of ours */ } } } return out; }
export const cookie = (name, value, maxAge) => `${name}=${encodeURIComponent(value)}; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=${maxAge}`;
export function ipPrefix(req) {
  const ip = req.headers.get('cf-connecting-ip') || '';
  if (ip.includes(':')) { // write out the '::' first, or addresses in one network could look like many
    const [a, b] = ip.toLowerCase().split('::'), x = a ? a.split(':') : [], y = b ? b.split(':') : []; if (b != null) while (x.length + y.length < 8) x.push('0');
    return [...x, ...y].slice(0, 4).join(':') + '::/64';
  }
  return ip.split('.').slice(0, 3).join('.') + '.0/24';
}
// ---- crypto ----
const enc = new TextEncoder();
export const b64u = buf => btoa(String.fromCharCode(...new Uint8Array(buf))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
export const randomB64 = (n = 32) => b64u(crypto.getRandomValues(new Uint8Array(n)));
export const hex = buf => [...new Uint8Array(buf)].map(b => b.toString(16).padStart(2, '0')).join('');
export async function sha256(s) { return hex(await crypto.subtle.digest('SHA-256', enc.encode(s))); }
export async function hmac(keyB64, msg) {
  const k = await crypto.subtle.importKey('raw', enc.encode(keyB64), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  return b64u(await crypto.subtle.sign('HMAC', k, enc.encode(msg)));
}
export function safeEqual(a, b) { if (typeof a !== 'string' || typeof b !== 'string' || a.length !== b.length) return false; let x = 0; for (let i = 0; i < a.length; i++) x |= a.charCodeAt(i) ^ b.charCodeAt(i); return x === 0; }
// server side of password hashing ("server relief"): the browser already ran Argon2id; the server adds
// PBKDF2 (10k rounds, fits the free plan's CPU limit) and a pepper that never touches the database
export async function hashPassword(clientHash, pepper, salt = randomB64(16), iter = 10000) {
  const k = await crypto.subtle.importKey('raw', enc.encode(clientHash), 'PBKDF2', false, ['deriveBits']);
  const bits = await crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt: enc.encode(salt), iterations: iter }, k, 256);
  return `v1$argon2id-m19456-t2$pbkdf2-${iter}$${salt}$${await hmac(pepper, b64u(bits))}`;
}
export async function checkPassword(clientHash, stored, pepper) {
  const p = (stored || '').split('$'); if (p[0] !== 'v1') return false;
  const again = await hashPassword(clientHash, pepper, p[3], +p[2].split('-')[1]);
  return safeEqual(again, stored);
}

// ---- secrets: generated once, kept in Durable Object storage (never in the database or the repo) ----
export class KeyStore extends DurableObject {
  async fetch() {
    let k = await this.ctx.storage.get('keys');
    if (!k) { k = { session: randomB64(32), pepper: randomB64(32) }; await this.ctx.storage.put('keys', k); }
    return Response.json(k);
  }
}
let KEYS = null;
export async function keys(env) {
  if (KEYS) return KEYS;
  const r = await env.KEYS.get(env.KEYS.idFromName('main')).fetch('https://keys/');
  return (KEYS = await r.json());
}

// ---- rate limits (sliding window per key) ----
export class RateLimiter extends DurableObject {
  async fetch(req) {
    // mode: 'take' (check, then count this one), 'check' (only check), 'add' (only count)
    const { limit, window, mode = 'take' } = await req.json();
    const t = Date.now(); let hits = (await this.ctx.storage.get('h')) || [];
    hits = hits.filter(x => x > t - window * 1000);
    if (mode !== 'add' && hits.length >= limit) return Response.json({ ok: false, retry: Math.ceil((hits[0] + window * 1000 - t) / 1000) });
    if (mode !== 'check') { hits.push(t); await this.ctx.storage.put({ h: hits.slice(-1000), w: window }); if ((await this.ctx.storage.getAlarm()) == null) await this.ctx.storage.setAlarm(t + window * 1000 + 1000); }
    return Response.json({ ok: true });
  }
  // once the last one is old enough, nothing is left of it
  async alarm() {
    const h = (await this.ctx.storage.get('h')) || [], w = (await this.ctx.storage.get('w')) || 86400, end = (h.at(-1) || 0) + w * 1000;
    if (end <= Date.now()) await this.ctx.storage.deleteAll(); else await this.ctx.storage.setAlarm(end + 1000);
  }
}
async function limitCall(env, key, max, windowSec, mode) {
  const r = await env.LIMIT.get(env.LIMIT.idFromName(key)).fetch('https://limit/', { method: 'POST', body: JSON.stringify({ limit: max, window: windowSec, mode }) });
  const j = await r.json();
  if (!j.ok) throw new HttpError(429, `Too many attempts. Try again in ${j.retry}s.`);
}
// every call counts
export const limit = (env, key, max, windowSec) => limitCall(env, key, max, windowSec, 'take');
// only what is recorded with limitAdd counts (e.g. failed logins), limitCheck refuses once there are too many
export const limitCheck = (env, key, max, windowSec) => limitCall(env, key, max, windowSec, 'check');
export const limitAdd = (env, key, max, windowSec) => limitCall(env, key, max, windowSec, 'add');
