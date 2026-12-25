// Hypechess — your habits: what each kind of mistake costs you, in rating points (AGPL-3.0-or-later)
// data/habits.json, measured on 680,000 rated games of 30 seconds to 10 minutes from chess.com (tools/habits has the programs):
//   v  how often the side to move wins, by material (what it can take right now included) and both clocks
//   h  what every habit costs players of each rating, in points per hundred games
// Nothing here needs an engine, so all your games are read, not a sample. One game's result never changes, so each is read once and kept.
import { kv, tick, prefs } from './util.js';
import { fresh, step, seeAt, uciOf } from './pace.js';

const V = 4, ELO = 6.95; // a point more in every hundred games is worth about seven rating points between equal players
export const HABITS = {
  into: { name: 'Pieces into captures', say: 'You put pieces where they get taken.', per: 'a game', drill: 1 },
  hang: { name: 'Pieces left hanging', say: 'You leave pieces hanging.', per: 'a game', drill: 1 },
  mated: { name: 'Mates you allow', say: 'You walk into mate in one.', per: 'a game', drill: 1 },
  free: { name: 'Free pieces you miss', say: 'You miss free pieces.', per: 'a game', drill: 1 },
  open: { name: 'Slow openings', say: 'Your first eight moves take too long.' },
  long: { name: 'Long thinks', say: 'You stop and think for too long.', drill: 1 },
  won: { name: 'Slow when winning', say: 'You are too slow when you are winning.' },
  quit: { name: 'Resigning too early', say: 'You resign games you could still win.' },
};
export const ORDER = Object.keys(HABITS); const IX = Object.fromEntries(ORDER.map((k, i) => [k, i]));

// every speed has its own table: a game belongs to the one it lasts about as long as
export const SPEEDS = [30, 60, 180, 300, 600], SPEED = { 30: '30 seconds', 60: '1 minute', 180: '3 minutes', 300: '5 minutes', 600: '10 minutes' }, ONE = { 30: '30-second', 60: '1-minute', 180: '3-minute', 300: '5-minute', 600: '10-minute' };
export const speedOf = tc => { const [b, i] = String(tc).split('+').map(Number), t = b + 40 * (i || 0); return !(b > 0) || t > 1800 ? 0 : t < 46 ? 30 : t < 120 ? 60 : t < 240 ? 180 : t < 450 ? 300 : 600; };
export const countSpeeds = games => { const n = {}; for (const g of games) if (g.clk && g.san && g.san.length >= 12 && !g.init) { const k = speedOf(g.tc); if (k) n[k] = (n[k] || 0) + 1; } return n; };
// training is for bullet: 30 seconds or 1 minute, the one you chose, else the one you play more. Whoever plays no bullet gets what they do play
export const FAST = [30, 60], speedFor = games => { const p = prefs.get('trainAt', prefs.get('raceBase', null)), n = countSpeeds(games), fast = FAST.reduce((a, k) => a + (n[k] || 0), 0) >= 20, L = Object.keys(n).filter(k => !fast || FAST.includes(+k)).sort((a, b) => n[b] - n[a]); return fast && FAST.includes(p) ? p : +(L[0] || 30); };

let T = null; export const loadHabits = () => (T ||= fetch('/data/habits.json').then(r => { if (!r.ok) throw 0; return r.json(); }).then(j => { for (const b of SPEEDS) { const s = j[b].v, a = new Float32Array(s.length / 2); for (let i = 0; i < a.length; i++) a[i] = +s.slice(2 * i, 2 * i + 2) / 100; j[b].V = a; } return j; }).catch(() => { T = null; throw new Error('Could not load the table. Check your connection.'); }));
// how often the side to move wins from here: m pawns up (free pieces counted), t and o seconds left
export function chance(H, key, base, m, t, o) {
  const A = H[key].V, G = H.t, K = 14; t = Math.max(0, Math.min(30, t * 30 / base)); o = Math.max(0, Math.min(30, o * 30 / base)); m = Math.max(-12, Math.min(12, m)) + 12; const i = Math.min(23, Math.floor(m)), fm = m - i, at = x => { let k = 0; while (k < K - 2 && G[k + 1] <= x) k++; return [k, (x - G[k]) / (G[k + 1] - G[k])]; }, [a, fa] = at(t), [b, fb] = at(o); let r = 0;
  for (let x = 0; x < 2; x++) for (let y = 0; y < 2; y++) for (let z = 0; z < 2; z++) r += A[((i + x) * K + a + y) * K + b + z] * (x ? fm : 1 - fm) * (y ? fa : 1 - fa) * (z ? fb : 1 - fb); return r;
}
const at = (R, row, r) => { r = Math.max(R[0], Math.min(R.at(-1), r)); const i = Math.min(R.length - 2, Math.floor((r - R[0]) / (R[1] - R[0]))), f = (r - R[i]) / (R[i + 1] - R[i]); return row[i] * (1 - f) + row[i + 1] * f; };

