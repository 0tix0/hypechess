// Hypechess — building a clone of one player (AGPL-3.0-or-later)
//  1. Openings: every position they reached in their first 40 plies, what they chose, newer games counting more (book5.js).
//  2. Style: the engine gives each move a 24-number style; one weight per number is fitted on the player's own moves, together with how
//     strictly they follow it and how careful they are (what Stockfish says each move costs) at each clock level.
//  3. Time: the engine's think times and premove chances, bent to theirs per clock level and stage of the game.
// Everything is fitted at once on one set of their moves, each judged with its own game taken out of their opening book. The newest
// quarter is kept apart first, for the honest check on the card; then all of it is used.
import { Chess } from '../chesslib.js';
import { kv } from '../util.js';
import * as B5 from './book5.js';
import { speedOf } from './speeds.js';
import { context, OSP } from './hype.js';
import { read, ahead } from '../chessboard.js';
export const PERSONA6 = 8, MIN_GAMES = 20, MAX_GAMES = 10000, YEAR = 365 * 86400;
export const EDGE = [.105, .205, .305, .405, .505, .605, .705, .805, .905, 1.005, 1.205, 1.405, 1.605, 1.805, 2.005, 2.505, 3.005, 3.505, 4.005, 5.005, 6.005, 7.005, 8.005, 10.005, 12.005, 15.005, 20.005, 25.005, 30.005, 40.005, 60.005];
export const binOf = s => { let i = 0; while (i < 31 && s > EDGE[i]) i++; return i; };
const LOGT = Array.from({ length: 32 }, (_, i) => i ? Math.log(((EDGE[i - 1]) + (EDGE[i] ?? 90)) / 2) : 0);
// how much time is left decides how people play: by seconds and by share of the clock, whichever is tighter
export const level = (left, base) => { const f = left / base; return left < 3 || f < .05 ? 3 : left < 10 || f < .2 ? 2 : f < .5 ? 1 : 0; };
// the last twenty seconds are a different game: how often they move at once there, and how long the other moves take, in small steps of the clock
export const RUSH = [.5, 1, 2, 3, 5, 8, 12, 20], rushOf = left => { let i = 0; while (i < RUSH.length && left >= RUSH[i]) i++; return i; }; // 8: no hurry yet
// measured on 260,000 bullet games: players below 1300, below 1900, below 2500, and above. Used where somebody has few games
const AT = [0, .1, .25, .5, .75, .9, 1], USUAL = [
  { inst: [.8, .47, .31, .26, .23, .2, .15, .11], q: [[.11, .13, .17, .2, .26, .3, .3], [.11, .16, .26, .4, .6, .7, .8], [.12, .2, .4, .7, 1, 1.2, 1.6], [.13, .26, .5, .8, 1.2, 1.6, 2.2], [.13, .27, .5, .9, 1.3, 1.8, 2.9], [.14, .3, .6, .9, 1.4, 1.9, 3.4], [.15, .4, .7, 1, 1.5, 2.1, 3.9], [.16, .5, .8, 1.2, 1.7, 2.6, 4.8]] },
  { inst: [.84, .55, .43, .38, .34, .28, .21, .14], q: [[.11, .13, .17, .2, .26, .3, .3], [.11, .15, .22, .38, .5, .7, .8], [.11, .18, .3, .6, .9, 1.1, 1.5], [.12, .2, .4, .7, 1, 1.4, 2], [.12, .22, .4, .7, 1, 1.5, 2.5], [.13, .28, .5, .8, 1.1, 1.6, 2.9], [.14, .36, .6, .9, 1.3, 1.9, 3.4], [.15, .4, .7, 1, 1.5, 2.3, 4.3]] },
  { inst: [.85, .61, .5, .45, .4, .32, .22, .14], q: [[.11, .13, .17, .2, .26, .3, .3], [.11, .15, .21, .36, .5, .7, .8], [.11, .17, .28, .5, .8, 1, 1.4], [.11, .18, .32, .58, .9, 1.2, 1.9], [.12, .2, .37, .6, .9, 1.3, 2.3], [.13, .26, .42, .7, 1, 1.5, 2.7], [.14, .3, .5, .8, 1.2, 1.7, 3.2], [.15, .38, .6, 1, 1.5, 2.2, 4.4]] },
  { inst: [.89, .68, .6, .55, .48, .37, .25, .16], q: [[.11, .12, .15, .19, .25, .3, .3], [.11, .14, .2, .34, .46, .6, .8], [.11, .16, .26, .46, .7, .9, 1.3], [.11, .17, .28, .48, .72, 1, 1.7], [.11, .18, .3, .5, .8, 1.1, 1.8], [.12, .24, .38, .6, .9, 1.2, 2.2], [.13, .28, .42, .7, 1, 1.5, 2.8], [.14, .36, .5, .8, 1.2, 1.9, 3.9]] }];
