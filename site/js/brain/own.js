// Hypechess — one person's own layers (AGPL-3.0-or-later)
// The network knows how people of a level play. On top of it every clone gets two small networks of its own, trained in this browser on that
// person's games: one for their moves (16,000 numbers; it reads what the network knows about the square a piece leaves and the one it goes to)
// and one for their clock (6,000 numbers; it also sees how plain the move is, whether it takes back, both clocks and the pace of the game).
import { moveIndex } from './maia-encode.js';
const K = 24, D = 256;
const rng = s => () => { s = (s + 0x6d2b79f5) >>> 0; let t = Math.imul(s ^ (s >>> 15), s | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
const gauss = (r, n, by) => Float32Array.from({ length: n }, () => Math.sqrt(-2 * Math.log(1 - r())) * Math.cos(2 * Math.PI * r()) * by);
const soft = z => { let m = -1e9, s = 0; for (const x of z) if (x > m) m = x; const e = new Float64Array(z.length); for (let i = 0; i < z.length; i++) s += e[i] = Math.exp(z[i] - m); for (let i = 0; i < z.length; i++) e[i] /= s; return e; };
const mix = (L, r) => { for (let i = L.length - 1; i > 0; i--) { const j = Math.floor(r() * (i + 1)); [L[i], L[j]] = [L[j], L[i]]; } return L; };
// numbers ↔ text, two bytes each
const pack = P => Object.fromEntries(Object.entries(P).map(([k, v]) => { let m = 1e-9; for (const x of v) m = Math.max(m, Math.abs(x)); const b = new Uint8Array(Int16Array.from(v, x => Math.round(x / m * 32767)).buffer); let s = ''; for (let i = 0; i < b.length; i += 8192) s += String.fromCharCode(...b.subarray(i, i + 8192)); return [k, [+m.toPrecision(7), btoa(s)]]; }));
const unpack = o => Object.fromEntries(Object.entries(o).map(([k, [m, t]]) => { const s = atob(t), b = new Uint8Array(s.length); for (let i = 0; i < s.length; i++) b[i] = s.charCodeAt(i); return [k, Float32Array.from(new Int16Array(b.buffer), x => x / 32767 * m)]; }));
// what the network's last layer says about the squares these moves touch, one byte a number. x: all 64 squares of position j
export function squaresOf(x, j, moves, me) {
  const at = new Map(), ft = new Uint8Array(moves.length * 2), put = s => { if (!at.has(s)) at.set(s, at.size); return at.get(s); }; moves.forEach((u, i) => { const ix = moveIndex(u, me), q = (ix - 4096) >> 2; ft[i * 2] = put(ix < 4096 ? ix >> 6 : 48 + (q >> 3)); ft[i * 2 + 1] = put(ix < 4096 ? ix & 63 : 56 + (q & 7)); });
  const ns = at.size, v = new Int8Array(ns * D), sc = new Float32Array(ns); for (const [s, k] of at) { const o = (j * 64 + s) * D; let m = 1e-6; for (let i = 0; i < D; i++) { const a = Math.abs(x[o + i]); if (a > m) m = a; } sc[k] = m / 127; const f = 127 / m; for (let i = 0; i < D; i++) v[k * D + i] = Math.round(x[o + i] * f); } return { ns, ft, v, sc };
}
class Net {
  constructor(P) { this.P = P; }
  ready() { if (this.G) return; this.G = {}; this.m = {}; this.v = {}; this.t = 0; for (const k in this.P) for (const o of [this.G, this.m, this.v]) o[k] = new Float32Array(this.P[k].length); }
  // one careful step (AdamW). how: k → [speed, pull toward nothing]
  move(n, lr, how) { const { P, G } = this, c1 = 1 - .9 ** ++this.t, c2 = 1 - .999 ** this.t; for (const k in P) { const p = P[k], g = G[k], m = this.m[k], v = this.v[k], [by, wd] = how(k), l = lr * by; for (let i = 0; i < p.length; i++) { const q = g[i] / n; m[i] = .9 * m[i] + .1 * q; v[i] = .999 * v[i] + .001 * q * q; p[i] -= l * (m[i] / c1 / (Math.sqrt(v[i] / c2) + 1e-7) + wd * p[i]); } } }
  train(rows, { lr, ep, size = 64, seed = 1, warm = 40, tell = () => {} }) { this.ready(); const r = rng(seed), L = rows.slice(), T = Math.max(1, Math.ceil(L.length / size) * ep); let k = 0; for (let e = 0; e < ep; e++) { mix(L, r); for (let i = 0; i < L.length; i += size) { const B = L.slice(i, i + size); for (const q in this.G) this.G[q].fill(0); for (const x of B) this.learn(x); this.move(B.length, lr * Math.min(1, ++k / warm) * .5 * (1 + Math.cos(Math.PI * k / T)), this.how); if (k % 20 === 0) tell(k / T); } } return this; }
  save() { return pack(this.P); }
}
// ---------- their moves ----------   rows: { n, y, logits, phi, x: { ns, ft, v, sc } }
export class OwnMoves extends Net {
  constructor(P, R = 32) { const r = rng(3); super(P || { F: gauss(r, R * D, .04), T: gauss(r, R * D, .04), v: new Float32Array(R), b: new Float32Array(R), z: new Float32Array(K), s: new Float32Array([1]) }); this.R = this.P.v.length; this.how = k => [k === 'v' ? 3 : k === 's' ? .3 : 1, 'FTv'.includes(k) ? .05 : 0]; }
  static from(o) { return new OwnMoves(unpack(o)); }
  run(r) {
    const { R, P } = this, { ns, ft, v, sc } = r.x, n = r.logits.length, L = r.logits, phi = r.phi, hf = new Float32Array(ns * R), ht = new Float32Array(ns * R), uf = new Uint8Array(ns), ut = new Uint8Array(ns); for (let i = 0; i < n; i++) { uf[ft[i * 2]] = 1; ut[ft[i * 2 + 1]] = 1; }
    for (let s = 0; s < ns; s++) { const o = s * D, c = sc[s]; for (const [on, W, h] of [[uf[s], P.F, hf], [ut[s], P.T, ht]]) if (on) for (let k = 0; k < R; k++) { const w = k * D; let a = 0, b = 0, d = 0, e = 0; for (let i = 0; i < D; i += 4) { a += W[w + i] * v[o + i]; b += W[w + i + 1] * v[o + i + 1]; d += W[w + i + 2] * v[o + i + 2]; e += W[w + i + 3] * v[o + i + 3]; } h[s * R + k] = (a + b + d + e) * c; } }
    const z = new Float64Array(n), act = new Float32Array(n * R); for (let i = 0; i < n; i++) { const a = ft[i * 2] * R, b = ft[i * 2 + 1] * R; let s = L[i] * P.s[0]; for (let k = 0; k < K; k++) s += phi[i * K + k] * P.z[k]; for (let k = 0; k < R; k++) s += P.v[k] * (act[i * R + k] = Math.tanh(hf[a + k] + ht[b + k] + P.b[k])); z[i] = s; } return { z, act, uf, ut };
  }
  scores(r) { return this.run(r).z; }
  learn(r) { // what they played should have been likelier; but do not wander off further from people of their level than their games say
    const { R, P, G } = this, { z, act, uf, ut } = this.run(r), p = soft(z), p0 = r.p0 ||= soft(r.logits), { ns, ft, v, sc } = r.x, n = p.length, df = new Float32Array(ns * R), dt = new Float32Array(ns * R);
    for (let i = 0; i < n; i++) { const d = p[i] - (i === r.y ? 1 : 0) + .2 * (p[i] - p0[i]); if (Math.abs(d) < 1e-4) continue; G.s[0] += d * r.logits[i]; for (let k = 0; k < K; k++) G.z[k] += d * r.phi[i * K + k]; const a = ft[i * 2] * R, b = ft[i * 2 + 1] * R; for (let k = 0; k < R; k++) { const t = act[i * R + k], e = d * P.v[k] * (1 - t * t); G.v[k] += d * t; df[a + k] += e; dt[b + k] += e; G.b[k] += e; } }
    for (let s = 0; s < ns; s++) { const o = s * D; for (const [on, g, d] of [[uf[s], G.F, df], [ut[s], G.T, dt]]) if (on) for (let k = 0; k < R; k++) { const e = d[s * R + k] * sc[s], w = k * D; if (e) for (let i = 0; i < D; i++) g[w + i] += e * v[o + i]; } }
  }
}
// what a move's price (by a short look of Stockfish) means to them: a little or a lot, with this much time left, when winning or lost anyway
export const PRICES = 11;
export function priceOf(z, q, best, lv, ply) { const n = z.length, F = new Float32Array(n * PRICES); for (let i = 0; i < n; i++) { const o = i * PRICES; if (q) { const x = q[i], s = Math.sqrt(x); F[o + lv] = -x; F[o + 4] = -s; F[o + 5] = x < .004 ? 1 : 0; F[o + 6] = x > .12 ? -1 : 0; if (best > .9) F[o + 7] = -x; if (best < .12) F[o + 8] = -x; F[o + 9] = -s * Math.min(1, Math.max(0, (ply - 40) / 40)); } F[o + 10] = z[i]; } return F; }
// ---------- their clock ----------
export const EDGE = [.105, .205, .305, .405, .505, .605, .705, .805, .905, 1.005, 1.205, 1.405, 1.605, 1.805, 2.005, 2.505, 3.005, 3.505, 4.005, 5.005, 6.005, 7.005, 8.005, 10.005, 12.005, 15.005, 20.005, 25.005, 30.005, 40.005, 60.005];
const LOGT = Array.from({ length: 32 }, (_, i) => i ? Math.log(((EDGE[i - 1]) + (EDGE[i] ?? 90)) / 2) : 0), BEND = Float32Array.from({ length: 96 }, (_, j) => { const b = j / 3 | 0; return j % 3 === 0 ? (b ? 0 : 1) : j % 3 === 1 ? LOGT[b] : LOGT[b] ** 2; });
export const FEEL = 26;
// what it feels like to make this move: how plain it is, taking back, out of check, both clocks, how fast the other just was.  p: the odds of every move, i: the one they make
export function feel(p, i, c) { // c: { prev (the move before), to, took, check, left, oleft, base, osp, ply }
  const v = new Float32Array(FEEL), q = p[i], lg = x => Math.log(Math.max(x || 0, .05)), took = c.prev && c.prev.captured ? 1 : 0, back = took && c.to === c.prev.to ? 1 : 0; let e = 0, a = 0, b = 0, k = 0; for (const x of p) { if (x > a) { b = a; a = x; } else if (x > b) b = x; if (x > 1e-9) e -= x * Math.log(x); }
  for (const x of [q, a, a - b, e / 2, q > .8 ? 1 : 0, q < .08 ? 1 : 0, Math.log(p.length) / 3, p.length <= 3 ? 1 : 0, took, c.prev && c.prev.san.includes('+') ? 1 : 0, c.took ? 1 : 0, back, c.check ? 1 : 0, lg(c.left) / 4, lg(c.oleft) / 4, c.left / c.base, (c.left - c.oleft) / c.base, lg(c.osp) / 3, c.osp <= .105 ? 1 : 0, c.osp > c.base * .03 ? 1 : 0, c.ply < 10 ? 1 : 0, c.ply < 20 ? 1 : 0, Math.min(c.ply, 100) / 50, back * q, c.left < 10 ? 1 : 0, Math.min(1, (c.known || 0) / 10)]) v[k++] = x; return v;
}
// rows: { T (the network's 32 scores for this move), h (128 numbers behind them), f (feel), y (which of the 32) }
export class OwnClock extends Net {
  constructor(P, R = 32) { const r = rng(5), N = 128 + FEEL; super(P || { A: gauss(r, R * N, .06), b: new Float32Array(R), O: new Float32Array(32 * R), c: new Float32Array(32), X: new Float32Array(3 * FEEL) }); this.R = this.P.b.length; this.N = N; this.how = k => [1, k === 'A' || k === 'O' ? .2 : .06]; }
  static from(o) { return new OwnClock(unpack(o)); }
  run(r) { const { R, N, P } = this, a = new Float32Array(R), z = new Float64Array(32), u = [0, 0, 0], { f, h, T } = r; for (let k = 0; k < R; k++) { const w = k * N; let s = 0, e = P.b[k]; for (let i = 0; i < 128; i++) s += P.A[w + i] * h[i]; for (let i = 0; i < FEEL; i++) e += P.A[w + 128 + i] * f[i]; a[k] = Math.tanh(s * .3 + e); } for (let j = 0; j < 3; j++) for (let i = 0; i < FEEL; i++) u[j] += P.X[j * FEEL + i] * f[i]; for (let b = 0; b < 32; b++) { let s = T[b] + P.c[b]; for (let k = 0; k < R; k++) s += P.O[b * R + k] * a[k]; z[b] = s + BEND[b * 3] * u[0] + BEND[b * 3 + 1] * u[1] + BEND[b * 3 + 2] * u[2]; } return { z, a }; }
  odds(r) { return soft(this.run(r).z); }
  learn(r) { const { R, N, P, G } = this, { z, a } = this.run(r), p = soft(z), e = new Float32Array(R), u = [0, 0, 0]; for (let b = 0; b < 32; b++) { const d = p[b] - (b === r.y ? 1 : 0); G.c[b] += d; for (let k = 0; k < R; k++) { G.O[b * R + k] += d * a[k]; e[k] += d * P.O[b * R + k]; } for (let j = 0; j < 3; j++) u[j] += d * BEND[b * 3 + j]; } for (let k = 0; k < R; k++) { const q = e[k] * (1 - a[k] * a[k]), w = k * N; G.b[k] += q; for (let i = 0; i < 128; i++) G.A[w + i] += q * .3 * r.h[i]; for (let i = 0; i < FEEL; i++) G.A[w + 128 + i] += q * r.f[i]; } for (let j = 0; j < 3; j++) for (let i = 0; i < FEEL; i++) G.X[j * FEEL + i] += u[j] * r.f[i]; }
}
// a time in seconds from such odds: u from 0 (their quickest) to 1 (their longest). skip: without the instant ones
export function timeFrom(p, u, base, skip) { let s = 0; for (let b = skip ? 1 : 0; b < 32; b++) s += p[b]; let x = u * s, b = skip ? 1 : 0; while (b < 31 && x > p[b]) x -= p[b++]; if (!b) return .1; const lo = EDGE[b - 1], hi = EDGE[b] ?? Math.max(75, Math.min(150, base / 4)); return lo * (hi / lo) ** Math.max(0, Math.min(1, x / Math.max(1e-9, p[b]))); }
