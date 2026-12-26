import { startBar } from './running.js';
import { startFeel, swap, calm } from './feel.js';
import { startSaves } from './saves.js';
import { flairSrc } from './config.js';
// hypechess — app shell and router (AGPL-3.0-or-later)
// Sections: Play (home) · Train · Clone · Analysis, plus profiles, About and Settings.
import { initTexts, editButton } from './textedit.js';
import { h, $, prefs, toast, bus, go } from './util.js';
import { myId, photo, isNew } from './who.js';
import { S, loadUser, setUser, playerId, isLi, nameOf, samePlayer, player as gamesOf } from './data.js';
const idOf = u => (u.site === 'lc' ? 'li:' : '') + u.user;
import { Eng } from './engine.js';
import { tabs } from './views/nav.js';
import { CFG, ready as cfgReady } from './config.js';
import { ME, loadMe, known, ratingText } from './account.js';
import { F, isHidden } from './features.js';
import { applyLook } from './skin.js';
import { applySite } from './look.js';
import { navIcon } from './icons.js';
import { startLobby, challengeButton } from './lobbysock.js';
import { startVisits } from './visits.js';
import { myClone, look } from './league.js';

const USED = new Set(); // only pages that were opened need cleaning up (this used to download every page on the first visit)
const load = file => { USED.add(file); return import(`./views/${file}.js`); };
const v = (file, fn = 'render') => () => load(file).then(m => m[fn]);
// each route: [section, loader, ...fixed args]; the router wraps section pages with their tabs
const ROUTES = {
  '': ['play', () => v(isNew() ? 'front' : 'lobby')()], // new here: what the site does; everybody else: a board, ready to go
  'play': ['play', v('lobby')], // the same lobby at a public address: visitors can play bots without an account
  'play/game': ['play', v('lobby', 'game')],
  'play/live': ['play', v('live')],
  'play/watch': ['play', v('live', 'watch')],
  'clone': ['clone', v('clone')],
  'duel': ['clone', v('duel')],
  'cup': ['clone', v('cup')],
  'league': ['league', v('league')],
  'battle': ['clone', v('battle')],
  'train': ['train', v('train')],
  'puzzles': ['puzzles', v('puzzles')],
  'puzzles/storm': ['puzzles', () => load('puzzles').then(m => root => m.render(root, 'storm'))],
  'puzzles/streak': ['puzzles', () => load('puzzles').then(m => root => m.render(root, 'streak'))],
  'modes': ['modes', v('modes')],
  'party': ['modes', v('party')],
  'w': ['modes', v('watch')],
  'friday': ['modes', v('friday')],
  'blunders': ['blunders', v('blunders')],
  'blunders/play': ['blunders', v('playout')],
  'friend': ['play', v('friend')],
  'puzzles/themes': ['puzzles', () => load('puzzles').then(m => root => m.render(root, 'themes'))],
  'play/rated': ['play', v('rated')],
  'analysis': ['analysis', v('board')],
  'analysis/numbers': ['analysis', v('home'), true],
  'analysis/review': ['analysis', () => load('review').then(m => (root, id) => m.render(root, 'cc', id)), true],
  'review': ['analysis', v('review')],
  'profile': [null, v('user', 'mine')],
  'settings': [null, v('settings')],
  'game': [null, v('gameview')],
  'about': [null, v('about')],
  'new': [null, v('new')],
  'login': [null, v('login')],
  'signup': [null, () => load('login').then(m => root => m.render(root, 'up'))],
  'member': [null, v('user')],
  'recover': [null, v('login', 'recoverPage')],
  'admin': [null, v('admin')],
};
// old links keep working
const LEGACY = { daily: 'league', 'analysis/import': 'analysis', 'modes/second-chance': 'blunders/play', 'modes/time-bomb': 'modes', 'modes/prove-it': 'modes', 'modes/undercover-queen': 'modes', 'modes/secret-king': 'modes', 'modes/ghost': 'modes', 'modes/bomb': 'modes', 'modes/powers': 'modes', 'train/fix': 'blunders', 'bullet/finish': 'train/winning', 'bullet/scramble': 'train/scramble', 'bullet/opening': 'train/opening', 'bullet/dodge': 'train/answers', 'bullet/retake': 'train/answers', 'bullet/check': 'train/answers', 'bullet/flow': 'train/middlegame', bullet: 'train', fix: 'blunders', '@': 'member', members: 'member', games: 'analysis', dash: 'analysis', 'analysis/games': 'analysis', 'analysis/insights': 'analysis/numbers', 'analysis/openings': 'analysis/numbers', openings: 'analysis/numbers', start: 'analysis', review: 'analysis/review',
  drills: 'train', bots: 'play', convert: 'train', playbook: 'train', players: 'play', 'play/replay': 'play', 'play/clone': 'clone', forgot: 'recover', reset: 'recover',
  'train/daily': 'train', 'train/recap': 'train', 'train/won': 'train', 'train/mates': 'train', 'train/speedrun': 'train' };
