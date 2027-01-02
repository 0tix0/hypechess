// Hypechess — getting a clone: kept here from before, ready-made, or learned now (AGPL-3.0-or-later)
// Used by the Clone page and by the Chair page, which needs the other player as they were on the day of a game.
import { syncPlayer, baseOf, nameOf, isLi } from '../data.js';
import { kv } from '../util.js';
import { loadPersona } from './persona6.js';
import { famousOf, famousPersona } from './famous.js';
import { SPEEDS, MIN_GAMES, speedCounts, trimForBuild } from './speeds.js';
export const speedOfTc = tc => { const [b, i = 0] = String(tc).split('+').map(Number), t = b + 40 * i; return t < 180 ? 'bullet' : t < 600 ? 'blitz' : 'rapid'; };
export const clockName = tc => { const b = baseOf(tc), i = +String(tc).split('+')[1] || 0; return (b < 60 ? b + ' sec' : +(b / 60).toFixed(1) + ' min') + (i ? ' +' + i : ''); };
// the speed a clone learns from: the one asked for, or the nearest one they play enough
const NEAR = { bullet: ['bullet', 'blitz', 'rapid'], blitz: ['blitz', 'bullet', 'rapid'], rapid: ['rapid', 'blitz', 'bullet'] };
export const sourceOf = (counts, s) => NEAR[s].find(x => counts[x].n >= MIN_GAMES) || null;
export const favourite = counts => Object.entries(Object.assign({}, ...SPEEDS.map(s => counts[s].tcs))).filter(([t]) => baseOf(t) <= 1800).sort((a, b) => b[1] - a[1]).map(x => x[0])[0];

// ---------- learning: one clone at a time, in its own worker. It goes on while you look at other pages of the site ----------
let job = null;
export function learn(id, cls, games, day = '') { // day: '@2026-08' for somebody as they were then; kept apart from the clone of today
  const key = (id + day).toLowerCase() + ':' + cls; if (job && job.key === key) return job; if (job) job.stop();
  const w = new Worker(new URL('./clone-build-worker.js', import.meta.url), { type: 'module' }), j = { key, f: 0, early: null, tell: () => {} }, end = () => { w.terminate(); if (job === j) job = null; };
  j.done = new Promise((res, rej) => {
    w.onmessage = e => { const m = e.data; if (m.t === 'progress') { j.f = m.f; j.tell(); } else if (m.t === 'early') { j.early = m.P; j.tell(); } else if (m.t === 'done') { end(); res(m.P); } else if (m.t === 'error') { end(); rej(new Error(m.error)); } };
    w.onerror = e => { e.preventDefault(); end(); rej(new Error('Learning from the games stopped. Try again.')); }; j.stop = () => { end(); rej(Object.assign(new Error('stopped'), { stopped: true })); };
  }); j.done.catch(() => {});
  w.postMessage({ name: id + day, cls, games: trimForBuild(games, cls), workers: Math.max(1, Math.min(4, (navigator.hardwareConcurrency || 2) - 2)), small: matchMedia('(pointer: coarse)').matches }); // one core stays free for the page, one for the clone you may already be playing
  return (job = j);
}

// ---------- a player as they were when a game was played ----------
// Today's clone does for a game of the last weeks (a ready-made one: of the last half year). For an older game only what they had played until then counts.
// show({ text, f, P }) is called while it learns; P is there as soon as it can play. → the finished clone
const DAY = 86400;
export async function cloneOn(id, tc, end, show = () => {}, here = () => true) {
  const want = speedOfTc(tc), now = Date.now() / 1000, gone = () => Object.assign(new Error('stopped'), { stopped: true }), few = () => new Error(`${nameOf(id)} has too few games to learn from. Sit on the other side.`);
  const fam = await famousOf(id).catch(() => null); if (!here()) throw gone();
  if (fam && now - end < 183 * DAY) { const src = sourceOf(Object.fromEntries(SPEEDS.map(s => [s, fam.speeds[s] || { n: 0, tcs: {} }])), want), P = src && await famousPersona(id, src).catch(() => null); if (!here()) throw gone(); if (P) return P; }
  const near = now - end < 45 * DAY, day = near ? '' : '@' + new Date(end * 1000).toISOString().slice(0, 7); for (const s of [want, ...SPEEDS.filter(x => x !== want)]) { const P = await loadPersona(id + day, s); if (!here()) throw gone(); if (P && (P.cls === want || P.only)) return P; }
  show({ text: 'Looking for their games', f: .02 }); const age = Math.ceil((now - end) / (30 * DAY)); let games = await syncPlayer(id, (t, f) => { if (here()) show({ text: 'Looking for their games', f: .25 * f }); }, { months: 13 + (near ? 0 : Math.min(36, age)) }); if (!here()) throw gone();
  games = near ? games : games.filter(g => g.end <= end); const src = sourceOf(speedCounts(games), want); if (!src) throw few();
  const j = learn(id, src, games, day), tell = () => { if (here()) show({ text: 'Learning how they play', f: .25 + .75 * j.f, P: j.early }); }; j.tell = tell; tell(); const P = await j.done; if (src !== want) { P.only = true; kv.set(`persona:v${P.v}:${(id + day).toLowerCase()}:${src}`, P); } if (!here()) throw gone(); return P;
}
