// Hypechess — the computer player of the modes: it looks ahead with the modes' own rules, so it uses the changed rule as well as you do (AGPL-3.0-or-later)
import { Pos, P, N, B, R, K, W, F, C, D, PD, PS, PW, J, MOVES, ROYAL, FRESH, look, side, man, HOP, PROMO, OPEN, CARDS, SECRET, WAKE, hide, take } from '../shared/variant.js';
const MATE = 30000, PART = [[P, 100], [N, 310], [B, 330], [R, 500], [K, 280], [W, 110], [F, 110], [C, 190], [D, 140], [PD, 12], [PS, 35], [PW, 22], [J, 55]];
// what a piece is worth: the sum of what it can do, and a little more because it can do it all from one square
const WORTH = new Int32Array(8192).fill(-1); export const worth = w => { let v = WORTH[w &= MOVES]; if (v >= 0) return v; let n = 0; v = 0; for (const [k, x] of PART) if (w & k) { v += x; n++; } return WORTH[w] = Math.round(v * (1 + .05 * Math.max(0, n - 1))); };
const FAR = Int8Array.from({ length: 64 }, (_, i) => Math.round(3 * (3.5 - Math.max(Math.abs((i & 7) - 3.5), Math.abs((i >> 3) - 3.5))) + (3.5 - Math.abs((i & 7) - 3.5)) + (3.5 - Math.abs((i >> 3) - 3.5)))); // 0 in the corner, 15 in the middle
const UP = [0, 0, 4, 10, 26, 62, 130, 0];
// what a secret is worth as long as nobody knows it: a queen in disguise a little more than a queen, so that it shows only for a good reason
const HELD = { 'traitor': 260, 'undercover-queen': 850, 'ghost': 130, 'bomb': 130, 'secret-king': 0 };

