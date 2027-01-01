// hypechess — what costs you the most rating points, read from your real games (AGPL-3.0-or-later)
// habits.js reads every move with both clocks and says what it cost. Here those costs become one value per skill:
// how many rating points it would be worth to do it as well as players rated 300 higher. With few games, the value leans on what is usual at your rating.
import { readAll, price, speedFor, loadHabits, chance } from '../habits.js';
import { kv, liveGames, sleep } from '../util.js';
import { replay } from '../chesslib.js';

export const SKILLS = { into: 'Moving into captures', hang: 'Leaving pieces hanging', mated: 'Allowing mate', free: 'Missing free pieces', long: 'Thinking too long', won: 'Slow moves when winning', quit: 'Resigning too early', tact: 'Missing tactics' };
export const SAFETY = ['into', 'hang', 'mated'], ELO = 6.95, PRIOR = 80; // PRIOR: the games' worth of weight the usual player of your rating gets

// one stretch of games (newest first) against players 300 points higher → { value: { skill: { pts, sure, n, per } }, n, r }
export function worth(A, from = 0, to = 500, goal = 0) {
  const p0 = price(A, { from, to, goal: goal || 1500 }); if (!p0) return null;
  const aim = goal || Math.min(2800, p0.r + 300), p = goal ? p0 : price(A, { from, to, goal: aim }), value = {};
  for (const x of p.list) { const c = (x.cost * p.n + x.peer * PRIOR) / (p.n + PRIOR); value[x.k] = { pts: (c - x.goal) * ELO, sure: Math.max(3, x.sure * p.n / (p.n + PRIOR)), n: x.times, per: x.n }; }
  return { value, n: p.n, r: p.r, goal: aim };
}
// the one number: rating points that unsafe moves cost you in your last 200 games
export const number = (A, from = 0, to = 200, goal = 0) => { const w = worth(A, from, to, goal); return w ? -Math.round(SAFETY.reduce((a, k) => a + w.value[k].pts, 0)) : null; };

export async function diagnose(id, games, o = {}) {
  const L = games.slice().sort((a, b) => b.end - a.end), sp = speedFor(L), A = await readAll(id, L, sp, o); if (!A.list.length) return { A, sp, n: 0 };
  const w = worth(A); return { A, sp, n: A.list.length, rating: w.r, goal: w.goal, value: w.value, score: number(A, 0, 200, w.goal) };
}

// ---------- what an engine sees and simple counting does not: forks, pins, quiet blows ----------
// Runs on the side while you train, newest games first. Each game once. 5,000 positions a move are enough to see a tactic.
const LOSS = .2, K = id => 'deep:' + id.toLowerCase();
export async function deep(id, A, eng, { max = 120, stop = () => false, evals = null } = {}) {
  const H = await loadHabits(), have = await kv.get(K(id), {}); let fresh = 0;
  for (const { g } of A.list.slice(0, max)) {
    if (have[g.id] !== undefined) continue; if (stop()) break;
    const out = [], base = parseInt(g.tc, 10), { fens, uci } = replay(g), me = g.c === 'w' ? 0 : 1, sign = me ? -1 : 1, E = evals && evals.get(g.id), cp = [];
    const at = async i => { // the score for you in pawns
      if (E && E.ev[i] != null) return [sign * E.ev[i] / 100, E.bm[i]];
      if (cp[i]) return cp[i]; while (liveGames.n > 0) await sleep(800);
      const r = await eng.go(fens[i], { nodes: 5000 }), mine = i % 2 === me ? 1 : -1, t = r.top; return (cp[i] = [t ? mine * (t.mate != null ? (t.mate > 0 ? 99 : -99) : t.cp / 100) : 0, r.best]); };
    for (let i = me; i < uci.length; i += 2) {
      const t = i > 1 ? g.clk[i - 2] : base, o = i > 0 ? g.clk[i - 1] : base, t1 = g.clk[i]; if (t == null || o == null || t1 == null || t < base * .08 || i < 8) continue; if (stop()) return have;
      const [a, best] = await at(i), p = chance(H, A.sp, base, a, t, o); if (p < .15 || p > .97) continue;
      const [b] = await at(i + 1), cost = p - chance(H, A.sp, base, b, t, o); if (cost >= LOSS && best && best !== uci[i]) out.push([i, +cost.toFixed(3), best]);
    }
    if (stop()) return have; have[g.id] = out; if (++fresh % 5 === 0) await kv.set(K(id), have);
  }
  if (fresh) { const ids = new Set(A.list.map(({ g }) => g.id)); for (const k in have) if (!ids.has(k)) delete have[k]; await kv.set(K(id), have); }
  return have;
}
export const deepOf = id => kv.get(K(id), {});