const NAV = [['play', 'Play', 'play'], ['train', 'Train', 'train'], ['modes', 'Modes', 'modes'], ['league', 'League', 'league'], ['clone', 'Clone', 'clone'], ['analysis', 'Analysis', 'analysis']];
const UNDER = { blunders: 'train', puzzles: 'train' }; // pages that belong to a menu item

function header() {
  const gear = h('a', { class: 'gear', href: '/settings', title: 'Settings', 'aria-label': 'Settings' }, navIcon('settings'));
  const acct = h('span', { class: 'acct' });
  const adminTab = h('a', { href: '/admin', dataset: { k: 'admin' }, class: 'admin-tab', hidden: true }, navIcon('admin'), h('span', null, 'Admin'));
  let closeMenu = () => {}; document.addEventListener('click', e => { if (!acct.contains(e.target)) closeMenu(); }); addEventListener('keydown', e => { if (e.key === 'Escape') closeMenu(); });
  const drawAcct = () => {
    const u = ME.user;
    adminTab.hidden = !(u && (u.role === 'admin' || u.role === 'mod'));
    if (u === undefined) return acct.replaceChildren();
    // guests: their name, and one quiet way to keep it
    if (!u || u.guest) return acct.replaceChildren(u ? h('a', { class: 'guest-name', href: '/profile', title: 'Your profile' }, u.name) : '', h('a', { class: 'guest-in', href: '/login' }, 'Log in'));
    const r = u.ratings && (u.ratings.hyper.games >= u.ratings.bullet.games ? u.ratings.hyper : u.ratings.bullet);
    // chess.com-style account menu: click your name for profile, settings and sign out
    const item = (href, t, sub) => h('a', { class: 'mm-item', href }, h('b', null, t), sub ? h('span', null, sub) : null);
    const menu = h('div', { class: 'me-menu', hidden: true, role: 'menu' },
      item('/profile', 'Profile', 'Your rating, records and best hours'), item('/settings/profile', 'Edit profile', 'Picture, bio, country'),
      item('/settings/board', 'Settings', 'Boards, pieces, clocks, sound'), item('/settings/account', 'Account', 'Password and devices'),
      u.role === 'admin' || u.role === 'mod' ? item('/admin', 'Admin') : null,
      h('button', { class: 'mm-item mm-out', onclick: async () => { const { logout } = await import('./account.js'); await logout(); go('/'); } }, h('b', null, 'Sign out')));
    const close = () => { menu.hidden = true; chip.setAttribute('aria-expanded', 'false'); };
    menu.addEventListener('click', e => { if (e.target.closest('a')) close(); });
    closeMenu = close;
    const chip = h('button', { class: 'me-chip', 'aria-haspopup': 'menu', 'aria-expanded': 'false', onclick: () => { menu.hidden = !menu.hidden; chip.setAttribute('aria-expanded', String(!menu.hidden)); } }, u.avatar ? h('img', { class: 'avatar sm', src: `/api/avatar/${encodeURIComponent(u.name)}?v=${u.avatar}`, alt: '' }) : photo(myId() || u.chesscom || '', 'sm', u.name), u.flair ? h('img', { class: 'flair', src: flairSrc(u.flair), alt: '' }) : '', h('span', { class: 'mc-n' }, u.name), r && F.ratings ? h('span', { class: 'rt' }, ratingText(r)) : '', h('span', { class: 'caret' }, '▾'));
    acct.replaceChildren(chip, menu);
  };
  bus.on('me', () => { drawAcct();
    const old = document.getElementById('announce'); if (old) old.remove();
    const msg = ME.banned || (ME.site && ME.site.announce) || (ME.site && ME.site.maintenance === 'on' ? 'Games are paused for maintenance. Analysis and training still work.' : '');
    if (msg) document.getElementById('top').after(h('div', { id: 'announce', class: ME.banned ? 'alert' : 'announce', role: 'status' }, msg));
  });
  // a dot on League when your clone has played since you last looked
  const dot = () => myClone().then(async m => { const a = document.querySelector('#nav [data-k=league]'); if (!a) return; if (!m || location.pathname.startsWith('/league')) return a.classList.remove('fresh'); const v = await look(m.k); a.classList.toggle('fresh', v.diary.some(x => x[1] > (m.seen || 0))); }).catch(() => {}); setTimeout(dot, 2500); bus.on('league', dot);
  return h('header', { id: 'top' },
    h('div', { class: 'site-title' }, h('a', { href: '/', 'aria-label': 'Hypechess home' }, h('img', { src: '/img/logo.svg?v=6', alt: '' }), h('b', null, 'Hypechess'))),
    h('nav', { id: 'nav', 'aria-label': 'Main' }, ...NAV.map(([k, t, sec]) => h('a', { href: '/' + k, dataset: { k: sec } }, navIcon(k), h('span', null, t))), adminTab),
    h('div', { class: 'site-buttons' }, editButton(), challengeButton(), gear, acct));
}

