// Hypechess — a real blunder on a board, again and again: the move, what they take, and how far the chance to win falls (AGPL-3.0-or-later)
import { h } from './util.js';
import { makeBoard, col } from './board.js';
import { Chess } from './chesslib.js';
import { risk } from './tactics.js';
import { fromFen } from './pace.js';
import { loadHabits, chance, ahead } from './habits.js';
import { roll, calm } from './feel.js';

const PC = { p: 'pawn', n: 'knight', b: 'bishop', r: 'rook', q: 'queen', k: 'king' };
let D = null; const deck = () => (D ||= fetch('/data/mines.json').then(r => r.json()).catch(() => { D = null; throw new Error('no positions'); }));
// alive(): still on this page? Returns nothing; it stops by itself
export async function Moments(el, alive) {
  const [L, H] = await Promise.all([deck(), loadHabits()]); if (!alive()) return; const M = L.filter(d => d[4] === 'i' && d[3] >= 1300), b = h('div', { class: 'cg-board-el' }), n = h('b', { class: 'n' }, '50%'), fill = h('i'), cap = h('p', { 'aria-live': 'off' }), wait = (ms, f) => setTimeout(() => { if (alive() && el.isConnected) f(); }, ms);
  el.replaceChildren(h('div', { class: 'mt-b' }, h('div', { class: 'mt-w', 'aria-hidden': 'true' }, fill, n), h('div', { class: 'fo-bb' }, b)), cap); let cg = null, i = Math.floor(Math.random() * M.length); const bar = (v, was) => { fill.style.height = `${v * 100}%`; fill.classList.toggle('low', v < .4); roll(n, Math.round(v * 100), { from: Math.round(was * 100), ms: 500, text: x => Math.round(x) + '%' }); };
  const one = () => {
    let f, u, p, r, k, ch, fen, q; for (let t = 0; t < 40; t++) { [f, u, p, r, k] = M[i++ % M.length]; ch = new Chess(f + ' 0 1'); ch.move({ from: u.slice(0, 2), to: u.slice(2, 4), promotion: u[4] || 'q' }); fen = ch.fen(); q = risk(fen, p); if (q.by && q.lose >= 3 && ch.turn() === 'w') break; }
    const side = ch.turn(), s = fromFen(fen), m = ahead(s, side === 'w' ? 1 : -1), v0 = chance(H, 30, 30, m, 14, 14), v1 = chance(H, 30, 30, m - q.lose, 14, 14), set = { fen, orientation: col(side), lastMove: [u.slice(0, 2), u.slice(2, 4)], drawable: { autoShapes: [] }, animation: { enabled: false } }; if (!cg) cg = makeBoard(b, { ...set, viewOnly: true, coordinates: false }); else cg.set(set); bar(v0, v0); cap.replaceChildren('A real game. ', h('b', null, `Rated ${r}`), ', to move.');
    wait(1500, () => { const a = ch.move({ from: p.slice(0, 2), to: p.slice(2, 4), promotion: p[4] || 'q' }); cg.set({ fen: ch.fen(), lastMove: [a.from, a.to], animation: { enabled: true, duration: 200 } }); cap.replaceChildren('They play ', h('b', null, a.san), '.');
      wait(1100, () => { const c = ch.move({ from: q.by.from, to: q.by.to, promotion: 'q' }); cg.set({ fen: ch.fen(), lastMove: [c.from, c.to], drawable: { autoShapes: [{ orig: c.from, dest: c.to, brush: 'red' }] } }); bar(v1, v0); cap.replaceChildren(`The ${PC[c.piece]} takes the ${PC[c.captured]}. `, h('b', null, `${Math.round(v0 * 100)}% to win`), ' becomes ', h('b', { class: 'bad' }, `${Math.round(v1 * 100)}%`), '.'); if (!calm()) wait(3200, one); }); });
  }; one();
}
