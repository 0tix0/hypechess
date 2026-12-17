// hypechess — app shell and router (GPL-3.0-or-later)
import { h, $, prefs, toast, bus } from './util.js';
import { S, loadUser, setTc, tcLabel, view, setUser } from './data.js';
import { Eng } from './engine.js';

const routes = {
  '': () => (S.user ? import('./views/home.js') : import('./views/start.js')).then(m => m.render),
  start: () => import('./views/start.js').then(m => m.render),
  play: () => import('./views/convert.js').then(m => (root) => m.render(root, 'spar')),
  dash: () => import('./views/dash.js').then(m => m.render),
  games: () => import('./views/games.js').then(m => m.render),
  review: () => import('./views/games.js').then(m => m.review),
  drills: () => import('./views/drills.js').then(m => m.render),
  convert: () => import('./views/convert.js').then(m => m.render),
  openings: () => import('./views/openings.js').then(m => m.render),
  playbook: () => import('./views/playbook.js').then(m => m.render),
  settings: () => import('./views/playbook.js').then(m => m.settings),
};
const NAV = [['', 'Overview'], ['dash', 'Insights'], ['games', 'Games'], ['drills/scan', 'Train'], ['play', 'Play'], ['openings/tree', 'Openings'], ['playbook', 'Playbook']];

function header() {
  const tc = h('select', { class: 'select tc', 'aria-label': 'Time control' }, ...Object.entries(tcLabel).map(([v, t]) => h('option', { value: v }, t)));
  tc.value = S.tc; tc.onchange = () => { setTc(tc.value); route(); };
  const userLink = h('select', { class: 'select acct', 'aria-label': 'Account' });
  const fill = async () => {
    const list = prefs.get('recent', []);
    const opts = list.map(u => [u.site + ':' + u.user, `${u.user} · ${u.site === 'cc' ? 'chess.com' : 'Lichess'}`]);
    if (!opts.some(([v]) => v.toLowerCase() === (S.site + ':' + S.user).toLowerCase())) opts.unshift([S.site + ':' + S.user, `${S.user} · ${S.site === 'cc' ? 'chess.com' : 'imported'}`]);
    if (!S.user) opts.shift();
    opts.unshift(['', S.user ? 'Switch player' : 'Choose player']); opts.push(['other', 'Another player…']);
    userLink.replaceChildren(...opts.map(([v, t]) => h('option', { value: v }, t)));
    userLink.value = opts.find(([v]) => v.toLowerCase() === (S.site + ':' + S.user).toLowerCase())?.[0] || opts[0][0];
  };
  fill(); bus.on('user', fill);
  userLink.onchange = async () => {
    if (!userLink.value) return;
    if (userLink.value === 'other') { location.hash = '#/start'; return; }
    const [site, user] = userLink.value.split(':'); setUser(site, user);
    $('#main').replaceChildren(h('div', { class: 'box loading' }, h('p', null, 'Loading ' + user + '…')));
    try { await loadUser({ onProgress: () => {} }); } catch (e) { toast(e.message, 'bad'); }
    bus.emit('user'); location.hash = '#/'; route();
  };
  return h('header', { id: 'top' }, h('div', { class: 'site-title' }, h('a', { href: '#/' }, 'hype', h('span', null, 'chess'))),
    h('nav', { id: 'nav' }, ...NAV.map(([k, t]) => h('a', { href: '#/' + k, dataset: { k: k.split('/')[0] } }, t))),
    h('div', { class: 'site-buttons' }, tc, userLink));
}
let busy = false;
export async function route() {
  const parts = location.hash.replace(/^#\/?/, '').split('/');
  const name = parts[0] in routes ? parts[0] : '';
  document.querySelectorAll('#nav a').forEach(a => a.classList.toggle('active', a.dataset.k === name));
  const main = $('#main');
  try {
    (await import('./views/convert.js')).cleanup?.(); (await import('./views/openings.js')).cleanup?.();
    const fn = await routes[name]();
    await fn(main, ...parts.slice(1).map(decodeURIComponent));
  } catch (e) { console.error(e); main.replaceChildren(h('div', { class: 'box' }, h('h2', null, 'Something went wrong'), h('pre', null, String(e && e.message || e)))); }
}
async function boot() {
  document.documentElement.dataset.theme = prefs.get('theme', 'dark');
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
