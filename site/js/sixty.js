// Hypechess — your last 64 games, a square for each: green won, red lost, grey drawn (AGPL-3.0-or-later)
import { h } from './util.js';
import { calm } from './feel.js';
import { note, tap } from './sound.js';
import { photo } from './who.js';
const HOW = { timeout: 'on time', checkmated: 'by checkmate', resigned: 'by resignation', abandoned: 'they left' };
const ago = t => { const d = (Date.now() / 1000 - t) / 86400; return d < 1 ? 'today' : d < 2 ? 'yesterday' : d < 60 ? Math.round(d) + ' days ago' : new Date(t * 1000).toLocaleDateString('en-GB', { month: 'short', year: 'numeric' }); };
// games: newest last. open(g): a square was clicked. id: whose games they are, for the pictures
export function Sixty(games = [], { open = null, id = '', row = false } = {}) {
  const cap = h('div', { class: 'sx-cap', 'aria-live': 'off' }), grid = h('div', { class: 'sx', role: 'img' }), el = h('div', { class: 'sixty' + (row ? ' long' : '') }, grid, cap); let L = [];
  const score = () => { const w = L.filter(g => g.s === 1).length, l = L.filter(g => g.s === 0).length, d = L.length - w - l; cap.replaceChildren(h('span', { class: 'sx-k w' }, h('i'), h('b', { class: 'n' }, w), 'won'), h('span', { class: 'sx-k l' }, h('i'), h('b', { class: 'n' }, l), 'lost'), d ? h('span', { class: 'sx-k d' }, h('i'), h('b', { class: 'n' }, d), 'drawn') : '');
    grid.setAttribute('aria-label', `Your last ${L.length} games: ${w} won, ${l} lost, ${d} drawn`); };
  // newest game: the last square, bottom right, like the end of a line of text
  el.set = (list, { pour = false } = {}) => {
    L = list.slice(-64); const pad = 64 - L.length, go = pour && !calm();
    grid.replaceChildren(...Array.from({ length: 64 }, (_, i) => { const g = L[i - pad]; if (!g) return h('i', { class: 'e' });
      const c = h(open ? 'button' : 'i', { class: g.s === 1 ? 'w' : g.s === 0 ? 'l' : 'd', tabindex: open ? '-1' : null, 'aria-label': open ? `${g.s === 1 ? 'Won' : g.s === 0 ? 'Lost' : 'Drew'} against ${g.opp}` : null, onmouseenter: () => { cap.replaceChildren(id ? h('span', { class: 'sx-vs' }, photo(id, 'xs'), photo((g.site === 'lc' || id.startsWith('li:') ? 'li:' : '') + g.opp, 'xs', g.opp)) : '', h('span', { class: 'sx-g' }, h('b', null, g.s === 1 ? 'Beat ' : g.s === 0 ? 'Lost to ' : 'Drew with ', g.opp), g.or ? ` (${g.or})` : '', ` ${[g.s === 0.5 ? '' : HOW[g.how] || '', ago(g.end)].filter(Boolean).join(', ')}`)); }, onclick: open ? () => open(g) : null });
      if (go) c.animate([{ opacity: 0, transform: 'scale(1.7)' }, { opacity: 1, transform: 'scale(1)' }], { duration: 210, delay: (i - pad) * 13, fill: 'backwards', easing: 'cubic-bezier(.2,.9,.3,1.1)' }); return c; }));
    if (go) { for (let r = 0; r * 8 < L.length; r++) setTimeout(() => el.isConnected && note(r, { gain: .6, long: .22 }), r * 104); setTimeout(() => el.isConnected && tap(.8, .4), L.length * 13 + 60); }
    score();
  };
  grid.addEventListener('mouseleave', score); el.set(games); return el;
}
