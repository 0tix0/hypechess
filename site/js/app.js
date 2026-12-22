import { flairSrc } from './config.js';
// hypechess — app shell and router (AGPL-3.0-or-later)
// Sections: Play (home) · Train · Analysis · Players · Profile, plus About and Settings.
import { initTexts, editButton } from './textedit.js';
import { h, $, prefs, toast, bus, go } from './util.js';
import { S, loadUser, setTc, tcLabel, setUser, playerId, isLi, nameOf } from './data.js';
const idOf = u => (u.site === 'lc' ? 'li:' : '') + u.user;
import { Eng } from './engine.js';
import { tabs } from './views/nav.js';
import { CFG, ready as cfgReady } from './config.js';
import { ME, loadMe, ratingText } from './account.js';
import { F, isHidden } from './features.js';
import { fixPiece, fixBoard } from './themes.js';
import { startLobby, challengeButton } from './lobbysock.js';

const USED = new Set(); // only pages that were opened need cleaning up (this used to download every page on the first visit)
const load = file => { USED.add(file); return import(`./views/${file}.js`); };
const v = (file, fn = 'render') => () => load(file).then(m => m[fn]);
// each route: [section, loader, ...fixed args]; the router wraps section pages with their tabs
const ROUTES = {
  '': ['play', v('lobby')],
  'play': ['play', v('lobby')], // the same lobby at a public address: visitors can play bots without an account
  'play/game': ['play', v('lobby', 'game')],
  'play/live': ['play', v('live')],
  'play/watch': ['play', v('live', 'watch')],
  'clone': ['clone', v('clone')],
  'puzzles': ['puzzles', v('puzzles')],
  'puzzles/storm': ['puzzles', () => load('puzzles').then(m => root => m.render(root, 'storm'))],
  'puzzles/streak': ['puzzles', () => load('puzzles').then(m => root => m.render(root, 'streak'))],
  'bullet': ['bullet', v('bullet')],
  'puzzles/themes': ['puzzles', () => load('puzzles').then(m => root => m.render(root, 'themes'))],
  'play/rated': ['play', v('rated')],
  'play/replay': ['play', () => load('convert').then(m => root => m.render(root, 'replay'))],
  'train': ['train', v('daily')],
  'train/daily': ['train', v('daily')],
  'train/fix': ['train', () => load('drills').then(m => root => m.render(root, 'fix')), true],
  'train/recap': ['train', () => load('drills').then(m => root => m.render(root, 'recap')), true],
  'train/won': ['train', () => load('convert').then(m => root => m.render(root, 'won')), true],
  'train/mates': ['train', () => load('convert').then(m => root => m.render(root, 'mates')), true],
  'train/speedrun': ['train', () => load('openings').then(m => root => m.render(root, 'drill')), true],
  'analysis': ['analysis', v('home'), true],
  'analysis/games': ['analysis', v('games'), true],
  'analysis/review': ['analysis', () => load('review').then(m => (root, id) => m.render(root, 'cc', id)), true],
  'analysis/import': ['analysis', v('review', 'importPage')],
  'review': ['analysis', v('review')],
  'analysis/insights': ['analysis', v('dash'), true],
  'analysis/openings': ['analysis', () => load('openings').then(m => root => m.render(root, 'tree')), true],
  'players': [null, v('players')],
  'profile': [null, () => Promise.resolve(() => go(ME.user ? '/member/' + encodeURIComponent(ME.user.name) : '/login', true))],
  'settings': [null, v('settings')],
  'game': [null, v('gameview')],
  'playbook': [null, v('playbook')],
  'about': [null, v('about')],
  'login': [null, v('login')],
  'signup': [null, () => load('login').then(m => root => m.render(root, 'up'))],
  'member': [null, v('user')],
  'forgot': [null, v('reset', 'forgot')],
  'reset': [null, v('reset')],
  'admin': [null, v('admin')],
};
// old links keep working
const LEGACY = { '@': 'member', members: 'member', dash: 'analysis/insights', games: 'analysis/games', review: 'analysis/review', 'drills/fix': 'train/fix', 'drills/recap': 'train/recap', drills: 'train/fix',
  'convert/won': 'train/won', 'convert/mates': 'train/mates', convert: 'train/won', 'openings/tree': 'analysis/openings', 'openings/drill': 'train/speedrun', openings: 'analysis/openings', start: 'analysis', 'play/clone': 'clone' };
