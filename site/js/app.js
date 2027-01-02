// hypechess — the router and the top bar (AGPL-3.0-or-later)
// Four pages do the work: Clone (the front page), Train, Analysis and Profile. views/chair.js (sit in a real game) is put away for now: nothing leads to it.
import { h, $, prefs, bus, go } from './util.js';
import { S, setUser, isLi, nameOf } from './data.js';
import { Eng } from './engine.js';
import { ready as cfgReady } from './config.js';
import { ME, loadMe, known } from './account.js';
import { myId } from './who.js';
import { startVisits } from './visits.js';
import { startSaves } from './saves.js';

// address: [file in views/, its function, title, item of the menu]. What follows in the address is given to the function
const ROUTES = {
  '': ['clone', 'render', 'Hypechess: play a clone of any chess player', 'clone'],
  'clone': ['clone', 'render', 'Clone', 'clone'],
  'train': ['train', 'render', 'Train', 'train'],
  'analysis': ['analysis', 'render', 'Analysis', 'analysis'],
  'profile': ['profile', 'render', 'Profile', 'profile'],
  'settings': ['settings', 'render', 'Settings'],
  'login': ['login', 'render', 'Sign in'],
  'signup': ['login', 'signup', 'Create an account'],
  'recover': ['login', 'recoverPage', 'Forgot your password'],
  'reset': ['login', 'resetPage', 'New password'],
  'about': ['about', 'render', 'About'],
  'admin': ['admin', 'render', 'Admin', 'admin'],
};
// addresses of older versions: links to them still lead somewhere sensible (site/_redirects is written from this list)
const LEGACY = { bullet: 'train', blunders: 'train', puzzles: 'train', drills: 'train', fix: 'train', daily: 'train', playbook: 'train', convert: 'train', modes: '', party: '', friday: '', w: '', new: '', today: '',
  chair: '', play: '', friend: '', duel: '', cup: '', league: '', battle: '', bots: '', players: '',
  'review/cc': 'analysis', review: 'analysis', game: 'analysis', games: 'analysis', dash: 'analysis', start: 'analysis', openings: 'analysis', member: '', members: '', u: '', '@': '', forgot: 'recover' };

let seq = 0, view = null, first = true;
const say = e => h('div', { class: 'box text' }, h('h1', null, 'This page did not load'), h('p', null, String((e && e.message) || e)), h('button', { class: 'btn', onclick: () => location.reload() }, 'Load it again'));

export async function route() {
  const my = ++seq, main = $('#main'); bus.emit('page');
  if (location.hash.startsWith('#/')) history.replaceState(null, '', location.hash.slice(1)); // the very first addresses
  const parts = location.pathname.split('/').filter(Boolean).map(p => { try { return decodeURIComponent(p); } catch (e) { return p; } }); // a broken link must not break the site
  if (parts[0] === 'index.html') parts.length = 0;
  let key = null, args = [];
  for (let n = parts.length; n >= 0 && key == null; n--) {
    const k = parts.slice(0, n).join('/'); if (!k && parts.length) break;
    if (Object.hasOwn(ROUTES, k)) { key = k; args = parts.slice(n); }
    else if (Object.hasOwn(LEGACY, k)) return go('/' + [LEGACY[k], ...(LEGACY[k] === 'analysis' && k !== 'review/cc' ? [] : LEGACY[k] === 'analysis' || LEGACY[k] === 'profile' ? parts.slice(n).map(encodeURIComponent) : [])].filter(Boolean).join('/'), true);
  }
  if (key === 'clone' && !args.length) return go('/', true); // the front page
  if (view && view.cleanup) { try { view.cleanup(); } catch (e) { console.error(e); } } view = null;
  const [file, fn, title, item] = ROUTES[key] || [null, null, 'Page not found'];
  document.title = key === '' ? title : title + ' - Hypechess';
  const c = document.querySelector('link[rel=canonical]'); if (c) c.href = 'https://hypechess.pro/' + [key, ...(key === 'clone' ? args.slice(0, 1).map(encodeURIComponent) : [])].filter(Boolean).join('/');
  for (const a of document.querySelectorAll('#nav a')) { const on = a.dataset.k === item; a.classList.toggle('on', on); if (on) a.setAttribute('aria-current', 'page'); else a.removeAttribute('aria-current'); }
  if (!first) scrollTo(0, 0);
  if (key == null) { main.replaceChildren(h('div', { class: 'box text' }, h('h1', null, 'Page not found'), h('p', null, h('a', { href: '/' }, 'Go to the front page')))); return; }
  try {
    const [m] = await Promise.all([import(`./views/${file}.js`), ME.user === undefined ? known() : null]); if (my !== seq) return;
    view = m; const root = h('div'); main.replaceChildren(root); await m[fn](root, ...args);
  } catch (e) { console.error(e); if (my === seq) main.replaceChildren(say(e)); }
  if (first) { first = false; window.HC_drawn = performance.now(); }
}