export function hurry(games, rating = 1800) {
  const HURRY = USUAL[rating < 1300 ? 0 : rating < 1900 ? 1 : rating < 2500 ? 2 : 3];
  const I = RUSH.map(() => [0, 0]), S = RUSH.map(() => []); for (const g of games) { const T = times(g); for (let i = g.c === 'w' ? 2 : 3; i < g.san.length; i += 2) { const s = T.used(i), b = rushOf(T.left(i - 2)); if (s == null || b > 7) continue; I[b][1]++; if (s <= .105) I[b][0]++; else S[b].push(s); } }
  return { inst: I.map(([k, n], b) => +((k + 25 * HURRY.inst[b]) / (n + 25)).toFixed(3)), q: S.map((L, b) => { L.sort((x, y) => x - y); const n = L.length, w = n / (n + 40); return AT.map((p, j) => +(w * (n ? L[Math.min(n - 1, Math.floor(p * n))] : 0) + (1 - w) * HURRY.q[b][j]).toFixed(2)); }) };
}
// a think time from such a table: u from 0 (quickest) to 1
export const spend = (q, u) => { let j = 1; while (j < 6 && u > AT[j]) j++; const f = Math.max(0, Math.min(1, (u - AT[j - 1]) / (AT[j] - AT[j - 1]))); return q[j - 1] + (q[j] - q[j - 1]) * f; };
export const stage = ply => ply < 14 ? 0 : ply < 40 ? 1 : 2;
export const cap = r => Math.max(300, Math.min(3300, r)), uci = m => m.from + m.to + (m.promotion || '');
const usable = g => !g.init && g.san && g.san.length >= 8 && g.clk && !String(g.tc).includes('/');
export function gamesFor(games, cls) {
  const ok = games.filter(usable).sort((a, b) => a.end - b.end), all = ok.filter(g => speedOf(g) === cls), last = all.length ? all.at(-1).end : 0;
  let mine = all.filter(g => last - g.end <= YEAR); if (mine.length < 1500) mine = all.slice(-1500); // few games this year: go further back
  mine = mine.slice(-MAX_GAMES); const from = mine.length ? mine[0].end : 0; return { mine, hist: ok.filter(g => g.end >= from).slice(-MAX_GAMES - 4000) };
}
export const softmax = (z, T = 1) => { let m = -1e9; for (const x of z) if (x > m) m = x; const e = Array.from(z, x => Math.exp((x - m) / T)), s = e.reduce((a, b) => a + b, 0); return e.map(x => x / s); };
// moves a premove may aim at (whatever stands in the way now), for the side `me`
export function premoves(fen, me) { const pos = read(fen), out = []; for (const [s, p] of pos) if (p[0] === me) for (const t of ahead(pos, s)) out.push(s + t + (p[1] === 'P' && (t[1] === '8' || t[1] === '1') ? 'q' : '')); return out; }
// the clock story of a game: before ply i, both clocks; and what each move took
function times(g) { const [base, inc = 0] = String(g.tc).split('+').map(Number), c = g.clk, left = q => q < 0 || c[q] == null ? base : c[q], used = q => q < 2 || c[q] == null || c[q - 2] == null ? null : Math.max(0, +(c[q - 2] - c[q] + inc).toFixed(3)); return { base, inc, left, used }; }
// boards for the wanted plies of one game
function rows(g, plies, site) {
  const T = times(g), me = g.c, ch = new Chess(), F = [ch.fen()], S = [], out = [], want = new Set(plies), top = Math.max(...plies);
  for (let i = 0; i <= top && i < g.san.length; i++) {
    let moves = null; if (want.has(i)) moves = ch.moves({ verbose: true }); let mv; try { mv = ch.move(g.san[i]); } catch (e) { break; }
    if (moves) { const self = cap(g.r || 1500), oppo = cap(g.or || g.r || 1500), o = { base: T.base, inc: T.inc, ply: i, site, t: [T.used(i - 2), T.used(i - 4), T.used(i - 6)] }, own = T.left(i - 2);
      const p = { g, ply: i, fen: F[i], key: B5.posKey(F[i]), y: moves.findIndex(m => uci(m) === uci(mv)), sans: moves.map(m => m.san), after: moves.map(m => B5.posKey(m.after)), spent: T.used(i), osp: T.used(i - 1), lv: level(own, T.base), st: stage(i), ctxS: { op: i ? S[i - 1] : '^', prev: i > 1 ? S[i - 2] : '^', ply: i } };
      p.item = { hist: F.slice(Math.max(0, i - 7), i + 1), me, self, oppo, osp: p.osp, moves: moves.map(uci), ctx: context({ ...o, own, opp: T.left(i - 1), ot: [T.used(i - 1), T.used(i - 3)] }) };
      if (i > 1 && p.spent != null) p.pre = { hist: F.slice(Math.max(0, i - 8), i), me, self, oppo, osp: 1, pre: true, moves: ['a1a2'], ctx: context({ ...o, own, opp: T.left(i - 3), ot: [T.used(i - 3), T.used(i - 5)], pre: true }) }; out.push(p); }
    S.push(g.san[i].replace(/[+#]/g, '')); F.push(ch.fen());
  } return out;
}
function rng(s) { return () => { s = (s + 0x6d2b79f5) >>> 0; let t = Math.imul(s ^ (s >>> 15), s | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
function solve(A, b) { const n = b.length, M = A.map((r, i) => [...r, b[i]]); for (let c = 0; c < n; c++) { let p = c; for (let r = c + 1; r < n; r++) if (Math.abs(M[r][c]) > Math.abs(M[p][c])) p = r; [M[c], M[p]] = [M[p], M[c]]; const d = M[c][c] || 1e-9; for (let r = 0; r < n; r++) if (r !== c) { const f = M[r][c] / d; if (f) for (let k = c; k <= n; k++) M[r][k] -= f * M[c][k]; } } return M.map((r, i) => r[n] / (r[i] || 1e-9)); }
// choices explained by weighted features, with a pull (prec) toward where each weight starts (w0). A few Newton steps: the problem has one bottom
function choose(list, D, w0, prec, steps = 7) { // list: [{ n, off, F (n×D), y, w }]
  const w = w0.slice(); for (let it = 0; it < steps; it++) { const g = new Float64Array(D), Hh = Array.from({ length: D }, () => new Float64Array(D));
    for (const { n, off, F, y, w: wt = 1 } of list) { const z = new Float64Array(n); for (let i = 0; i < n; i++) { let s = off ? off[i] : 0; for (let k = 0; k < D; k++) s += F[i * D + k] * w[k]; z[i] = s; } const p = softmax(z), mu = new Float64Array(D); for (let i = 0; i < n; i++) if (p[i] > 1e-6) for (let k = 0; k < D; k++) mu[k] += p[i] * F[i * D + k];
      for (let k = 0; k < D; k++) g[k] += wt * (F[y * D + k] - mu[k]); for (let i = 0; i < n; i++) { if (p[i] < 1e-5) continue; for (let k = 0; k < D; k++) { const a = wt * p[i] * (F[i * D + k] - mu[k]); if (a) for (let l = 0; l <= k; l++) Hh[k][l] += a * (F[i * D + l] - mu[l]); } } }
    for (let k = 0; k < D; k++) { g[k] -= prec[k] * (w[k] - w0[k]); Hh[k][k] += prec[k]; for (let l = 0; l < k; l++) Hh[l][k] = Hh[k][l]; } const d = solve(Hh.map(r => [...r]), [...g]); let big = 0; for (let k = 0; k < D; k++) { const s = Math.max(-1.5, Math.min(1.5, d[k])); w[k] += s; big = Math.max(big, Math.abs(s)); } if (big < 1e-3) break; }
  return w;
}
// the chance of each move: engine, style and care, before the opening book has its say.  W: { z, s, care, sl }   sl: how much more or less
// closely they follow the engine's idea at each clock level (people get wilder as the clock runs down, and not all by as much)
export function moveOdds(r, W, lv, q = null) { const K = W.z.length, n = r.logits.length, z = new Float64Array(n), strict = W.s + (W.sl ? W.sl[lv] : 0); for (let i = 0; i < n; i++) { let s = r.logits[i] * strict; for (let k = 0; k < K; k++) s += r.phi[i * K + k] * W.z[k]; z[i] = s - (q ? W.care[lv] * q[i] : 0); } return softmax(z); }
// time odds bent to the player: tilt = [instant, fast or slow, spread] for a clock level and stage
export function timeOdds(T, i, tilt) { const z = new Float64Array(32); for (let b = 0; b < 32; b++) z[b] = T[i * 32 + b] + (b ? tilt[1] * LOGT[b] + tilt[2] * LOGT[b] ** 2 : tilt[0]); return softmax(z); }
const TF = (() => { const F = new Float32Array(96); for (let b = 0; b < 32; b++) { F[b * 3] = b ? 0 : 1; F[b * 3 + 1] = LOGT[b]; F[b * 3 + 2] = LOGT[b] ** 2; } return F; })();
// their opening book without game g: how often and how recently each move was played
function without(nodes, newest, P, p, h) { const n = nodes.get(p.key); if (!n) return p.item.moves.map(() => null); const age = Math.max(0, newest - p.g.end) / 86400, w = p.g.tc === P.tc ? 1 : p.g.cls === P.cls ? .6 : .15, vs = B5.vsOf(p.g); let self = p.item.moves[p.y];
  return p.item.moves.map(u => { const e = n.get(u); if (!e) return null; let a = 0, c = e.length / 3; const by = [0, 0, 0, 0]; for (let j = 0; j < e.length; j += 3) { const x = e[j + 1] * .5 ** (e[j] / h); a += x; by[e[j + 2]] += x; } if (u === self) { const x = w * .5 ** (age / h); a -= x; by[vs] -= x; c--; } return c > 0 ? [Math.max(1e-4, a), c, Math.max(0, B5.near(vs, by))] : null; }); }

export async function buildPersona(name, games, tell = () => {}, { cls = 'bullet', M, eye, heads, positions = 4000, early = null } = {}) {
  const { mine, hist } = gamesFor(games, cls); if (mine.length < MIN_GAMES) throw new Error(`Only ${mine.length} ${cls} games found; at least ${MIN_GAMES} are needed.`);
  tell('Reading their games', .02); const loading = M.load(); loading.catch(() => {}); const r = rng(mine.length * 7919 + (mine.at(-1).end | 0)), site = /^li:/i.test(name) ? 1 : 0;
  const count = L => { const o = {}; for (const g of L) o[g.tc] = (o[g.tc] || 0) + 1; return o; }, tc = Object.entries(count(mine.slice(-300))).sort((a, b) => b[1] - a[1])[0][0], who = { cls, tc }, tail = mine.slice(-30), rating = Math.round(tail.reduce((s, g) => s + (g.r || 1500), 0) / tail.length);
  const raw = B5.collect(hist, who), habits = B5.habitsOf(raw), nu = B5.noveltyRate(mine), newest = hist.at(-1).end;
  // the plain facts for the card, from their real games
  const firsts = { w: {}, b: {} }; for (const g of mine.slice(-1500)) { const k = g.c === 'w' ? g.san[0] : g.san[0] + ' ' + g.san[1]; if (k && !k.includes('undefined')) firsts[g.c][k] = (firsts[g.c][k] || 0) + 1; }
  // what they open with, by who sits opposite (equal, weaker, much weaker, stronger), and where their pieces go: 64 squares seen from their side
  const by = Array.from({ length: 4 }, () => ({ w: {}, b: {} })), sky = Array(64).fill(0), men = {}; for (const g of mine.slice(-3000)) { const o = by[B5.vsOf(g)][g.c], k = g.c === 'w' ? g.san[0] : g.san[0] + ' ' + g.san[1]; if (k && !k.includes('undefined')) o[k] = (o[k] || 0) + 1;
    for (let i = g.c === 'w' ? 0 : 1; i < g.san.length; i += 2) { const s = g.san[i], q = s[0] === 'O' ? (s.length > 4 && s[3] === '-' ? 'c' : 'g') + (g.c === 'w' ? 1 : 8) : (/([a-h][1-8])(?!.*[a-h][1-8])/.exec(s) || [])[1]; if (!q) continue; const y = g.c === 'w' ? +q[1] - 1 : 8 - +q[1]; sky[y * 8 + q.charCodeAt(0) - 97]++; const m = s[0] === 'O' ? 'K' : /[KQRBN]/.test(s[0]) ? s[0] : 'P'; men[m] = (men[m] || 0) + 1; } }
  const smax = Math.max(1, ...sky);
  const sp = { all: [], mid: [], low: [] }; for (const g of mine.slice(-600)) { const T = times(g); for (let i = g.c === 'w' ? 2 : 3; i < g.san.length; i += 2) { const s = T.used(i); if (s == null) continue; sp.all.push(s); if (i >= 20 && T.left(i - 2) / T.base > .2) sp.mid.push(s); if (T.left(i - 2) / T.base <= .2) sp.low.push(s); } } const med = a => { a.sort((x, y) => x - y); return a.length ? +a[a.length >> 1].toFixed(2) : null; };
  const lost = mine.filter(g => g.s === 0 && ['resigned', 'checkmated', 'timeout'].includes(g.how)), pct = (a, n) => n ? +(100 * a / n).toFixed(1) : null;
  const whole = x => { const tree = B5.weigh(raw, x.book.h); if (Object.keys(tree).length > 25000) for (const [k, v] of Object.entries(tree)) if (Object.values(v).reduce((a, e) => a + e[1], 0) < 2) delete tree[k];
    return { v: PERSONA6, name, cls, tc, tcs: count(mine), built: Date.now(), games: mine.length, rating, site, rush: hurry(mine.slice(-2500), rating), resign: lost.length < 15 ? .3 : +(lost.filter(g => g.how === 'resigned').length / lost.length).toFixed(2), ...x, book: { tree, ...x.book },
      stats: { games: mine.length, won: mine.filter(g => g.s === 1).length, lost: mine.filter(g => g.s === 0).length, firsts, by, sky: sky.map(x => Math.round(99 * x / smax)), men, mid: med(sp.mid), low: med(sp.low), premove: sp.all.length ? +(sp.all.filter(s => s <= .105).length / sp.all.length).toFixed(3) : 0 } }; };
  // playable at once: their openings, their level, how often they move instantly. The engine's own idea of a player like this fills in the rest
  if (early) { const n = Array(12).fill(0), k = Array(12).fill(0); for (const g of mine.slice(-600)) { const T = times(g); for (let i = g.c === 'w' ? 2 : 3; i < g.san.length; i += 2) { const s = T.used(i); if (s == null) continue; const c = level(T.left(i - 2), T.base) * 3 + stage(i); n[c]++; if (s <= .105) k[c]++; } }
    const a = k.reduce((x, y) => x + y, 0) / Math.max(1, n.reduce((x, y) => x + y, 0));
    early(whole({ early: true, W: { z: Array(heads.K).fill(0), s: 1, care: careFor(rating, cls) }, tilt: Array.from({ length: 12 }, () => [0, 0, 0]), pre: Array(12).fill(0), real: n.map((x, i) => +((k[i] + 6 * a) / (x + 6)).toFixed(3)), book: { habits, seen: [], nu, alpha: 1, a: .3, b: 0, h: 90, m: 3 }, check: null })); }
  await loading;
  // judging a move with its own game left out: that game must not vouch for it in the habits or the known positions either
  const steer = new Map(); for (const g of hist) { const a = B5.lineOf(g).after; for (let i = g.c === 'w' ? 0 : 1; i < a.length; i += 2) steer.set(a[i], (steer.get(a[i]) || 0) + 1); }
  const seenBefore = p => p.after.map((k, i) => ((steer.get(k) || 0) - (i === p.y ? 1 : 0) > 0 ? 1 : 0)), counted = p => p.g.tc === tc || p.g.cls === cls;
  const habitBefore = p => { const s = p.sans[p.y].replace(/[+#!?]/g, ''), c = p.ctxS, keys = [['tri', c.op + '|' + c.prev], ['bi', c.op], ['uni', (c.ply < 12 ? 0 : c.ply < 24 ? 1 : 2) + '']], hit = counted(p) ? keys.filter(([t, k]) => habits[t][k] && habits[t][k][s]) : []; hit.forEach(([t, k]) => habits[t][k][s]--); const h = B5.habitScores(habits, p.sans, c); hit.forEach(([t, k]) => habits[t][k][s]++); return h; };
  // the moves to learn from: newest games first in line, every clock level and stage represented
  const cells = {}, need = Math.min(positions, mine.length * 12), pool = mine.slice(-Math.max(400, Math.min(1500, mine.length))); let got = 0;
  const Q = []; for (let k = 0; got < need && k < pool.length * 2; k++) { const g = pool[Math.floor((1 - r() ** 2 * .98) * pool.length)] || pool.at(-1), T = times(g), own = []; for (let i = g.c === 'w' ? 2 : 3; i < g.san.length; i += 2) own.push(i); if (!own.length) continue; const pick = new Set(); for (let j = 0; j < 9; j++) { const i = own[Math.floor(r() * own.length)], c = level(T.left(i - 2), T.base) * 3 + stage(i); if ((cells[c] || 0) < need / 4) { if (!pick.has(i)) cells[c] = (cells[c] || 0) + 1; pick.add(i); } } if (!pick.size) continue; const got1 = rows(g, [...pick], site).filter(p => p.y >= 0 && p.item.moves.length > 1); Q.push(...got1); got += got1.length; }
  Q.sort((a, b) => a.g.end - b.g.end); tell('Watching how they play', .08);
  const R = await M.run(Q.map(p => p.item), (d, n) => tell('Watching how they play', .08 + .5 * d / n)); Q.forEach((p, i) => { p.r = R[i]; });
  const PQ = Q.filter((p, i) => p.pre && i % 2 === 0), PR = await M.run(PQ.map(p => p.pre), (d, n) => tell('Learning their premoves', .58 + .14 * d / n));
  // what their moves cost, and what the others would have cost
  const EQ = Q.filter((p, i) => p.ply > 12 && i % 3 !== 1).slice(-420); let done = 0; await Promise.all(EQ.map(async p => { const c = await eye.cost(p.fen, p.item.moves); p.q = c.q; p.best = c.best; if (++done % 12 === 0) tell('Checking their mistakes', .72 + .2 * done / EQ.length); }));
  const K = heads.K, D = K + 9, known = p => { const n = raw.nodes.get(p.key); let c = -1; if (n) for (const e of n.values()) c += e.length / 3; return c; };
  const w0 = [...heads.zmean.map(x => x * 0), 1, ...careFor(rating, cls), 0, 0, 0, 0], prec = [...heads.zsd.map(s => 1 / Math.max(.05, s) ** 2), 60, .12, .12, .12, .12, 64, 64, 64, 64];
  const row = p => { const n = p.item.moves.length, F = new Float32Array(n * D); for (let i = 0; i < n; i++) { for (let k = 0; k < K; k++) F[i * D + k] = p.r.phi[i * K + k]; F[i * D + K] = F[i * D + K + 5 + p.lv] = p.r.logits[i]; if (p.q) F[i * D + K + 1 + p.lv] = -p.q[i]; } return { n, F, y: p.y }; };
  const unpack = w => ({ z: w.slice(0, K).map(x => +x.toFixed(4)), s: +Math.max(.6, Math.min(1.5, w[K])).toFixed(3), care: w.slice(K + 1, K + 5).map(x => +Math.max(0, x).toFixed(2)), sl: w.slice(K + 5).map(x => +Math.max(-.35, Math.min(.35, x)).toFixed(3)) });
  const learn = L => { const out = L.filter(p => known(p) < 3); // moves outside their book, those with a Stockfish check counting fully for care
    return unpack(choose(out.map(row), D, w0, prec)); };
  const grid = { h: [20, 45, 90, 200, 500], m: [0, 1, 3, 8, 20], alpha: [.1, .3, 1, 3], a: [0, .3, .6, 1, 1.5], b: [0, .5, 1, 2] };
  const openings = (L, W) => { const O = L.filter(p => p.ply < B5.BOOK_PLIES).slice(-700); for (const p of O) { p.pm = moveOdds(p.r, W, p.lv, p.q); p.hb ||= habitBefore(p); p.sa ||= seenBefore(p); }
    const cache = {}, nll = k => { const kn = cache[k.h] ||= O.map(p => without(raw.nodes, newest, who, p, k.h)); let s = 0; O.forEach((p, i) => { s -= Math.log(B5.openingDistFast(k, { pm: p.pm, hb: p.hb, seenAfter: p.sa, known: kn[i] })[p.y] + 1e-6); }); return s; };
    let k = { h: 90, m: 3, alpha: 1, a: .3, b: .5, nu }; k.nll = nll(k); for (let q = 0; q < 2; q++) for (const [key, vals] of Object.entries(grid)) for (const v of vals) { const t = { ...k, [key]: v }; t.nll = nll(t); if (t.nll < k.nll) k = t; } return k; };
  // the honest check: learn from the older moves, predict the newest
  const cut = Math.floor(Q.length * .75), W1 = learn(Q.slice(0, cut)), k1 = openings(Q.slice(0, cut), W1), ck = { n: 0, hit: 0, plain: 0, nll: 0, plainNll: 0, late: 0, lateHit: 0 }, am = a => a.indexOf(Math.max(...a));
  for (const p of Q.slice(cut)) { const p0 = softmax(p.r.logits); let q = moveOdds(p.r, W1, p.lv, p.q); if (p.ply < B5.BOOK_PLIES) q = B5.openingDistFast(k1, { pm: q, hb: habitBefore(p), seenAfter: seenBefore(p), known: without(raw.nodes, newest, who, p, k1.h) }); ck.n++; ck.hit += am(q) === p.y; ck.plain += am(p0) === p.y; ck.nll -= Math.log(q[p.y] + 1e-6); ck.plainNll -= Math.log(p0[p.y] + 1e-6); if (p.ply >= 24) { ck.late++; ck.lateHit += am(q) === p.y; } }
  tell('Putting it together', .94); const W = learn(Q), kn = openings(Q, W);
  // never weaker than they are: over these positions the clone may give away as much as they do, not more
  { const E = EQ.filter(p => p.best > .06 && p.best < .97), real = E.reduce((a, p) => a + p.q[p.y], 0), mineF = x => E.reduce((a, p) => a + moveOdds(p.r, { ...W, care: W.care.map(c => c + x) }, p.lv, p.q).reduce((s, v, i) => s + v * p.q[i], 0), 0); let x = 0; if (E.length > 60) while (x < 40 && mineF(x) > real) x += 1; W.care = W.care.map(c => +(c + x).toFixed(2));
    // against weaker players they allow themselves more: how much of that care is left (from their games, pulled toward what grandmasters do)
    const L = E.filter(p => B5.vsOf(p.g) === 1 || B5.vsOf(p.g) === 2), want = L.reduce((a, p) => a + p.q[p.y], 0), f = y => L.reduce((a, p) => a + moveOdds(p.r, { ...W, care: W.care.map(c => c * y) }, p.lv, p.q).reduce((s, v, i) => s + v * p.q[i], 0), 0); let y = 1.3; if (L.length >= 25) { while (y > .3 && f(y) < want) y -= .1; W.loose = +((y * L.length + .8 * 60) / (L.length + 60)).toFixed(2); } else W.loose = .85; W.loss = E.length ? { real: +(100 * real / E.length).toFixed(2), mine: +(100 * mineF(0) / E.length).toFixed(2) } : null; }
  // their clock: one bend for all their moves, then one per clock level and stage where there is enough to go on
  const TL = Q.filter(p => p.spent != null).map(p => ({ n: 32, off: p.r.time.subarray(p.y * 32, p.y * 32 + 32), F: TF, y: binOf(p.spent), c: p.lv * 3 + p.st })), all = choose(TL, 3, [0, 0, 0], [2, 4, 30]), tilt = Array.from({ length: 12 }, (_, c) => { const L = TL.filter(x => x.c === c); return (L.length >= 12 ? choose(L, 3, all, [8, 20, 120]) : all).map(x => +x.toFixed(3)); });
  // premoves: the share they really made at each clock level and stage
  const at = (pm, T) => { let i = 0; while (i < OSP.length - 2 && T > OSP[i + 1]) i++; const f = Math.max(0, Math.min(1, Math.log(Math.max(.05, T) / OSP[i]) / Math.log(OSP[i + 1] / OSP[i]))); return pm[i] + (pm[i + 1] - pm[i]) * f; }, sg = x => 1 / (1 + Math.exp(-x));
  const PL = PQ.map((p, i) => ({ l: at(PR[i].premove, p.osp ?? 1), y: p.spent <= .105 ? 1 : 0, c: p.lv * 3 + p.st })), shift = (L, s0, pr) => { let s = s0; for (let k = 0; k < 12; k++) { let g = -pr * (s - s0), h = pr; for (const x of L) { const q = sg(x.l + s); g += x.y - q; h += q * (1 - q); } s += Math.max(-2, Math.min(2, g / h)); } return s; }, ps = shift(PL, 0, .5), pre = Array.from({ length: 12 }, (_, c) => +shift(PL.filter(x => x.c === c), ps, 4).toFixed(3));
  const real = Array.from({ length: 12 }, (_, c) => { const L = Q.filter(p => p.spent != null && p.lv * 3 + p.st === c), k = L.filter(p => p.spent <= .105).length, a = Q.filter(p => p.spent != null && p.spent <= .105).length / Math.max(1, Q.length); return +((k + 6 * a) / (L.length + 6)).toFixed(3); });
  tell('Done', 1);
  return whole({ W, tilt, pre, real, book: { habits, seen: kn.b > 0 ? [...raw.seen].slice(-20000) : [], nu, alpha: kn.alpha, a: kn.a, b: kn.b, h: kn.h, m: kn.m },
    check: { positions: ck.n, cloneTop1: pct(ck.hit, ck.n), plainTop1: pct(ck.plain, ck.n), lateTop1: pct(ck.lateHit, ck.late), cloneNll: +(ck.nll / ck.n).toFixed(3), plainNll: +(ck.plainNll / ck.n).toFixed(3) } });
}
// how strongly players of a level avoid moves that lose something, before we know better (stronger and slower: more careful)
export const careFor = (rating, cls) => { const a = Math.max(0, (rating - 800) / 400), k = cls === 'bullet' ? 1 : 1.3; return [1.5 + a * 1.6, 1.4 + a * 1.5, 1.2 + a * 1.2, .8 + a * .8].map(x => x * k); };
const pkey = (name, cls) => `persona:v${PERSONA6}:${name.toLowerCase()}:${cls}`;
export const savePersona = p => kv.set(pkey(p.name, p.cls), p), loadPersona = (name, cls) => name ? kv.get(pkey(name, cls), null) : Promise.resolve(null);
