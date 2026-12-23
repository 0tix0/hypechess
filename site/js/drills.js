// Hypechess — the speed drills: what each one trains, how it is scored, your bests (AGPL-3.0-or-later)
// Built like an aim trainer: short runs, one skill each, restart at once. A run's raw number (moves per minute, seconds to
// mate) becomes a rating by comparing it with four reference points. Those are estimates for a 800 / 1500 / 2000 / 2500
// bullet player, worked out from mouse-speed research and the half second a move that 15 to 30 second chess allows.
import { kv } from './util.js';

export const SKILLS = { see: 'Seeing', react: 'Reacting', judge: 'Premoves', hands: 'Hands', clock: 'Clock' };
export const DRILLS = {
  hang: { name: 'Free pieces', skill: 'see', sec: 45, ref: [22, 34, 48, 63], unit: 'a minute', line: 'Click the piece that can be taken for free.' },
  check: { name: 'Checks', skill: 'see', sec: 30, ref: [15, 27, 40, 55], unit: 'a minute', line: 'There is a check. Give it.' },
  retake: { name: 'Take back', skill: 'react', sec: 30, ref: [32, 47, 60, 72], unit: 'a minute', line: 'They take. Take back.' },
  dodge: { name: 'Threats', skill: 'react', sec: 45, ref: [10, 18, 28, 40], unit: 'a minute', line: 'Their move threatens something. Play any move that loses nothing.' },
  premove: { name: 'Premove or not', skill: 'judge', sec: 45, ref: [14, 26, 38, 50], unit: 'a minute', line: 'They are about to move. Is this premove safe against everything?' },
  flow: { name: 'Think on their time', skill: 'judge', sec: 40, ref: [8, 20, 32, 45], unit: 'premoves', short: 'Get your next move in before theirs lands.', line: 'They take half a second a move. Have your next move in before they are done. Hanging a piece costs three.' },
  mouse: { name: 'Mouse', skill: 'hands', sec: 30, ref: [48, 66, 82, 98], unit: 'a minute', line: 'Move the piece to the marked square.' },
  opening: { name: 'First eight moves', skill: 'hands', ref: [9, 5.5, 3.5, 2.2], low: true, unit: 's', short: 'Your own opening, eight moves with each colour.', line: 'Play your own opening, eight moves with each colour. Premove. Losing a piece costs two seconds.' },
  finish: { name: 'Finishing', skill: 'clock', ref: [15, 10, 6.5, 4.2], low: true, unit: 's a mate', line: 'Mate the lone king three times. It answers instantly.' },
  scramble: { name: 'Scramble', skill: 'clock', sec: 10, ref: [8, 13, 19, 25], unit: 'moves', short: 'Ten seconds left. Keep moving, hang nothing.', line: 'Ten seconds on your clock, their moves are instant. Make moves, hang nothing.' },
};
const R = [800, 1500, 2000, 2500];
export function ratingOf(k, v) {
  if (v == null) return null; const d = DRILLS[k], x = d.low ? 1 / Math.max(0.5, v) : Math.max(0, v), r = d.ref.map(q => (d.low ? 1 / q : q));
  if (x <= r[0]) return Math.round(300 + 500 * x / r[0]); for (let i = 1; i < 4; i++) if (x <= r[i]) return Math.round(R[i - 1] + (R[i] - R[i - 1]) * (x - r[i - 1]) / (r[i] - r[i - 1]));
  return Math.min(3000, Math.round(2500 + 500 * (x - r[3]) / (r[3] - r[2])));
}
export const showValue = (k, v) => (v == null ? '–' : DRILLS[k].low ? `${v.toFixed(1)}${DRILLS[k].unit}` : `${Math.round(v)} ${DRILLS[k].unit}`);
export const loadRuns = () => kv.get('drills', {});
// what the positions in a drill have in common, so a slow spot can be named and trained more
const PC = { p: 'pawns', n: 'knights', b: 'bishops', r: 'rooks', q: 'queens', k: 'the king' };
export const SPOT = { hang: t => `spotting free ${PC[t]}`, retake: t => `taking back with ${PC[t]}`, check: t => (t === 'k' ? 'discovered checks' : `checks with ${PC[t]}`), mouse: t => (t === 'far' ? 'long moves' : 'short moves') };
// the slowest spot in this drill if it is clearly slower than the rest: { tag, ms, rest }
export function slowest(tags, min = 4) {
  const L = Object.entries(tags || {}).filter(x => x[1][0] >= min); if (L.length < 2) return null; const [t, [n, ms]] = L.sort((a, b) => b[1][1] / b[1][0] - a[1][1] / a[1][0])[0], o = L.slice(1), rest = o.reduce((a, x) => a + x[1][1], 0) / o.reduce((a, x) => a + x[1][0], 0);
  return ms / n > rest * 1.12 ? { tag: t, ms: ms / n, rest } : null;
}
export async function saveRun(k, run, tags = {}, missed = null) { const D = await loadRuns(), o = D[k] || { best: null, runs: [] }, rec = o.best == null || (DRILLS[k].low ? run.v < o.best : run.v > o.best); if (rec) o.best = run.v; o.runs = [...o.runs, run].slice(-30);
  o.tags ||= {}; for (const t in o.tags) o.tags[t] = o.tags[t].map(x => x * 0.85); for (const [t, [n, ms]] of Object.entries(tags)) { const c = o.tags[t] || [0, 0]; o.tags[t] = [c[0] + n, c[1] + ms]; } // older runs fade out
  if (missed) o.missed = missed.slice(-40); D[k] = o; await kv.set('drills', D); return { D, rec }; }
