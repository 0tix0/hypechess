// Hypechess — where your 30-second games leak points, what to train next, and whether training it worked (AGPL-3.0-or-later)
import { kv, tick, sleep, liveGames } from './util.js';
import { Chess } from './chesslib.js';
import { Pool } from './engine.js';
import { facing, price, chance, kindOf, normal } from './points.js';

const KINDS = ['Moving where it gets taken', 'Ignoring an attacked piece', 'Leaving a piece unguarded', 'Allowing mate in one', 'Missing a free piece'], SLOW = ['the opening', 'check', 'taking back', 'taking free pieces', 'dealing with threats', 'finishing won games', 'the endgame', 'the middlegame'];
export const leakName = i => (i < 5 ? KINDS[i] : 'Too slow: ' + SLOW[i - 5]); // thirteen weaknesses: five mistakes anyone can see, eight places to lose time
export const NODES = 6000, BLOCK = 150;                                                        // games per training block
export const is30 = g => /^30(\+0)?$/.test(String(g.tc)) && g.clk && g.san && g.san.length >= 12;
const key = id => 'weak2:' + id.toLowerCase();
export const boxes = {}; export const loadLeaks = id => (boxes[id.toLowerCase()] ||= kv.get(key(id), {}).then(b => ({ g: {}, block: null, past: [], pace: 1, seen: {}, ...b }))); // one copy per player, shared by every page
export const saveLeaks = (id, B) => kv.set(key(id), B);
export const score = r => (r.top ? (r.top.mate != null ? (r.top.mate > 0 ? 3000 : -3000) : r.top.cp) : null);

// one game: what each weakness cost me in it, how often I made each mistake, and the moments worth playing again
export async function readGame(M, g, pool) {
  const ch = new Chess(), F = [ch.fen()], U = [], chk = [false]; for (const s of g.san) { let m; try { m = ch.move(s); } catch (e) { break; } U.push(m); F.push(ch.fen()); chk.push(ch.inCheck()); }
  const n = U.length, mine = g.c === 'w' ? 0 : 1, R = g.r || 1500, ev = (await Promise.all(F.map(f => pool.go(f, { nodes: NODES })))).map(score), L = new Array(13).fill(0), N = new Array(5).fill(0), V = [], out = [], clk = i => (i < 0 ? 30 : g.clk[i] ?? null);
  for (let i = mine; i < n; i += 2) {
    const T = clk(i - 2), O = clk(i - 1), left = clk(i); if (T == null || O == null || left == null || ev[i] == null) break;
    const s = facing(F[i], i, chk[i], i && U[i - 1].captured ? U[i - 1].to : null, ev[i]), over = ev[i + 1] == null, c1 = over ? (chk[i + 1] ? 3000 : 0) : -ev[i + 1], p = price(M, s, ev[i], c1, T, O, Math.max(0, T - left), R + 300, over ? (chk[i + 1] ? 1 : .5) : null), { k } = kindOf(U[i], ev[i], c1);
    L[5 + s.k] += p.clock; V.push([i, p.v0]); if (k >= 0 && k < 5) { L[k] += p.raw; N[k]++; }
    if (i < 2 || p.v0 < .12) continue; if (k >= 0 && k < 5 && T >= 1.5) out.push([i, k, +p.raw.toFixed(3), +p.v0.toFixed(3)]); else if (p.clock < -.05 && T >= 4) out.push([i, 5 + s.k, +p.clock.toFixed(3), +p.v0.toFixed(3)]);
  }
  const at = i => { const v = V.find(x => x[0] >= i + 4); return v ? v[1] : g.s; };
  return { t: g.end, r: R, L: L.map(x => +x.toFixed(4)), N, m: out.sort((a, b) => a[2] - b[2]).slice(0, 6).map(x => [...x, +at(x[0]).toFixed(3)]) }; // ply, which, price, chance then, chance two moves later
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
  const G = list(B).slice(0, n); if (G.length < 20) return { n: G.length, L: [] }; const R = avg(G.map(g => g.r));
  const L = Array.from({ length: 13 }, (_, i) => { const x = avg(G.map(g => g.L[i])), moments = G.reduce((a, g) => a + g.m.filter(q => q[1] === i).length, 0);
    if (i < 5) { const up = normal(M, i, R + 300), own = normal(M, i, R), vb = M.kinds.vb[i], w = vb / (vb + M.kinds.vw[i] / G.length); return { i, cost: own.cost + (x - own.cost) * w - up.cost, moments, rate: avg(G.map(g => g.N[i])), norm: up.n }; }
    const j = (i - 5) * 2, [m, vb, vw] = M.prior[j], w = vb / (vb + vw / G.length); return { i, cost: m + (x - M.bias[j] - m) * w, moments }; });
  return { n: G.length, R, L: L.sort((a, b) => a.cost - b.cost) };
}
// one thing at a time, for 150 games. Everything else is left alone, so it shows what would have happened anyway
export function planBlock(M, B, force = null) {
  const now = Date.now() / 1000; if (B.block && force == null) { const n = list(B).filter(g => g.t > B.block.t).length; if (n < BLOCK) return B.block; B.past.push({ ...B.block, end: now, res: effect(B) }); B.past = B.past.slice(-12); }
  const R = rank(M, B), failed = B.past.at(-1), top = force ?? R.L.find(x => x.moments >= 5 && x.cost < 0 && !(failed && failed.res?.works === false && failed.on.includes(x.i)))?.i; if (top == null) return null;
  const b = { t: now, on: [top], off: R.L.map(x => x.i).filter(i => i !== top) }; if (list(B).length < 100) return { ...b, off: [], early: true }; // too few games to commit to
  return (B.block = b);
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
export function markMoment(B, k, ok) { const s = B.seen[k] || { n: 0, box: 0 }; s.n++; s.box = ok ? s.box + 1 : 0; s.due = Date.now() + (ok ? [1, 3, 8, 21, 60][Math.min(4, s.box - 1)] * 864e5 : 432e5); B.seen[k] = s; B.pace = Math.max(.6, Math.min(1.6, B.pace * (ok ? .97 : 1.17))); } // settles where you are right 85% of the time
