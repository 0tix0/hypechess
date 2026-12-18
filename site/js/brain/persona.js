// hypechess — build a player's "persona" from their games (AGPL-3.0-or-later)
// A persona is everything the clone needs to play like a person and everything a training bot needs to
// play against their weak spots, in one small object stored in the browser (IndexedDB):
//   elo    — the rating to give Maia so it plays most like them (chess.com and Lichess scales differ)
//   temp   — how predictable they are (lower = they play the "obvious" move more often than typical)
//   tree   — their opening moves, position by position (what they actually played, how often)
//   weak   — opening positions where they score badly (for the training bots to steer into)
//   time   — how long they really spend per move, by game phase × clock left × situation
//   style  — how their move choices differ from a typical player of their rating (fitted weights)
//   err    — how often they go wrong at each clock level compared with that typical player
//   check  — honest test on their newest games: how often the clone predicts their real move
import { Chess } from '../chesslib.js';
import { tick, kv } from '../util.js';
import { Maia, softmax, score, argmax, clockBucket, uciOf, sample } from './maia.js';
import { moveFeatures, fitStyle, styled, K } from './features.js';

export const PERSONA_VERSION = 3;
export const posKey = fen => fen.split(' ').slice(0, 4).join(' ');
export const QS = [0, 0.05, 0.1, 0.2, 0.3, 0.4, 0.5, 0.6, 0.7, 0.8, 0.9, 0.95, 0.99]; // time quantiles kept (tail above 99% dropped)
const TREE_PLIES = 30, WEAK_PLIES = 24, BAD = 0.15;
const isBullet = g => !g.init && g.san && g.san.length >= 8 && +String(g.tc).split('+')[0] <= 120 && !String(g.tc).includes('/');
// seeded randomness so the same games always give the same persona
function rng(s) { return () => { s = (s + 0x6d2b79f5) >>> 0; let t = Math.imul(s ^ (s >>> 15), s | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
function pickN(arr, n, r) { const a = arr.slice(); for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(r() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a.slice(0, n); }
function quantiles(a) { const s = a.slice().sort((x, y) => x - y); return QS.map(q => +s[Math.min(s.length - 1, Math.round(q * (s.length - 1)))].toFixed(4)); }
// time situations: 0 normal, 1 obvious (recapture or only move), 2 in check
export const timeKey = (phase, bucket, sit) => phase * 12 + bucket * 3 + sit;

// walk every game once, cheaply: every position where the player was to move, with clocks and context
function positionsOf(games) {
  const out = [];
  games.forEach((g, gi) => {
    const base = +String(g.tc).split('+')[0], inc = +String(g.tc).split('+')[1] || 0, mine = g.c === 'w' ? 0 : 1;
    const ch = new Chess(), clk = [base, base], fens = [ch.fen()]; let last = null;
    for (let i = 0; i < g.san.length; i++) {
      const side = i % 2, c = g.clk[i], inCheck = side === mine && ch.inCheck();
      let mv; try { mv = ch.move(g.san[i]); } catch (e) { break; }
      if (side === mine) {
        const spent = c == null ? null : Math.max(0, clk[side] - c + (i > 1 ? inc : 0));
        const recap = !!(mv.captured && last && last.captured && last.to === mv.to);
        out.push({ gi, ply: i, hist: fens.slice(-8), played: uciOf(mv), san: mv.san, last: last && { to: last.to, captured: last.captured },
          clkBefore: clk[side], spent, base, inCheck, obvious: recap, self: g.r || 1500, oppo: g.or || g.r || 1500, s: g.s });
      }
      fens.push(ch.fen()); last = mv; if (c != null) clk[side] = c;
    }
  });
  return out;
}
const fenOf = p => p.hist.at(-1);
// prepare sampled positions for the model: legal moves + features (done only for the few we sample)
function prep(p) { if (p.moves) return p; const ch = new Chess(fenOf(p)); p.moves = ch.moves({ verbose: true }); p.ucis = p.moves.map(uciOf); p.y = p.ucis.indexOf(p.played); p.F = moveFeatures(fenOf(p), p.moves, p.ply, p.last); return p; }
const item = (p, dElo) => ({ hist: p.hist, self: p.self + dElo, oppo: p.oppo + dElo, moves: p.ucis });
async function runAll(list, dElo, label, f0, f1, onProgress) {
  const out = [];
  for (let i = 0; i < list.length; i += 32) {
    out.push(...await Maia.run(list.slice(i, i + 32).map(p => item(p, dElo))));
    onProgress(`${label}: ${Math.min(i + 32, list.length)} of ${list.length}`, f0 + (f1 - f0) * Math.min(1, (i + 32) / list.length)); await tick();
  }
  return out;
}
const logLik = (rows, w, T) => { let s = 0; for (const r of rows) s += Math.log(softmax(styled(r.off, r.F, w), T)[r.y] + 1e-9); return s / rows.length; };

// games: hypechess game records (chess.com import format). Returns the persona.
export async function buildPersona(name, games, onProgress = () => {}, { quick = false } = {}) {
  const all = games.filter(isBullet).sort((a, b) => a.end - b.end);
  if (all.length < 20) throw new Error(`Only ${all.length} bullet games found for ${name}. Need at least 20.`);
  const nHold = Math.max(10, Math.round(all.length * 0.15));
  const train = all.slice(0, all.length - nHold), hold = all.slice(all.length - nHold);
  const r = rng(all.length * 7919 + all[0].san.length);
  onProgress('Reading their games…', 0.02); await tick();
  const P = positionsOf(train), H = positionsOf(hold);

  // ---- opening tree + weak lines (training games only, so the check below is honest) ----
  const tree = {}, weak = {}, firsts = { w: {}, b: {} };
  for (const p of P) {
    if (p.ply >= TREE_PLIES) continue;
    const k = posKey(fenOf(p)); (tree[k] ||= {})[p.played] = (tree[k][p.played] || 0) + 1;
    if (p.ply < WEAK_PLIES) { const w = (weak[k] ||= [0, 0]); w[0]++; w[1] += p.s; }
    if (p.ply < 2) { const c = p.ply === 0 ? 'w' : 'b'; firsts[c][p.san] = (firsts[c][p.san] || 0) + 1; }
  }
  for (const k of Object.keys(tree)) { const tot = Object.values(tree[k]).reduce((a, b) => a + b, 0); if (tot < 2) delete tree[k]; }
  for (const k of Object.keys(weak)) { const [n, s] = weak[k]; if (n < 3) delete weak[k]; else weak[k] = [n, +(s / n).toFixed(3)]; }

  // ---- time: their real seconds per move as a share of the starting clock ----
  const tb = {}, timed = P.filter(p => p.spent != null && p.base > 0);
  for (const p of timed) { const k = timeKey(p.ply < 16 ? 0 : 1, clockBucket(p.clkBefore, p.base), p.inCheck ? 2 : p.obvious ? 1 : 0); (tb[k] ||= []).push(p.spent / p.base); }
  const merged = k => { // thin cells borrow from their neighbours: same phase+clock, then same clock
    if ((tb[k] || []).length >= 15) return tb[k];
    const ph = Math.floor(k / 12), b = Math.floor((k % 12) / 3); let a = [];
    for (let s = 0; s < 3; s++) a = a.concat(tb[timeKey(ph, b, s)] || []); if (a.length >= 15) return a;
    for (let p2 = 0; p2 < 2; p2++) for (let s = 0; s < 3; s++) a = a.concat(tb[timeKey(p2, b, s)] || []); return a.length >= 5 ? a : null;
  };
  const time = { q: {}, n: {} };
  for (let k = 0; k < 24; k++) { const a = merged(k); if (a) { time.q[k] = quantiles(a); time.n[k] = (tb[k] || []).length; } }

  await Maia.load();
  const pool = P.filter(p => p.ply >= 8);
  // ---- 1. which rating makes Maia play most like them? (try 5, keep the best fit) ----
  const cal = pickN(pool, quick ? 80 : 140, r).map(prep).filter(p => p.y >= 0 && p.moves.length > 1);
  let dElo = 0, bestLL = -Infinity; const tried = [];
  const tryElo = async d => {
    const res = await runAll(cal, d, `Finding their level (${tried.length + 1}/6)`, 0.03 + 0.035 * tried.length, 0.065 + 0.035 * tried.length, onProgress);
    // best randomness for this rating, so "plays more randomly in bullet" isn't mistaken for "plays weaker"
    let ll = -Infinity; for (const T of [0.8, 1, 1.2, 1.4, 1.7, 2]) ll = Math.max(ll, cal.reduce((s, p, i) => s + Math.log(softmax(res[i].logits, T)[p.y] + 1e-9), 0) / cal.length);
    tried.push([d, +ll.toFixed(3)]);
    if (ll > bestLL) { bestLL = ll; dElo = d; }
  };
  for (const d of [-500, -150, 200, 550]) await tryElo(d);           // coarse
  for (const d of [dElo - 200, dElo + 200]) await tryElo(d);         // refine around the best
  // ---- 2. their style on top of Maia at that level ----
  const S = pickN(pool, quick ? 450 : 900, r).map(prep).filter(p => p.y >= 0 && p.moves.length > 1);
  const res = await runAll(S, dElo, 'Learning their style', 0.24, 0.55, onProgress);
  const rows = S.map((p, i) => ({ p, F: p.F, off: res[i].logits, y: p.y }));
  const style = await fitStyle(rows, { onTick: async f => { onProgress('Fitting their style…', 0.55 + 0.05 * f); await tick(); } });
  let temp = 1, tLL = -Infinity; for (const T of [0.7, 0.8, 0.9, 1, 1.1, 1.25, 1.4, 1.6, 1.8, 2]) { const ll = logLik(rows, style, T); if (ll > tLL) { tLL = ll; temp = T; } }

  // ---- 3. mistakes by clock: their error rate vs the same model playing in their style ----
  // For each sampled position: the move they played, and a move sampled from the clone's own policy, are both
  // scored with Maia's value head (expected score for the mover afterwards) next to the clone's top 3 choices.
  // A move is "bad" if it gives away ≥15% expected score compared with the best of those.
  const E = pickN(rows, quick ? 160 : 320, r), err = { user: [0, 0, 0, 0], maia: [0, 0, 0, 0], n: [0, 0, 0, 0] };
  const items = [], owner = [];
  E.forEach((row, ri) => {
    const pr = softmax(styled(row.off, row.F, style), temp), cand = pr.map((x, i) => i).sort((a, b) => pr[b] - pr[a]).slice(0, 3);
    row.s = sample(pr, r); for (const m of [row.y, row.s]) if (!cand.includes(m)) cand.push(m);
    for (const mi of cand) {
      const mv = row.p.moves[mi], c2 = new Chess(mv.after);
      const fixed = c2.isCheckmate() ? 1 : c2.isDraw() ? 0.5 : null;
      items.push({ hist: [...row.p.hist, mv.after].slice(-8), self: row.p.oppo + dElo, oppo: row.p.self + dElo, moves: [], fixed }); owner.push([ri, mi]);
    }
  });
  const vals = [];
  for (let i = 0; i < items.length; i += 32) {
    const chunk = items.slice(i, i + 32), live = chunk.filter(x => x.fixed == null), out = await Maia.run(live); let li = 0;
    for (const x of chunk) vals.push(x.fixed != null ? x.fixed : 1 - score(out[li++].wdl)); // opponent's view → flip
    onProgress(`Measuring their mistakes: ${Math.min(i + 32, items.length)} of ${items.length}`, 0.6 + 0.28 * Math.min(1, (i + 32) / items.length)); await tick();
  }
  const per = E.map(() => new Map()); owner.forEach(([ri, mi], k) => per[ri].set(mi, vals[k]));
  E.forEach((row, ri) => {
    const v = per[ri], best = Math.max(...v.values()), b = clockBucket(row.p.clkBefore, row.p.base);
    err.n[b]++; if (best - v.get(row.y) >= BAD) err.user[b]++; if (best - v.get(row.s) >= BAD) err.maia[b]++;
  });
  const PRIOR = 25; // with few positions in a clock bucket, stay close to "typical"
  err.mult = err.n.map((n, b) => { const typ = (err.maia[b] + 1) / (n + 2), mine = (err.user[b] + PRIOR * typ) / (n + PRIOR); return +Math.max(0.33, Math.min(3, mine / typ)).toFixed(2); });
  err.userRate = err.n.map((n, b) => n ? +(err.user[b] / n).toFixed(3) : null); err.maiaRate = err.n.map((n, b) => n ? +(err.maia[b] / n).toFixed(3) : null);

  // ---- complexity: do they slow down when many moves look playable? (the model's uncertainty) ----
  let cplx = 0, hMean = 1.5;
  { const pts = rows.filter(x => x.p.spent != null).map(x => { const pr = softmax(x.off); return [pr.reduce((h, q) => q > 1e-9 ? h - q * Math.log(q) : h, 0), Math.log(x.p.spent + 0.05)]; });
    if (pts.length > 50) { const mx = pts.reduce((a, b) => a + b[0], 0) / pts.length, my = pts.reduce((a, b) => a + b[1], 0) / pts.length; let sxy = 0, sxx = 0; for (const [x, y] of pts) { sxy += (x - mx) * (y - my); sxx += (x - mx) ** 2; } cplx = +Math.max(-0.5, Math.min(0.8, sxy / (sxx || 1))).toFixed(3); hMean = +mx.toFixed(3); } }

  // ---- 4. honest check on games the persona never saw ----
  const HS = pickN(H, quick ? 200 : 300, r).map(prep).filter(p => p.y >= 0 && p.moves.length > 1);
  const hres = await runAll(HS, 0, 'Testing on their newest games', 0.88, 0.94, onProgress);
  const hres2 = dElo ? await runAll(HS, dElo, 'Testing on their newest games', 0.94, 0.99, onProgress) : hres;
  const c = { positions: HS.length, maia: 0, clone: 0, top3Maia: 0, top3Clone: 0, llMaia: 0, llClone: 0, fromBook: 0 };
  HS.forEach((p, i) => {
    const p0 = softmax(hres[i].logits), z = styled(hres2[i].logits, p.F, style); let p1 = softmax(z, temp);
    const node = tree[posKey(fenOf(p))];
    if (node) { c.fromBook++; const tot = Object.values(node).reduce((a, b) => a + b, 0); p1 = p1.map((q, j) => ((node[p.ucis[j]] || 0) + 1.5 * q) / (tot + 1.5)); }
    c.maia += argmax(p0) === p.y; c.clone += argmax(p1) === p.y; c.llMaia += Math.log(p0[p.y] + 1e-9); c.llClone += Math.log(p1[p.y] + 1e-9);
    const rank = (q) => q.filter(x => x > q[p.y]).length; c.top3Maia += rank(p0) < 3; c.top3Clone += rank(p1) < 3;
  });
  const n = HS.length || 1; for (const k of ['maia', 'clone', 'top3Maia', 'top3Clone', 'llMaia', 'llClone', 'fromBook']) c[k] = +(c[k] / n).toFixed(3);
  // book coverage in the opening (where the tree matters)
  const open = H.filter(p => p.ply < TREE_PLIES); c.bookCover = +(open.filter(p => tree[posKey(fenOf(p))]).length / (open.length || 1)).toFixed(3);
  c.bookHit = +(open.filter(p => { const nd = tree[posKey(fenOf(p))]; return nd && Object.entries(nd).sort((a, b) => b[1] - a[1])[0][0] === p.played; }).length / (open.filter(p => tree[posKey(fenOf(p))]).length || 1)).toFixed(3);

  // ---- summary numbers for the profile card ----
  const recent = all.slice(-100), rating = Math.round(recent.reduce((a, g) => a + (g.r || 1500), 0) / recent.length);
  const tcs = {}; for (const g of all) { const b = String(g.tc).split('+')[0]; tcs[b] = (tcs[b] || 0) + 1; }
  const resu = { wins: all.filter(g => g.s === 1).length, flagWins: all.filter(g => g.s === 1 && g.how === 'timeout').length, flagLosses: all.filter(g => g.s === 0 && g.how === 'timeout').length };
  const pre = timed.filter(p => p.spent <= 0.1).length / (timed.length || 1);
  const mean = f => { const a = timed.filter(f).map(p => p.spent); return a.length ? +(a.reduce((x, y) => x + y, 0) / a.length).toFixed(2) : null; };
  onProgress('Done.', 1);
  return { v: PERSONA_VERSION, name, built: Date.now(), games: all.length, rating, elo: rating + dElo, dElo, eloFit: tried, temp, tcs, tree, weak, firsts, time, style, err, cplx, hMean, check: c,
    stats: { ...resu, premove: +pre.toFixed(3), open: mean(p => p.ply < 16), mid: mean(p => p.ply >= 16 && clockBucket(p.clkBefore, p.base) < 3), low: mean(p => clockBucket(p.clkBefore, p.base) === 3) } };
}
export const savePersona = (p) => kv.set('persona:v' + PERSONA_VERSION + ':' + p.name.toLowerCase(), p);
export const loadPersona = name => name ? kv.get('persona:v' + PERSONA_VERSION + ':' + name.toLowerCase(), null) : Promise.resolve(null);
export { K };