const NAV = [['play', 'Play', 'play'], ['puzzles', 'Puzzles', 'puzzles'], ['bullet', 'Bullet', 'bullet'], ['clone', 'Clone', 'clone'], ['analysis', 'Analysis', 'analysis'], ['profile', 'Profile', 'profile']];

function header() {
  const tc = h('select', { class: 'select tc', 'aria-label': 'Time control filter for analysis', title: 'Which games Analysis and Train use' }, ...Object.entries(tcLabel).map(([val, t]) => h('option', { value: val }, t)));
  tc.value = S.tc; tc.onchange = () => { setTc(tc.value); route(); };
  // type any chess.com username from any page to analyse it
  const dl = h('datalist', { id: 'recent-players' });
  const who = h('input', { class: 'input who-box', list: 'recent-players', placeholder: 'chess.com name or li:name', 'aria-label': 'Analyse a player: a chess.com name, or li:name for Lichess', autocomplete: 'off', spellcheck: 'false' });
  const fill = () => { who.value = S.user && S.site !== 'li' ? idOf(S) : S.user ? S.user + ' (imported)' : ''; dl.replaceChildren(...prefs.get('recent', []).filter(u => u.site !== 'li').map(u => h('option', { value: idOf(u) }))); };
  fill(); bus.on('user', fill);
  const form = h('form', { class: 'who-form', onsubmit: e => { e.preventDefault(); const u = who.value.trim().replace(/\s*\(imported\)$/, ''); if (u && playerId(u).toLowerCase() !== idOf(S).toLowerCase()) go('/u/' + encodeURIComponent(playerId(u))); else { who.blur(); go('/analysis'); } } }, who, dl);
  who.onfocus = () => who.select();
  const gear = h('a', { class: 'gear', href: '/settings', title: 'Settings', 'aria-label': 'Settings' }, '⚙');
  const acct = h('span', { class: 'acct' });
  const adminTab = h('a', { href: '/admin', dataset: { k: 'admin' }, class: 'admin-tab', hidden: true }, 'Admin');
  let closeMenu = () => {}; document.addEventListener('click', e => { if (!acct.contains(e.target)) closeMenu(); }); addEventListener('keydown', e => { if (e.key === 'Escape') closeMenu(); });
  const drawAcct = () => {
    const u = ME.user;
    adminTab.hidden = !(u && (u.role === 'admin' || u.role === 'mod'));
    if (u === undefined) return acct.replaceChildren();
    const prof = document.querySelector('#nav a[data-k="profile"]'); if (prof) prof.href = u ? '/member/' + encodeURIComponent(u.name) : '/login';
    if (!u) return acct.replaceChildren(ME.offline ? '' : h('a', { class: 'button button-empty signin', href: '/login' }, 'Log in'), ME.offline ? '' : h('a', { class: 'button signup', href: '/signup' }, 'Sign up'));
    const r = u.ratings && (u.ratings.hyper.games >= u.ratings.bullet.games ? u.ratings.hyper : u.ratings.bullet);
    // chess.com-style account menu: click your name for profile, settings and sign out
    const profUrl = '/member/' + encodeURIComponent(u.name);
    const item = (href, t, sub) => h('a', { class: 'mm-item', href }, h('b', null, t), sub ? h('span', null, sub) : null);
    const menu = h('div', { class: 'me-menu', hidden: true, role: 'menu' },
      item(profUrl, 'Profile', 'Your games and stats'), item('/settings/profile', 'Edit profile', 'Picture, bio, country'),
      item('/puzzles/themes', 'Puzzle stats'), item('/settings/board', 'Board and pieces'), item('/settings/sound', 'Sound'), item('/settings/password', 'Password'),
      u.role === 'admin' || u.role === 'mod' ? item('/admin', 'Admin') : null,
      h('button', { class: 'mm-item mm-out', onclick: async () => { const { logout } = await import('./account.js'); await logout(); go('/'); } }, h('b', null, 'Sign out')));
    const close = () => { menu.hidden = true; chip.setAttribute('aria-expanded', 'false'); };
    menu.addEventListener('click', e => { if (e.target.closest('a')) close(); });
    closeMenu = close;
    const chip = h('button', { class: 'me-chip', 'aria-haspopup': 'menu', 'aria-expanded': 'false', onclick: () => { menu.hidden = !menu.hidden; chip.setAttribute('aria-expanded', String(!menu.hidden)); } }, u.avatar ? h('img', { class: 'avatar sm', src: `/api/avatar/${encodeURIComponent(u.name)}?v=${u.avatar}`, alt: '' }) : h('span', { class: 'avatar sm letter' }, u.name[0].toUpperCase()), u.flair ? h('img', { class: 'flair', src: flairSrc(u.flair), alt: '' }) : '', u.name, r && F.ratings ? h('span', { class: 'rt' }, ratingText(r)) : '', h('span', { class: 'caret' }, '▾'));
    acct.replaceChildren(chip, menu);
  };
  bus.on('me', () => { drawAcct();
    const old = document.getElementById('announce'); if (old) old.remove();
    const msg = ME.banned || (ME.site && ME.site.announce) || (ME.site && ME.site.maintenance === 'on' ? 'Games are paused for maintenance. Analysis and training still work.' : '');
    if (msg) document.getElementById('top').after(h('div', { id: 'announce', class: ME.banned ? 'alert' : 'announce', role: 'status' }, msg));
  });
  return h('header', { id: 'top' },
    h('div', { class: 'site-title' }, h('a', { href: '/', 'aria-label': 'Hypechess home' }, h('img', { src: '/img/logo.svg', alt: '' }), h('b', { style: 'font-weight:400' }, 'Hype', h('span', null, 'chess')))),
    h('nav', { id: 'nav', 'aria-label': 'Main' }, ...NAV.map(([k, t, sec]) => h('a', { href: '/' + k, dataset: { k: sec } }, t)), adminTab),
    h('div', { class: 'site-buttons' }, form, tc, editButton(), challengeButton(), gear, acct));
}

