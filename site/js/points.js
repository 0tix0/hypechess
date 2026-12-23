// Hypechess — one price for every move in 30-second chess: what it did to the board and what it did to the clock (AGPL-3.0-or-later)
// A small net, fitted to real 30-second games, gives the chance of winning from the board and BOTH clocks. A move costs what
// that chance drops by. A second net knows what the same position costs a player of any rating; the difference is a leak.
// tools/leaks/ builds site/data/points.json.
import { Chess } from './chesslib.js';
import { squares, see, idx, colorOf, other } from './tactics.js';

let P = null;
export const loadPoints = () => (P ||= fetch('/data/points.json').then(r => { if (!r.ok) throw 0; return r.json(); }).catch(() => { P = null; throw new Error('Could not load. Check your connection.'); }));

// what the player was facing. One of eight, first match wins
export const SITS = ['open', 'check', 'retake', 'free', 'threat', 'finish', 'end', 'mid'];
const VAL = { n: 3, b: 3, r: 5, q: 9 };
const grabAt = (B, side) => { let g = 0, at = -1; for (let t = 0; t < 64; t++) { const p = B[t]; if (p && p !== 'k' && p !== 'K' && colorOf(p) !== side) { const v = see(B, t, side); if (v > g) { g = v; at = t; } } } return [g, at]; };
function grab(B, side) { let best = 0; for (let t = 0; t < 64; t++) { const p = B[t]; if (p && p !== 'k' && p !== 'K' && colorOf(p) !== side) { const g = see(B, t, side); if (g > best) best = g; } } return best; }
// ply: half-moves played, lastTo: square of the last move if it was a capture, cp: engine score for the side to move
export function facing(fen, ply, inCheck, lastTo, cp) {
  const B = squares(fen), me = fen.split(' ')[1], op = other(me), n = { w: 0, b: 0 }, pw = { w: 0, b: 0 };
  for (const p of B) if (p) { const c = colorOf(p), l = p.toLowerCase(); if (l === 'p') pw[c]++; else n[c] += VAL[l] || 0; }
  const s = { ply, a: n[me], o: n[op], pa: pw[me], po: pw[op] };
  s.k = ply < 16 ? 0 : inCheck ? 1 : lastTo && see(B, idx(lastTo), me) > 0 ? 2 : grab(B, me) >= 2 ? 3 : grab(B, op) >= 2 ? 4 : cp >= 500 && s.o <= 5 ? 5 : s.a + s.o <= 20 ? 6 : 7;
  return s;
}
function net(N, x) {
  let h = x.map((v, i) => (v - N.mu[i]) / N.sd[i]);
  N.W.forEach((W, l) => { const z = N.b[l].slice(); for (let i = 0; i < h.length; i++) { const v = h[i], w = W[i]; for (let j = 0; j < z.length; j++) z[j] += v * w[j]; } h = l < N.W.length - 1 ? z.map(Math.tanh) : z; });
  return h;
}
const clip = c => Math.max(-3000, Math.min(3000, c)), core = (cp, T, O, s) => { cp = clip(cp); T = Math.max(0, T); O = Math.max(0, O); return [2 / (1 + Math.exp(-0.00368208 * cp)) - 1, Math.tanh(cp / 900), Math.log(T + .3), Math.log(O + .3), (T - O) / 10, T / 30, O / 30, s.a / 31, s.o / 31, s.pa / 8, s.po / 8]; };
const flip = s => ({ a: s.o, o: s.a, pa: s.po, po: s.pa, ply: s.ply + 1 });
// the chance of winning for the side to move: score, own clock, other clock, what is on the board
export const chance = (M, cp, T, O, s) => { const z = net(M.v, [...core(cp, T, O, s), 0, M.ref / 1000 - 1.5, Math.min(s.ply, 120) / 80])[0]; return 1 / (1 + Math.exp(-z)); };
// what this position usually costs a player of rating R: [clock, clock and board together]
export function usual(M, cp, T, O, s, R) { const k = SITS.map((_, i) => +(i === s.k)), z = net(M.e, [...core(cp, T, O, s), Math.min(s.ply, 120) / 80, (R - 1600) / 800, ...k]); return z.map((v, i) => v * M.e.ys[i] + M.e.ym[i]); }
// one move: cp before and after (both for the player), clocks before, seconds spent, end: the result if the move ended the game
export function price(M, s, cp0, cp1, T, O, sec, R, end = null) {
  const T1 = Math.max(0, T - sec), v0 = chance(M, cp0, T, O, s), v1 = chance(M, cp0, T1, O, s), v2 = end != null ? end : 1 - chance(M, -cp1, O, T1, flip(s)), [c, t] = usual(M, cp0, T, O, s, R);
  const clock = v1 - v0 - c; return { v0, v2, clock, board: v2 - v0 - t - clock, raw: v2 - v1 };
}
// how long players of this strength take here, and how fast or slow it can be (nine steps)
const Q = [.04, .12, .25, .4, .5, .6, .75, .88, .96], bucket = T => (T > 20 ? 0 : T > 12 ? 1 : T > 6 ? 2 : T > 2.5 ? 3 : 4), group = R => (R < 1200 ? 0 : R < 1600 ? 1 : R < 2000 ? 2 : 3);
export const typical = (M, k, T, R) => M.times[group(R)][k][bucket(T)][4];
export function drawTime(M, k, T, R, u = Math.random()) { const A = M.times[group(R)][k][bucket(T)]; let i = 0; while (i < 8 && u > Q[i + 1]) i++; if (i >= 8) return A[8]; const f = Math.max(0, Math.min(1, (u - Q[i]) / (Q[i + 1] - Q[i]))); return A[i] + f * (A[i + 1] - A[i]); }
// mistakes you can see at a glance: 0 moved where it gets taken, 1 ignored an attacked piece, 2 left something unguarded, 3 allowed mate in one, 4 missed a free piece, 5 deeper
export const drop = (cp0, cp1) => 1 / (1 + Math.exp(-0.00368208 * clip(cp0))) - 1 / (1 + Math.exp(-0.00368208 * clip(cp1))), BAD = 0.12;
export function kindOf(m, cp0, cp1) { // m: the chess.js move
  if (drop(cp0, cp1) <= BAD) return { k: -1 }; const me = m.color, op = other(me), A = squares(m.before), B = squares(m.after), cap = m.captured ? PV[m.captured] : 0, ch = new Chess(m.after);
  if (ch.moves({ verbose: true }).some(x => x.san.endsWith('#'))) return { k: 3 };
  const [g, at] = grabAt(B, op); if (g - cap >= 2) { if (at === idx(m.to)) return { k: 0, at }; const [w, was] = grabAt(A, op); return { k: w >= 2 && was === at ? 1 : 2, at }; }
  return { k: grab(A, me) >= 2 && cap < 2 ? 4 : 5 };
}
const PV = { p: 1, n: 3, b: 3, r: 5, q: 9 };
// what players of rating R do: { n: times a game, cost: chances lost a game }
export function normal(M, k, R) { const r = M.kinds.r; let i = 0; while (i < r.length - 2 && R > r[i + 1]) i++; const f = Math.max(0, Math.min(1, (R - r[i]) / (r[i + 1] - r[i]))), mix = a => a[i] + f * (a[i + 1] - a[i]); return { n: mix(M.kinds.rate[k]), cost: mix(M.kinds.cost[k]) }; }
