// hypechess — where a real game turned: the moments worth sitting down at (AGPL-3.0-or-later)
import { Chess } from './chesslib.js';
import { Pool } from './engine.js';
import { whiteEp } from './review/core.js';
import { baseOf } from './data.js';
// both clocks when it is time for move number p (from 0): { own: the side to move, opp }, and what move i took
export const clocksAt = (g, p) => { const b = baseOf(g.tc), at = i => (i < 0 || g.clk[i] == null ? b : g.clk[i]); return { own: at(p - 2), opp: at(p - 1) }; };
export const tookAt = (g, i) => { const inc = +String(g.tc).split('+')[1] || 0, b = baseOf(g.tc), at = k => (k < 0 ? b : g.clk[k]); return at(i) == null || at(i - 2) == null ? null : Math.max(0, +(at(i - 2) - at(i) + inc).toFixed(2)); };
export function walk(g) { const ch = new Chess(), M = []; for (const s of g.san) { try { M.push(ch.move(s)); } catch (e) { break; } } return M; }
// White's chance before every move and after the last one, from a short look of Stockfish at each position. tell(W) as they come in
export async function chances(M, tell = () => {}, stop = () => false, nodes = 60000) {
  const P = new Pool(), F = [M[0].before, ...M.map(m => m.after)], W = F.map(() => null); let n = 0; const timer = setInterval(() => { if (stop()) P.end(); }, 200);
  await Promise.all(F.map(async (f, i) => { const c = new Chess(f), t = c.turn(); if (c.isCheckmate()) W[i] = t === 'w' ? 0 : 1; else if (c.isDraw() || c.isStalemate()) W[i] = .5; else { const r = await P.go(f, { nodes }); W[i] = r.top ? whiteEp(r.top, t) : null; } if (++n % 8 === 0 || n === F.length) tell(W); })); clearInterval(timer); P.end(); return W.map((x, i) => x ?? W.slice(0, i).reverse().find(v => v != null) ?? .5);
}
// → [{ p: the move it is time for, seat, text }], in the order of the game
export function moments(g, W, name) {
  const n = Math.min(g.san.length, W.length - 1), base = baseOf(g.tc), of = (s, i) => (s === 'w' ? W[i] : 1 - W[i]), side = i => (i % 2 ? 'b' : 'w'), L = [], add = (p, seat, text, v) => { if (!L.some(m => Math.abs(m.p - p) < 5)) L.push({ p, seat, text, v }); };
  const lost = g.s === .5 ? null : (g.s === 1) === (g.c === 'w') ? 'b' : 'w', S = []; for (let i = 8; i < n; i++) { const a = of(side(i), i), b = of(side(i), i + 1); if (a - b >= .18 && a >= .3) S.push({ i, a, b, d: a - b }); }
  for (const { i, a, b } of S.sort((x, y) => y.d - x.d).slice(0, 2)) add(i, side(i), a >= .75 ? `${name(side(i))} lets the win slip` : b <= .2 ? `${name(side(i))} loses the game here` : `${name(side(i))} goes wrong here`);
  const low = base <= 60 ? 8 : base <= 180 ? 15 : 25; for (let p = 20; p < n - 7; p++) { const c = clocksAt(g, p); if (c.own <= low && c.opp <= low && W[p] > .1 && W[p] < .9) { add(p, lost || side(p), 'Both are almost out of time'); break; } }
  if (lost) for (let p = n - 1; p > 10; p--) if (side(p) === lost && of(lost, p) >= .4) { add(p, lost, `The last chance for ${name(lost)}`); break; }
  if (!L.length) add(Math.max(0, n - 16), lost || side(n), 'The last moves'); return L.slice(0, 4).sort((a, b) => a.p - b.p);
}