// shareable player links: /u/<chess.com username> opens their Analysis
async function openPlayer(main, name) {
  if (!name) { go('/analysis'); return; }
  const my = seq, id = playerId(name), site = isLi(id) ? 'lc' : 'cc'; name = nameOf(id);
  if (name.toLowerCase() !== S.user.toLowerCase() || S.site !== site || !S.games.length) {
    setUser(site, name); bus.emit('user');
    main.replaceChildren(h('div', { class: 'box loading' }, h('p', null, 'Loading ' + name + '…'), h('p', { class: 'muted small', id: 'bootmsg' })));
    try { await loadUser({ sync: true, months: id.toLowerCase() === myId().toLowerCase() ? 0 : 3, onProgress: t => { const m = $('#bootmsg'); if (m) m.textContent = t; } }); }
    catch (e) { if (my !== seq) return; pageEnd(my); main.replaceChildren(h('div', { class: 'box' }, h('h2', null, 'Could not load ' + name), h('p', null, e.message), h('a', { class: 'button', href: '/analysis' }, 'Try another name'))); return; }
  }
  samePlayer(); if (my === seq) go('/analysis', true); // unless they went somewhere else meanwhile
}

const TITLES = { '': 'Play', play: 'Play', train: 'Hyperbullet trainer', blunders: 'Fix your blunders', friend: 'Play a friend', modes: 'Modes', party: 'Party', w: 'A game to watch', friday: 'Traitor Friday', clone: 'Clone', duel: 'Clone duel', cup: 'Clone cup', league: 'Clone League', battle: 'Clone battle', puzzles: 'Puzzles', 'puzzles/storm': 'Puzzle Storm', 'puzzles/streak': 'Puzzle Streak', analysis: 'Analysis', 'analysis/numbers': 'Your games in numbers', settings: 'Settings', about: 'About', new: 'What’s new', profile: 'Your profile', login: 'Log in', signup: 'Sign up', admin: 'Admin', 'play/live': 'Live game', 'play/watch': 'Watching' };
let seq = 0;
// a page change is one quick motion (feel.js). The bar at the top only shows when something is slow to arrive
const PG = { bar: null, t: 0, first: true };
function pageStart() {
  clearTimeout(PG.t); if (PG.first) return; PG.t = setTimeout(() => { const b = PG.bar || (PG.bar = document.body.appendChild(h('div', { id: 'pg-bar' }))); b.className = ''; void b.offsetWidth; b.className = 'run'; }, 260);
}
function pageEnd(my) { PG.first = false; if (my !== seq) return; clearTimeout(PG.t); if (PG.bar && PG.bar.className === 'run') PG.bar.className = 'done'; }
// open tabs pick up a new site version on their next page change (a real reload), or when you come back to a tab that only shows a page. Never in the middle of a game. Asked for on the side: no page waits for it
const VER = { v: null, at: Date.now(), old: false, left: 0 };
const getVer = () => fetch('/version.txt', { cache: 'no-store' }).then(r => r.ok ? r.text() : null).then(t => t && t.trim()).catch(() => null);
setTimeout(() => getVer().then(v => { VER.v = v; startVisits(v); }), 900); setTimeout(() => { if (!prefs.get('askedFun', false)) import('./askfun.js').then(m => m.startAsk()).catch(() => {}); }, 4000);
async function newer() { if (!VER.v || VER.old || Date.now() - VER.at < 60000) return; VER.at = Date.now(); const v = await getVer(); VER.old = !!v && v !== VER.v; }
// nothing is lost if this page loads again: no game, no drill, no open question, nothing half typed
const calmPage = () => { const a = document.activeElement; return /^\/(play|modes|about|profile|member\/[^/]+|train\/\w+)?\/?$/.test(location.pathname) && !document.querySelector('.modal-veil, .wait-spin, .te-bar:not([hidden]), dialog[open]') && !(a && /^(INPUT|TEXTAREA)$/.test(a.tagName) && a.value); };
document.addEventListener('visibilitychange', () => { if (document.hidden) { VER.left = Date.now(); return; } if (Date.now() - VER.left > 20000) newer().then(() => { if (VER.old && !document.hidden && calmPage()) location.reload(); }); });
setInterval(() => { if (!document.hidden) newer(); }, 90000);
// the site's files stay on this device (sw.js); then the other pages are made ready, so opening one asks nobody
const AHEAD = ['lobby', 'train', 'league', 'modes', 'clone', 'board', 'user', 'puzzles', 'blunders', 'settings', 'review'], asked = new Set(), ahead = f => { if (!f || asked.has(f)) return; asked.add(f); import(`./views/${f}.js`).catch(() => asked.delete(f)); };
function settle() {
  const idle = window.requestIdleCallback || (f => setTimeout(f, 60)), slow = navigator.connection && (navigator.connection.saveData || /2g/.test(navigator.connection.effectiveType || ''));
  if ('serviceWorker' in navigator && (location.protocol === 'https:' || prefs.get('sw', false))) navigator.serviceWorker.register('/sw.js').then(() => navigator.serviceWorker.ready).then(r => { if (!slow) setTimeout(() => r.active && r.active.postMessage('fill'), 2500); }).catch(() => {});
  setTimeout(() => idle(() => Eng.init()), slow ? 6000 : 2600); // the engine is started when the page has long been standing
  if (!slow) { const L = AHEAD.slice(), next = () => { if (L.length) idle(() => { ahead(L.shift()); setTimeout(next, 120); }); }; setTimeout(next, 700); }
}
const viewOf = href => { const a = (href || '').split('/')[1] || ''; return { '': 'lobby', play: 'lobby', train: 'train', modes: 'modes', party: 'party', w: 'watch', friday: 'friday', clone: 'clone', duel: 'duel', cup: 'cup', league: 'league', battle: 'battle', analysis: 'board', profile: 'user', member: 'user', settings: 'settings', puzzles: 'puzzles', blunders: 'blunders', review: 'review', about: 'about', new: 'new', login: 'login', signup: 'login', friend: 'friend', admin: 'admin' }[a]; };
for (const e of ['pointerover', 'touchstart', 'focusin']) addEventListener(e, x => { const a = x.target.closest && x.target.closest('a[href^="/"]'); if (a) ahead(viewOf(a.getAttribute('href'))); }, { passive: true });

