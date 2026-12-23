// Hypechess — fast exchange logic without an engine: what hangs, what a capture really wins, is a move safe (AGPL-3.0-or-later)
// Used by Game Review (is it a real sacrifice?), by the speed drills and to pick blunders worth fixing.
import { Chess } from './chesslib.js';

export const V = { p: 1, n: 3, b: 3, r: 5, q: 9, k: 100 };
const F = 'abcdefgh', N8 = [[1, 2], [2, 1], [2, -1], [1, -2], [-1, -2], [-2, -1], [-2, 1], [-1, 2]], DIAG = [[1, 1], [1, -1], [-1, 1], [-1, -1]], ORTH = [[1, 0], [-1, 0], [0, 1], [0, -1]];
export const name = i => F[i & 7] + ((i >> 3) + 1), idx = s => (s.charCodeAt(0) - 97) + 8 * (s.charCodeAt(1) - 49);
export const colorOf = p => (p === p.toUpperCase() ? 'w' : 'b'), other = c => (c === 'w' ? 'b' : 'w');
// 64 squares, a1 = 0: a piece letter (capital = white) or ''
export function squares(fen) { const B = new Array(64).fill(''); let r = 7, f = 0; for (const c of fen.split(' ')[0]) { if (c === '/') { r--; f = 0; } else if (c > '0' && c < '9') f += +c; else B[r * 8 + f++] = c; } return B; }
// every piece of `side` that attacks square t
export function attackers(B, t, side) {
  const x = t & 7, y = t >> 3, out = [], on = (a, b) => a >= 0 && a < 8 && b >= 0 && b < 8, is = (p, k) => p && p.toLowerCase() === k && colorOf(p) === side;
  const d = side === 'w' ? -1 : 1; for (const s of [-1, 1]) if (on(x + s, y + d) && is(B[(y + d) * 8 + x + s], 'p')) out.push((y + d) * 8 + x + s);
  for (const [a, b] of N8) if (on(x + a, y + b) && is(B[(y + b) * 8 + x + a], 'n')) out.push((y + b) * 8 + x + a);
  for (const [dirs, k] of [[DIAG, 'b'], [ORTH, 'r']]) for (const [a, b] of dirs) { let u = x + a, v = y + b, n = 1; while (on(u, v)) { const p = B[v * 8 + u]; if (p) { if (is(p, k) || is(p, 'q') || (n === 1 && is(p, 'k'))) out.push(v * 8 + u); break; } u += a; v += b; n++; } }
  return out;
}
// what `side` wins on square t if both sides take in the best order (0 = nothing). from: start with this piece
export function see(B, t, side, from = null) {
  const v = B[t]; if (!v || colorOf(v) === side) return 0;
  const A = from == null ? attackers(B, t, side) : [from]; if (!A.length) return 0;
  let a = A[0]; for (const q of A) if (V[B[q].toLowerCase()] < V[B[a].toLowerCase()]) a = q;
  const p = B[a], C = B.slice(); if (p.toLowerCase() === 'k' && attackers(B, t, other(side)).length) return 0; // a king can't take a guarded piece
  C[a] = ''; C[t] = p; const net = V[v.toLowerCase()] - see(C, t, other(side)); return from == null ? Math.max(0, net) : net;
}
// the most that the side to move can win with one legal capture right now: { gain, move }
export function bestGrab(ch) {
  const B = squares(ch.fen()), me = ch.turn(); let best = { gain: 0, move: null };
  for (const m of ch.moves({ verbose: true })) { if (!m.captured || m.promotion) continue; const g = m.flags.includes('e') ? 1 : see(B, idx(m.to), me, idx(m.from)); if (g > best.gain) best = { gain: g, move: m }; }
  return best;
}
export const mateIn1 = ch => ch.moves({ verbose: true }).find(m => m.san.endsWith('#')) || null;
// the same position with the other side to move (for "what are they threatening?"); null if that isn't legal
export function passed(fen) { const p = fen.split(' '); p[1] = other(p[1]); p[3] = '-'; try { const c = new Chess(p.join(' ')); return c.isGameOver() ? null : c; } catch (e) { return null; } }
// after this move, what can the other side win at once? { lose, by, mate }; what the move itself captured is already counted in
export function risk(fen, uci) {
  const ch = new Chess(fen), m = ch.move({ from: uci.slice(0, 2), to: uci.slice(2, 4), promotion: uci[4] || 'q' }), took = m.captured ? V[m.captured] : 0;
  if (ch.isGameOver()) return { lose: 0, by: null, mate: false, took, m, ch };
  const g = bestGrab(ch), mate = mateIn1(ch); return { lose: g.gain - took, by: g.move, mate: !!mate, took, m, ch };
}
