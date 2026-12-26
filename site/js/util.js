// hypechess — shared helpers (AGPL-3.0-or-later)
export const $ = (s, r = document) => r.querySelector(s);
export const $$ = (s, r = document) => [...r.querySelectorAll(s)];

// Safe DOM builder: h('div', {class:'x', onclick: fn}, 'text', child, [children])
export function h(tag, attrs, ...kids) {
  const e = document.createElement(tag);
  if (attrs) for (const [k, v] of Object.entries(attrs)) {
    if (v == null || v === false) continue;
    if (k.startsWith('on') && typeof v === 'function') e.addEventListener(k.slice(2), v);
    else if (k === 'style' && typeof v === 'object') Object.assign(e.style, v);
    else if (k === 'dataset') Object.assign(e.dataset, v);
    else if (v === true) e.setAttribute(k, '');
    else e.setAttribute(k, String(v));
  }
  const add = k => { if (k == null || k === false) return; if (Array.isArray(k)) k.forEach(add); else e.append(k instanceof Node ? k : document.createTextNode(String(k))); };
  kids.forEach(add);
  return e;
}
export const svgNS = 'http://www.w3.org/2000/svg';
export function s(tag, attrs, ...kids) {
  const e = document.createElementNS(svgNS, tag);
  if (attrs) for (const [k, v] of Object.entries(attrs)) {
    if (v == null) continue;
    if (k.startsWith('on') && typeof v === 'function') e.addEventListener(k.slice(2), v);
    else e.setAttribute(k, String(v));
  }
  kids.forEach(k => k != null && e.append(k instanceof Node ? k : document.createTextNode(String(k))));
  return e;
}

export const pct = (a, b, d = 1) => (b ? +(100 * a / b).toFixed(d) : null);
export const avg = xs => { const v = xs.filter(x => x != null && !Number.isNaN(x)); return v.length ? v.reduce((a, b) => a + b, 0) / v.length : null; };
export const median = xs => { const v = xs.filter(x => x != null).sort((a, b) => a - b); return v.length ? v[Math.floor(v.length / 2)] : null; };
export const fx = (v, d = 1) => (v == null || Number.isNaN(v) ? '—' : (+v).toFixed(d));
export const fint = v => (v == null ? '—' : Math.round(v).toLocaleString('en-US'));
// in-site navigation without reloading: /play, /member/name … (old #/ links are converted by the router)
export function go(path, replace = false) {
  path = String(path).replace(/^#/, '') || '/'; if (!path.startsWith('/')) path = '/' + path;
  if (path === location.pathname + location.search) { dispatchEvent(new Event('hc:nav')); return; }
  history[replace ? 'replaceState' : 'pushState'](null, '', path); dispatchEvent(new Event('hc:nav'));
}
export const sleep = ms => new Promise(r => setTimeout(r, ms));
export const tick = () => new Promise(r => setTimeout(r, 0));
export const rnd = a => a[Math.floor(Math.random() * a.length)];
export const shuffle = a => { const b = a.slice(); for (let i = b.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [b[i], b[j]] = [b[j], b[i]]; } return b; };
export const now = () => performance.now();
export const dateStr = t => { const d = new Date(t * 1000); return d.toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: '2-digit' }) + ' ' + d.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' }); };
export const isHttps = u => typeof u === 'string' && /^https:\/\//.test(u);
export function link(url, text) { const a = h('a', { target: '_blank', rel: 'noopener' }, text); if (isHttps(url)) a.href = url; return a; }

// Win probability (Lichess formula), cp from the mover's/any POV
export const wp = cp => 1 / (1 + Math.exp(-0.00368208 * Math.max(-2000, Math.min(2000, cp))));

// ---------- IndexedDB key/value store ----------
let dbp = null;
function open() {
  if (dbp) return dbp;
  dbp = new Promise((res, rej) => {
    let r;
    try { r = indexedDB.open('hypechess', 1); } catch (e) { return rej(e); }
    r.onupgradeneeded = () => { r.result.createObjectStore('kv'); };
    r.onsuccess = () => res(r.result);
    r.onerror = () => rej(r.error);
  });
  return dbp;
}
const mem = new Map();
export const kv = {
  async get(k, d = null) {
    try { const db = await open(); return await new Promise((res, rej) => { const q = db.transaction('kv').objectStore('kv').get(k); q.onsuccess = () => res(q.result ?? d); q.onerror = () => rej(q.error); }); }
    catch (e) { return mem.has(k) ? mem.get(k) : d; }
  },
  async set(k, v) {
    try { const db = await open(); await new Promise((res, rej) => { const t = db.transaction('kv', 'readwrite'); t.objectStore('kv').put(v, k); t.oncomplete = res; t.onerror = () => rej(t.error); }); }
    catch (e) { mem.set(k, v); }
    bus.emit('kv', k);
  },
  async del(k) { try { const db = await open(); await new Promise(res => { const t = db.transaction('kv', 'readwrite'); t.objectStore('kv').delete(k); t.oncomplete = res; }); } catch (e) { mem.delete(k); } },
  async keys(prefix = '') {
    try { const db = await open(); return await new Promise(res => { const q = db.transaction('kv').objectStore('kv').getAllKeys(); q.onsuccess = () => res(q.result.filter(k => String(k).startsWith(prefix))); }); }
    catch (e) { return [...mem.keys()].filter(k => k.startsWith(prefix)); }
  },
};

// Small local settings (sync, localStorage)
export const prefs = {
  get(k, d) { try { const v = JSON.parse(localStorage.getItem('hc_' + k)); return v ?? d; } catch (e) { return d; } },
  set(k, v) { try { localStorage.setItem('hc_' + k, JSON.stringify(v)); } catch (e) {} bus.emit('pref', k); },
};

// Event bus
const listeners = {};
export const bus = {
  on(ev, fn) { (listeners[ev] ||= new Set()).add(fn); return () => listeners[ev].delete(fn); },
  off(ev, fn) { if (listeners[ev]) listeners[ev].delete(fn); },
  emit(ev, data) { (listeners[ev] || []).forEach(fn => { try { fn(data); } catch (e) { console.error(e); } }); },
};

export function toast(msg, kind = '') {
  const t = h('div', { class: 'toast ' + kind }, msg);
  document.body.append(t);
  setTimeout(() => t.classList.add('out'), 2600);
  setTimeout(() => t.remove(), 3200);
}

// number of live games on screen; background engine work pauses while one is running
export const liveGames = { n: 0 };
// EG → Egypt
export const regionName = (() => { try { const d = new Intl.DisplayNames(['en'], { type: 'region' }); return c => d.of(c); } catch (e) { return c => c; } })();
