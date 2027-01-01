// hypechess — everything one player has played, as a tree of positions: what they choose, how it goes, and where they can be caught (AGPL-3.0-or-later)
import { Mini } from './codec.js';
import { Pool } from '../engine.js';
import { ep } from '../review/core.js';

const DEEP = 30, pause = () => new Promise(r => setTimeout(r));
const expect = (r, o) => (r && o ? 1 / (1 + 10 ** ((o - r) / 400)) : .5);
// games: [{ c, s, r, or, early (bytes) or san (list), … }] of one colour. s is the player's own result
export async function book(games, { stop = () => false } = {}) {
  const at = new Map(), M = new Mini(); let i = 0;
  const node = (k, g, ply) => { let x = at.get(k); if (!x) at.set(k, x = { n: 0, s: 0, e: 0, ply, by: g, m: new Map(), g: [] }); return x; };
  for (const g of games) {
    if (g.s == null) continue; M.reset(); g.line = []; const e = expect(g.r, g.or), L = g.early || g.san, end = Math.min(DEEP, L.length), here = new Set();
    for (let p = 0; ; p++) { const k = M.key().join(), x = node(k, g, p); if (!here.has(k)) { here.add(k); x.n++; x.s += g.s; x.e += e; x.g.push(g); } if (p >= end) break; const m = g.early ? M.read(L[p]) : M.san(L[p]); if (m < 0) break; const u = M.uci(m); g.line.push(u); let y = x.m.get(m); if (!y) x.m.set(m, y = { m, uci: u, n: 0, s: 0, or: 0, on: 0, d: 0 }); y.n++; y.s += g.s; if (g.or) { y.or += g.or; y.on++; } if (g.d > y.d) y.d = g.d; M.play(m); }
    if (++i % 150 === 0) { await pause(); if (stop()) return null; }
  }
  return { at, games };
}
// what happened from this position on: { n, s, moves: [{ uci, san, n, s (share of points), or }] , games }
export function seen(B, path) { const M = new Mini(); for (const u of path) { const n = M.gen(false); let m = -1; for (let i = 0; i < n; i++) { const x = M.placed(i); if (M.uci(x) === u) { m = x; break; } } if (m < 0) return null; M.play(m); } const x = B.at.get(M.key().join()); return x ? { n: x.n, s: x.s / x.n, games: x.g, moves: [...x.m.values()].sort((a, b) => b.n - a.n).map(y => ({ uci: y.uci, san: M.name(y.m), n: y.n, s: y.s / y.n, or: y.on ? y.or / y.on : 0, d: y.d })) } : { n: 0, moves: [], games: [] }; }

