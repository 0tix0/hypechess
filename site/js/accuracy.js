// hypechess — Accuracy, move labels and clock-aware practical evaluation (AGPL-3.0-or-later)
//
// 1. Accuracy: the average of e^(-3 x expected points lost) over a player's moves, put on a 0-100 scale. The constants are
//    fitted to the accuracy chess.com itself gave 142 sides of real bullet and blitz games: on games it had not seen, this
//    lands 4.3 points from chess.com's number on average (the Lichess formula: 10.4).
// 2. Move labels: chess.com-style bands on winning chance given away (Best / Excellent / Good /
//    Inaccuracy / Mistake / Blunder at 0 / 2 / 5 / 10 / 20%).
// 3. Practical eval (CES, "clock-aware expected score"): bullet is half decided by the clock, so the
//    board's winning chance is blended with each side's chance of flagging, using move-time models fitted
//    from the player's own games (and their opponents'). Practical loss = how much a move (including the
//    time it took) lowered that blended score. Clock-adjusted accuracy applies the Lichess formula to it.
import { spentArr } from './chesslib.js';

const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
export const winPct = cp => 50 + 50 * (2 / (1 + Math.exp(-0.00368208 * clamp(cp, -1000, 1000))) - 1);
export function moveAcc(before, after) {
  if (after >= before) return 100;
  return clamp(103.1668100711649 * Math.exp(-0.04354415386753951 * (before - after)) - 3.166924740191411 + 1, 0, 100);
}
const std = xs => { const m = xs.reduce((a, b) => a + b, 0) / xs.length; return Math.sqrt(xs.reduce((a, b) => a + (b - m) ** 2, 0) / xs.length); };
function aggregate(list) { // [[accuracy, weight]]
  if (!list.length) return null;
  const wsum = list.reduce((a, [, w]) => a + w, 0);
  const weighted = list.reduce((a, [x, w]) => a + x * w, 0) / wsum;
  const harmonic = list.length / list.reduce((a, [x]) => a + 1 / Math.max(x, 0.5), 0);
  return (weighted + harmonic) / 2;
}
// win% series (white POV, 0–100) → {w, b} game accuracy
export function accuracyFromWin(wp, whiteFirst = true) {
  if (wp.length < 2) return { w: null, b: null };
  const ws = clamp(Math.floor((wp.length - 1) / 10), 2, 8);
  const windows = [];
  for (let i = 0; i < Math.min(ws, wp.length) - 2; i++) windows.push(wp.slice(0, ws));
  for (let i = 0; i + ws <= wp.length; i++) windows.push(wp.slice(i, i + ws));
  const acc = { w: [], b: [] };
  for (let i = 0; i + 1 < wp.length; i++) {
    const white = (i % 2 === 0) === whiteFirst;
    const a = white ? moveAcc(wp[i], wp[i + 1]) : moveAcc(100 - wp[i], 100 - wp[i + 1]);
    acc[white ? 'w' : 'b'].push([a, clamp(windows[i] ? std(windows[i]) : 1, 0.5, 12)]);
  }
  return { w: aggregate(acc.w), b: aggregate(acc.b) };
}
export const SLOPE = 0.0031; // how steeply centipawns turn into points at club level (fitted with the accuracy)
export const slopeFor = r => !r ? SLOPE : clamp(SLOPE + (r - 1700) / 600 * 0.00058, SLOPE, 0.004);
export function accuracyOf(losses) { if (!losses.length) return null; const m = losses.reduce((a, l) => a + Math.exp(-3 * Math.max(0, l)), 0) / losses.length; return clamp(100 - 285.4 * (1 - m), 5, 100); }
export function gameAccuracy(ev, whiteFirst = true) {
  const w = ev.map(cp => 1 / (1 + Math.exp(-SLOPE * clamp(cp, -1500, 1500)))), L = { w: [], b: [] };
  for (let i = 0; i + 1 < w.length; i++) { const white = (i % 2 === 0) === whiteFirst; L[white ? 'w' : 'b'].push(Math.max(0, white ? w[i] - w[i + 1] : w[i + 1] - w[i])); }
  return { w: accuracyOf(L.w), b: accuracyOf(L.b) };
}

// chess.com-style labels on winning chance lost (0–1)
export function label(m) {
  const l = m.loss;
  if (m.tags && m.tags.includes('missedMate') && l >= 0.1) return ['miss', 'Missed mate'];
  if (l >= 0.2) return ['blunder', 'Blunder'];
  if (l >= 0.1) return ['mistake', 'Mistake'];
  if (l >= 0.05) return ['inacc', 'Inaccuracy'];
  if (m.best && m.best === m.uci) return ['best', 'Best'];
  if (l < 0.02) return ['excellent', 'Excellent'];
  return ['good', 'Good'];
}

