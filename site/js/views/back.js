// Hypechess — win it back: games you lost although you were winning, from the last moment you still were (AGPL-3.0-or-later)
import { h, kv } from '../util.js';
import { Chess } from '../chesslib.js';
import { clockText } from '../board.js';
import { plainPlayer } from '../brain/plain.js';
import { photo } from '../who.js';
import { isLi } from '../data.js';
import { myId, loadGames } from '../blunders.js';
import { readAll, threwAway } from '../habits.js';
import { raceBase } from '../race.js';
import { playOut, cleanup as stop } from './playout.js';
import { bus } from '../util.js';

let gone = 0; export function cleanup() { gone++; stop(); }
export const loadBack = () => kv.get('back', {});
// { gid: { w: won it back, n: tries } }: the ones still open first, the newest of them first
export const order = (L, B) => [...L.filter(x => !(B[x.g.id] && B[x.g.id].w)).sort((a, b) => ((B[a.g.id] || {}).n || 0) - ((B[b.g.id] || {}).n || 0) || b.g.end - a.g.end), ...L.filter(x => B[x.g.id] && B[x.g.id].w)];
export const when = end => { const d = Math.floor((Date.now() / 1000 - end) / 86400); return d < 1 ? 'today' : d < 2 ? 'yesterday' : d < 30 ? `${d} days ago` : new Date(end * 1000).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' }); };

export async function render(root, gid, set = null) {
  cleanup(); const my = gone, id = myId(); root.replaceChildren(h('div', { class: 'box loading' }, h('p', null, 'Getting your games…'))); let L = [], B = {}; try { const g = await loadGames(id), A = await readAll(id, g, raceBase(), { stop: () => my !== gone }); L = threwAway(A); B = await loadBack(); } catch (e) { /* none */ } if (my !== gone) return;
  const x = (gid && L.find(q => String(q.g.id) === String(gid))) || order(L, B)[0]; if (!x) { if (set) return set.next(); return root.replaceChildren(h('div', { class: 'box empty' }, h('h2', null, 'No game to win back'), h('p', { class: 'muted' }, id ? 'You did not lose a game lately that you were winning.' : 'Type your chess.com or Lichess name first.'), h('a', { class: 'button', href: '/train' }, 'Train'))); }
  const { g } = x, base = parseInt(g.tc, 10) || 30, me = g.c, up = Math.max(0, 5 - Math.min(x.t, x.o)), t = [x.t, x.o].map(v => +(v + up).toFixed(1)), rating = g.or || 1500, ch = new Chess(); for (let i = 0; i < x.ply; i++) ch.move(g.san[i]); const foe = (isLi(id) ? 'li:' : '') + g.opp, pct = Math.min(99, Math.round(100 * x.p));
  const HOW = { timeout: 'ran out of time', checkmated: 'got mated', resigned: 'resigned', abandoned: 'left' };
  await playOut({ root, me, bot: plainPlayer(rating, { base, off: x.ply }), foe: g.opp, foeId: foe, rating, fen: ch.fen(), time: t, base, name: 'Win it back', back: ['/train', 'Train'], head: set ? set.head : null, intro: [h('b', null, `You were ${pct}% to win here.`), ` Then you ${HOW[g.how] || 'lost'}.`],
    cover: [h('div', { class: 'wb-v' }, photo(foe, 'xl', g.opp), h('b', null, g.opp), h('span', null, `${rating}, ${when(g.end)}`)), h('span', null, h('b', { class: 'wb-p n' }, pct + '%'), ` to win, and you ${HOW[g.how] || 'lost'}.`), h('span', null, `${clockText(t[0])} for you, ${clockText(t[1])} for them.`)],
    done: async (res, el) => { if (res === 'abort') return; if (set) set.rank.fill(true); const b = await loadBack(), o = b[g.id] || { n: 0, w: 0 }; o.n++; if (res === 'win') o.w = 1; b[g.id] = o; await kv.set('back', b); bus.emit('did', 'train'); if (my !== gone) return; const won = L.filter(q => b[q.g.id] && b[q.g.id].w).length; el.prepend(h('p', { class: 'cl-next' }, h('b', null, res === 'win' ? 'That one is yours again.' : res === 'draw' ? 'Half a point saved.' : 'Lost again.'), ` ${won} of ${L.length} won back.`)); },
    more: res => (set ? [h('button', { class: 'button', onclick: () => set.next() }, 'Done'), h('button', { class: 'button button-empty', onclick: () => render(root, res === 'win' ? '' : g.id, set) }, res === 'win' ? 'Next game' : 'Again')] : [h('button', { class: 'button', onclick: () => render(root, res === 'win' ? '' : g.id) }, res === 'win' ? 'Next game' : 'Again'), h('a', { class: 'button button-empty', href: '/train' }, 'Train')]) });
}
