// hypechess — a player's games as a table (AGPL-3.0-or-later)
import { h } from './util.js';
import { gameLink, baseOf } from './data.js';
import { go } from './util.js';
const clock = tc => { const b = baseOf(tc), inc = String(tc).split('+')[1]; return (b < 60 ? b + ' sec' : b % 60 ? (b / 60).toFixed(1) + ' min' : b / 60 + ' min') + (+inc ? ' +' + inc : ''); };
const HOW = { checkmated: 'mate', resigned: 'resignation', timeout: 'time', abandoned: 'left the game', stalemate: 'stalemate', repetition: 'repetition', agreed: 'agreement', insufficient: 'not enough material', timevsinsufficient: 'time, not enough material', '50move': '50 moves' };
const when = t => { const d = new Date(t * 1000), s = (Date.now() - d) / 1000; return s < 3600 ? Math.max(1, Math.round(s / 60)) + ' min ago' : s < 86400 ? Math.round(s / 3600) + ' h ago' : d.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', ...(s > 2.6e7 ? { year: 'numeric' } : {}) }); };
export const resultOf = g => (g.s === 1 ? 'Won' : g.s === 0 ? 'Lost' : 'Draw') + (HOW[g.how] ? ', ' + HOW[g.how] : '');
export function gameTable(id, games, to = gameLink) {
  return h('div', { class: 'wide' }, h('table', null, h('thead', null, h('tr', null, ...['Opponent', 'Result', 'Time', 'Moves', 'Played'].map((t, i) => h('th', { class: i > 2 ? 'r' + (i === 3 ? ' hide-s' : '') : i === 2 ? 'hide-s' : null }, t)))),
    h('tbody', null, ...games.map(g => h('tr', { class: 'go', onclick: e => { if (!e.target.closest('a')) go(to(id, g.id)); } }, h('td', null, h('a', { href: to(id, g.id) }, g.opp), ' ', h('span', { class: 'dim' }, g.or || '')), h('td', { class: g.s === 1 ? 'good' : g.s === 0 ? 'bad' : null }, resultOf(g)), h('td', { class: 'hide-s' }, clock(g.tc)), h('td', { class: 'r hide-s' }, Math.ceil(g.san.length / 2)), h('td', { class: 'r' }, when(g.end)))))));
}
