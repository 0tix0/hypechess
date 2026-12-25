// Hypechess — the computer player of the modes: it looks ahead with the modes' own rules, so it uses the changed rule as well as you do (AGPL-3.0-or-later)
import { Pos, P, N, B, R, K, W, F, C, D, PD, PS, PW, J, MOVES, ROYAL, FRESH, look, side, FALLS, PROMO, CARDS, SPIES, WAKE, take } from '../shared/variant.js';
const MATE = 30000, PART = [[P, 100], [N, 310], [B, 330], [R, 500], [K, 280], [W, 110], [F, 110], [C, 190], [D, 140], [PD, 12], [PS, 35], [PW, 22], [J, 55]];
// what a piece is worth: the sum of what it can do, and a little more because it can do it all from one square
const WORTH = new Int32Array(8192).fill(-1); export const worth = w => { let v = WORTH[w &= MOVES]; if (v >= 0) return v; let n = 0; v = 0; for (const [k, x] of PART) if (w & k) { v += x; n++; } return WORTH[w] = Math.round(v * (1 + .05 * Math.max(0, n - 1))); };
const FAR = Int8Array.from({ length: 64 }, (_, i) => Math.round(3 * (3.5 - Math.max(Math.abs((i & 7) - 3.5), Math.abs((i >> 3) - 3.5))) + (3.5 - Math.abs((i & 7) - 3.5)) + (3.5 - Math.abs((i >> 3) - 3.5)))); // 0 in the corner, 15 in the middle
const UP = [0, 0, 4, 10, 26, 62, 130, 0], RINGOF = Int8Array.from({ length: 64 }, (_, i) => Math.min(i & 7, 7 - (i & 7), i >> 3, 7 - (i >> 3)));

