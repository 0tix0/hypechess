// hypechess — the stats players care about, in standard terms (AGPL-3.0-or-later)
// One number + one comparison each. Engine-based numbers need analysed games; the rest work on any.
import { spentArr, precise, replay } from './chesslib.js';
import { gameAccuracy, practical, clockModel, moveAcc } from './accuracy.js';
import { openingNameSync } from './openingbook.js';

const pct = (a, b) => (b ? (100 * a) / b : null);
const score = l => (l.length ? (100 * l.reduce((a, g) => a + g.s, 0)) / l.length : null);
const mean = l => (l.length ? l.reduce((a, b) => a + b, 0) / l.length : null);
const base = g => +String(g.tc).split('+')[0] || 0;
// Wilson interval for a score share (draws count half)
function wilson(p, n, z = 1.64) { if (!n) return [0, 1]; const d = 1 + z * z / n, c = p + z * z / (2 * n), m = z * Math.sqrt(p * (1 - p) / n + z * z / (4 * n * n)); return [(c - m) / d, (c + m) / d]; }

// per-game clock facts: lowest own clock, did both clocks get low together
function clockFacts(g) {
  const b = base(g); if (!b || !g.clk) return null;
  const mine = g.c === 'w' ? 0 : 1; let minMe = b, minOp = b, last = [b, b], both = false;
  for (let i = 0; i < g.san.length; i++) { const c = g.clk[i]; if (c == null) continue; last[i % 2] = c; if (i % 2 === mine) minMe = Math.min(minMe, c); else minOp = Math.min(minOp, c); if (last[0] < b * 0.15 && last[1] < b * 0.15) both = true; }
  return { trouble: minMe < b * 0.1, oppTrouble: minOp < b * 0.1, scramble: both };
}

export function coreStats(G, pairs, evals, openings) {
  const n = G.length; if (!n) return null;
  const rated = G.filter(g => g.rated && g.r);
  const now = rated.at(-1)?.r ?? null, monthAgo = rated.filter(g => g.end < (G.at(-1).end - 30 * 864e2)).at(-1)?.r ?? rated[0]?.r ?? null;
  const losses = G.filter(g => g.s === 0), wins = G.filter(g => g.s === 1);
  const cf = G.map(g => [g, clockFacts(g)]).filter(([, f]) => f);
  const scr = cf.filter(([, f]) => f.scramble).map(([g]) => g);
  // tilt: games started right after a loss (previous game ended < 5 min earlier) vs the rest
  const afterLoss = [], other = [];
  for (let i = 1; i < G.length; i++) (G[i - 1].s === 0 && G[i].end - G[i - 1].end < 300 ? afterLoss : other).push(G[i]);
  const out = {
    n, score: score(G), rating: now, ratingDelta: now != null && monthAgo != null ? now - monthAgo : null,
    timeTrouble: pct(cf.filter(([, f]) => f.trouble).length, cf.length), oppTimeTrouble: pct(cf.filter(([, f]) => f.oppTrouble).length, cf.length),
    flagLoss: pct(losses.filter(g => g.how === 'timeout').length, losses.length), flagWin: pct(wins.filter(g => g.how === 'timeout').length, wins.length),
    scramble: score(scr), scrambleN: scr.length,
    tilt: afterLoss.length >= 20 ? score(afterLoss) - score(other) : null, tiltN: afterLoss.length,
  };
  // opening time: clock after your 10th move vs opponents'
  const at10 = G.filter(g => g.clk && g.san.length >= 20).map(g => { const i = g.c === 'w' ? 18 : 19; return [g.clk[i], g.clk[g.c === 'w' ? 19 : 18], base(g)]; }).filter(x => x[0] != null && x[1] != null);
  out.openingTime = at10.length ? mean(at10.map(x => x[2] - x[0])) : null; out.oppOpeningTime = at10.length ? mean(at10.map(x => x[2] - x[1])) : null;
  // openings by name (needs the opening list)
  if (openings) {
    const by = {};
    for (const g of G.slice(-1500)) { if (!g.san || g.san.length < 6) continue; const { fens } = replay({ ...g, san: g.san.slice(0, 16) }); const o = openingNameSync(fens, openings); if (!o) continue; const k = (g.c === 'w' ? 'White · ' : 'Black · ') + o.name.split(':')[0]; (by[k] ||= []).push(g); }
    const rows = Object.entries(by).filter(([, l]) => l.length >= 15).map(([k, l]) => { const s = score(l) / 100; const [lo, hi] = wilson(s, l.length); return { k, n: l.length, score: s * 100, lo, hi }; });
    out.nemesis = rows.slice().sort((a, b) => a.hi - b.hi).slice(0, 5);
    out.best = rows.slice().sort((a, b) => b.lo - a.lo).slice(0, 5);
  }
  // engine-based
  if (pairs && pairs.length) {
    const model = clockModel(G);
    const recent = pairs.slice(-250);
    const accs = [], pracs = [];
    for (const [g, a] of recent) {
      const e = evals.get(g.id); if (!e) continue;
      const ac = gameAccuracy(e.ev, !(g.init && g.init.split(' ')[1] === 'b'))[g.c];
      if (ac != null) accs.push(ac);
      const p = practical(g, a, model); if (p != null) pracs.push(p);
    }
    const moves = pairs.flatMap(([g, a]) => a.moves.map(m => ({ ...m, g })));
    const pre = moves.filter(m => precise(m.g) && m.spent != null && m.spent <= 0.1 && m.n > 3);
    const buckets = [['under 0.3s', 0, 0.3], ['0.3–1s', 0.3, 1], ['1–3s', 1, 3], ['3s+', 3, 999]].map(([k, lo, hi]) => {
      const l = moves.filter(m => m.spent != null && m.spent >= lo && m.spent < hi && m.n > 3); return { k, n: l.length, v: mean(l.map(m => moveAcc(100 * m.before, 100 * m.after))) }; });
    Object.assign(out, {
      analysed: pairs.length, accuracy: mean(accs), accuracyClock: mean(pracs),
      blunders: moves.filter(m => m.loss >= 0.2).length / pairs.length, mistakes: moves.filter(m => m.loss >= 0.1 && m.loss < 0.2).length / pairs.length,
      conversion: score(pairs.filter(([, a]) => a.peak5 >= 0.8).map(([g]) => g)), conversionN: pairs.filter(([, a]) => a.peak5 >= 0.8).length,
      comebacks: score(pairs.filter(([, a]) => a.moves.some(m => m.n > 5 && m.before <= 0.2)).map(([g]) => g)), comebacksN: pairs.filter(([, a]) => a.moves.some(m => m.n > 5 && m.before <= 0.2)).length,
      premoveAcc: pre.length >= 30 ? 100 - pct(pre.filter(m => m.loss >= 0.1).length, pre.length) : null, premoveN: pre.length,
      speed: buckets,
    });
  }
  return out;
}

