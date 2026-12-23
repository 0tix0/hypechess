// hypechess — clone v5: building a clone of one player from their games (AGPL-3.0-or-later)
//
// Four parts, each learned from the player's own games at this speed and each checked on their newest games,
// which the clone never sees while it is built:
//  1. Openings and habits (book5.js): their repertoire, their own rate of trying something new, their habits
//     when the opponent leaves their book.
//  2. Their level at each clock: Maia (a human-move model) is asked to play as a player of rating X with
//     randomness τ, with X and τ fitted separately for plenty of time / tight / scramble / last seconds — players
//     are often far weaker in a scramble than with time on the clock.
//  3. Their speed (time5.js): premoves, think times and rhythm, by clock.
//  4. The honest check: how often the clone picks their real move, how often it plays something they never
//     play, and how close its timing is, on their newest games.
// Hand-made "style" nudges and the old mistake multiplier are gone: measured on real players they made the
// clone LESS like the person (see the test bench in the repo's history).
import { Chess } from '../chesslib.js';
import { tick as pageTick, kv } from '../util.js';
import { MaiaOne, softmax, uciOf, entropy } from './maia.js';
import * as B5 from './book5.js';
import { fitTime } from './time5.js';
import { speedOf } from './persona.js';
import { moveFeatures, fitStyle, styled } from './features.js';
import { Look } from './look.js';

