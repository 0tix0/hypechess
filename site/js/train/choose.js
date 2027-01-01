// hypechess — what comes next (AGPL-3.0-or-later)
// Skills: each has an ability t; an item has a difficulty b; the chance of getting it right is 1 / (1 + e^(b - t)).
// The skill of the day is drawn by chance, weighted by what it is worth, how well it can still be learned and how much is left to learn.
// Within a skill come first the positions whose time has come, then new ones you will get right about four times in five.
import { recall } from './fsrs.js';
export const AIM = .82, chanceOf = (t, b) => 1 / (1 + Math.exp(b - t));
export const skill = (T, k) => (T.skills[k] ||= { t: 1.2, n: 0, e: .82 });
export function learn(T, k, b, ok) {
  const s = skill(T, k), p = chanceOf(s.t, b), step = Math.max(.08, .6 / (1 + s.n / 15)); s.t = +Math.max(-3, Math.min(5, s.t + step * ((ok ? 1 : 0) - p))).toFixed(3); s.e = +(s.e + .08 * ((ok ? 1 : 0) - s.e)).toFixed(3); s.n++;
}
const normal = () => Math.sqrt(-2 * Math.log(1 - Math.random())) * Math.cos(2 * Math.PI * Math.random());
// the skills in the order this session wants them. value: from diagnose.js
export function rank(T, value, pool) {
  return Object.keys(pool).filter(k => pool[k].length && !(T.control && T.control.k === k)).map(k => {
    const s = skill(T, k), v = value[k] || { pts: 12, sure: 10 }; return { k, s: Math.max(1, v.pts + v.sure * normal()) * (.6 + Math.min(1, 12 / (12 + s.n))) * (1.1 - chanceOf(s.t, .3)) };
  }).sort((a, b) => b.s - a.s);
}
// one skill is left alone for 300 games, to see whether the trained ones improve more than it does (log.js)
export function keepControl(T, value, games) {
  const n = games.length, c = T.control; if (c && games.filter(g => g.end * 1000 > c.at).length < 300) return;
  const L = ['free', 'long', 'won'].filter(k => value[k] && (!c || c.k !== k)).sort((a, b) => value[a].pts - value[b].pts); if (n >= 200 && L.length) T.control = { k: L[0], at: Date.now() }; // never the dearest one
}
// n items from a list: due ones first, the nearest to being forgotten in front; then new ones, near the right difficulty, dear and recent
export function take(T, list, k, n, used = new Set()) {
  const now = Date.now(), t = typeof k === 'string' ? skill(T, k).t : 0, due = [], fresh = [];
  list.forEach((x, i) => { if (used.has(x.key)) return; const m = T.items[x.key]; if (m) { if (m[2] <= now) due.push([recall(m, now), x]); } else fresh.push([Math.abs(chanceOf(t, x.b) - AIM) * 2 - (x.cost || 0) + i / list.length + .25 * Math.random(), x]); });
  const by = (a, b) => a[0] - b[0], D = due.sort(by).slice(0, Math.ceil(n * .6)), F = fresh.sort(by).slice(0, n - D.length), out = [...D, ...F].map(x => x[1]);
  if (out.length < n) { const have = new Set(out.map(x => x.key)); out.push(...list.filter(x => !have.has(x.key) && !used.has(x.key)).sort((a, b) => (T.items[a.key] || [0, 0, 0, 0])[3] - (T.items[b.key] || [0, 0, 0, 0])[3]).slice(0, n - out.length)); }
  out.forEach(x => used.add(x.key)); return out;
}
// the time for a safety check: a little less after every right answer, more after a wrong one, so that it settles where 82% are right
export function pace(T, ok, n) { const d = n < 25 ? 24 : 9; T.dead = Math.round(Math.max(500, Math.min(2600, T.dead + (ok ? -d : d * AIM / (1 - AIM))))); }
