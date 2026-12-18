// hypechess — app shell and router (AGPL-3.0-or-later)
import { h, $, prefs, toast, bus } from './util.js';
import { S, loadUser, setTc, tcLabel, view, setUser } from './data.js';
import { Eng } from './engine.js';

const routes = {
  '': () => (S.user ? import('./views/home.js') : import('./views/start.js')).then(m => m.render),
  start: () => import('./views/start.js').then(m => m.render),
  u: () => Promise.resolve(openPlayer),
  play: () => Promise.resolve((root, sub, arg) => sub === 'clone' ? import('./views/clone.js').then(m => m.render(root, arg)) : import('./views/convert.js').then(m => m.render(root, sub === 'replay' ? 'replay' : 'spar'))),
  dash: () => import('./views/dash.js').then(m => m.render),
  games: () => import('./views/games.js').then(m => m.render),
  review: () => import('./views/games.js').then(m => m.review),
  drills: () => import('./views/drills.js').then(m => m.render),
  convert: () => import('./views/convert.js').then(m => m.render),
  openings: () => import('./views/openings.js').then(m => m.render),
  playbook: () => import('./views/playbook.js').then(m => m.render),
  settings: () => import('./views/playbook.js').then(m => m.settings),
};
const NAV = [['', 'Overview'], ['dash', 'Insights'], ['games', 'Games'], ['drills/fix', 'Train'], ['play', 'Play'], ['openings/tree', 'Openings'], ['playbook', 'Playbook']];

function header() {
  const tc = h('select', { class: 'select tc', 'aria-label': 'Time control' }, ...Object.entries(tcLabel).map(([v, t]) => h('option', { value: v }, t)));
  tc.value = S.tc; tc.onchange = () => { setTc(tc.value); route(); };
  // type any chess.com username from any page; recent players in the dropdown
  const dl = h('datalist', { id: 'recent-players' });
  const who = h('input', { class: 'input who-box', list: 'recent-players', placeholder: 'chess.com username', 'aria-label': 'Player', autocomplete: 'off', spellcheck: 'false' });
  const fill = () => { who.value = S.user && S.site === 'cc' ? S.user : S.user ? S.user + ' (imported)' : ''; dl.replaceChildren(...prefs.get('recent', []).filter(u => u.site === 'cc').map(u => h('option', { value: u.user }))); };
  fill(); bus.on('user', fill);
  const form = h('form', { class: 'who-form', onsubmit: e => { e.preventDefault(); const u = who.value.trim().replace(/\s*\(imported\)$/, ''); if (u && u.toLowerCase() !== S.user.toLowerCase()) location.hash = '#/u/' + encodeURIComponent(u); else who.blur(); } }, who, dl);
  who.onfocus = () => who.select();
  const gear = h('a', { class: 'gear', href: '#/settings', title: 'Settings', 'aria-label': 'Settings' }, '⚙');
  return h('header', { id: 'top' }, h('div', { class: 'site-title' }, h('a', { href: '#/' }, 'hype', h('span', null, 'chess'))),
    h('nav', { id: 'nav' }, ...NAV.map(([k, t]) => h('a', { href: '#/' + k, dataset: { k: k.split('/')[0] } }, t))),
    h('div', { class: 'site-buttons' }, form, tc, gear));
}
// shareable player links: #/u/<chess.com username>
async function openPlayer(main, name) {
  if (!name) { location.hash = '#/start'; return; }
  if (name.toLowerCase() !== S.user.toLowerCase() || S.site !== 'cc' || !S.games.length) {
    setUser('cc', name); bus.emit('user');
    main.replaceChildren(h('div', { class: 'box loading' }, h('p', null, 'Loading ' + name + '…'), h('p', { class: 'muted small', id: 'bootmsg' })));
    try { await loadUser({ sync: true, onProgress: t => { const m = $('#bootmsg'); if (m) m.textContent = t; } }); }
    catch (e) { main.replaceChildren(h('div', { class: 'box' }, h('h2', null, 'Could not load ' + name), h('p', null, e.message), h('a', { class: 'button', href: '#/start' }, 'Try another name'))); return; }
  }
  history.replaceState(null, '', '#/'); route();
}
let busy = false;
export async function route() {
  const parts = location.hash.replace(/^#\/?/, '').split('/');
  const name = parts[0] in routes ? parts[0] : '';
  document.querySelectorAll('#nav a').forEach(a => a.classList.toggle('active', a.dataset.k === name));
  const main = $('#main');
  try {
    (await import('./views/convert.js')).cleanup?.(); (await import('./views/openings.js')).cleanup?.(); (await import('./views/clone.js')).cleanup?.();
    const fn = await routes[name]();
    await fn(main, ...parts.slice(1).map(decodeURIComponent));
  } catch (e) { console.error(e); main.replaceChildren(h('div', { class: 'box' }, h('h2', null, 'Something went wrong'), h('pre', null, String(e && e.message || e)))); }
}
async function boot() {
  document.documentElement.dataset.theme = prefs.get('theme', 'dark');
  document.documentElement.dataset.piece = prefs.get('piece', 'cburnett'); document.documentElement.dataset.board = prefs.get('board', 'brown');
  document.documentElement.style.setProperty('--board-scale', prefs.get('boardSize', 100) / 100);
  document.body.prepend(header());
  const main = $('#main');
  main.replaceChildren(h('div', { class: 'box loading' }, h('p', null, 'Loading your games…'), h('p', { class: 'muted small', id: 'bootmsg' })));
  Eng.init();
  if (S.user) { try { await loadUser({ onProgress: t => { const m = $('#bootmsg'); if (m) m.textContent = t; } }); }
  catch (e) { toast(e.message, 'bad'); } }
  addEventListener('hashchange', route);
  bus.on('rerender', route);
  route();
}
boot();
