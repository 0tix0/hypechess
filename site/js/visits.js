// Hypechess — counts visits for the owner's dashboard (AGPL-3.0-or-later)
// What is sent: which kind of page is open, for how long, the window's width, the browser's language, the page that linked here and whether this
// browser was here before. No name, no account, no cookie, no names of players. The other end is worker/src/stats.js, which says what is kept.
import { bus, prefs } from './util.js';
import { ME } from './account.js';

const KEY = 'hc_visit', GAP = 1800e3, quiet = !!navigator.globalPrivacyControl; let V = null, page = '', timer = 0, every = 60, ver = '', touched = false, began = 0;
const read = () => { try { return JSON.parse(localStorage.getItem(KEY)); } catch (e) { return null; } }, write = () => { try { localStorage.setItem(KEY, JSON.stringify(V)); } catch (e) { /* private window */ } };
// what every message says besides its own news: touched by a person, signed in, or the owner's own visit (those are kept apart)
const about = () => ({ ...(touched ? { h: 1 } : {}), ...(ME.user && !ME.user.guest ? { m: 1 } : {}), ...(prefs.get('own', false) ? { o: 1 } : {}) });
function send(m, bye = false) {
  V.last = Date.now(); write(); const text = JSON.stringify({ v: V.id, p: page, ...m, ...about() });
  if (bye && navigator.sendBeacon) { navigator.sendBeacon('/api/visit', text); return; }
  fetch('/api/visit', { method: 'POST', body: text, keepalive: true }).then(r => r.json()).then(r => { if (r && r.every) every = r.every; }).catch(() => {});
}
// a page by its kind: never an id or a player's name
export function pageName(path) {
  const [a = '', b = '', c = ''] = path.replace(/^\/+|\/+$/g, '').split('/'), word = /^[a-z-]{2,20}$/.test(b); if (!a) return '/play';
  if (a === 'modes') return '/modes' + (word ? '/' + b : '') + (c ? ' with a friend' : ''); if (a === 'clone') return b ? '/clone, a player' : '/clone'; if (a === 'member') return '/member'; if (a === 'game' || a === 'review') return '/review';
  if (a === 'play' && b) return '/play/' + ({ game: 'rated game', live: 'game with a person', rated: 'game with a bot', watch: 'watching', friend: 'friend' }[b] || 'other'); return '/' + a.slice(0, 20) + (['train', 'puzzles', 'settings'].includes(a) && word ? '/' + b : '');
}
function begin() {
  const n = quiet ? { n: 0, at: 0 } : prefs.get('visits', { n: 0, at: 0 }), q = new URLSearchParams(location.search), now = Date.now(); began = now; if (!quiet) prefs.set('visits', { n: n.n + 1, at: now });
  V = { id: [...crypto.getRandomValues(new Uint8Array(12))].map(x => (x % 36).toString(36)).join(''), last: now };
  send({ r: document.referrer.slice(0, 200), f: (q.get('from') || q.get('utm_source') || '').slice(0, 30), w: innerWidth, l: navigator.language, n: n.n + 1, q: n.at || 0, x: ver, ...(quiet ? { g: 1 } : {}) });
}
const here = m => { if (Date.now() - V.last > GAP) begin(); else send(m || {}); };
const beat = () => { clearTimeout(timer); timer = setTimeout(() => { if (!document.hidden) here(); beat(); }, every * 1000); };

export function startVisits(version) {
  if (/headless/i.test(navigator.userAgent)) return; ver = version || ''; page = pageName(location.pathname); const old = read(); mine();
  if (old && old.id && Date.now() - old.last < GAP) { V = old; send({}); } else begin(); beat();
  bus.on('page', () => { const p = pageName(location.pathname); if (p === page) return; page = p; here(); });
  bus.on('did', what => here({ a: what })); bus.on('me', mine);
  document.addEventListener('visibilitychange', () => { if (document.hidden) send({ z: 1 }, true); else here(); });
  const touch = () => { touched = true; for (const k of ['pointerdown', 'keydown', 'wheel', 'touchstart']) removeEventListener(k, touch, true); if (Date.now() - began < 5000) setTimeout(() => here(), 800); }; for (const k of ['pointerdown', 'keydown', 'wheel', 'touchstart']) addEventListener(k, touch, { capture: true, passive: true });
  if (window.HC_drawn) setTimeout(() => send({ t: Math.round(window.HC_drawn) }), 900); // how long the first page took to appear
}
function mine() { if (ME.user && ME.user.role === 'admin' && !prefs.get('own', false)) { prefs.set('own', true); if (V) send({}); } }

// ---------- something broke for somebody: the message and the place in the code, nothing else ----------
let told = 0; const said = new Set(), spot = s => String(s || '').split('\n').map(l => (l.match(/\/js\/([^\s)]+)/) || [])[1]).filter(Boolean).slice(0, 2).join(' < ').slice(0, 120);
function fault(e, at) { const m = String((e && e.message) || e || '').slice(0, 220), k = m + at; if (!m || !V || told >= 5 || said.has(k) || !at || /ResizeObserver|Script error|Load failed|Failed to fetch|NetworkError|network error|AbortError|aborted|extension:|adsbygoogle/i.test(k)) return; told++; said.add(k); send({ e: m, at, x: ver }); }
addEventListener('error', e => { if (e.error || e.message) fault(e.error || e.message, spot(e.error && e.error.stack) || (/\/js\//.test(e.filename || '') ? `${e.filename.split('/js/')[1]}:${e.lineno}` : '')); });
addEventListener('unhandledrejection', e => { const r = e.reason; if (r && r.name !== 'AbortError') fault(r, spot(r.stack)); });