// ---------- the top bar ----------
function bar() {
  const u = ME.user, staff = u && (u.role === 'admin' || u.role === 'mod'), nav = $('#nav'); let a = nav.querySelector('[data-k=admin]');
  if (staff && !a) nav.append(a = h('a', { href: '/admin', 'data-k': 'admin' }, 'Admin')); if (!staff && a) a.remove();
  const enter = $('#enter'); enter.hidden = u === undefined; enter.textContent = u && !u.guest ? u.name : 'Sign in'; enter.href = u && !u.guest ? '/settings/account' : '/login';
  const text = ME.banned || (ME.site && ME.site.announce) || '', line = $('#say'); line.hidden = !text; line.textContent = text;
}

// ---------- a new version of the site: taken at the next change of page, never in the middle of something ----------
const ver = { now: null, at: 0, old: false };
const askVer = () => fetch('/version.txt', { cache: 'no-store' }).then(r => (r.ok ? r.text() : null)).then(t => t && t.trim()).catch(() => null);
// the version this page was made from: the kept copy can be older than what the server has
const kept = navigator.serviceWorker && navigator.serviceWorker.controller ? caches.open('hypechess').then(c => c.match('/files.json')).then(r => (r ? r.json() : null)).then(M => M && M.v).catch(() => null) : Promise.resolve(null);
async function newer() { if (!ver.now || ver.old || Date.now() - ver.at < 60000) return; ver.at = Date.now(); const v = await askVer(); ver.old = !!v && v !== ver.now; }
const move = () => { if (ver.old) location.reload(); else { newer(); route(); } };

function boot() {
  cfgReady.then(() => {});
  addEventListener('popstate', move); addEventListener('hc:nav', move);
  document.addEventListener('click', e => { // links within the app change the page without loading it again
    const a = e.target.closest && e.target.closest('a'); if (!a || a.target || a.hasAttribute('download') || e.defaultPrevented || e.button || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
    const href = a.getAttribute('href') || ''; if (!/^\/(?!\/)/.test(href) || /\.\w+$/.test(href.split('?')[0])) return;
    const at = href.split(/[/?#]/)[1]; if (at && !Object.hasOwn(ROUTES, at) && !Object.hasOwn(LEGACY, at)) return; // privacy, terms: pages of their own
    e.preventDefault(); go(href);
  });
  let was = null;
  bus.on('me', () => { bar(); const n = ME.user && !ME.user.guest ? ME.user.name : ''; if (was !== null && n !== was && !(view && view.stays)) route(); was = n; }); // signed in or out
  bus.on('saves', () => { if (location.pathname === '/train' && !document.querySelector('.arena.on')) route(); }); // training from another device arrived
  if (!S.user && myId()) setUser(isLi(myId()) ? 'lc' : 'cc', nameOf(myId()));
  loadMe(); startSaves(); route();
  setTimeout(() => askVer().then(async v => { ver.now = await kept || v; ver.old = !!v && v !== ver.now; ver.at = Date.now(); startVisits(v); }), 900);
  const settle = () => {
    if ('serviceWorker' in navigator && (location.protocol === 'https:' || prefs.get('sw', false))) navigator.serviceWorker.register('/sw.js').then(() => navigator.serviceWorker.ready).then(r => setTimeout(() => r.active && r.active.postMessage('fill'), 2500)).catch(() => {});
    setTimeout(() => Eng.init(), 3000);
  };
  if (document.readyState === 'complete') settle(); else addEventListener('load', settle, { once: true });
}
boot();