export class Brain {
  constructor() { this.keys = new Int32Array(1 << 18); this.vals = new Int32Array(1 << 18); this.moves = new Int32Array(1 << 18); this.info = new Int32Array(1 << 18); this.hist = new Int32Array(2 * 4096); this.kill = new Int32Array(256); this.nodes = 0; this.end = 0; this.max = 1e9; this.stop = false; this.lists = Array.from({ length: 80 }, () => []); this.marks = Array.from({ length: 80 }, () => new Int32Array(400)); }
  // the position as seen by the side to move
  look(p) {
    const b = p.b, V = [0, 0], heavy = [0, 0], many = [0, 0]; for (let i = 0; i < 64; i++) { const c = b[i]; if (c <= 0) continue; const s = side(c), k = look(c), w = p.can(c); let v; if (c & ROYAL && k === 5) { v = (w & MOVES & ~K) ? worth(w & ~K) * .25 | 0 : 0; } else { v = worth(w); if (w & (B | R)) heavy[s] += v; }
      const r = s ? 7 - (i >> 3) : i >> 3; if (k === 0) v += UP[r] + ((i & 7) > 1 && (i & 7) < 6 ? 6 : 0) + (r > 1 && ((i & 7) === 3 || (i & 7) === 4) ? 14 : 0); else if (k !== 5) v += FAR[i] * (c & ROYAL ? .2 : 1) * (k === 1 ? 2.6 : k === 2 ? 1.6 : k === 3 ? .3 : .6) - (c & FRESH && k < 3 ? 14 : 0);
      if (p.crown && k > 0 && k < 4) many[s]++; V[s] += v; }
    for (let s = 0; s < 2; s++) { const q = p.kings[s]; if (q >= 0) { const r = s ? 7 - (q >> 3) : q >> 3, danger = Math.min(1, heavy[1 - s] / 1800); V[s] -= danger * (FAR[q] * 3 + r * 22) - (1 - danger) * FAR[q] * 1.5; if (!(b[q] & FRESH) && ((q & 7) > 5 || (q & 7) < 3) && r === 0) V[s] += 18 * danger; }
      if (p.crown) V[s] += p.spy[s] < 0 ? 150 * many[s] : -5 * (s ? 7 - (p.spy[s] >> 3) : p.spy[s] >> 3); // their second king is one of these. Mine stays out of the way
      V[s] += p.life[s] * 420 + p.poison[s] * 60 + p.early[s] * 40 + (p.spy[s] >= 0 ? HELD[p.m] || 0 : 0); }
    return Math.round(V[p.t] - V[1 - p.t]) + 8;
  }
  key(p) { let a = p.t ? 0x5bd1e995 : 0x1b873593; const b = p.b; for (let i = 0; i < 64; i++) { const c = b[i]; if (c) { let x = Math.imul(c ^ (i * 0x9e3779b1), 0x85ebca6b); x ^= x >>> 13; a = Math.imul(a ^ x, 0xc2b2ae35); a ^= a >>> 15; } } return Math.imul(a ^ (p.ep + 2) ^ (p.spy[0] + 1) << 8 ^ (p.spy[1] + 1) << 16, 0x9e3779b1) | 0; }
  order(p, L, ply, first) {
    const S = this.marks[ply], b = p.b, t = p.t; for (let i = 0; i < L.length; i++) { const m = L[i], x = b[m >> 6 & 63], c = b[m & 63]; let s = this.hist[t * 4096 + (m & 4095)] >> 3; if (m === first) s = 1e9; else { if (x > 0 && side(x) !== t) s = 1e7 + (x & ROYAL ? 9e6 : worth(p.can(x)) * 16) - worth(p.can(c)); if (m >> 12 === PROMO) s += 9e6; if (m >> 12 === OPEN && !(x > 0)) s -= 2e5; if (m === this.kill[ply]) s += 5e6; } S[i] = s; }
  }
  pick(L, S, i) { let k = i; for (let j = i + 1; j < L.length; j++) if (S[j] > S[k]) k = j; if (k !== i) { const m = L[i], s = S[i]; L[i] = L[k]; S[i] = S[k]; L[k] = m; S[k] = s; } return L[i]; }
  over() { if (++this.nodes >= this.max || ((this.nodes & 1023) === 0 && performance.now() > this.end)) this.stop = true; return this.stop; }
  // after a move: the value for the side to move, when the game may be over
  after(p, d, a, z, ply) { return p.win >= 0 ? (p.win === 2 ? 0 : p.win === p.t ? MATE - ply : ply - MATE) : this.search(p, d, a, z, ply); }
  search(p, d, a, z, ply) {
    if (this.over()) return 0; if (ply > 70) return this.look(p); if (d <= 0) return this.quiet(p, a, z, ply); if (p.still >= 100) return 0;
    const t = p.t, k = this.key(p), i = k & 0x3ffff; let first = 0; if (this.keys[i] === k) { first = this.moves[i]; const q = this.info[i], qd = q >> 2, f = q & 3, v = this.vals[i]; if (qd >= d && ply > 0 && Math.abs(v) < MATE - 200) { if (f === 0 || (f === 1 && v >= z) || (f === 2 && v <= a)) return v; } }
    const L = this.lists[ply]; L.length = 0; p.gen(L); if (!L.length) return ply - MATE; const a0 = a; let best = -MATE * 2, bm = 0; this.order(p, L, ply, first);
    for (let j = 0; j < L.length; j++) {
      const m = this.pick(L, this.marks[ply], j), quiet = p.b[m >> 6 & 63] <= 0 && m >> 12 !== PROMO; p.make(m); let v; const late = quiet && j > 5 && d > 2 ? 1 + (j > 18 ? 1 : 0) : 0;
      if (j === 0) v = -this.after(p, d - 1, -z, -a, ply + 1); else { v = -this.after(p, d - 1 - late, -a - 1, -a, ply + 1); if (v > a && (late || v < z)) v = -this.after(p, d - 1, -z, -a, ply + 1); }
      p.unmake(); if (this.stop) return 0; if (v > best) { best = v; bm = m; if (v > a) { a = v; if (a >= z) { if (quiet) { this.kill[ply] = m; const h = t * 4096 + (m & 4095); if ((this.hist[h] += d * d * 8) > 4e6) for (let q = 0; q < this.hist.length; q++) this.hist[q] >>= 1; } break; } } }
    }
    this.keys[i] = k; this.vals[i] = best; this.moves[i] = bm; this.info[i] = Math.max(0, d) << 2 | (best >= z ? 1 : best > a0 ? 0 : 2); return best;
  }
  quiet(p, a, z, ply) {
    if (this.over()) return 0; let v = this.look(p); if (v >= z || ply > 60) return v; if (v > a) a = v; const L = this.lists[ply]; L.length = 0; p.gen(L, true); if (!L.length) return v; this.order(p, L, ply, 0); let best = v;
    for (let j = 0; j < L.length; j++) { const m = this.pick(L, this.marks[ply], j), x = p.b[m >> 6 & 63]; if (x > 0 && x & ROYAL && !p.life[side(x)]) return MATE - ply; if (x > 0 && !(x & ROYAL) && v + worth(p.can(x)) + 180 < a && m >> 12 !== PROMO) continue; p.make(m); const w = p.win >= 0 ? (p.win === 2 ? 0 : p.win === 1 - p.t ? MATE - ply : ply - MATE) : -this.quiet(p, -z, -a, ply + 1); p.unmake(); if (this.stop) return 0; if (w > best) { best = w; if (w > a) a = w; if (a >= z) break; } }
    return best;
  }
  // the moves at hand with their values, best first. ms: time, nodes, depth: limits; wide: how far below the best an exact value is still wanted
  root(p, { ms = 300, nodes = 1e9, depth = 30, wide = 0 } = {}) {
    this.nodes = 0; this.stop = false; this.end = performance.now() + ms; this.max = nodes; this.hist.fill(0); this.kill.fill(0); let L = p.gen().map(m => ({ m, v: -MATE })); let out = L, done = 0; if (L.length < 2) return { list: L, depth: 0, nodes: 0 };
    for (let d = 1; d <= depth; d++) { let a = -MATE * 2; const now = []; for (const q of L) { p.make(q.m); let v = -this.after(p, d - 1, -MATE * 2, -(wide ? Math.max(-MATE * 2, a - wide) : a), 1); p.unmake(); if (this.stop) break; now.push({ m: q.m, v, ok: v > a - wide }); if (v > a) a = v; } if (this.stop && !now.length) break;
      const seen = new Set(now.map(q => q.m)); const rest = L.filter(q => !seen.has(q.m)); now.sort((x, y) => y.v - x.v); if (this.stop) { if (now[0].v > -MATE) { const top = now[0]; if (top.m !== out[0].m && now.length > 1) out = [top, ...out.filter(q => q.m !== top.m)]; } break; } L = [...now, ...rest]; out = L; done = d; if (Math.abs(a) > MATE - 100) break; }
    return { list: out, depth: done, nodes: this.nodes };
  }
}
export { MATE };