export async function route() {
  if (VER.old && !/^\/play\/(live|rated|game|watch)/.test(location.pathname)) { location.reload(); return; } newer();
  const my = ++seq; pageStart(); bus.emit('page');
  // old #/ links (bookmarks, shared links) become real paths
  if (location.hash.startsWith('#/')) { history.replaceState(null, '', location.hash.slice(1) || '/'); }
  let path; try { path = decodeURI(location.pathname); } catch (e) { path = ''; } // a broken link must not break the site
  path = path.replace(/^\/+/, '').replace(/\/+$/, '');
  if (path === 'index.html') path = '';
  if (path.startsWith('u/') || path === 'u') { await cleanup(); return openPlayer($('#main'), decodeURIComponent(path.slice(2))); }
  // longest matching route prefix; the rest are arguments
  let parts = path ? path.split('/') : [], key = null, args = [];
  for (let n = parts.length; n >= 0; n--) {
    const k = parts.slice(0, n).join('/');
    if (!k && parts.length) break; // "" is the home page, not a match for every unknown address
    if (k in ROUTES) { key = k; args = parts.slice(n); break; }
    if (k in LEGACY) { go('/' + [LEGACY[k], ...parts.slice(n)].filter(Boolean).join('/'), true); return; }
  }
  if (key == null) { // no page of the app: ask the server for it, unless this address was the first one opened
    if (my > 1) { location.replace(location.href); return; }
    await cleanup(); document.title = 'Page not found · Hypechess'; $('#main').replaceChildren(h('div', { class: 'box empty' }, h('h2', null, 'Page not found'), h('a', { class: 'button', href: '/' }, 'Back to Play'))); pageEnd(my); return;
  }
  if (isHidden(key)) { go('/', true); return; } // paused features (see features.js)
  if (ME.user === undefined) await known(); if (my !== seq) return;
  const top = key.split('/')[0];
  // each public page names its own address for search engines (index.html ships with the home page's)
  { const c = document.querySelector('link[rel="canonical"]'); if (c) c.href = 'https://hypechess.pro/' + path; }
  document.title = (TITLES[key] || TITLES[top] ? (TITLES[key] || TITLES[top]) + ' · Hypechess' : 'Hypechess');
  const [section, loader, needsPlayer] = ROUTES[key];
  document.body.dataset.section = section || key.split('/')[0] || 'play';
  document.body.classList.toggle('in-game', /^play\/(game|live|rated|watch)$/.test(key)); // phones: the menu bar makes room for the board
  const navKey = !key && isNew() ? 'front' : section || ({ member: 'profile', settings: 'profile', game: 'profile' })[key.split('/')[0]] || key.split('/')[0];
  document.documentElement.dataset.at = UNDER[navKey] || navKey; document.querySelectorAll('#nav a').forEach(a => a.classList.toggle('active', a.dataset.k === (UNDER[navKey] || navKey)));
  const main = $('#main');
  try {
    if (needsPlayer && !S.user && myId()) setUser(isLi(myId()) ? 'lc' : 'cc', nameOf(myId())); // the name you gave on another page or another device
    if (needsPlayer && !S.user) { const m = await import('./views/start.js'); if (my !== seq) return; await swap(async () => { await cleanup(); const r = h('div'); main.replaceChildren(r); await m.render(r); }); pageEnd(my); return; }
    if (needsPlayer) { const t = setTimeout(() => { if (my === seq) main.replaceChildren(h('div', { class: 'box loading' }, h('p', null, 'Getting ' + S.user + '’s games…'))); }, 250); await player(); clearTimeout(t); if (my !== seq) return; }
    const fn = await loader(); if (my !== seq) return; // a newer navigation started while this one loaded
    let shown = null;
    const first = PG.first, game = /^play\/(game|rated|live)$/.test(key); await (first || game ? f => f() : swap)(async () => { // a game starts at once, without a page change
      await cleanup(); if (my !== seq) return; let root = main;
      if (section) { root = h('div'); main.replaceChildren(h('div', { class: 'page' }, tabs(section, key === 'play/game' ? '' : key), root)); }
      if (first) { if (!calm() && !document.getElementById('hold')) { main.classList.add('come'); setTimeout(() => main.classList.remove('come'), 400); } } else window.scrollTo({ top: 0 }); shown = Promise.resolve(fn(root, ...args.map(decodeURIComponent))); shown.catch(() => {});
      await Promise.race([shown, new Promise(r => setTimeout(r, 160))]); // long loaders show their own progress
      if (first) { const w = document.getElementById('hold'); if (w) w.remove(); window.HC_drawn = performance.now(); }
    });
    pageEnd(my); await shown;
  } catch (e) { console.error(e); pageEnd(my); main.replaceChildren(h('div', { class: 'box' }, h('h2', null, 'Something went wrong'), h('pre', null, String(e && e.message || e)), h('a', { class: 'button', href: '/' }, 'Back to Play'))); }
}
const player = () => gamesOf().catch(e => toast(e.message, 'bad'));
async function cleanup() { await Promise.all([...USED].map(f => import(`./views/${f}.js`).then(m => m.cleanup?.()).catch(() => {}))); }

