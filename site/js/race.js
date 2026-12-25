// Hypechess — racing the pace of a rated player: levels, what a move should cost, what a set was worth (AGPL-3.0-or-later)
// One scale everywhere: a set is worth the rating of the player who would have needed exactly as long as you, mistakes included.
// A mistake costs time, at the price it has in real games: before move 20 of a 30-second game a pawn is worth about 0.7 seconds.
import { kv, prefs } from './util.js';
import { loadPace, norm, stageNorm, invert, measure, leaks, KEYS, fits } from './pace.js';
import { myId, loadGames } from './blunders.js';

export const LINES = {
  open: 'Eight moves with each colour. Play the openings you know, fast, without blunders.',
  ans: 'They take, check or attack something. Reply as fast as you can.',
  mid: 'Keep moving. Any move that is not a mistake is good enough.',
  won: 'You are winning but short of time. Checkmate them or win on time.',
  low: 'Five seconds each. Do not lose on time.',
};
export const loadRace = async () => ({ st: {}, seen: {}, m: {}, ...(await kv.get('race', {})) }), saveRace = R => kv.set('race', R);
export const raceBase = () => +prefs.get('raceBase', 30), keyOf = (k, base) => k + (base === 60 ? 60 : '');
const clamp = (x, a, b) => Math.max(a, Math.min(b, x));

// ---------- your level in one part ----------
// Every set is a duel with a player of your level: win and the next one is a little better. One set says little, so a level moves slowly.
export function levelOf(R, k, base) { const s = R.st[keyOf(k, base)]; if (s) return s.r; const m = R.m[base]; return Math.round(clamp((m && (m[k] ?? m.r)) || 1200, 700, 2600)); }
// s: 0 … 1, how the duel went. v: what to remember of it (seconds ahead, or games won)
// log: the moves of a timed set. The very first set of someone we know nothing about places them: the rating of a player who needs exactly that long
export async function saveSet(k, base, s, v, log = null) {
  const R = await loadRace(), key = keyOf(k, base), was = levelOf(R, k, base), x = R.st[key] ||= { r: was, n: 0, runs: [] }, best = x.runs.length > 1 && v > Math.max(...x.runs.map(q => q.v));
  const blank = !x.n && !R.m[base]; if (blank && log && log.length) { const P = await loadPace(), used = log.reduce((a, m) => a + m.t, 0), gone = log.reduce((a, m) => a + (m.lost || 0), 0); x.r = Math.round(clamp(invert(r => log.reduce((a, m) => a + (m.free ? 0 : cost(P, base, r, m.part, m.kind)), 0) - gone * pawn(P, base, r), used), 600, 2600)); }
  else x.r = Math.round(clamp(x.r + (blank ? 700 : x.n < 4 ? 160 : 56) * (s - .5), 400, 3000)); x.n++; x.runs = [...x.runs, { at: Date.now(), v: +v.toFixed(1), r: x.r }].slice(-60); await saveRace(R); return { was, now: x.r, best };
}
export const duel = (ahead, n, base) => 1 / (1 + Math.exp(-ahead / (.09 * n * base / 30))); // seconds ahead over n moves → how clearly you won

// ---------- what a move costs a player of rating r: the time, and the usual slips ----------
const SEEN_COLD = { take: 'takeN', check: 'checkN', threat: 'threatN' }; // nobody can premove an answer to a move they haven't seen yet
export function cost(P, base, r, part, kind) {
  const slip = norm(P, base, 'slip', r) * norm(P, base, 'pawn', r);
  if (part === 'open') return norm(P, base, 'open', r) / 8 + slip * .5; if (part === 'ans') return norm(P, base, SEEN_COLD[kind], r) + slip; return norm(P, base, kind, r) + slip;
}
export const pawn = (P, base, r) => norm(P, base, 'pawn', r);
// how long a player of rating r takes in a scramble, ms
export function scrambleMs(P, r, left) { if (Math.random() < norm(P, 30, 'lowP', r)) return 100; const m = norm(P, 30, 'lowN', r), z = Math.sqrt(-2 * Math.log(1 - Math.random())) * Math.cos(2 * Math.PI * Math.random()); return 1000 * Math.min(Math.max(.16, m * Math.exp(.42 * z - .09)), Math.max(.3, left * 1.02)); }

// ---------- your real games, measured: kept so every page can use it at once ----------
export async function myClock(base = raceBase(), { onStatus } = {}) {
  const id = myId(); if (!id) return null; const [P, games] = await Promise.all([loadPace(), loadGames(id, onStatus)]), L = games.filter(g => fits(g, base)); if (L.length < 10) return { P, games, M: null, n: L.length };
  return { P, games, n: L.length, ...await gauge(P, L, base) };
}
// L: your games at this speed, newest first. The part of the clock that costs you most comes first in `leaks`
export async function gauge(P, L, base) {
  const M = measure(P, L.slice(0, 300), base), R = await loadRace(), now = Math.round(L.slice(0, 12).reduce((a, g) => a + (g.r || 0), 0) / Math.min(12, L.length)), goal = Math.min(2800, Math.round((now + 200) / 100) * 100), K = leaks(P, M, goal), m = { r: now, order: K.map(x => x.k) }; for (const x of K) m[x.k] = x.r;
  const old = L.slice(300, 600), was = old.length >= 100 ? measure(P, old, base) : null; if (JSON.stringify(R.m[base]) !== JSON.stringify(m)) { R.m[base] = m; await saveRace(R); } return { M, now, goal, leaks: K, was };
}
// the parts to train, weakest first; without games of yours, by what separates a 1500 from a 2100
export const orderOf = (R, base) => { const o = R.m[base] && R.m[base].order; return o && o.length ? [...o, ...KEYS.filter(k => !o.includes(k))] : ['mid', 'open', 'ans', 'won', 'low']; };
export { stageNorm };
