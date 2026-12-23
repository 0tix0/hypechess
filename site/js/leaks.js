// Hypechess — where your 30-second games leak points, what to train next, and whether training it worked (AGPL-3.0-or-later)
import { kv, tick, sleep, liveGames } from './util.js';
import { Chess } from './chesslib.js';
import { Pool } from './engine.js';
import { SITS, facing, price, chance } from './points.js';

const NAMES = ['Openings', 'Getting out of check', 'Taking back', 'Free pieces', 'Threats', 'Finishing won games', 'Endgames', 'Middlegames'];
export const leakName = i => ({ what: NAMES[i >> 1], how: i % 2 ? 'wrong moves' : 'too slow' }); // sixteen leaks: eight situations, clock or board
export const NODES = 6000, BLOCK = 150;                                                        // games per training block
export const is30 = g => /^30(\+0)?$/.test(String(g.tc)) && g.clk && g.san && g.san.length >= 12;
const key = id => 'leaks1:' + id.toLowerCase();
const boxes = {}; export const loadLeaks = id => (boxes[id.toLowerCase()] ||= kv.get(key(id), {}).then(b => ({ g: {}, block: null, past: [], pace: 1, seen: {}, ...b }))); // one copy per player, shared by every page
export const saveLeaks = (id, B) => kv.set(key(id), B);
export const score = r => (r.top ? (r.top.mate != null ? (r.top.mate > 0 ? 3000 : -3000) : r.top.cp) : null);

// one game: the price of each of my moves, added up per leak, and the moments worth playing again
export async function readGame(M, g, pool) {
  const ch = new Chess(), F = [ch.fen()], C = [], chk = [false]; for (const s of g.san) { let m; try { m = ch.move(s); } catch (e) { break; } C.push(m.captured ? m.to : null); F.push(ch.fen()); chk.push(ch.inCheck()); }
  const n = F.length - 1, mine = g.c === 'w' ? 0 : 1, R = g.r || 1500, ev = (await Promise.all(F.map(f => pool.go(f, { nodes: NODES })))).map(score), L = new Array(16).fill(0), V = [], out = [], clk = i => (i < 0 ? 30 : g.clk[i] ?? null); let last = null;
  for (let i = mine; i < n; i += 2) {
    const T = clk(i - 2), O = clk(i - 1), left = clk(i); if (T == null || O == null || left == null || ev[i] == null) break;
    const s = facing(F[i], i, chk[i], i ? C[i - 1] : null, ev[i]), over = ev[i + 1] == null, sec = Math.max(0, T - left), p = price(M, s, ev[i], over ? 0 : -ev[i + 1], T, O, sec, R + 300, over ? (chk[i + 1] ? 1 : .5) : null);
    L[s.k * 2] += p.clock; L[s.k * 2 + 1] += p.board; V.push([i, p.v0]); last = { i, v2: p.v2, s };
    const c = Math.min(p.clock, p.board); if (c < -0.05 && p.v0 > .25 && T >= 2.5 && i > 1) out.push([i, s.k * 2 + (p.board < p.clock ? 1 : 0), +c.toFixed(3), +p.v0.toFixed(3)]);
  }
  // it ended while I was to move: the rest of my chances went there
  if (last && g.s < 1 && n % 2 === mine && ['timeout', 'resigned', 'abandoned'].includes(g.how) && ev[n] != null) { const T = clk(n - 2), O = clk(n - 1), s = facing(F[n], n, chk[n], C[n - 1], ev[n]), t = g.how === 'resigned' ? 1 : 0; if (T != null && O != null) L[(s.a + s.o <= 20 ? 12 : 14) + t] += g.s - chance(M, ev[n], T, O, s); }
  const at = i => { const v = V.find(x => x[0] >= i + 16); return v ? v[1] : g.s; };
  return { t: g.end, r: R, L: L.map(x => +x.toFixed(4)), m: out.sort((a, b) => a[2] - b[2]).slice(0, 5).map(x => [...x, +at(x[0]).toFixed(3)]) }; // ply, leak, price, chance then, chance eight moves later
}
export async function readGames(M, id, B, games, { want = 200, on = () => {}, stop = () => false } = {}) {
  const todo = games.filter(is30).slice(0, want).filter(g => !B.g[g.id]); if (!todo.length) return; const pool = new Pool(); let i = 0;
  try { for (const g of todo) { while (liveGames.n > 0 && !stop()) await sleep(400); if (stop()) break; try { B.g[g.id] = await readGame(M, g, pool); } catch (e) { B.g[g.id] = { t: g.end, r: g.r, bad: 1, L: null, m: [] }; } i++; if (stop()) break; if (i % 5 === 0 || i === todo.length) { await saveLeaks(id, B); on(i, todo.length); } await tick(); } } finally { pool.end(); }
  await saveLeaks(id, B);
}