const IN_WORKER = typeof document === 'undefined';
const tick = IN_WORKER ? () => null : pageTick;
export const PERSONA5 = 6; // 6: looks ahead, level search not capped below their rating, thinks longer on hard moves, resigns
export const MAX_GAMES = 4000, MAX_AGE = 365 * 86400, MIN_GAMES = 20;
const usable = g => !g.init && g.san && g.san.length >= 8 && !String(g.tc).includes('/');
// a move that gives away q of the win chance is this much less likely (lam: how careful they are)
export const careful = (p, q, lam) => { if (!lam || !q) return p; const x = p.map((v, i) => v * Math.exp(-lam * q[i])), t = x.reduce((a, b) => a + b, 0) || 1; return x.map(v => v / t); };
export const cap = r => Math.max(100, Math.min(3100, r)); // the model has seen almost no humans above this
// mix in the slip share: e of the time, any legal move
export const withSlips = (p, e) => e ? p.map(x => (1 - e) * x + e / p.length) : p;
export const bucketOf = (left, base) => { const f = left / base; return f > 0.5 ? 0 : f > 0.2 ? 1 : f > 0.05 ? 2 : 3; };
function rng(s) { return () => { s = (s + 0x6d2b79f5) >>> 0; let t = Math.imul(s ^ (s >>> 15), s | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
const pickN = (a, n, r) => { a = a.slice(); for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(r() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a.slice(0, n); };

// the games a clone reads: this speed (newest 4,000, at most a year old) and their other speeds of the same year
export function gamesFor(games, cls) {
  const ok = games.filter(usable).sort((a, b) => a.end - b.end), newest = ok.length ? ok.at(-1).end : 0;
  const recent = ok.filter(g => newest - g.end <= MAX_AGE);
  const mine = recent.filter(g => speedOf(g) === cls).slice(-MAX_GAMES), from = mine.length ? mine[0].end : 0;
  return { mine, hist: recent.filter(g => speedOf(g) === cls ? g.end >= from : true) };
}

// moments (own moves) of games, from move text and clocks only: no board needed
export function momentsOf(games, tree) {
  const out = [];
  for (const g of games) {
    const base = +String(g.tc).split('+')[0], inc = +String(g.tc).split('+')[1] || 0, mine = g.c === 'w' ? 0 : 1, line = B5.lineOf(g);
    const clk = [base, base]; let prev = null, prev2 = null, opPrev = null;
    for (let i = 0; i < g.san.length; i++) {
      const side = i % 2, c = g.clk[i], s = g.san[i], spent = c == null ? null : Math.max(0, clk[side] - c + (i > 1 ? inc : 0));
      if (side === mine) {
        const ls = i ? g.san[i - 1] : '', dest = x => (x.replace(/[+#]$/, '').replace(/=[QRBN]$/, '').match(/[a-h][1-8]$/) || [''])[0];
        let book = false; if (i < line.keys.length && tree) { const n = tree[line.keys[i]], e = n && n[line.ucis[i]]; book = !!(e && e[1] >= 3); }
        if (spent != null && i >= 2) out.push({ clk: clk[side], opp: clk[1 - side], base, ply: i, prev, prev2, opPrev, inCheck: /[+#]$/.test(ls),
          recap: s.includes('x') && ls.includes('x') && dest(s) === dest(ls), capture: s.includes('x'), check: /[+#]$/.test(s), book, spent, end: g.end });
        prev2 = prev; prev = spent;
      } else opPrev = spent;
      if (c != null) clk[side] = c;
    }
  }
  return out;
}

// boards for sampled positions: each game replayed once. want(cheap) decides from {ply, key, clk, base} whether
// a position is needed before its legal moves are listed (listing moves is the slow part); maxPly stops early.
function positionsOf(g, want = null, maxPly = Infinity) {
  const out = [], ch = new Chess(), fens = [ch.fen()], mine = g.c === 'w' ? 0 : 1, base = +String(g.tc).split('+')[0], clk = [base, base];
  let prevMv = null; const n = Math.min(g.san.length, maxPly);
  for (let i = 0; i < n; i++) {
    const side = i % 2; let p = null;
    if (side === mine) {
      const c1 = g.clk[i], inc = +String(g.tc).split('+')[1] || 0;
      const cheap = { spent: c1 == null || i < 2 ? null : Math.max(0, clk[side] - c1 + inc), ply: i, key: B5.posKey(fens.at(-1)), clk: clk[side], base };
      if (!want || want(cheap)) {
        const moves = ch.moves({ verbose: true });
        p = { ...cheap, fen: fens.at(-1), g, last: prevMv && { to: prevMv.to, captured: prevMv.captured }, hist: fens.slice(-8), moves, ucis: moves.map(uciOf), sans: moves.map(m => m.san), after: moves.map(m => B5.posKey(m.after)),
          self: g.r || 1500, oppo: g.or || g.r || 1500, ctx: { op: i ? g.san[i - 1].replace(/[+#]/g, '') : '^', prev: i > 1 ? g.san[i - 2].replace(/[+#]/g, '') : '^', ply: i } };
      }
    }
    let mv; try { mv = ch.move(g.san[i]); } catch (e) { break; }
    if (p) { p.played = uciOf(mv); out.push(p); }
    fens.push(ch.fen()); prevMv = mv; const c = g.clk[i]; if (c != null) clk[side] = c;
  }
  return out;
}

// how they end lost games: the share they resign (instead of being mated or flagging)
function resignsOf(games) { const l = games.filter(g => g.s === 0 && ['resigned', 'checkmated', 'timeout'].includes(g.how)); return l.length < 15 ? 0.3 : +(l.filter(g => g.how === 'resigned').length / l.length).toFixed(2); }

export async function buildPersona5(name, games, onProgress = () => {}, { cls = 'bullet', M = MaiaOne, look = null } = {}) {
  const eye = look || new Look(2);
  try { return await build(name, games, onProgress, cls, M, eye); } finally { if (!look) eye.end(); }
}
async function build(name, games, onProgress, cls, M, eye) {
  const { mine, hist } = gamesFor(games, cls);
  if (mine.length < MIN_GAMES) throw new Error(`Only ${mine.length} ${cls} games found; need at least ${MIN_GAMES}.`);
  const loading = M.load(); loading.catch(() => {});
  const r = rng(mine.length * 7919 + mine.at(-1).end);
  const tcs = {}; for (const g of mine) tcs[g.tc] = (tcs[g.tc] || 0) + 1;
  // the time control they play NOW (players switch, e.g. from 1 min to 30 s): most common in their newest 300 games
  const recent = {}; for (const g of mine.slice(-300)) recent[g.tc] = (recent[g.tc] || 0) + 1;
  const tc = Object.entries(recent).sort((a, b) => b[1] - a[1])[0][0], who = { cls, tc };
  const rating = mine.slice(-30).reduce((s, g) => s + (g.r || 1500), 0) / Math.min(30, mine.length) | 0;
  // newest 12% of games: the honest check, never seen while fitting. Of the rest, the newest 10% choose the knobs.
  const cut = Math.floor(mine.length * 0.88), fitMine = mine.slice(0, cut), check = mine.slice(cut), cutEnd = check.length ? check[0].end : Infinity;
  const fitHist = hist.filter(g => g.end < cutEnd), vcut = fitMine[Math.floor(fitMine.length * 0.9)].end;
  const before = fitHist.filter(g => g.end < vcut), val = fitMine.filter(g => g.end >= vcut);
  onProgress('Reading their games…', 0.02); await tick();

  // ---- 1. openings: raw counts for the knob search ----
  const rawB = B5.collect(before, who), habitsB = B5.habitsOf(rawB), nuB = B5.noveltyRate(before.filter(g => speedOf(g) === cls));
  await loading;

  // ---- 2. their level at each clock (fit games, positions outside well-known book) ----
  onProgress('Finding their level', 0.06); await tick();
  const treeB = B5.weigh(rawB, 60);
  // low-clock moments are rare, so the fit scans more games for them (the last seconds decide many bullet games)
  const pool = [[], [], [], []], CAP = [100, 100, 140, 180]; // fewer probe positions: ~30% less model work, same fitted level within noise
  let gi = 0;
  for (const g of pickN(fitMine.slice(-1500), 400, r)) {
    if (pool.every((a, b) => a.length >= CAP[b] * 2)) break;
    if (++gi % 25 === 0) { onProgress('Finding their level', 0.06 + 0.04 * gi / 400); await tick(); }
    const want = c => { const n = treeB[c.key]; let A = 0; if (n) for (const e of Object.values(n)) A += e[1]; const b = bucketOf(c.clk, c.base); return A < 3 && pool[b].length < CAP[b] * 2; };
    for (const p of positionsOf(g, want)) if (p.moves.length > 1 && p.moves.length < 100) pool[bucketOf(p.clk, p.base)].push(p);
  }
  const byB = pool.map((a, b) => pickN(a, CAP[b], r));
  // what every move in these positions would have cost, their own included: how careful are they really?
  onProgress('Checking their mistakes', 0.08); { let k = 0; const all = byB.flat(); await Promise.all(all.map(async p => { const c = await eye.cost(p.fen, p.ucis); p.q = c.q; p.best = c.best; if (++k % 20 === 0) onProgress('Checking their mistakes', 0.08 + 0.06 * k / all.length); })); }
  const LS = [0, 2, 4, 7, 10, 14, 19, 26];
  const cal = byB.flat(), TS = [0.7, 0.85, 1, 1.15, 1.3, 1.5, 1.75, 2];
  const logitsAt = new Map(); // d → logits for every probed position (the style fit reuses them)
  const llAt = async (d, list) => { const out = await M.run(list.map(p => ({ hist: p.hist, self: cap(p.self + d), oppo: cap(p.oppo + d), moves: p.ucis })), (k, n) => onProgress(`Finding their level (${step + 1})`, 0.1 + Math.min(0.26, 0.04 * (step + k / n)))); out.forEach((o, i) => { const m = logitsAt.get(d) || logitsAt.set(d, new Map()).get(d); m.set(list[i], o.logits); }); return out.map((o, i) => TS.map(T => { const p = softmax(o.logits, T), y = list[i].ucis.indexOf(list[i].played); return LS.map(l => Math.log(careful(p, list[i].q, l)[y] + 1e-9)); })); };
  // coarse-to-fine over the rating offset; each clock level is refined only around its own best (the model work
  // is the slow part of the whole build, so no position is run at an offset its level doesn't need)
  const tried = [new Map(), new Map(), new Map(), new Map()]; let step = 0;
  const probe = async (d, bs) => {
    bs = bs.filter(b => byB[b].length && !tried[b].has(d)); if (!bs.length) return;
    const list = bs.flatMap(b => byB[b]), rows = await llAt(d, list); let k = 0;
    for (const b of bs) { tried[b].set(d, rows.slice(k, k + byB[b].length)); k += byB[b].length; }
    step++;
  };
  // chess.com ratings run several hundred points below the scale the model knows, so look well above their rating too
  for (const d of [-300, 150, 600]) await probe(d, [0, 1, 2, 3]);
  // slips: in the last seconds people also play moves a human-move model finds very unlikely (a hung piece, a
  // random shuffle to save time). e = share of such moves, fitted like the rest (likelihood on their own games).
  const ES = [0, 0.01, 0.03]; // (the look ahead explains most mistakes now, so pure randomness stays small)
  // ok(d, t, e): optional limit — less time never makes a human play better (lower or equal rating, equal or more
  // randomness, equal or more slips)
  const bestFor = (b, ok = () => true) => {
    let best = null; const list = byB[b]; if (!list.length) return null;
    for (const [d, rows] of tried[b]) for (let t = 0; t < TS.length; t++) for (let l = 0; l < LS.length; l++) for (const e of ES) {
      if (b < 2 && e || !ok(d, TS[t], e, LS[l])) continue;
      let s = 0; for (let i = 0; i < list.length; i++) s += Math.log((1 - e) * Math.exp(rows[i][t][l]) + e / list[i].ucis.length);
      s /= list.length; if (!best || s > best.ll) best = { d, t: TS[t], e, lam: LS[l], ll: s, n: list.length };
    }
    return best;
  };
  // one refinement pass (±150 around each clock level's best) instead of two: half the model work here, level within ±75
  for (const st of [225]) for (let b = 0; b < 4; b++) { const x = bestFor(b); if (x) { await probe(x.d - st, [b]); await probe(x.d + st, [b]); } }
  const level = [bestFor(0)];
  for (let b = 1; b < 4; b++) {
    const up = level[b - 1], x = bestFor(b, (d, t, e, l) => d <= up.d && t >= up.t && e >= up.e && l <= up.lam + 4);
    // too few positions at a clock level (or nothing fits the limit) → same as the level above
    level[b] = x && x.n >= 40 ? x : { ...up, n: x ? x.n : 0 };
  }
  // strength check: over all these positions together, the clone must give away as much as the real player does, no more
  {
    const P = []; for (let b = 0; b < 4; b++) for (const p of byB[b]) { const lg = logitsAt.get(level[b].d)?.get(p), y = p.ucis.indexOf(p.played); if (lg && y >= 0 && p.best > 0.08 && p.best < 0.97) P.push({ b, y, q: p.q, p: softmax(lg, level[b].t) }); }
    const real = P.reduce((a, x) => a + x.q[x.y], 0), gives = f => P.reduce((a, x) => a + careful(x.p, x.q, f(level[x.b].lam)).reduce((z, v, i) => z + v * x.q[i], 0), 0);
    let k = 0; if (P.length >= 80) while (k < 40 && gives(l => l + k) > real) k++; // extra care needed, the same at every clock
    for (const x of level) x.lam = +(x.lam + k).toFixed(1); level.real = P.length ? +(100 * real / P.length).toFixed(2) : null; level.mine = P.length ? +(100 * gives(l => l) / P.length).toFixed(2) : null;
  }
  // do they think longer when many moves look good? how much log(time) grows per unit of doubt
  let think = { k: 0, h: 1 };
  { const pts = []; byB[0].concat(byB[1]).forEach(p => { const lg = logitsAt.get(level[bucketOf(p.clk, p.base)].d)?.get(p); if (lg && p.spent > 0.25) pts.push([entropy(softmax(lg)), Math.log(p.spent)]); });
    if (pts.length > 60) { const mx = pts.reduce((a, x) => a + x[0], 0) / pts.length, my = pts.reduce((a, x) => a + x[1], 0) / pts.length; let xy = 0, xx = 0; for (const [x, y] of pts) { xy += (x - mx) * (y - my); xx += (x - mx) ** 2; } think = { k: +Math.max(0, Math.min(0.8, xy / (xx + 5))).toFixed(3), h: +mx.toFixed(3) }; } }
  const elo = level.map(x => cap(rating + x.d)), temp = level.map(x => x.t);
  // ---- 2b. their style: how their choices differ from a typical player at that level (more checks, more trades,
  // leaving pieces hanging …): small weights on simple move features, fitted on the same positions (L2 keeps them
  // near 0 when the data says little). On the test players this lowered the error on their newest games.
  onProgress('Learning their style', 0.37); await tick();
  const srows = [];
  for (let b = 0; b < 4; b++) for (const p of byB[b]) { const lg = logitsAt.get(level[b].d)?.get(p), y = p.ucis.indexOf(p.played); if (lg && y >= 0) srows.push({ F: moveFeatures(p.hist.at(-1), p.moves, p.ply, p.last), off: Array.from(lg), y }); }
  logitsAt.clear();
  const style = srows.length >= 200 ? await fitStyle(srows, { onTick: async f => { onProgress('Learning their style', 0.37 + 0.04 * f); await tick(); } }) : null;

  // ---- 1b. opening knobs on their newer games (val), with Maia at their fitted level ----
  onProgress('Learning their openings', 0.42); await tick();
  const vpos = []; for (const g of val) for (const p of positionsOf(g, null, B5.BOOK_PLIES)) vpos.push(p);
  const vs = pickN(vpos, 900, r), vout = await M.run(vs.map(p => { const b = bucketOf(p.clk, p.base); return { hist: p.hist, self: cap(p.self + level[b].d), oppo: cap(p.oppo + level[b].d), moves: p.ucis }; }), (d, n) => onProgress('Learning their openings', 0.42 + 0.18 * d / n));
  vs.forEach((p, i) => { p.pm = softmax(vout[i].logits, temp[bucketOf(p.clk, p.base)]); p.hb = B5.habitScores(habitsB, p.sans, p.ctx); p.seenAfter = p.after.map(k => rawB.seen.has(k) ? 1 : 0); p.y = p.ucis.indexOf(p.played); });
  const trees = Object.fromEntries([14, 30, 60, 120, 365].map(h => [h, B5.weigh(rawB, h)]));
  const nllOf = k => { const t = trees[k.h]; let s = 0; for (const p of vs) { if (p.y < 0) continue; const node = t[p.key]; s -= Math.log(B5.openingDistFast(k, { pm: p.pm, hb: p.hb, seenAfter: p.seenAfter, known: p.ucis.map(u => node && node[u] || null) })[p.y] + 1e-9); } return s; };
  const grid = { h: [14, 30, 60, 120, 365], alpha: [0.1, 0.3, 1, 3], a: [0, 0.3, 0.6, 1, 1.5, 2], b: [0, 0.5, 1, 1.5, 2.5] };
  let knobs = { h: 60, alpha: 1, a: 0.6, b: 0.5, nu: nuB }; knobs.nll = nllOf(knobs);
  for (let pass = 0; pass < 3; pass++) for (const [key, vals] of Object.entries(grid)) for (const v of vals) { const k = { ...knobs, [key]: v }; const n = nllOf(k); if (n < knobs.nll) knobs = { ...k, nll: n }; }
  await tick();

  // ---- 3. speed ----
  onProgress('Learning their speed', 0.62); await tick();
  const rawAll = B5.collect(hist, who), tree = B5.weigh(rawAll, knobs.h);
  const fitMoments = momentsOf(fitMine.slice(-3000), B5.weigh(B5.collect(fitHist, who), knobs.h)), timeFit = fitTime(fitMoments);

  // ---- 4. the honest check on the newest games (clone built WITHOUT them) ----
  onProgress('Checking it against their newest games', 0.7); await tick();
  const rawF = B5.collect(fitHist, who), Bf = { tree: B5.weigh(rawF, knobs.h), habits: B5.habitsOf(rawF), seen: rawF.seen, nu: B5.noveltyRate(fitHist.filter(g => speedOf(g) === cls)), ...knobs };
  const cpos = pickN(pickN(check, 60, r).flatMap(g => positionsOf(g, () => r() < 0.15)), 180, r); // the Match % on the card: 180 positions (about ±3%)
  const cout = await M.run(cpos.flatMap(p => { const b = bucketOf(p.clk, p.base); return [{ hist: p.hist, self: p.self, oppo: p.oppo, moves: p.ucis }, { hist: p.hist, self: cap(p.self + level[b].d), oppo: cap(p.oppo + level[b].d), moves: p.ucis }]; }), (d, n) => onProgress('Checking it against their newest games', 0.7 + 0.25 * d / n));
  await Promise.all(cpos.map(async p => { p.q = (await eye.cost(p.fen, p.ucis)).q; }));
  const c = { n: 0, maia1: 0, clone1: 0, maiaNll: 0, cloneNll: 0, openN: 0, open1: 0 };
  cpos.forEach((p, i) => {
    const y = p.ucis.indexOf(p.played); if (y < 0) return; const b = bucketOf(p.clk, p.base);
    const p0 = softmax(cout[2 * i].logits); let p1 = softmax(style ? styled(cout[2 * i + 1].logits, moveFeatures(p.hist.at(-1), p.moves, p.ply, p.last), style) : cout[2 * i + 1].logits, temp[b]);
    p1 = careful(p1, p.q, level[b].lam);
    if (p.ply < B5.BOOK_PLIES) p1 = B5.openingDist(Bf, p.key, p.ucis, p.sans, p1, p.ctx, p.after).p;
    p1 = withSlips(p1, level[b].e);
    const am = a => a.indexOf(Math.max(...a));
    c.n++; if (am(p0) === y) c.maia1++; if (am(p1) === y) c.clone1++; c.maiaNll -= Math.log(p0[y] + 1e-9); c.cloneNll -= Math.log(p1[y] + 1e-9);
    if (p.ply < B5.BOOK_PLIES) { c.openN++; if (am(p1) === y) c.open1++; }
  });
  const pct = (a, n) => n ? +(100 * a / n).toFixed(1) : null;
  const checkRes = { positions: c.n, maiaTop1: pct(c.maia1, c.n), cloneTop1: pct(c.clone1, c.n), openingTop1: pct(c.open1, c.openN), maiaNll: +(c.maiaNll / c.n).toFixed(3), cloneNll: +(c.cloneNll / c.n).toFixed(3) };

  // the saved clone uses ALL their games
  const nuAll = B5.noveltyRate(hist.filter(g => speedOf(g) === cls));
  const book = { tree, habits: B5.habitsOf(rawAll), seen: knobs.b > 0 ? [...rawAll.seen] : [], nu: nuAll, alpha: knobs.alpha, a: knobs.a, b: knobs.b, h: knobs.h };
  const time = fitTime(momentsOf(mine.slice(-3000), tree));
  // a plain summary of the real player for the card (their real games, not the model)
  const firsts = { w: {}, b: {} };
  for (const g of mine.slice(-1500)) { const k = g.c === 'w' ? g.san[0] : g.san[0] + ' ' + g.san[1]; if (k && !k.includes('undefined')) firsts[g.c][k] = (firsts[g.c][k] || 0) + 1; }
  const mo = momentsOf(mine.slice(-800), tree), med = a => { a = a.slice().sort((x, y) => x - y); return a.length ? +a[a.length >> 1].toFixed(2) : null; };
  const s = { games: mine.length, won: mine.filter(g => g.s === 1).length, lost: mine.filter(g => g.s === 0).length,
    flagWins: mine.filter(g => g.s === 1 && g.how === 'timeout').length, flagLosses: mine.filter(g => g.s === 0 && g.how === 'timeout').length, firsts,
    open: med(mo.filter(m => m.ply < 20).map(m => m.spent)), mid: med(mo.filter(m => m.ply >= 20 && m.clk / m.base > 0.2).map(m => m.spent)),
    low: med(mo.filter(m => m.clk / m.base <= 0.2).map(m => m.spent)), premove: mo.length ? +(mo.filter(m => m.spent <= 0.12).length / mo.length).toFixed(3) : 0 };
  onProgress('Done', 1);
  return { v: PERSONA5, name, cls, tc, tcs, built: Date.now(), games: mine.length, rating, elo, temp, level: level.map(x => ({ d: x.d, t: x.t, e: x.e, n: x.n, lam: x.lam })), loss: { real: level.real, mine: level.mine }, think, resign: resignsOf(mine), style,
    book, time, timeCheck: { n: timeFit.n, halfLife: timeFit.halfLife }, check: checkRes, stats: s };
}

const pkey = (name, cls) => 'persona:v' + PERSONA5 + ':' + name.toLowerCase() + ':' + (cls || 'bullet');
export const savePersona5 = p => kv.set(pkey(p.name, p.cls), p);
export const loadPersona5 = (name, cls) => name ? kv.get(pkey(name, cls), null) : Promise.resolve(null);