// shareable player links: /u/<chess.com username> opens their Analysis
async function openPlayer(main, name) {
  if (!name) { go('/analysis'); return; }
  const my = seq, id = playerId(name), site = isLi(id) ? 'lc' : 'cc'; name = nameOf(id);
  if (name.toLowerCase() !== S.user.toLowerCase() || S.site !== site || !S.games.length) {
    setUser(site, name); bus.emit('user');
    main.replaceChildren(h('div', { class: 'box loading' }, h('p', null, 'Loading ' + name + '…'), h('p', { class: 'muted small', id: 'bootmsg' })));
    try { await loadUser({ sync: true, onProgress: t => { const m = $('#bootmsg'); if (m) m.textContent = t; } }); }
    catch (e) { if (my !== seq) return; pageEnd(my); main.replaceChildren(h('div', { class: 'box' }, h('h2', null, 'Could not load ' + name), h('p', null, e.message), h('a', { class: 'button', href: '/analysis' }, 'Try another name'))); return; }
  }
  if (my === seq) go('/analysis', true); // unless they went somewhere else meanwhile
}

const TITLES = { clone: 'Clone', puzzles: 'Puzzles', 'puzzles/storm': 'Puzzle Storm', 'puzzles/streak': 'Puzzle Streak', bullet: 'Bullet trainer', analysis: 'Analysis', 'analysis/games': 'Your games', 'analysis/import': 'Review a PGN', settings: 'Settings', about: 'About', login: 'Log in', signup: 'Sign up', admin: 'Admin', 'play/live': 'Live game', 'play/watch': 'Watching' };
let seq = 0;
let userReady = Promise.resolve();
// pages anyone can see; everything else asks visitors to sign up first
const PUBLIC = new Set(['', 'play', 'member', 'players', 'about', 'login', 'signup', 'forgot', 'reset', 'game', 'review']);
let LANDING = null;
// page changes feel like real pages: a loading bar runs, the old page dims, the new one settles in
const PG = { bar: null, t0: 0, first: true };
function pageStart() {
  if (PG.first) return; const b = PG.bar || (PG.bar = document.body.appendChild(h('div', { id: 'pg-bar' })));
  PG.t0 = performance.now(); b.className = ''; void b.offsetWidth; b.className = 'run'; $('#main').classList.add('pg-out');
  const my = seq; setTimeout(() => { if (my === seq && $('#main').classList.contains('pg-out')) pageEnd(my); }, 1200); // pages that redirect or bail out early
}
async function pageEnd(my) {
  if (PG.first) { PG.first = false; return; }
  const wait = 180 - (performance.now() - PG.t0); if (wait > 0) await new Promise(r => setTimeout(r, wait)); // never a jarring instant swap
  if (my !== seq) return;
  const m = $('#main'); m.classList.remove('pg-out', 'pg-in'); void m.offsetWidth; m.classList.add('pg-in'); if (PG.bar) PG.bar.className = 'done';
}
// open tabs pick up a new site version on their next page change (a real reload), never in the middle of a game
const VER = { v: null, at: 0 };
const getVer = () => fetch('/version.txt', { cache: 'no-store' }).then(r => r.ok ? r.text() : null).then(t => t && t.trim()).catch(() => null);
getVer().then(v => { VER.v = v; VER.at = Date.now(); });
async function stale() {
  if (!VER.v || Date.now() - VER.at < 60000) return false; VER.at = Date.now();
  const v = await getVer(); return !!v && v !== VER.v;
}
export async function route() {
  if (!/^\/play\/(live|rated|game|watch)/.test(location.pathname) && await stale()) { location.reload(); return; }
  const my = ++seq; pageStart();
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
  if (key == null) { // no such page
    await cleanup(); document.title = 'Page not found · Hypechess'; $('#main').replaceChildren(h('div', { class: 'box empty' }, h('h2', null, 'Page not found'), h('a', { class: 'button', href: '/' }, 'Back to Play'))); pageEnd(my); return;
  }
  if (isHidden(key)) { go('/', true); return; } // paused features (see features.js)
  await (ME.ready || loadMe()); if (my !== seq) return;
  const top = key.split('/')[0];
  // visitors may play bots (unrated, kept in this browser); rated games and replays need an account
  if (!ME.user && !ME.offline && (!PUBLIC.has(top) || key === 'play/rated' || key === 'play/replay') && key !== 'play/live' && key !== 'play/watch') { go('/signup?next=' + encodeURIComponent('/' + path), true); return; }
  if (!ME.user && key === '') { document.body.dataset.section = 'landing'; // visitors: the landing page (also in index.html for search engines)
    await cleanup(); document.querySelectorAll('#nav a').forEach(a => a.classList.remove('active'));
    document.documentElement.classList.remove('signed-in'); $('#main').replaceChildren(LANDING.cloneNode(true)); load('landing').then(m => { if (my === seq) m.mount($('#main')); }); document.title = 'Hypechess · fast chess, played properly'; window.scrollTo({ top: 0 }); pageEnd(my); return;
  }
  // each public page names its own address for search engines (index.html ships with the home page's)
  { const c = document.querySelector('link[rel="canonical"]'); if (c) c.href = 'https://hypechess.pro/' + path; }
  document.title = key === 'play' && !ME.user ? 'Play bullet chess against bots, no account · Hypechess' : (TITLES[key] || TITLES[top] ? (TITLES[key] || TITLES[top]) + ' · Hypechess' : 'Hypechess · fast chess, played properly');
  const [section, loader, needsPlayer] = ROUTES[key];
  document.body.dataset.section = section || key.split('/')[0] || 'play';
  const navKey = section || ({ member: 'profile', settings: 'profile', game: 'profile' })[key.split('/')[0]] || key.split('/')[0];
  document.querySelectorAll('#nav a').forEach(a => a.classList.toggle('active', a.dataset.k === navKey));
  const main = $('#main');
  try {
    await cleanup();
    let root = main;
    if (section) { root = h('div'); main.replaceChildren(h('div', { class: 'page' }, tabs(section, key === 'train' ? 'train/daily' : key === 'play/game' ? '' : key), root)); }
    if (needsPlayer && S.user) { root.replaceChildren(h('div', { class: 'box loading' }, h('p', null, 'Loading ' + S.user + '…'))); await userReady; if (my !== seq) return; }
    if (needsPlayer && !S.user) { const m = await import('./views/start.js'); if (my === seq) await m.render(root); return; }
    const fn = await loader();
    if (my !== seq) return; // a newer navigation started while this one loaded
    const shown = fn(root, ...args.map(decodeURIComponent));
    await Promise.race([shown, new Promise(r => setTimeout(r, 900))]); // long loaders show their own progress
    pageEnd(my); await shown;
    window.scrollTo({ top: 0 });
  } catch (e) { console.error(e); pageEnd(my); main.replaceChildren(h('div', { class: 'box' }, h('h2', null, 'Something went wrong'), h('pre', null, String(e && e.message || e)), h('a', { class: 'button', href: '/' }, 'Back to Play'))); }
}
async function cleanup() { await Promise.all([...USED].map(f => import(`./views/${f}.js`).then(m => m.cleanup?.()).catch(() => {}))); }

