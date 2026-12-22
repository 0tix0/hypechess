// hypechess — account client: API calls, current user, password hashing in the browser (AGPL-3.0-or-later)
// Passwords never leave the browser: it runs Argon2id (OWASP baseline: 19 MiB, 2 passes) and sends only
// the result, which the server hashes again with PBKDF2 and a secret pepper.
import { bus } from './util.js';

export const ME = { user: undefined, ready: null }; // undefined = not loaded yet, null = signed out
export async function api(path, data, method) {
  const r = await fetch('/api' + path, { method: method || (data ? 'POST' : 'GET'), headers: data ? { 'content-type': 'application/json' } : {}, body: data ? JSON.stringify(data) : undefined, credentials: 'same-origin' });
  let j = null; try { j = await r.json(); } catch (e) {}
  if (!r.ok) { const e = new Error((j && j.error) || (r.status === 404 ? 'Server not available yet' : 'Request failed (' + r.status + ')')); e.status = r.status; e.data = j; throw e; }
  return j;
}
// remembered sign-in state, read by hint.js before the page draws (avoids a logged-out flash on reload)
export function setHint(on) { try { localStorage.setItem('hc:in', on ? '1' : '0'); } catch (e) { /* storage blocked */ } document.documentElement.classList.toggle('signed-in', !!on); }
bus.on('me', u => setHint(!!u));
export function loadMe() {
  const ask = () => api('/me');
  return ME.ready = ask().catch(e => e.status && e.status < 500 ? Promise.reject(e) : new Promise(r => setTimeout(r, 1200)).then(ask)).then(j => { ME.offline = false; ME.user = j.user; ME.site = j.site || {}; ME.banned = j.banned || null; bus.emit('me', ME.user); return ME.user; }).catch(() => { ME.user = null; ME.offline = true; return null; });
}
let argon = null;
async function clientHash(password, salt) {
  argon ||= import('https://cdn.jsdelivr.net/npm/hash-wasm@4.12.0/+esm');
  const { argon2id } = await argon;
  return argon2id({ password, salt: new TextEncoder().encode('hypechess:' + salt), parallelism: 1, iterations: 2, memorySize: 19456, hashLength: 32, outputType: 'hex' });
}
const newSalt = () => btoa(String.fromCharCode(...crypto.getRandomValues(new Uint8Array(16)))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
// k-anonymity check against Have I Been Pwned: only the first 5 characters of a SHA-1 leave the browser
export async function breached(password) {
  try {
    const h = [...new Uint8Array(await crypto.subtle.digest('SHA-1', new TextEncoder().encode(password)))].map(b => b.toString(16).padStart(2, '0')).join('').toUpperCase();
    const r = await fetch('https://api.pwnedpasswords.com/range/' + h.slice(0, 5)); if (!r.ok) return false;
    return (await r.text()).split('\n').some(l => l.startsWith(h.slice(5)));
  } catch (e) { return false; }
}
export async function signup(name, password, email, owner) {
  const salt = newSalt(); const hash = await clientHash(password, salt);
  await api('/auth/signup', { name, email: email || undefined, salt, hash, owner: owner || undefined });
  return loadMe();
}
export async function login(name, password) {
  const { salt } = await api('/auth/salt?name=' + encodeURIComponent(name));
  await api('/auth/login', { name, hash: await clientHash(password, salt) });
  return loadMe();
}
export async function changePassword(oldPw, newPw) {
  const { salt } = await api('/auth/salt?name=' + encodeURIComponent(ME.user.name));
  const old = await clientHash(oldPw, salt); const s2 = newSalt();
  await api('/auth/password', { old, salt: s2, hash: await clientHash(newPw, s2) });
}
export async function logout(all = false) { await api(all ? '/auth/logout-all' : '/auth/logout', {}); ME.user = null; bus.emit('me', null); }
export const POOL = { 15: 'hyper', 30: 'hyper', 60: 'bullet', 120: 'bullet', 180: 'blitz', 182: 'blitz', 300: 'blitz' };
export const POOL_NAME = { hyper: 'Hyperbullet', bullet: 'Bullet', blitz: 'Blitz' };
export function ratingText(r) { if (!r) return '1500?'; return Math.round(r.r) + (r.rd > 110 ? '?' : ''); }
export async function forgotPassword(who) { return api('/auth/forgot', { who }); }
export async function resetPassword(token, password) {
  const s2 = newSalt();
  await api('/auth/reset', { token, salt: s2, hash: await clientHash(password, s2) });
  return loadMe();
}