export async function boot() {
  const D = document.documentElement;
  applySite(); applyLook();
  cfgReady.then(c => {
    // the site-wide default is for anyone who has not picked their own; it is remembered, so it is there from the start next time
    const was = prefs.get('siteLook', {}); if (!CFG.offline && (was.board !== c.look.board || was.piece !== c.look.piece)) { prefs.set('siteLook', { board: c.look.board, piece: c.look.piece }); applyLook(); }
    const ft = document.getElementById('foot-extra'); if (ft) ft.textContent = c.look.footer;
  });
  { const was = document.getElementById('top'), top = header(); if (was) was.replaceWith(top); else document.body.prepend(top); }
  addEventListener('popstate', route); addEventListener('hashchange', route); addEventListener('hc:nav', route);
  // links inside the app change the page without reloading; static pages (/learn, /privacy …) load normally
  document.addEventListener('click', e => {
    if (e.target.closest && e.target.closest('#write')) { e.preventDefault(); import('./writeus.js').then(m => m.writeUs()); return; }
    const a = e.target.closest && e.target.closest('a'); if (!a || a.target || a.hasAttribute('download') || e.defaultPrevented || e.button || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
    const href = a.getAttribute('href'); if (!href || !href.startsWith('/') || href.startsWith('//')) return;
    const at = href.split(/[/?#]/)[1]; if (at && at !== 'u' && !(at in ROUTES) && !(at in LEGACY)) return; // rules, research, the film, privacy …: ordinary pages, the browser opens them
    if (/\.[a-z0-9]+$/i.test(href.split('?')[0])) return;
    e.preventDefault(); go(href);
  });
  let wasIn = null; // re-route only when someone signs in or out, never mid-game
  bus.on('me', () => { const now = ME.user ? ME.user.name : ''; if (wasIn !== null && now !== wasIn) route(); wasIn = now; });
  // background updates refresh only pages that show data, never a game or drill in progress
  bus.on('rerender', () => { if (/^\/analysis\/numbers\/?$/.test(location.pathname)) route(); });
  initTexts();
  loadMe(); startFeel(); startBar(); startLobby(); startSaves();
  // training arrived from another device: pages that show it are drawn again
  bus.on('saves', () => { if (/^\/(train|blunders|play)?\/?$/.test(location.pathname)) route(); });
  // thousands of games take a moment to read: pages that don't show them come first
  if (S.user) { if (/^\/(analysis|review|u)\b/.test(location.pathname)) player(); else setTimeout(() => (window.requestIdleCallback || (f => f()))(player, { timeout: 4000 }), 2500); }
  route(); // Play renders at once; Analysis and Train wait for the player's games
  if (document.readyState === 'complete') settle(); else addEventListener('load', settle, { once: true });
}