// the three things most worth fixing, in plain words, each with a drill
export function fixes(C) {
  if (!C) return [];
  const f = [];
  if (C.blunders != null) f.push({ w: C.blunders / 1.2, t: `${C.blunders.toFixed(1)} blunders a game`, a: 'Train your own blunders', go: '#/train/fix' });
  if (C.flagLoss != null) f.push({ w: (C.flagLoss - 25) / 10, t: `${Math.round(C.flagLoss)}% of your losses are on time`, a: 'Play faster in won positions', go: '#/train/won' });
  if (C.conversion != null) f.push({ w: (80 - C.conversion) / 10, t: `You win ${Math.round(C.conversion)}% of winning positions`, a: 'Practise converting', go: '#/train/won' });
  if (C.openingTime != null && C.oppOpeningTime != null) f.push({ w: (C.openingTime - C.oppOpeningTime) / 0.8, t: `First 10 moves: ${C.openingTime.toFixed(1)}s (opponents ${C.oppOpeningTime.toFixed(1)}s)`, a: 'Speed up your openings', go: '#/train/speedrun' });
  if (C.tilt != null) f.push({ w: -C.tilt / 4, t: `Right after a loss you score ${C.tilt > 0 ? '+' : ''}${Math.round(C.tilt)} points vs usual`, a: C.tilt < -5 ? 'Take a short break after losses' : 'You handle losses well', go: '#/analysis/insights' });
  if (C.premoveAcc != null) f.push({ w: (92 - C.premoveAcc) / 3, t: `${Math.round(100 - C.premoveAcc)}% of your premoves are mistakes`, a: 'Check the last move before premoving', go: '#/train/recap' });
  return f.filter(x => x.w > 0).sort((a, b) => b.w - a.w).slice(0, 3);
}
