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
import { Chess, START } from '../chesslib.js';
import { tick as pageTick, kv } from '../util.js';
import { MaiaOne, softmax, score, argmax, clockBucket, uciOf, sample } from './maia.js';
import { moveFeatures, fitStyle, styled, K } from './features.js';
// in the build worker a pause only has to let the model's finished batches in, so it skips the browser's 4 ms timer minimum
const IN_WORKER = typeof document === 'undefined';
const tick = IN_WORKER ? () => new Promise(r => { const c = new MessageChannel(); c.port1.onmessage = () => { c.port1.close(); r(); }; c.port2.postMessage(0); }) : pageTick;

export const PERSONA_VERSION = 4;
export const posKey = fen => fen.split(' ').slice(0, 4).join(' ');
const TREE_PLIES = 30, WEAK_PLIES = 24, BAD = 0.15, HALF_LIFE = 365 * 86400, MAX_GAMES = 4000, MIN_GAMES = 20;
// speed of a game: chess.com's own label when present, else from the clock (estimated length = base + 40 × increment)
export const SPEEDS = ['bullet', 'blitz', 'rapid'];
export function speedOf(g) {
  if (SPEEDS.includes(g.cls)) return g.cls;
  if (String(g.tc).includes('/')) return 'daily';
  const [b, i] = String(g.tc).split('+').map(Number), est = (b || 0) + 40 * (i || 0);
  return est < 180 ? 'bullet' : est < 600 ? 'blitz' : 'rapid';
}
const usable = g => !g.init && g.san && g.san.length >= 8 && !String(g.tc).includes('/');
// how many usable games a player has at each speed, and their favourite clock in each
export function speedCounts(games) {
  const out = {}; for (const s of SPEEDS) out[s] = { n: 0, tcs: {} };
  for (const g of games) { if (!usable(g)) continue; const s = speedOf(g); if (!out[s]) continue; out[s].n++; out[s].tcs[g.tc] = (out[s].tcs[g.tc] || 0) + 1; }
  return out;
}
export { MIN_GAMES };
// only the games a build at this speed will read (sent to the build worker instead of every game)
export function trimForBuild(games, cls) {
  const ok = games.filter(usable).sort((a, b) => a.end - b.end);
  return ok.filter(g => speedOf(g) === cls).slice(-MAX_GAMES).concat(ok.filter(g => speedOf(g) !== cls).slice(-3000));
}
// seeded randomness so the same games always give the same persona
function rng(s) { return () => { s = (s + 0x6d2b79f5) >>> 0; let t = Math.imul(s ^ (s >>> 15), s | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
function pickN(arr, n, r) { const a = arr.slice(); for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(r() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a.slice(0, n); }

// ---- reading the games quickly ----
// Replaying every move of thousands of games on a board was the slow part ("Reading their games…" for half
// a minute or more). Almost everything the clone needs comes straight from the move text: the clocks, whether
// they were in check (the opponent's move ends in + or #), whether it was a recapture (both moves capture on
// the same square). The board is only rebuilt for (a) the first 30 moves of each game, for the opening book,
// sharing the work between games that follow the same line, and (b) the ~1,500 positions the model looks at.
const destOf = san => { const s = san.replace(/[+#]$/, '').replace(/=[QRBN]$/, ''); return /[a-h][1-8]$/.test(s) ? s.slice(-2) : null; };
// every position where the player was to move, with clocks and context, but no board yet (see board())
export async function positionsOf(games) {
  const out = []; let t = performance.now();
  for (let gi = 0; gi < games.length; gi++) {
    const g = games[gi];
    if (performance.now() - t > 30) { await tick(); t = performance.now(); }
    const base = +String(g.tc).split('+')[0], inc = +String(g.tc).split('+')[1] || 0, mine = g.c === 'w' ? 0 : 1;
    const clk = [base, base]; let prev = null;
    for (let i = 0; i < g.san.length; i++) {
      const side = i % 2, c = g.clk[i], s = g.san[i];
      if (side === mine) {
        const spent = c == null ? null : Math.max(0, clk[side] - c + (i > 1 ? inc : 0));
        const prevMine = prev; prev = spent;
        const ls = i ? g.san[i - 1] : null, inCheck = !!ls && /[+#]$/.test(ls);
        const recap = !!ls && s.includes('x') && ls.includes('x') && destOf(s) === destOf(ls);
        out.push({ g, gi, ply: i, san: s, clkBefore: clk[side], oppLeft: clk[1 - side], prev: prevMine, end: g.end || 0, spent, base, inc, inCheck, obvious: recap, self: g.r || 1500, oppo: g.or || g.r || 1500, s: g.s });
      }
      if (c != null) clk[side] = c;
    }
  }
  return out;
}
// the first moves of a game on a board: position keys and moves, cached on the game. Lines shared by many
// games (the same opening) are worked out once: a table of position + move → next position.
const NEXT = new Map(); let NEXT_N = 0;
function openingOf(g, plies = TREE_PLIES) {
  if (g._op) return g._op;
  if (NEXT_N > 400000) { NEXT.clear(); NEXT_N = 0; }
  const keys = [], ucis = []; let fen = START, ch = null, synced = false;
  for (let i = 0; i < Math.min(plies, g.san.length); i++) {
    const san = g.san[i]; let row = NEXT.get(fen), hit = row && row.get(san);
    if (!hit) {
      if (!ch) ch = new Chess(fen); else if (!synced) ch.load(fen);
      let mv; try { mv = ch.move(san); } catch (e) { break; }
      hit = [ch.fen(), uciOf(mv)]; if (!row) NEXT.set(fen, row = new Map()); row.set(san, hit); NEXT_N++; synced = true;
    } else synced = false;
    keys.push(posKey(fen)); ucis.push(hit[1]); fen = hit[0];
  }
  return (g._op = { keys, ucis });
}
const keyOf = p => openingOf(p.g).keys[p.ply];
// rebuild the boards for a set of positions: each game is replayed once, up to the latest position needed
async function boards(list) {
  const by = new Map(); for (const p of list) if (!p.hist) { const a = by.get(p.g); a ? a.push(p) : by.set(p.g, [p]); }
  let t = performance.now();
  for (const [g, ps] of by) {
    if (performance.now() - t > 30) { await tick(); t = performance.now(); }
    ps.sort((a, b) => a.ply - b.ply);
    const ch = new Chess(), fens = [ch.fen()]; let last = null, j = 0;
    for (let i = 0; i < g.san.length && j < ps.length; i++) {
      let mv; try { mv = ch.move(g.san[i]); } catch (e) { break; }
      while (j < ps.length && ps[j].ply === i) { const p = ps[j++]; p.hist = fens.slice(-8); p.played = uciOf(mv); p.last = last && { to: last.to, captured: last.captured }; }
      fens.push(ch.fen()); last = mv;
    }
    for (; j < ps.length; j++) ps[j].bad = true; // the game broke off before this position (an illegal move in the record)
  }
}
const fenOf = p => p.hist.at(-1);
// prepare sampled positions for the model: legal moves + features (done only for the few we sample)
function prep(p) { if (p.moves) return p; const ch = new Chess(fenOf(p)); p.moves = ch.moves({ verbose: true }); p.ucis = p.moves.map(uciOf); p.y = p.ucis.indexOf(p.played); p.F = moveFeatures(fenOf(p), p.moves, p.ply, p.last); return p; }
async function prepAll(list) {
  await boards(list);
  const out = []; let t = performance.now();
  for (const p of list) { if (p.bad) continue; if (performance.now() - t > 30) { await tick(); t = performance.now(); } out.push(prep(p)); }
  return out.filter(p => p.y >= 0 && p.moves.length > 1);
}
const item = (p, dElo) => ({ hist: p.hist, self: p.self + dElo, oppo: p.oppo + dElo, moves: p.ucis });
async function runAll(M, list, dElo, label, f0, f1, onProgress) {
  return M.run(list.map(p => item(p, dElo)), (d, n) => onProgress(`${label}: ${d} of ${n}`, f0 + (f1 - f0) * d / n));
}
const logLik = (rows, w, T) => { let s = 0; for (const r of rows) s += Math.log(softmax(styled(r.off, r.F, w), T)[r.y] + 1e-9); return s / rows.length; };

// the first moves of many games (for the opening book); weight(g) = how much a game counts
async function bookOf(games, weight, plies = TREE_PLIES) {
  const tree = {}; let t = performance.now();
  for (const g of games) {
    if (performance.now() - t > 30) { await tick(); t = performance.now(); }
    const w = weight(g); if (w < 0.01) continue;
    const mine = g.c === 'w' ? 0 : 1, { keys, ucis } = openingOf(g, plies);
    for (let i = mine; i < keys.length; i += 2) { const n = (tree[keys[i]] ||= {}), u = ucis[i]; n[u] = (n[u] || 0) + w; }
  }
  // a line counts once it has the weight of ~1 recent game; within a well-known position, drop rare one-offs (<5%)
  for (const k of Object.keys(tree)) {
    const n = tree[k], W = Object.values(n).reduce((a, b) => a + b, 0);
    if (W < 0.8) { delete tree[k]; continue; }
    for (const u of Object.keys(n)) { if (W >= 10 && n[u] / W < 0.05) delete n[u]; else n[u] = +n[u].toFixed(2); }
  }
  return tree;
}
// how a book node changes the model's odds: their own moves, blended with the model (a = how much the model still pulls)
export function bookMix(p, ucis, node, a = 2) {
  const W = Object.values(node).reduce((x, y) => x + y, 0);
  return p.map((q, i) => ((node[ucis[i]] || 0) + a * q) / (W + a));
}
// ---- speed: every real move becomes a sample; the clone later copies the time of the most similar real moments ----
// features: L clock left (log s), R their previous move's time (log s, -9 = none), G game stage (log ply), D clock lead vs opponent, S situation
const tf = p => [Math.log(p.clkBefore + 0.3), p.prev == null ? -9 : Math.log(p.prev + 0.1), Math.log(p.ply + 1), Math.max(-1, Math.min(1, (p.clkBefore - p.oppLeft) / p.base)), p.inCheck ? 2 : p.obvious ? 1 : 0, Math.log(p.base)];
export function timeModel(P) {
  const timed = P.filter(p => p.spent != null && p.ply >= 2 && p.base > 0).sort((a, b) => b.end - a.end);
  const low = p => p.clkBefore < Math.max(3, 0.12 * p.base);
  const pick = timed.slice(0, 9000).concat(timed.slice(9000).filter(low).slice(0, 3000));
  const n = pick.length, L = new Float32Array(n), R = new Float32Array(n), G = new Float32Array(n), D = new Float32Array(n), S = new Int8Array(n), Y = new Float32Array(n), B = new Float32Array(n);
  pick.forEach((p, i) => { const f = tf(p); L[i] = f[0]; R[i] = f[1]; G[i] = f[2]; D[i] = f[3]; S[i] = f[4]; B[i] = f[5]; Y[i] = p.spent; });
  const bases = {}; for (const p of pick) bases[p.base] = (bases[p.base] || 0) + 1;
  return { n, L, R, G, D, S, Y, B, base: +Object.entries(bases).sort((a, b) => b[1] - a[1])[0][0], bases: Object.keys(bases).map(Number) };
}
// draw a think time: the k most similar real moments, pick one of their real times. q = tf-like query
export function drawTime(T, q, r, k = 24) {
  const n = T.n, best = new Float32Array(k).fill(Infinity), idx = new Int32Array(k).fill(-1), wl = q[0] < 1.7 ? 8 : 4; // clock matters most in a scramble
  for (let i = 0; i < n; i++) {
    let d = wl * (T.L[i] - q[0]) ** 2 + 3 * (T.B[i] - q[5]) ** 2 + 1.6 * (T.G[i] - q[2]) ** 2 + 1.5 * (T.D[i] - q[3]) ** 2 + (T.S[i] !== q[4] ? 2.5 : 0);
    d += (T.R[i] < -8 || q[1] < -8) ? (T.R[i] < -8 && q[1] < -8 ? 0 : 0.8) : 1.2 * (T.R[i] - q[1]) ** 2;
    if (d >= best[k - 1]) continue;
    let j = k - 1; while (j > 0 && best[j - 1] > d) { best[j] = best[j - 1]; idx[j] = idx[j - 1]; j--; }
    best[j] = d; idx[j] = i;
  }
  const got = idx.filter(i => i >= 0); if (!got.length) return 1;
  // copy the time as a share of the clock they had then, so a moment with a bit more time doesn't make the clone overspend
  const i = got[Math.floor(r() * got.length)];
  return q[0] < 2.33 ? T.Y[i] * Math.max(0.4, Math.min(1.5, Math.exp(q[0] - T.L[i]))) : T.Y[i];
}
export const timeQuery = tf;

// games: Hypechess game records (chess.com import format). cls: 'bullet' | 'blitz' | 'rapid'. Returns the persona.
export async function buildPersona(name, games, onProgress = () => {}, { quick = false, cls = 'bullet', M = MaiaOne } = {}) {
  const ok = games.filter(usable).sort((a, b) => a.end - b.end);
  const all = ok.filter(g => speedOf(g) === cls).slice(-MAX_GAMES);
  if (all.length < MIN_GAMES) throw new Error(`Only ${all.length} ${cls} games found for ${name}. Need at least ${MIN_GAMES}.`);
  const nHold = Math.max(10, Math.round(all.length * 0.15));
  const train = all.slice(0, all.length - nHold), hold = all.slice(all.length - nHold);
  const r = rng(all.length * 7919 + all[0].san.length);
  onProgress('Reading their games…', 0.02); await tick();
  const loading = M.load(); loading.catch(() => {}); // the model starts up while the games are read
  const P = await positionsOf(train), H = await positionsOf(hold);
  const newest = all.at(-1).end || 0, recency = g => 0.5 ** (Math.max(0, newest - (g.end || newest)) / HALF_LIFE);
  const recentGi = Math.max(0, train.length - 2500), pool = P.filter(p => p.ply >= 8 && p.gi >= recentGi);
  // ---- 1. which rating makes Maia play most like them? (the model works on this while the rest is read) ----
  const cal = await prepAll(pickN(pool, quick ? 100 : 150, r));
  const pickS = pickN(pool, quick ? 600 : 1000, r); // drawn now so the random draws come out in the same order as always
  await loading;
  let dElo = 0, bestLL = -Infinity; const tried = [];
  const tryElo = async d => {
    const res = await runAll(M, cal, d, `Finding their level (${tried.length + 1}/5)`, 0.03 + 0.042 * tried.length, 0.072 + 0.042 * tried.length, onProgress);
    let ll = -Infinity; for (const T of [0.8, 1, 1.2, 1.4, 1.7, 2]) ll = Math.max(ll, cal.reduce((s, p, i) => s + Math.log(softmax(res[i].logits, T)[p.y] + 1e-9), 0) / cal.length);
    tried.push([d, +ll.toFixed(3)]);
    if (ll > bestLL) { bestLL = ll; dElo = d; }
  };
  const level = (async () => { for (const d of [-450, 0, 450]) await tryElo(d); for (const d of [dElo - 225, dElo + 225]) await tryElo(d); })();
  level.catch(() => {});

  // ---- opening book: this speed, newest games count most; other speeds as a fallback; train-only copy for the honest test ----
  const tree = await bookOf(all, recency), trainTree = await bookOf(train, recency);
  const back = await bookOf(ok.filter(g => speedOf(g) !== cls).slice(-3000), g => 0.5 * recency(g));
  const weak = {}, firsts = { w: {}, b: {} };
  for (const p of P.concat(H)) {
    if (p.ply >= TREE_PLIES) continue;
    const k = keyOf(p); if (!k) continue;
    if (p.ply < WEAK_PLIES) { const w = (weak[k] ||= [0, 0]); w[0]++; w[1] += p.s; }
    if (p.ply < 2) { const c = p.ply === 0 ? 'w' : 'b'; firsts[c][p.san] = (firsts[c][p.san] || 0) + 1; }
  }
  for (const k of Object.keys(weak)) { const [n, s] = weak[k]; if (n < 3) delete weak[k]; else weak[k] = [n, +(s / n).toFixed(3)]; }

  // ---- speed: real moments to copy from (train games only here; the saved model adds the newest games below) ----
  const timed = P.filter(p => p.spent != null && p.base > 0);
  const tmTrain = timeModel(P);
  const S = await prepAll(pickS);
  await level;
  // ---- 2. their style on top of Maia at that level ----
  const res = await runAll(M, S, dElo, 'Learning their style', 0.24, 0.55, onProgress);
  const rows = S.map((p, i) => ({ p, F: p.F, off: res[i].logits, y: p.y, b: clockBucket(p.clkBefore, p.base) }));
  const style = await fitStyle(rows, { onTick: async f => { onProgress('Fitting their style…', 0.55 + 0.05 * f); await tick(); } });
  // randomness overall, then per clock level (shrunk towards overall when a level has few positions)
  const TS = [0.6, 0.7, 0.8, 0.9, 1, 1.1, 1.25, 1.4, 1.6, 1.8, 2, 2.3];
  const llT = rows.map(x => { const z = styled(x.off, x.F, style); return TS.map(T => Math.log(softmax(z, T)[x.y] + 1e-9)); });
  const sumT = sel => TS.map((_, t) => sel.reduce((s, i) => s + llT[i][t], 0));
  const allIdx = rows.map((_, i) => i), gAll = sumT(allIdx).map(v => v / rows.length);
  const temp = TS[argmax(gAll)];
  const tempB = [0, 1, 2, 3].map(b => { const ix = allIdx.filter(i => rows[i].b === b), sb = sumT(ix); return TS[argmax(sb.map((v, t) => v + 30 * gAll[t]))]; });

  // ---- 3. mistakes by clock (as before) ----
  const E = pickN(rows, quick ? 160 : 260, r), err = { user: [0, 0, 0, 0], maia: [0, 0, 0, 0], n: [0, 0, 0, 0] };
  const items = [], owner = [];
  E.forEach((row, ri) => {
    const pr = softmax(styled(row.off, row.F, style), tempB[row.b]), cand = pr.map((x, i) => i).sort((a, b) => pr[b] - pr[a]).slice(0, 3);
    row.s = sample(pr, r); for (const m of [row.y, row.s]) if (!cand.includes(m)) cand.push(m);
    for (const mi of cand) {
      const mv = row.p.moves[mi], c2 = new Chess(mv.after);
      const fixed = c2.isCheckmate() ? 1 : c2.isDraw() ? 0.5 : null;
      items.push({ hist: [...row.p.hist, mv.after].slice(-8), self: row.p.oppo + dElo, oppo: row.p.self + dElo, moves: [], fixed }); owner.push([ri, mi]);
    }
  });
  const live = items.filter(x => x.fixed == null);
  const outs = await M.run(live, (d, n) => onProgress(`Measuring their mistakes: ${d} of ${n}`, 0.6 + 0.28 * d / n)); let li = 0;
  const vals = items.map(x => x.fixed != null ? x.fixed : 1 - score(outs[li++].wdl));
  const per = E.map(() => new Map()); owner.forEach(([ri, mi], k) => per[ri].set(mi, vals[k]));
  E.forEach((row, ri) => {
    const v = per[ri], best = Math.max(...v.values()), b = row.b;
    err.n[b]++; if (best - v.get(row.y) >= BAD) err.user[b]++; if (best - v.get(row.s) >= BAD) err.maia[b]++;
  });
  const PRIOR = 25;
  err.mult = err.n.map((n, b) => { const typ = (err.maia[b] + 1) / (n + 2), mine = (err.user[b] + PRIOR * typ) / (n + PRIOR); return +Math.max(0.33, Math.min(3, mine / typ)).toFixed(2); });
  err.userRate = err.n.map((n, b) => n ? +(err.user[b] / n).toFixed(3) : null); err.maiaRate = err.n.map((n, b) => n ? +(err.maia[b] / n).toFixed(3) : null);

  // ---- complexity: do they slow down when many moves look playable? ----
  let cplx = 0, hMean = 1.5;
  { const pts = rows.filter(x => x.p.spent != null && x.p.spent > 0.15).map(x => { const pr = softmax(x.off); return [pr.reduce((h, q) => q > 1e-9 ? h - q * Math.log(q) : h, 0), Math.log(x.p.spent + 0.05)]; });
    if (pts.length > 50) { const mx = pts.reduce((a, b) => a + b[0], 0) / pts.length, my = pts.reduce((a, b) => a + b[1], 0) / pts.length; let sxy = 0, sxx = 0; for (const [x, y] of pts) { sxy += (x - mx) * (y - my); sxx += (x - mx) ** 2; } cplx = +Math.max(-0.3, Math.min(0.5, sxy / (sxx || 1))).toFixed(3); hMean = +mx.toFixed(3); } }

  // ---- 4. honest check on games the persona never saw ----
  const HS = await prepAll(pickN(H, quick ? 240 : 320, r));
  const hres = await runAll(M, HS, 0, 'Testing on their newest games', 0.88, 0.93, onProgress);
  const hres2 = dElo ? await runAll(M, HS, dElo, 'Testing on their newest games', 0.93, 0.97, onProgress) : hres;
  const c = { positions: HS.length, maia: 0, clone: 0, top3Maia: 0, top3Clone: 0, llMaia: 0, llClone: 0, fromBook: 0, open: [0, 0, 0], mid: [0, 0, 0] };
  HS.forEach((p, i) => {
    const b = clockBucket(p.clkBefore, p.base), p0 = softmax(hres[i].logits); let p1 = softmax(styled(hres2[i].logits, p.F, style), tempB[b]);
    const k = posKey(fenOf(p)), node = trainTree[k] || back[k];
    if (node) { c.fromBook++; p1 = bookMix(p1, p.ucis, node, trainTree[k] ? 2 : 4); }
    const hit0 = argmax(p0) === p.y, hit1 = argmax(p1) === p.y;
    c.maia += hit0; c.clone += hit1; c.llMaia += Math.log(p0[p.y] + 1e-9); c.llClone += Math.log(p1[p.y] + 1e-9);
    const rank = q => q.filter(x => x > q[p.y]).length; c.top3Maia += rank(p0) < 3; c.top3Clone += rank(p1) < 3;
    const ph = p.ply < 24 ? c.open : c.mid; ph[0]++; ph[1] += hit0; ph[2] += hit1;
  });
  const n = HS.length || 1; for (const k of ['maia', 'clone', 'top3Maia', 'top3Clone', 'llMaia', 'llClone', 'fromBook']) c[k] = +(c[k] / n).toFixed(3);
  for (const ph of [c.open, c.mid]) { ph[1] = +(ph[1] / (ph[0] || 1)).toFixed(3); ph[2] = +(ph[2] / (ph[0] || 1)).toFixed(3); }
  const open = H.filter(p => p.ply < TREE_PLIES && keyOf(p)), inBook = open.filter(p => trainTree[keyOf(p)]);
  c.bookCover = +(inBook.length / (open.length || 1)).toFixed(3);
  c.bookHit = +(inBook.filter(p => Object.entries(trainTree[keyOf(p)]).sort((a, b) => b[1] - a[1])[0][0] === openingOf(p.g).ucis[p.ply]).length / (inBook.length || 1)).toFixed(3);
  // speed test: copy-the-nearest-moment times vs their real times on the new games (KS distance, 0 = identical)
  { const real = [], fake = []; let prevGi = -1, prev = null;
    let t = performance.now();
    for (const p of H) { if (performance.now() - t > 30) { await tick(); t = performance.now(); } if (p.spent == null || p.ply < 2) continue; if (p.gi !== prevGi) { prevGi = p.gi; prev = null; }
      const q = tf({ ...p, prev }); const s = drawTime(tmTrain, q, r); prev = s; real.push(p.spent); fake.push(s); }
    real.sort((a, b) => a - b); fake.sort((a, b) => a - b); let i = 0, j = 0, d = 0;
    while (i < real.length && j < fake.length) { if (real[i] <= fake[j]) i++; else j++; d = Math.max(d, Math.abs(i / real.length - j / fake.length)); }
    c.timeKs = +d.toFixed(3); }

  // ---- summary numbers for the profile card ----
  const recent = all.slice(-100), rating = Math.round(recent.reduce((a, g) => a + (g.r || 1500), 0) / recent.length);
  const tcs = {}; for (const g of all) tcs[g.tc] = (tcs[g.tc] || 0) + 1;
  const resu = { wins: all.filter(g => g.s === 1).length, flagWins: all.filter(g => g.s === 1 && g.how === 'timeout').length, flagLosses: all.filter(g => g.s === 0 && g.how === 'timeout').length };
  const allTimed = timed.concat(H.filter(p => p.spent != null && p.base > 0)), pre = allTimed.filter(p => p.spent <= 0.1 && p.ply >= 2).length / (allTimed.length || 1);
  const mean = f => { const a = allTimed.filter(f).map(p => p.spent); return a.length ? +(a.reduce((x, y) => x + y, 0) / a.length).toFixed(2) : null; };
  const tm = timeModel(P.concat(H));
  onProgress('Done.', 1);
  return { v: PERSONA_VERSION, name, cls, built: Date.now(), games: all.length, rating, elo: rating + dElo, dElo, eloFit: tried, temp, tempB, tcs, tree, back, weak, firsts, tm, style, err, cplx, hMean, check: c,
    stats: { ...resu, premove: +pre.toFixed(3), open: mean(p => p.ply < 16), mid: mean(p => p.ply >= 16 && clockBucket(p.clkBefore, p.base) < 3), low: mean(p => clockBucket(p.clkBefore, p.base) === 3) } };
}
const pkey = (name, cls) => 'persona:v' + PERSONA_VERSION + ':' + name.toLowerCase() + ':' + (cls || 'bullet');
export const savePersona = p => kv.set(pkey(p.name, p.cls), p);
export const loadPersona = (name, cls) => name ? kv.get(pkey(name, cls), null) : Promise.resolve(null);
export { K };
