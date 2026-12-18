import { flairSrc } from '../config.js';
// hypechess — Players: leaderboards and look-ups (AGPL-3.0-or-later)
import { h, prefs } from '../util.js';
import { api } from '../account.js';

const BOARDS = [['hyper', 'rating', 'Hyperbullet'], ['bullet', 'rating', 'Bullet'], ['hyper', 'today', 'Today · Hyperbullet'], ['bullet', 'today', 'Today · Bullet'], ['hyper', 'streak', 'Most active']];
export async function render(root) {
  const inp = h('input', { class: 'input', placeholder: 'hypechess or chess.com username', autocomplete: 'off', spellcheck: 'false', 'aria-label': 'Username' });
  const form = h('form', { class: 'row', onsubmit: e => { e.preventDefault(); const u = inp.value.trim(); if (u) location.hash = '#/@/' + encodeURIComponent(u); } }, inp,
    h('button', { class: 'button', type: 'submit' }, 'hypechess'), h('button', { class: 'button button-empty', type: 'button', onclick: () => { const u = inp.value.trim(); if (u) location.hash = '#/u/' + encodeURIComponent(u); } }, 'chess.com'));
  const lb = h('div', { class: 'grid2' });
  const recent = prefs.get('recent', []).filter(u => u.site === 'cc');
  root.replaceChildren(h('div', { class: 'page' },
    h('div', { class: 'box' }, h('h1', null, 'Players'), form),
    lb,
    recent.length ? h('div', { class: 'box' }, h('h2', null, 'Recently analysed'), h('div', { class: 'chips' }, ...recent.map(u => h('a', { class: 'chip', href: '#/u/' + encodeURIComponent(u.user) }, u.user)))) : null));
  for (const [pool, board, title] of BOARDS) {
    const box = h('div', { class: 'box' }, h('h2', null, title), h('p', { class: 'muted small' }, 'Loading…')); lb.append(box);
    api(`/leaderboard?pool=${pool}&board=${board}`).then(j => {
      box.lastChild.replaceWith(j.rows.length ? h('div', { class: 'tbl' }, h('table', { class: 'slist lb' }, h('tbody', null, ...j.rows.slice(0, 20).map((r, i) => h('tr', { class: 'clickable', onclick: () => location.hash = '#/@/' + encodeURIComponent(r.name) },
        h('td', null, i + 1), h('td', null, r.flair ? h('img', { class: 'flair', src: flairSrc(r.flair), alt: '' }) : '', ' ', r.name),
        h('td', { class: 'num' }, board === 'today' ? (r.v >= 0 ? '+' : '') + Math.round(r.v) : board === 'streak' ? r.v + ' days' : Math.round(r.v))))))) :
        h('p', { class: 'muted small' }, board === 'rating' ? 'Nobody qualifies yet: 30 rated games, a settled rating, and a game in the last 7 days.' : 'Nobody yet today.'));
    }).catch(e => box.lastChild.replaceWith(h('p', { class: 'muted small' }, e.message)));
  }
  inp.focus();
}