export class Brain {
  constructor() { this.keys = new Int32Array(1 << 18); this.vals = new Int32Array(1 << 18); this.moves = new Int32Array(1 << 18); this.info = new Int32Array(1 << 18); this.hist = new Int32Array(2 * 4096); this.kill = new Int32Array(256); this.nodes = 0; this.end = 0; this.max = 1e9; this.stop = false; this.lists = Array.from({ length: 80 }, () => []); this.marks = Array.from({ length: 80 }, () => new Int32Array(400)); }
  // the position as seen by the side to move
  look(p) {
    const b = p.b, V = [0, 0], heavy = [0, 0]; let fall = null; if (p.falling) fall = FALLS.find(f => f[0] > p.n);
    const doom = [[], []]; for (let i = 0; i < 64; i++) { const c = b[i]; if (c <= 0) continue; const s = side(c), k = look(c), w = p.can(c); let v; if (c & ROYAL) { v = (w & MOVES & ~K) ? worth(w & ~K) * .25 | 0 : 0; } else { v = worth(w); if (w & (B | R)) heavy[s] += v; }
      const r = s ? 7 - (i >> 3) : i >> 3; if (k === 0) v += UP[r] * (p.falling ? .4 : 1) + ((i & 7) > 1 && (i & 7) < 6 ? 6 : 0) + (r > 1 && ((i & 7) === 3 || (i & 7) === 4) ? 14 : 0); else if (!(c & ROYAL)) v += FAR[i] * (k === 1 ? 2.6 : k === 2 ? 1.6 : k === 3 ? .3 : .6) - (c & FRESH && k < 3 ? 14 : 0);
      if (fall && RINGOF[i] === fall[1]) doom[s].push(c & ROYAL ? 9999 : v); V[s] += v; }
    for (let s = 0; s < 2; s++) { const q = p.kings[s]; if (q >= 0) { const r = s ? 7 - (q >> 3) : q >> 3, danger = Math.min(1, heavy[1 - s] / 1800); if (p.falling) { const near = p.n / 48; V[s] += FAR[q] * (near * 9 - (1 - near) * 3 * danger); } else V[s] -= danger * (FAR[q] * 3 + r * 22) - (1 - danger) * FAR[q] * 1.5; if (!(b[q] & FRESH) && ((q & 7) > 5 || (q & 7) < 3) && r === 0) V[s] += 18 * danger; }
      if (fall && doom[s].length) { const left = Math.ceil((fall[0] - p.n + (p.t === s ? 0 : -1)) / 2), L = doom[s].sort((x, y) => x - y), lose = L.length - Math.max(0, left); if (lose > 0) for (let i = 0; i < lose; i++) V[s] -= Math.min(L[i], 1200) * .85; else V[s] -= 6 * L.length * Math.max(0, 6 - left); }
      V[s] += p.no[s] * 105 + p.life[s] * 420 + p.poison[s] * 60 + p.early[s] * 40 + (p.spy[s] >= 0 ? 260 : 0); }
    return Math.round(V[p.t] - V[1 - p.t]) + 8;
  }
  key(p) { let a = p.t ? 0x5bd1e995 : 0x1b873593; const b = p.b; for (let i = 0; i < 64; i++) { const c = b[i]; if (c) { let x = Math.imul(c ^ (i * 0x9e3779b1), 0x85ebca6b); x ^= x >>> 13; a = Math.imul(a ^ x, 0xc2b2ae35); a ^= a >>> 15; } } a = Math.imul(a ^ (p.ep + 2) ^ (p.spy[0] + 1) << 8 ^ (p.spy[1] + 1) << 16 ^ p.no[0] << 24 ^ p.no[1] << 27, 0x9e3779b1); for (const m of p.ban) a = Math.imul(a ^ m, 0xcc9e2d51); if (p.falling) a ^= Math.imul(p.n, 0x27d4eb2f); return a | 0; }
  order(p, L, ply, first) {
    const S = this.marks[ply], b = p.b, t = p.t; for (let i = 0; i < L.length; i++) { const m = L[i], x = b[m >> 6 & 63], c = b[m & 63]; let s = this.hist[t * 4096 + (m & 4095)] >> 3; if (m === first) s = 1e9; else { if (x > 0 && side(x) !== t) s = 1e7 + (x & ROYAL ? 9e6 : worth(p.can(x)) * 16) - worth(p.can(c)); if (m >> 12 === PROMO) s += 9e6; if (m === this.kill[ply]) s += 5e6; if (p.turncoat) { p.make(m); s += p.win >= 0 ? 1e8 : (p.log.length - p.back.at(-1)[0]) * 4e5; p.unmake(); } } S[i] = s; }
  }
  pick(L, S, i) { let k = i; for (let j = i + 1; j < L.length; j++) if (S[j] > S[k]) k = j; if (k !== i) { const m = L[i], s = S[i]; L[i] = L[k]; S[i] = S[k]; L[k] = m; S[k] = s; } return L[i]; }
  over() { if (++this.nodes >= this.max || ((this.nodes & 1023) === 0 && performance.now() > this.end)) this.stop = true; return this.stop; }
  // after a move: the value for the side to move, when the game may be over
  after(p, d, a, z, ply) {
    const t = p.t; if (p.win >= 0) { if (p.no[t] && p.win !== 2 && p.win !== t) return this.no(p, Math.max(d, 1), a, z, ply); return p.win === 2 ? 0 : p.win === t ? MATE - ply : ply - MATE; } return this.search(p, d, a, z, ply);
  }
  no(p, d, a, z, ply) { // take the last move back and forbid it. A move that is the only one cannot be refused
    const me = p.t, m = p.refuse(); let v; const L = p.gen(); if (!L.length) v = ply - MATE; else v = -this.search(p, d - 1, -z, -a, ply + 1); p.no[me]++; p.ban = p.ban.slice(0, -1); p.make(m); return v;
  }
  search(p, d, a, z, ply) {
    if (this.over()) return 0; if (ply > 70) return this.look(p); if (d <= 0) return p.turncoat ? this.quietTurn(p, a, z, ply) : this.quiet(p, a, z, ply); if (p.still > 120) return 0;
    const t = p.t, k = this.key(p), i = k & 0x3ffff; let first = 0; if (this.keys[i] === k) { first = this.moves[i]; const q = this.info[i], qd = q >> 2, f = q & 3, v = this.vals[i]; if (qd >= d && ply > 0 && Math.abs(v) < MATE - 200) { if (f === 0 || (f === 1 && v >= z) || (f === 2 && v <= a)) return v; } }
    const L = this.lists[ply]; L.length = 0; p.gen(L); if (!L.length) return ply - MATE; const a0 = a; let best = -MATE * 2, bm = 0; this.order(p, L, ply, first);
    // Say no, when the last move took something
    if (p.no[t] && p.back.length && ply > 0) { const u = p.back.at(-1), cap = p.log.length > u[0] + 4 || (u[0] + 3 < p.log.length && p.log[u[0] + 3] > 0); if (cap) { const v = this.no(p, d, a, z, ply); if (this.stop) return 0; if (v > best) { best = v; if (v > a) a = v; if (a >= z) return best; } } }
    for (let j = 0; j < L.length; j++) {
      const m = this.pick(L, this.marks[ply], j), quiet = p.b[m >> 6 & 63] <= 0 && m >> 12 !== PROMO; p.make(m); let v; const late = quiet && j > 5 && d > 2 ? 1 + (j > 18 ? 1 : 0) : 0;
      if (j === 0) v = -this.after(p, d - 1, -z, -a, ply + 1); else { v = -this.after(p, d - 1 - late, -a - 1, -a, ply + 1); if (v > a && (late || v < z)) v = -this.after(p, d - 1, -z, -a, ply + 1); }
      p.unmake(); if (this.stop) return 0; if (v > best) { best = v; bm = m; if (v > a) { a = v; if (a >= z) { if (quiet) { this.kill[ply] = m; const h = t * 4096 + (m & 4095); if ((this.hist[h] += d * d * 8) > 4e6) for (let q = 0; q < this.hist.length; q++) this.hist[q] >>= 1; } break; } } }
    }
    this.keys[i] = k; this.vals[i] = best; this.moves[i] = bm; this.info[i] = Math.max(0, d) << 2 | (best >= z ? 1 : best > a0 ? 0 : 2); return best;
  }
  quiet(p, a, z, ply) {
    if (this.over()) return 0; let v = this.look(p); if (v >= z || ply > 60) return v; if (v > a) a = v; const L = this.lists[ply]; L.length = 0; p.gen(L, true); if (!L.length) return v; this.order(p, L, ply, 0); let best = v;
    for (let j = 0; j < L.length; j++) { const m = this.pick(L, this.marks[ply], j), x = p.b[m >> 6 & 63]; if (x > 0 && x & ROYAL && !p.life[side(x)] && !p.no[1 - p.t]) return MATE - ply; if (x > 0 && !(x & ROYAL) && v + worth(p.can(x)) + 180 < a && m >> 12 !== PROMO) continue; p.make(m); const w = p.win >= 0 ? (p.win === 2 ? 0 : p.win === 1 - p.t ? MATE - ply : ply - MATE) : -this.quiet(p, -z, -a, ply + 1); p.unmake(); if (this.stop) return 0; if (w > best) { best = w; if (w > a) a = w; if (a >= z) break; } }
    return best;
  }
  // Recruit has no captures: at the end of the line, look whether the other king can be turned at once
  quietTurn(p, a, z, ply) { const v = this.look(p), L = this.lists[ply]; L.length = 0; p.gen(L); if (!L.length) return ply - MATE; let best = v; for (const m of L) { this.nodes++; p.make(m); const w = p.win === 1 - p.t ? MATE - ply : 0, gain = w || -this.look(p); p.unmake(); if (w) return w; if (gain - 60 > best) best = (v + gain - 60) / 2 | 0 || best; } return best; }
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
export function decide(brain, g, { lv = 6, prev = null, last = null, rnd = Math.random } = {}) {
  const p = new Pos(g), t = p.t, nodes = Math.round(70 * 1.72 ** lv), rough = 190 * .8 ** lv, wide = lv < 12 ? 320 - 20 * lv : 0, ms = 900;
  // the king is gone: there is only one thing left to say
  if (p.win === 1 - t) return { no: p.no[t] > 0 }; const r = brain.root(p, { nodes, ms, wide }); if (!r.list.length) return {}; let L = r.list.map(q => ({ ...q }));
  // Traitor: any of my pieces may be theirs. Look at the best moves again, each time with another one of mine turning
  if (p.m === 'traitor' && p.spy[1 - t] < 0 && lv > 3 && p.n >= WAKE - 5) { const own = [...p.b.keys()].filter(i => p.b[i] > 0 && side(p.b[i]) === t && SPIES.includes(look(p.b[i]))), top = L.slice(0, lv > 9 ? 6 : 4), odds = i => (p.b[i] & FRESH ? .8 : 1.2), S = own.map(i => [i, odds(i) * rnd()]).sort((a, b) => b[1] - a[1]).slice(0, lv > 9 ? 6 : 4);
    for (const q of top) { let sum = 0, w = 0; for (const [i] of S) { const x = new Pos(g); x.spy[1 - t] = i; x.make(q.m); brain.stop = false; brain.nodes = 0; brain.max = Math.max(150, nodes / (top.length * S.length)); brain.end = performance.now() + 60; let v = 0; for (let d = 1; d < 6; d++) { const y = -brain.after(x, d, -MATE * 2, MATE * 2, 1); if (brain.stop) break; v = y; } sum += Math.max(-1500, Math.min(1500, v)); w++; } q.v = Math.round(Math.max(-3000, Math.min(MATE, q.v)) * .55 + (w ? sum / w : q.v) * .45); } L = [...top.sort((a, b) => b.v - a.v), ...L.slice(top.length)]; }
  let best = L[0]; if (wide && (best.v < MATE - 100 || (lv < 3 && rnd() < .3))) { let hi = -1e9; for (const q of L) { if (q.v < best.v - wide * 1.5) continue; // the values further down are only limits
      const v = q.v + bell(rnd) * rough; if (v > hi) { hi = v; best = q; } } }
  // Say no: is it worth one of the three? What they would play instead is looked at just as hard
  if (p.no[t] > 0 && prev && last != null && !g.ban.length) { const q = new Pos(prev); q.ban = [...q.ban, last]; q.no = [...p.no]; q.no[t]--; if (q.gen().length) { const z = brain.root(q, { nodes, ms }), v = -z.list[0].v; const need = 170 + (3 - p.no[t]) * 70 + bell(rnd) * rough * .4; if (v - best.v > need || (best.v < 200 - MATE && v > 200 - MATE)) return { no: true, v }; } }
  return { m: best.m, v: best.v, depth: r.depth };
}
// which of the three cards
export function chooseCard(brain, g, t, ids, { lv = 6, rnd = Math.random } = {}) { let id = ids[0], hi = -1e9; for (const c of ids) { const q = new Pos(g); if (CARDS[c].s) { const v = 90 + bell(rnd) * 60; if (v > hi) { hi = v; id = c; } continue; } take(q, t, c, rnd); q.t = t; const v = brain.root(q, { nodes: 300 + 80 * lv, ms: 200 }).list[0].v + bell(rnd) * (30 + 220 * .8 ** lv); if (v > hi) { hi = v; id = c; } } return id; }