async function boot() {
  const D = document.documentElement;
  D.dataset.theme = prefs.get('theme', 'dark'); D.dataset.piece = fixPiece(prefs.get('piece', 'cburnett')); D.dataset.board = fixBoard(prefs.get('board', 'walnut'));
  cfgReady.then(c => {
    // site-wide defaults apply to anyone who has not picked their own
    if (prefs.get('piece', null) == null) D.dataset.piece = fixPiece(c.look.piece);
    if (prefs.get('board', null) == null) D.dataset.board = fixBoard(c.look.board);
    if (!document.title.startsWith(c.look.siteName)) document.title = c.look.siteName + ' · fast chess';
    const ft = document.getElementById('foot-extra'); if (ft) ft.textContent = c.look.footer;
  });
  D.style.setProperty('--board-scale', prefs.get('boardSize', 100) / 100);
  document.body.prepend(header());
  LANDING = ($('#landing') || h('div')).cloneNode(true);
  addEventListener('popstate', route); addEventListener('hashchange', route); addEventListener('hc:nav', route);
  // links inside the app change the page without reloading; static pages (/learn, /privacy …) load normally
  document.addEventListener('click', e => {
    const a = e.target.closest && e.target.closest('a'); if (!a || a.target || a.hasAttribute('download') || e.defaultPrevented || e.button || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
    const href = a.getAttribute('href'); if (!href || !href.startsWith('/') || href.startsWith('//')) return;
    if (/^\/(api|learn|privacy|terms|models|vendor|data|img|css|js|engine|board|piece|flair|sound)(\/|$|\?)/.test(href) || /\.[a-z0-9]+$/i.test(href.split('?')[0])) return;
    e.preventDefault(); go(href);
  });
  let wasIn = null; // re-route only when someone signs in or out, never mid-game
  bus.on('me', () => { const now = !!ME.user; if (wasIn !== null && now !== wasIn) route(); wasIn = now; });
  // background updates refresh only pages that show data, never a game or drill in progress
  bus.on('rerender', () => { if (/^\/analysis(\/(games|insights|openings))?\/?$/.test(location.pathname)) route(); });
  Eng.init();
  initTexts();
  loadMe(); startLobby();
  if (S.user) userReady = loadUser({}).then(() => bus.emit('user')).catch(e => toast(e.message, 'bad'));
  route(); // Play renders at once; Analysis and Train wait for the player's games
}
boot();
