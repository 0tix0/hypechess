// hypechess — clone v5: how long THIS player takes over a move (AGPL-3.0-or-later)
//
// Learned from their own games at this speed, as two small models:
//  1. Premove or not: the chance their move is instant (chess.com records a premove as 0.1 s), from their clock,
//     their clock lead, the stage, whether it is a recapture / book move / check, whether the opponent just moved
//     instantly, and how fast their own last moves were (premoves come in bursts).
//  2. Otherwise, how long: log(seconds) from the same things, plus the time of their last two moves (rhythm: a
//     burst of fast moves, then a long think). The spread around that is copied from their real moves at the
//     same clock level (plenty / tight / scramble / last seconds), so the shape is theirs, not a bell curve.
// The time is drawn AFTER the move is chosen, because what kind of move it is changes how long it takes.
export const REGIME = f => f > 0.5 ? 0 : f > 0.2 ? 1 : f > 0.05 ? 2 : 3;
const PRE = 0.12; // at or under this many seconds a move was premoved

// one moment → features. m: {clk, opp, base, ply, prev, prev2, opPrev, inCheck, recap, capture, check, book}
export function feat(m) {
  const fr = m.clk / m.base, lp = x => x == null ? 0 : Math.log(x + 0.05);
  return [1, Math.log(m.clk + 0.2), fr, fr * fr, Math.log(m.ply + 1), lp(m.prev), m.prev == null ? 1 : 0, lp(m.prev2), m.prev2 == null ? 1 : 0,
    m.prev != null && m.prev <= PRE ? 1 : 0, Math.max(-1, Math.min(1, (m.clk - m.opp) / m.base)), m.inCheck ? 1 : 0, m.recap ? 1 : 0, m.capture ? 1 : 0, m.check ? 1 : 0,
    m.book ? 1 : 0, m.opPrev != null && m.opPrev <= PRE ? 1 : 0, Math.log(m.base),
    // each clock level gets its own baseline (behaviour changes in steps, not in a straight line), and the
    // pull of a premove burst is stronger the less time is left
    ...[1, 2, 3].map(k => REGIME(fr) === k ? 1 : 0), (m.prev != null && m.prev <= PRE ? 1 : 0) * (1 - Math.min(1, fr)),
    // in the last seconds, how close to zero matters a lot more (at 1 s almost everything is premoved)
    ...[2, 3].map(k => REGIME(fr) === k ? Math.log(m.clk + 0.2) : 0)];
}
const D = 24;

// moments: [{…feat fields, spent, end}] (own moves, ply ≥ 2, real clock times), oldest first.
// Players change (more premoves as they get faster), so newer games count more: the half-life is picked on the
// newest 15% of these moments, then the model is refitted on all of them with that half-life.
export function fitTime(moments, halfLives = [10, 30, 90, 400]) {
  const cut = Math.floor(moments.length * 0.85), older = moments.slice(0, cut), newer = moments.slice(cut);
  let best = null;
  if (newer.length >= 200 && older.length >= 500) for (const h of halfLives) {
    const T = fitWeighted(older, h), ll = logLik(T, newer);
    if (!best || ll > best.ll) best = { h, ll };
  }
  const T = fitWeighted(moments, best ? best.h : 30);
  return { ...T, halfLife: best ? best.h : 30 };
}
function fitWeighted(moments, halfLife) {
  const X = moments.map(feat), pre = moments.map(m => m.spent <= PRE ? 1 : 0), newest = moments.at(-1).end || 0;
  const W0 = moments.map(m => 0.5 ** (Math.max(0, newest - (m.end || newest)) / 86400 / halfLife));
  // scale the weights so they add up to the effective number of moves (Kish): otherwise a short half-life leaves
  // tiny weights and the ridge penalty flattens everything — e.g. how premove-heavy the last seconds are
  const s1 = W0.reduce((a, w) => a + w, 0), s2 = W0.reduce((a, w) => a + w * w, 0), k = s1 / s2, W = W0.map(w => w * k);
  const wPre = logistic(X, pre, W, 1);
  const idx = moments.map((m, i) => i).filter(i => !pre[i]);
  const wLen = ridge(idx.map(i => X[i]), idx.map(i => Math.log(moments[i].spent)), idx.map(i => W[i]), 1);
  // the spread: real residuals at each clock level, from the more recent half (recent shape), kept as a sorted sample
  const res = [[], [], [], []], from = newest - 2 * halfLife * 86400;
  for (const i of idx) { const m = moments[i]; if ((m.end || newest) < from && res[REGIME(m.clk / m.base)].length > 300) continue; res[REGIME(m.clk / m.base)].push(+(Math.log(m.spent) - dot(wLen, X[i])).toFixed(3)); }
  const pool = res.map(r => thin((r.length >= 30 ? r : res.flat()).sort((a, b) => a - b), 400));
  return { v: 2, wPre: round(wPre), wLen: round(wLen), pool, n: moments.length };
}
// how well a model predicts real times: premove or not, then the length (Gaussian on log seconds)
function logLik(T, moments) {
  let s = 0; const sd = Math.max(0.2, Math.sqrt(T.pool.flat().reduce((a, e) => a + e * e, 0) / Math.max(1, T.pool.flat().length)));
  for (const m of moments) { const x = feat(m), p = Math.min(0.999, Math.max(0.001, sig(dot(T.wPre, x))));
    if (m.spent <= PRE) s += Math.log(p); else { const z = (Math.log(m.spent) - dot(T.wLen, x)) / sd; s += Math.log(1 - p) - 0.5 * z * z - Math.log(sd); } }
  return s / moments.length;
}
// draw a time for one moment (seconds). premovable: whether this move could have been queued in advance.
// bal: { rate: the player's real share of instant moves, n: moves so far, k: instant ones }. Each instant move makes the next one likelier, and
// left alone that ran away (a Hikaru blitz clone premoved 69% of its late moves, the real one 13%), so the odds are pulled back to the real share.
export function drawTime5(T, m, rnd, premovable = true, bal = null) {
  const x = feat(m);
  let pPre = sig(dot(T.wPre, x));
  if (bal && bal.rate != null) { const f = ((bal.rate * (bal.n + 6) + 0.05) / (bal.k + bal.rate * 6 + 0.05)) ** 2; pPre = Math.min(pPre * Math.min(1, f), Math.max(0.03, 3.5 * bal.rate, m.clk < 10 ? 0.85 : 0)); }
  // the "instant" share is learned from their real games, checks included (in a scramble ~40% of check replies
  // come in ≤0.1 s). A move that couldn't be queued in advance is a lightning click, not a true premove.
  if (rnd() < pPre) return premovable ? 0.1 : 0.1 + 0.04 * rnd(); // a premove costs exactly 0.1 s here, as on chess.com
  const pool = T.pool[REGIME(m.clk / m.base)], e = pool[Math.floor(rnd() * pool.length)] || 0;
  const s = Math.max(PRE + 0.01, Math.exp(dot(T.wLen, x) + e)); // the length part was fitted on moves slower than "instant"
  return Math.max(0.05, Math.min(s, Math.max(0.05, m.clk - 0.05)));
}