// ---------- one decision, at a level from 0 (sees one move ahead, often wrong) to 16 ----------
const bell = rnd => { let a = 0; for (let i = 0; i < 6; i++) a += rnd(); return (a - 3) / .7; };
// what the secret of the other side could be, as far as anybody can tell: [square, how likely]. felt: Ghost: my king feels it
export function guesses(p, t, felt = false) {
  const o = 1 - t, S = SECRET[p.m]; if (!S || p.spy[o] >= 0) return []; const c = p.b, all = [...c.keys()];
  if (p.ghost) { const u = p.un[o], k = p.kings[t]; if (u < 0) return []; if (u < 64) return [[u, 1]]; const L = [...HOP[N][u & 63]].filter(i => c[i] === 0), near = i => k >= 0 && HOP[N][i].includes(k), M = L.filter(i => near(i) === felt); return (M.length ? M : L).map(i => [i, 1]); }
  if (p.traitor) return all.filter(i => c[i] > 0 && side(c[i]) === t && S.kinds.includes(look(c[i]))).map(i => [i, c[i] & FRESH ? .8 : 1.2]);
  return all.filter(i => c[i] > 0 && side(c[i]) === o && S.kinds.includes(look(c[i]))).map(i => [i, p.crown && !(c[i] & FRESH) ? .8 : 1]);
}
// the same position with that guess being true
function world(g, t, i) { const x = new Pos(g), o = 1 - t; if (x.ghost) x.b[i] = man('n', o); if (x.crown) x.b[i] |= ROYAL; x.spy[o] = i; return x; }
export function decide(brain, g, { lv = 6, rnd = Math.random, felt = false } = {}) {
  const p = new Pos(g), t = p.t, nodes = Math.round(70 * 1.72 ** lv), rough = 190 * .8 ** lv, wide = lv < 12 ? 320 - 20 * lv : 0, ms = 900;
  const r = brain.root(p, { nodes, ms, wide }); if (!r.list.length) return {}; let L = r.list.map(q => ({ ...q })); const G = p.traitor && p.n < WAKE - 5 ? [] : guesses(p, t, felt);
  // they have a secret I don't know: look at the best moves again, each time as if another guess were true
  if (G.length && (lv > 3 || p.ghost)) {
    const many = lv > 9 ? 8 : 5, S = G.map(([i, w]) => [i, w * (.4 + rnd())]).sort((a, b) => b[1] - a[1]).slice(0, many), top = L.slice(0, lv > 9 ? 7 : 5);
    if (p.crown || p.ghost) for (const q of L.slice(top.length)) if (top.length < 12 && G.some(([i]) => i === (q.m >> 6 & 63))) top.push(q); // whatever might catch the king, or the ghost
    for (const q of top) { let sum = 0, w = 0; for (const [i, k] of S) { const x = world(g, t, i); x.make(x.bump(q.m)); brain.stop = false; brain.nodes = 0; brain.max = Math.max(150, nodes / (top.length * S.length)); brain.end = performance.now() + 60; let v = 0; for (let d = 1; d < 6; d++) { const y = -brain.after(x, d, -MATE * 2, MATE * 2, 1); if (brain.stop) break; v = y; if (Math.abs(y) > MATE - 200) break; } sum += Math.max(-1700, Math.min(1700, v)) * k; w += k; }
      q.v = Math.round(q.v > MATE - 100 ? q.v : Math.max(-3000, Math.min(3000, q.v)) * (p.ghost ? .2 : .45) + (w ? sum / w : q.v) * (p.ghost ? .8 : .55)); }
    const seen = new Set(top.map(q => q.m)); L = [...top.sort((a, b) => b.v - a.v), ...L.filter(q => !seen.has(q.m))]; }
  let best = L[0]; if (wide && (best.v < MATE - 100 || (lv < 3 && rnd() < .3))) { let hi = -1e9; for (const q of L) { if (q.v < best.v - wide * 1.5) continue; // the values further down are only limits
      const v = q.v + bell(rnd) * rough; if (v > hi) { hi = v; best = q; } } }
  return { m: best.m, v: best.v, depth: r.depth };
}
// where the computer hides its own secret
export function choose(p, t, rnd = Math.random) {
  const S = SECRET[p.m], L = [...p.b.keys()].filter(i => p.b[i] > 0 && (side(p.b[i]) !== t) === !!S.theirs && S.kinds.includes(look(p.b[i]))), x = i => i & 7, k = i => look(p.b[i]);
  const like = { 'traitor': i => (k(i) === 1 ? 1.2 : 1), 'undercover-queen': i => [1, 1.1, 1.2, 1, 1, .6, 1.1, 1][x(i)], 'secret-king': i => (k(i) === 3 ? 1.3 : k(i) === 2 ? 1 : .8), 'ghost': () => 1, 'bomb': i => (k(i) === 0 ? (x(i) > 1 && x(i) < 6 ? 1.3 : .9) : k(i) < 3 ? 1.2 : .5) }[p.m];
  return L.map(i => [i, like(i) * (.25 + rnd())]).sort((a, b) => b[1] - a[1])[0][0];
}
// which of the three cards
export function chooseCard(brain, g, t, ids, { lv = 6, rnd = Math.random } = {}) { let id = ids[0], hi = -1e9; for (const c of ids) { const q = new Pos(g); if (CARDS[c].s) { const v = 90 + bell(rnd) * 60; if (v > hi) { hi = v; id = c; } continue; } take(q, t, c, rnd); q.t = t; const v = brain.root(q, { nodes: 300 + 80 * lv, ms: 200 }).list[0].v + bell(rnd) * (30 + 220 * .8 ** lv); if (v > hi) { hi = v; id = c; } } return id; }