// ---------- clock model ----------
// Seconds per move by clock bucket (share of the base time left: >50%, 20–50%, <20%), for the player and
// their opponents, plus how long their games run. Fitted from whatever games are loaded.
const BUCKET = f => (f > 0.5 ? 0 : f > 0.2 ? 1 : 2);
export function clockModel(games) {
  const acc = { me: [[], [], []], op: [[], [], []] }; const lens = [];
  for (const g of games) {
    const base = +String(g.tc).split('+')[0]; if (!base || !g.clk || !g.san) continue;
    const sp = spentArr(g); const mine = g.c === 'w' ? 0 : 1; lens.push(Math.ceil(g.san.length / 2));
    for (let i = 2; i < g.san.length; i++) {
      const s = sp[i]; if (s == null || s < 0 || s > base) continue;
      const left = (g.clk[i] ?? 0) + s;
      (i % 2 === mine ? acc.me : acc.op)[BUCKET(left / base)].push(s);
    }
  }
  const fit = l => l.length >= 30 ? { mu: l.reduce((a, b) => a + b, 0) / l.length, sd: Math.max(0.05, std(l)) } : null;
  lens.sort((a, b) => a - b);
  return { me: acc.me.map(fit), op: acc.op.map(fit), L75: lens.length ? lens[Math.floor(lens.length * 0.75)] : 40 };
}
const erf = x => { const t = 1 / (1 + 0.3275911 * Math.abs(x)); const y = 1 - (((((1.061405429 * t - 1.453152027) * t) + 1.421413741) * t - 0.284496736) * t + 0.254829592) * t * Math.exp(-x * x); return x >= 0 ? y : -y; };
const Phi = z => 0.5 * (1 + erf(z / Math.SQRT2));
// chance this side runs out of time before the game ends
export function flagChance(t, base, fullmove, model, side) {
  if (!base || t == null) return 0;
  const fit = (model && model[side] && model[side][BUCKET(t / base)]) || { mu: base * 0.02, sd: base * 0.016 };
  const M = Math.max(6, ((model && model.L75) || 40) - fullmove + 4);
  return clamp(1 - Phi((t - M * fit.mu) / (Math.sqrt(M) * fit.sd)), 0, 1);
}
// clock-aware expected score for "me" (0–1)
export function ces(ep, tMe, tOp, fullmove, base, model, { meMates = true, opMates = true } = {}) {
  const ps = flagChance(tMe, base, fullmove, model, 'me'), po = flagChance(tOp, base, fullmove, model, 'op');
  const fs = ps * (1 - po) + 0.5 * ps * po, fo = po * (1 - ps) + 0.5 * ps * po;
  return (1 - fs - fo) * ep + fo * (meMates ? 1 : 0.5) + fs * (opMates ? 0 : 0.5);
}
// add practical values to an analysed game (from chesslib.analyse) and return clock-adjusted accuracy
export function practical(g, a, model) {
  const base = +String(g.tc).split('+')[0];
  if (!base || !a || !a.moves.length) return null;
  const series = [];
  for (const m of a.moves) {
    if (m.myClk == null || m.opClk == null) continue;
    const after = m.myClk - (m.spent ?? 0);
    m.cesB = ces(m.before, m.myClk, m.opClk, m.n, base, model);
    m.cesA = ces(m.after, Math.max(0, after), m.opClk, m.n, base, model);
    m.lPrac = Math.max(0, m.cesB - m.cesA);
    m.flagRisk = flagChance(Math.max(0, after), base, m.n, model, 'me') - flagChance(m.myClk, base, m.n, model, 'me') >= 0.15;
    series.push([moveAcc(100 * m.cesB, 100 * m.cesA), 1]);
  }
  return aggregate(series);
}
// the single most useful thing to fix: the biggest practical loss that was findable (not a premove
// gamble in a lost position), preferring real blunders
export const oneFix = a => fixes(a, 1)[0] || null;
export function fixes(a, n = 3) {
  if (!a) return [];
  const c = a.moves.filter(m => m.loss >= 0.1 && m.best && m.best !== m.uci && m.before > 0.15 && m.n > 3);
  c.sort((x, y) => (y.lPrac ?? y.loss) + y.loss - ((x.lPrac ?? x.loss) + x.loss));
  return c.slice(0, n).sort((x, y) => x.n - y.n);
}