// ---- small fitting tools ----
const dot = (w, x) => { let s = 0; for (let i = 0; i < x.length; i++) s += w[i] * x[i]; return s; };
const sig = z => 1 / (1 + Math.exp(-z));
const round = w => w.map(v => +v.toFixed(4));
const thin = (a, n) => a.length <= n ? a : Array.from({ length: n }, (_, i) => a[Math.floor((i + 0.5) * a.length / n)]);
function ridge(X, y, W, lam) {
  const A = Array.from({ length: D }, () => new Float64Array(D)), b = new Float64Array(D);
  X.forEach((x, n) => { const w = W[n]; for (let i = 0; i < D; i++) { b[i] += w * x[i] * y[n]; for (let j = 0; j < D; j++) A[i][j] += w * x[i] * x[j]; } });
  for (let i = 1; i < D; i++) A[i][i] += lam; A[0][0] += 1e-6;
  return solve(A, b);
}
function logistic(X, y, W, lam) { // Newton steps
  let w = new Float64Array(D); const p0 = Math.min(0.99, Math.max(0.01, y.reduce((a, b) => a + b, 0) / y.length)); w[0] = Math.log(p0 / (1 - p0));
  for (let it = 0; it < 12; it++) {
    const H = Array.from({ length: D }, () => new Float64Array(D)), g = new Float64Array(D);
    X.forEach((x, n) => { const p = sig(dot(w, x)), r = W[n] * p * (1 - p); for (let i = 0; i < D; i++) { g[i] += W[n] * (p - y[n]) * x[i]; for (let j = 0; j < D; j++) H[i][j] += r * x[i] * x[j]; } });
    for (let i = 1; i < D; i++) { H[i][i] += lam; g[i] += lam * w[i]; } H[0][0] += 1e-6;
    const step = solve(H, g); let big = 0; for (let i = 0; i < D; i++) { w[i] -= step[i]; big = Math.max(big, Math.abs(step[i])); }
    if (big < 1e-5) break;
  }
  return Array.from(w);
}
function solve(A, b) { // Gaussian elimination with pivoting
  const n = b.length, M = A.map((r, i) => [...r, b[i]]);
  for (let c = 0; c < n; c++) {
    let p = c; for (let r = c + 1; r < n; r++) if (Math.abs(M[r][c]) > Math.abs(M[p][c])) p = r;
    [M[c], M[p]] = [M[p], M[c]]; const d = M[c][c] || 1e-12;
    for (let r = 0; r < n; r++) if (r !== c) { const f = M[r][c] / d; if (f) for (let k = c; k <= n; k++) M[r][k] -= f * M[c][k]; }
  }
  return M.map((r, i) => r[n] / (r[i] || 1e-12));
}