// a skill is the average of its drills; the overall rating is the harmonic mean, so the weakest skill holds it back
export function profile(D) {
  const S = {}; for (const [k, d] of Object.entries(DRILLS)) if (D[k] && D[k].best != null) (S[d.skill] ||= []).push(ratingOf(k, D[k].best));
  const skill = Object.fromEntries(Object.keys(SKILLS).map(s => [s, S[s] ? Math.round(S[s].reduce((a, b) => a + b, 0) / S[s].length) : null])), v = Object.values(skill), have = v.filter(x => x != null);
  return { skill, have: have.length, all: have.length === v.length ? Math.round(v.length / v.reduce((a, x) => a + 1 / x, 0)) : null };
}
// today's five minutes: warm up, the three that matter most, then your weakest skill and a clock drill
export function todaysSet(D) {
  const P = profile(D).skill, weak = Object.keys(DRILLS).filter(k => !['mouse', 'hang', 'retake', 'premove', 'finish', 'scramble'].includes(k)).sort((a, b) => (P[DRILLS[a].skill] ?? 0) - (P[DRILLS[b].skill] ?? 0))[0];
  const odd = new Date().getDate() % 2; return ['mouse', 'hang', 'retake', odd ? 'flow' : 'premove', weak, odd ? 'finish' : 'scramble'];
}

// ---------- the same five skills in your real games, from the clocks: this is what the training is for ----------
const med = a => (a.length ? a.sort((x, y) => x - y)[a.length >> 1] : null), dest = san => (/([a-h][1-8])(?=[=+#]|$)/.exec(san) || [])[1];
function measure(G, hung) {
  const take = [], open = []; let pre = 0, n = 0, lost = 0, flag = 0;
  for (const g of G) {
    const [base, inc] = String(g.tc).split('+').map(Number), me = g.c === 'w' ? 0 : 1; if (g.s === 0) { lost++; if (g.how === 'timeout') flag++; } if (!g.clk) continue; let last = base;
    for (let i = me; i < g.san.length; i += 2) { const c = g.clk[i]; if (c == null) break; const t = last - c + (i > 1 ? inc || 0 : 0); last = c; if (t < 0) continue; if (i > 3) { n++; if (t <= (g.site === 'lc' ? 0.05 : 0.11)) pre++; } if (i && g.san[i].includes('x') && g.san[i - 1].includes('x') && dest(g.san[i]) === dest(g.san[i - 1])) take.push(t); if (i >> 1 === 7) open.push(base - c); }
  }
  return { see: hung, react: take.length > 15 ? med(take) : null, judge: n > 200 ? 100 * pre / n : null, hands: open.length > 10 ? open.reduce((a, b) => a + b, 0) / open.length : null, clock: lost > 9 ? 100 * flag / lost : null };
}
const SHOW = { see: [v => v.toFixed(1), 'pieces hung a game'], react: [v => v.toFixed(1) + 's', 'to take back'], judge: [v => Math.round(v) + '%', 'of your moves premoved'], hands: [v => v.toFixed(1) + 's', 'for your first eight moves'], clock: [v => Math.round(v) + '%', 'of your losses on time'] };
const BETTER = { judge: 1 }; // for premoves more is better, for the rest less is
// the last 150 games at your fastest usual speed against the 150 before them
export function fromGames(games, B, groupOf) {
  const by = {}; for (const g of games) (by[groupOf(g.tc)] ||= []).push(g); const k = ['hyper', 'bullet', 'blitz'].find(x => (by[x] || []).length >= 25); if (!k) return null; const L = by[k];
  const hung = A => { const s = A.filter(g => B.done[g.id]); if (s.length < 10) return null; const id = new Set(s.map(g => g.id)); return B.cards.filter(c => id.has(c.gid) && c.why === 'hang').length / s.length; };
  const a = L.slice(0, 150), b = L.slice(150, 300), now = measure(a, hung(a)), old = b.length >= 60 ? measure(b, hung(b)) : {}, out = {};
  for (const s in SHOW) if (now[s] != null) { const [f, t] = SHOW[s], o = old[s], ch = o != null && f(o) !== f(now[s]); out[s] = { v: f(now[s]), t, was: ch ? f(o) : null, good: ch ? (now[s] > o) === !!BETTER[s] : null }; }
  return { group: k, n: a.length, out };
}