// reading goes on in the background while you use the rest of the site. watch(i, n) is told how far it is
const jobs = {};
export function readInBackground(M, id, B, games, watch) {
  const k = id.toLowerCase(), j = jobs[k] ||= { i: 0, n: 0, w: new Set() }; j.w.add(watch); if (j.n) watch(j.i, j.n);
  j.p ||= readGames(M, id, B, games, { on: (i, n) => { j.i = i; j.n = n; j.w.forEach(f => f(i, n)); } }).then(async () => { B.ready = true; await saveLeaks(id, B); }).finally(() => { delete jobs[k]; });
  return j.p;
}

const list = B => Object.entries(B.g).filter(x => x[1].L).map(([id, x]) => ({ id, ...x })).sort((a, b) => b.t - a.t), avg = a => a.reduce((x, y) => x + y, 0) / a.length;
// what each leak costs a game. A few games prove little, so every number is pulled toward what is normal, as far as that leak is known to be luck
export function rank(M, B, n = 200) {
  const G = list(B).slice(0, n); if (G.length < 20) return { n: G.length, L: [] };
  const L = M.prior.map(([m, vb, vw], i) => { const x = avg(G.map(g => g.L[i])) - M.bias[i], w = vb / (vb + vw / G.length); return { i, cost: m + (x - m) * w, sure: w, moments: G.reduce((a, g) => a + g.m.filter(q => q[1] === i).length, 0) }; });
  return { n: G.length, L: L.sort((a, b) => a.cost - b.cost) };
}
// two leaks at a time for 150 games. The others are left alone, so they show what would have happened anyway
export function planBlock(M, B) {
  const now = Date.now() / 1000; if (B.block) { const n = list(B).filter(g => g.t > B.block.t).length; if (n < BLOCK) return B.block; B.past.push({ ...B.block, end: now, res: effect(B) }); B.past = B.past.slice(-12); }
  const R = rank(M, B), lastT = B.block ? B.block.on : [], pick = R.L.filter(x => x.moments >= 4 && x.cost < 0 && !(B.past.at(-1)?.res?.works === false && lastT.includes(x.i))).slice(0, 2).map(x => x.i); if (!pick.length) return null;
  if (list(B).length < 100) return { t: now, on: pick, off: [], early: true }; // too few games to commit to: train these, decide later
  return (B.block = { t: now, on: pick, off: R.L.map(x => x.i).filter(i => !pick.includes(i)) });
}
// change since the block started: trained leaks against the untrained ones, in the same games
export function effect(B) {
  if (!B.block) return null; const G = list(B), a = G.filter(g => g.t > B.block.t), b = G.filter(g => g.t <= B.block.t).slice(0, 200), S = (g, I) => I.reduce((x, i) => x + g.L[i], 0); if (!a.length || b.length < 20) return { n: a.length };
  const f = I => { const x = a.map(g => S(g, I)), y = b.map(g => S(g, I)), v = q => { const m = avg(q); return avg(q.map(z => (z - m) ** 2)) / q.length; }; return { was: avg(y), now: avg(x), d: avg(x) - avg(y), se: Math.sqrt(v(x) + v(y)) }; };
  const on = f(B.block.on), off = f(B.block.off), z = on.d / (on.se || 1); return { n: a.length, on, off, z, works: a.length < 60 ? null : z > 1.64 ? true : z < 0.3 && a.length >= BLOCK ? false : null };
}
// the next moment to play again: missed ones that are due, then the dearest you have not done
export function nextMoment(B, leaks, skip = new Set()) {
  const now = Date.now(), A = []; for (const g of list(B).slice(0, 300)) for (const m of g.m) if (leaks.includes(m[1]) && m[4] < m[3] - .05) { const k = g.id + ':' + m[0], s = B.seen[k]; if (skip.has(k) || (s && s.due > now)) continue; A.push({ k, gid: g.id, ply: m[0], leak: m[1], price: m[2], v0: m[3], v1: m[4], w: (s ? .5 : 0) + Math.max(-.4, m[2]) * -1 + Math.random() * .12 }); }
  return A.sort((a, b) => b.w - a.w)[0] || null;
}
// the dearest moment of one kind, to show what it looks like
export function worstMoment(B, leak, has) { let b = null; for (const g of list(B).slice(0, 200)) if (has(g.id)) for (const m of g.m) if (m[1] === leak && m[4] < m[3] - .05 && (!b || m[2] < b.price)) b = { gid: g.id, ply: m[0], price: m[2], v0: m[3], v1: m[4] }; return b; }
export function markMoment(B, k, ok) { const s = B.seen[k] || { n: 0, box: 0 }; s.n++; s.box = ok ? s.box + 1 : 0; s.due = Date.now() + (ok ? [1, 3, 8, 21, 60][Math.min(4, s.box - 1)] * 864e5 : 6e5); B.seen[k] = s; B.pace = Math.max(.35, Math.min(1.6, B.pace * (ok ? .97 : 1.17))); } // settles where you hold on 85% of the time
export { SITS };