// ---------- one game ----------
const VAL = [0, 1, 3, 3, 5, 9, 100], mat = s => { let m = 0; for (const p of s) if (p && p !== 6 && p !== -6) m += (p > 0 ? 1 : -1) * VAL[Math.abs(p)]; return m; };
function best(s, c) { let v = 0, q = -1; for (let i = 0; i < 64; i++) if (s[i] * c < 0 && s[i] !== -6 * c) { if (VAL[Math.abs(s[i])] <= v) continue; const x = seeAt(s, i, c); if (x > v) { v = x; q = i; } } return [v, q]; }
// pawns up for the side to move, with what it can take right now
export const ahead = (s, c) => mat(s) * c + best(s, c)[0];
// → { c: cost of each habit (0 to 1 of a game), n: how often, e: the moments [habit, ply, cost], top: [chance, ply] when you were closest to winning a game you lost }
export function readGame(H, g, key) {
  const base = parseInt(g.tc, 10);
  const s = fresh(), mine = g.c === 'w' ? 0 : 1, last = [base, base], L = [];
  for (let i = 0; i < g.san.length; i++) {
    const c = i & 1 ? -1 : 1, k = i & 1, clk = g.clk[i]; if (clk == null) return null;
    if (k === mine) {
      const [f] = best(s, c), was = s.slice(), x = { i, t: last[k], o: last[1 - k], used: Math.max(0, last[k] - clk), m: mat(s) * c + f, f }, m = step(s, g.san[i], c); if (!m) return null;
      const [a, q] = best(s, -c); x.after = a; x.into = q === m.z; x.was = q >= 0 && q !== m.z && was[q] !== 0 && seeAt(was, q, -c) >= 2; x.cap = m.cap ? VAL[m.cap] : 0; L.push(x);
    } else if (!step(s, g.san[i], c)) return null;
    last[k] = clk;
  }
  if (L.length < 6) return null; const C = Array(8).fill(0), N = Array(8).fill(0), E = [], add = (k, v, i, keep) => { C[IX[k]] += v; N[IX[k]]++; if (keep) E.push([IX[k], i, +v.toFixed(3)]); }, P = (m, t, o) => chance(H, key, base, m, t, o); let top = [0, -1];
  for (let j = 0; j < L.length; j++) {
    const x = L[j], t1 = x.t - x.used, p = P(x.m, x.t, x.o), dv = p - P(x.m, t1, x.o); if (x.i >= 10 && x.t >= base * .1) top = p >= top[0] - .07 ? [Math.max(p, top[0]), x.i] : top;
    if (x.i < 16) add('open', dv); else if (x.used >= base * .06) add('long', dv, x.i, x.t >= base * .25 && x.used >= base * .07); else if (x.m >= 5) add('won', dv);
    const y = L[j + 1], d = y ? x.m - y.m : 0; if (d < 1.5) continue; const cost = P(x.m, t1, x.o) - P(y.m, t1, x.o); if (cost <= 0) continue;
    const z = L[j + 2], real = p >= .2 && (!z || x.m - z.m >= 1.5); // it was still a game, and the piece did not come straight back
    if (x.f >= 2 && x.cap < x.f - 1 && x.after < 2) add('free', cost, x.i, real); else if (x.after >= 2 && x.into) add('into', cost, x.i, real); else if (x.after >= 2) add('hang', cost, x.i, real); else if (x.f >= 2 && x.cap < x.f - 1) add('free', cost, x.i, real);
  }
  const l = L.at(-1), end = P(l.m, Math.max(0, l.t - l.used), l.o); if (g.s === 0 && g.how === 'checkmated') add('mated', end, l.i, end >= .12); else if (g.s === 0 && (g.how === 'resigned' || g.how === 'abandoned')) add('quit', end, l.i, end >= .2);
  return { c: C.map(v => +v.toFixed(3)), n: N, e: E, top: g.s === 0 && top[1] > 0 ? [+top[0].toFixed(2), top[1]] : null };
}

