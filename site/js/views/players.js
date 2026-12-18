// hypechess — Players: look up anyone (leaderboards arrive with accounts) (AGPL-3.0-or-later)
import { h, prefs } from '../util.js';

export function render(root) {
  const inp = h('input', { class: 'input big', placeholder: 'chess.com username', autocomplete: 'off', spellcheck: 'false', 'aria-label': 'chess.com username' });
  const form = h('form', { class: 'start-form', onsubmit: e => { e.preventDefault(); const u = inp.value.trim(); if (u) location.hash = '#/u/' + encodeURIComponent(u); } }, inp, h('button', { class: 'button big', type: 'submit' }, 'Look up'));
  const recent = prefs.get('recent', []).filter(u => u.site === 'cc');
  root.replaceChildren(h('div', { class: 'page' },
    h('div', { class: 'box start-hero' }, h('h1', null, 'Players'), h('p', { class: 'lede' }, 'Look up any chess.com player: accuracy, time trouble, openings, and a clone you can play.'), form),
    recent.length ? h('div', { class: 'box' }, h('h2', null, 'Recent'),
      h('div', { class: 'tbl' }, h('table', { class: 'slist' }, h('tbody', null, ...recent.map(u => h('tr', { class: 'clickable', onclick: () => location.hash = '#/u/' + encodeURIComponent(u.user) },
        h('td', null, u.user), h('td', { class: 'num' }, h('a', { href: '#/play/clone/' + encodeURIComponent(u.user), onclick: e => e.stopPropagation() }, 'Play clone')))))))) : null,
    h('div', { class: 'box' }, h('h2', null, 'Leaderboards'), h('p', { class: 'muted' }, 'Hyperbullet and Bullet leaderboards open with hypechess accounts.'))));
  inp.focus();
}