const lineOf = x => x.by.line.slice(0, x.ply), inside = (a, b) => a.length <= b.length && a.every((u, i) => u === b[i]);
// positions they reach often and score badly in, against what their rating and their opponents' would promise
export function weak(B, most = 6) {
  const few = B.games.length < 100, all = [...B.at.values()].filter(x => x.ply >= 2 && x.n >= (few ? 3 : 5)).map(x => ({ line: lineOf(x), n: x.n, s: x.s, e: x.e / x.n, lost: x.e - x.s, v: (x.e - x.s) / Math.sqrt(x.n + 3) })).filter(x => x.v > (few ? .35 : .45) && x.lost / x.n > .1).sort((a, b) => b.v - a.v), out = [];
  for (const x of all) { if (out.some(y => inside(y.line, x.line) || inside(x.line, y.line))) continue; out.push(x); if (out.length >= most) break; } return out;
}
// what they do most of the time: the biggest group of games is divided by the next move, again and again, until there are enough lines.
// A group is only divided where most of its games go on into lines of their own; the end of each line then follows the usual move
export function usual(B, most = 9) {
  const root = B.at.get(new Mini().key().join()); if (!root) return []; const least = Math.max(3, root.n * .015);
  const kids = x => [...x.x.m.values()].sort((a, b) => b.n - a.n).filter(y => y.n >= Math.max(least, x.n * .1)).slice(0, 5).map(y => { const P = new Mini().copy(x.pos).play(y.m), k = B.at.get(P.key().join()); return k && { x: k, pos: P, line: [...x.line, y.uci], n: y.n, s: y.s / y.n }; }).filter(Boolean);
  let L = [{ x: root, pos: new Mini(), line: [], n: root.n, s: root.s / root.n }]; const whole = new Set();
  while (L.length < most) { const x = L.filter(y => !whole.has(y) && y.line.length < 16).sort((a, b) => b.n - a.n)[0]; if (!x) break; const K = kids(x); if (!K.length || K.reduce((a, y) => a + y.n, 0) < x.n * .6 || (x.line.length && L.length - 1 + K.length > most)) { whole.add(x); continue; } L = L.filter(y => y !== x).concat(K); }
  L = L.map(x => { while (x.line.length < 12) { const K = kids(x); if (!K[0] || K[0].n < x.n * .7) break; x = { ...K[0], n: x.n, s: x.s }; } return x; });
  const had = new Set(); return L.filter(x => x.line.length > 1 && !had.has(x.line.join()) && had.add(x.line.join())).sort((a, b) => b.n - a.n).map(x => ({ line: x.line, n: x.n, s: x.s }));
}
// positions right after a move of theirs that is a mistake: reply and how much better you stand (half a pawn with Black, 0.7 with White). Engine work, strongest habits first
export async function slips(B, colour, { onProgress = () => {}, stop = () => false, most = 70, nodes = 260000 } = {}) {
  const mine = colour === 'w' ? 1 : 0, few = B.games.length < 30, M = new Mini(); // after their move: an odd number of moves when they have White
  const L = [...B.at.values()].filter(x => x.ply >= 2 && x.ply <= 26 && x.ply % 2 === mine && x.n >= (few ? 1 : 2)).sort((a, b) => b.n - a.n || a.ply - b.ply).slice(0, most), pool = new Pool(), out = []; let done = 0;
  const fenOf = line => { M.reset(); for (const u of line) { const n = M.gen(false); for (let i = 0; i < n; i++) { const m = M.placed(i); if (M.uci(m) === u) { M.play(m); break; } } } const b = M.b; let f = ''; for (let r = 7; r >= 0; r--) { let e = 0; for (let c = 0; c < 8; c++) { const p = b[r * 8 + c]; if (!p) { e++; continue; } if (e) { f += e; e = 0; } const q = 'PNBRQK'[(p & 7) - 1]; f += p & 8 ? q.toLowerCase() : q; } if (e) f += e; if (r) f += '/'; } return `${f} ${M.t ? 'b' : 'w'} ${['K', 'Q', 'k', 'q'].filter((_, i) => M.c >> i & 1).join('') || '-'} ${M.ep < 0 ? '-' : 'abcdefgh'[M.ep & 7] + ((M.ep >> 3) + 1)} 0 ${(line.length >> 1) + 1}`; };
  try { await Promise.all(L.map(async x => { if (stop()) return; const line = lineOf(x), r = await pool.go(fenOf(line), { nodes }, 1); onProgress(++done / L.length); if (r.top && ep(r.top) >= (mine ? .546 : .565)) out.push({ line, n: x.n, of: (B.at.get(keyBefore(line)) || x).n, top: r.top, ep: ep(r.top), best: r.best, pv: r.top.pv.slice(0, 8) }); })); } finally { pool.end(); }
  out.sort((a, b) => (b.ep - .5) * Math.sqrt(b.n) - (a.ep - .5) * Math.sqrt(a.n)); const keep = []; for (const x of out) if (!keep.some(y => inside(y.line, x.line))) keep.push(x); return keep.slice(0, 10);
}
const keyBefore = line => { const M = new Mini(); for (const u of line.slice(0, -1)) { const n = M.gen(false); for (let i = 0; i < n; i++) { const m = M.placed(i); if (M.uci(m) === u) { M.play(m); break; } } } return M.key().join(); };
// 'e2e4 e7e5 …' → '1. e4 e5 …'
export function text(line, from = 0) { const M = new Mini(), out = []; line.forEach((u, p) => { const n = M.gen(false); let m = -1; for (let i = 0; i < n; i++) if (M.uci(M.placed(i)) === u) { m = M.placed(i); break; } if (m < 0) return; const t = M.name(m); M.play(m); if (p >= from) out.push((p % 2 ? (p === from ? (p >> 1) + 1 + '…' : '') : (p >> 1) + 1 + '. ') + t); }); return out.join(' '); }