// ---------- all your games at one speed, newest first; the new ones are read, the others are kept ----------
// → { list: [{ g, x }], … } where x is what readGame said
export async function readAll(id, games, sp, { onStatus = () => {}, stop = () => false, max = 2500 } = {}) {
  const H = await loadHabits(), key = `habits:${(id || 'here').toLowerCase()}:${sp}`, old = await kv.get(key, null), have = old && old.v === V ? old.g : {}, L = games.filter(g => speedOf(g.tc) === sp && g.clk && !g.init && g.san && g.san.length >= 12).slice(0, max), out = []; let t = performance.now(), fresh = 0;
  for (let i = 0; i < L.length; i++) { const g = L[i]; let x = have[g.id]; if (x === undefined) { x = readGame(H, g, sp); have[g.id] = x; fresh++; if (performance.now() - t > 24) { onStatus(i, L.length); await tick(); if (stop()) break; t = performance.now(); } } if (x) out.push({ g, x }); }
  if (fresh) { const ids = new Set(L.map(g => String(g.id))), keep = {}; for (const k in have) if (ids.has(String(k)) || Object.keys(have).length < 3000) keep[k] = have[k]; await kv.set(key, { v: V, g: keep }); }
  return { H, sp, list: out };
}
// what the habits cost over these games, against players rated `goal` → [{ k, pts, n, gn, … }], the dearest first
export function price(A, { from = 0, to = 500, goal }) {
  const L = A.list.slice(from, to); if (!L.length) return null; const S = Array(8).fill(0), N = Array(8).fill(0); for (const { x } of L) for (let i = 0; i < 8; i++) { S[i] += x.c[i]; N[i] += x.n[i]; } const T1 = A.H[A.sp].h, r = Math.round(L.slice(0, 15).reduce((a, { g }) => a + (g.r || 0), 0) / Math.min(15, L.length));
  const K = ORDER.map((k, i) => { const c = 100 * S[i] / L.length, g = at(A.H.r, T1[k].c, goal), sd = 100 * A.H[A.sp].sd[k] / Math.sqrt(L.length); return { k, cost: c, goal: g, pts: Math.round((c - g) * ELO), sure: Math.round(sd * ELO), n: N[i] / L.length, gn: at(A.H.r, T1[k].n, goal), mine: at(A.H.r, T1[k].n, r), times: N[i] }; });
  return { n: L.length, r, goal, list: K.sort((a, b) => b.pts - a.pts) };
}
// the same habit over time: how often per game, in steps of `size` games, oldest first
export function road(A, k, size = 50, max = 16) { const L = A.list, out = [], i = IX[k]; for (let a = 0; a + size <= L.length && out.length < max; a += size) { const q = L.slice(a, a + size); out.unshift({ n: q.reduce((s, { x }) => s + x.n[i], 0) / size, c: 100 * q.reduce((s, { x }) => s + x.c[i], 0) / size, from: q.at(-1).g.end, to: q[0].g.end }); } return out; }
export const goalOf = (now, sp = 30) => { const g = prefs.get('goal', {})[sp < 180 ? 'bullet' : sp < 600 ? 'blitz' : 'rapid']; return g && g > now + 40 ? Math.min(2800, g) : Math.min(2800, Math.round((now + 250) / 100) * 100); };

// ---------- games you lost although you were winning: the last moment you still were ----------
export const threwAway = (A, { min = .62, want = 24, days = 120 } = {}) => { const since = Date.now() / 1000 - days * 86400; return A.list.filter(({ g, x }) => x.top && x.top[0] >= min && g.end > since && g.san.length > x.top[1]).slice(0, want).map(({ g, x }) => ({ g, p: x.top[0], ply: x.top[1], t: g.clk[x.top[1] - 2] ?? parseInt(g.tc, 10), o: g.clk[x.top[1] - 1] ?? parseInt(g.tc, 10) })); };
// the moments of one habit, newest first
export const moments = (A, k, want = 400) => { const i = IX[k], out = []; for (const { g, x } of A.list) for (const e of x.e) if (e[0] === i) { out.push({ g, ply: e[1], cost: e[2], k }); if (out.length >= want) return out; } return out; };
// the last thing that happened before a move, and the move itself, in letters and numbers
export function movesTo(g, ply) { const s = fresh(), U = []; for (let i = 0; i <= ply; i++) { const m = step(s, g.san[i], i & 1 ? -1 : 1); if (!m) return null; U.push(uciOf(m)); } return U; }
