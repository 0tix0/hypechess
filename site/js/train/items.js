// hypechess — positions to train on, all from your own games (AGPL-3.0-or-later)
import { fresh, step, seeAt, lva, sqn, uciOf } from '../pace.js';
import { moments, threwAway } from '../habits.js';
import { passed, mateIn1 } from '../tactics.js';
import { Chess, START } from '../chesslib.js';
import { tick, shuffle } from '../util.js';
const VAL = [0, 1, 3, 3, 5, 9, 100];

// ---------- safety checks: their move is on the board. Is one of your pieces in danger? ----------
// kind 'hang' (squares: what they can win), 'mate' (they threaten mate in one) or 'safe'. In a good half of the safe ones something is attacked but protected
export async function checks(list, { games = 260, per = 3 } = {}) {
  const out = []; let t = performance.now();
  for (const { g, x } of list.slice(0, games)) {
    const s = fresh(), c = g.c === 'w' ? 1 : -1, mine = c > 0 ? 0 : 1, bad = [], ok = [], wrong = new Set(x.e.filter(e => e[0] <= 2).map(e => e[1]));
    for (let i = 0; i < g.san.length; i++) {
      if (i % 2 === mine && i > 7 && lva(s, s.indexOf(6 * c), -c) < 0) { // not while in check: that needs no looking
        const hit = [], near = []; for (let q = 0; q < 64; q++) { const v = VAL[Math.abs(s[q])]; if (s[q] * c <= 0 || v > 9 || v < 3) continue; const a = lva(s, q, -c); if (a < 0) continue; if (seeAt(s, q, -c) >= 2) hit.push([q, a]); else near.push(q); }
        (hit.length ? bad : ok).push({ gid: g.id, ply: i, hit, near: near.length, was: wrong.has(i) });
      }
      if (!step(s, g.san[i], i % 2 ? -1 : 1)) break;
    }
    const last = g.san.length - 2; // the move before they were mated: was the mate already threatened?
    if (g.s === 0 && g.how === 'checkmated' && last > 8) out.push({ g, ply: last, kind: 'mate', hit: [], near: 0, was: true });
    for (const x1 of [...bad.sort((a, b) => b.was - a.was || a.hit.length - b.hit.length).slice(0, per), ...shuffle(ok.filter(p => p.near)).slice(0, 2), ...shuffle(ok.filter(p => !p.near)).slice(0, 1)]) out.push({ ...x1, g, kind: x1.hit.length ? 'hang' : 'safe' });
    if (performance.now() - t > 20) { await tick(); t = performance.now(); }
  }
  for (const p of out) { p.key = `s${p.g.id}.${p.ply}`; p.b = p.kind === 'mate' ? .8 : p.kind === 'hang' ? .1 * (p.hit.length > 1 ? -2 : 1) + (p.was ? .5 : 0) : p.near ? .1 * p.near + .2 : -.7; } // how hard, before anyone has tried
  return out;
}
const board = (g, ply) => { const ch = new Chess(g.init || START); for (let i = 0; i < ply; i++) ch.move(g.san[i]); return ch; };
// ready for the board: { before, fen, last: [from, to], squares: where a tap is right, arrow: what they threaten }. null: not a fair question
export function dressCheck(p) {
  let ch, mv; try { ch = board(p.g, p.ply - 1); mv = ch.move(p.g.san[p.ply - 1]); } catch (e) { return null; }
  const fen = ch.fen(), pass = passed(fen), m = pass && mateIn1(pass), base = { ...p, before: mv.before, fen, last: [mv.from, mv.to], san: mv.san }; if (ch.isGameOver() || ch.inCheck()) return null;
  if (m) { const king = ch.board().flat().find(q => q && q.type === 'k' && q.color === ch.turn()).square; return { ...base, kind: 'mate', squares: [king, m.from, m.to], arrow: [m.from, m.to] }; }
  if (p.kind === 'mate') return null; // nothing was threatened yet: their own move allowed it
  return { ...base, squares: p.hit.map(([q]) => sqn(q)), arrow: p.hit.length ? [sqn(p.hit[0][1]), sqn(p.hit[0][0])] : null };
}

// ---------- sprints: a moment that went wrong, played on with the clock running ----------
// → { skill: [{ key, k, g, ply, cost, best? }] }, newest first
export function sprints(A, deep = {}) {
  const out = {}; for (const k of ['into', 'hang', 'mated', 'free', 'long', 'quit']) out[k] = moments(A, k, 150).map(m => ({ ...m, ply: k === 'quit' ? m.g.san.length : m.ply }));
  out.won = threwAway(A, { want: 60, days: 365 }).map(m => ({ g: m.g, ply: m.ply, cost: m.p, k: 'won' }));
  out.tact = A.list.slice(0, 400).flatMap(({ g, x }) => (deep[g.id] || []).filter(d => !x.e.some(e => e[1] === d[0] && e[0] < 4)).map(d => ({ g, ply: d[0], cost: d[1], best: d[2], k: 'tact' })));
  for (const k in out) out[k] = out[k].filter(m => m.g.end && m.ply > 7).map(m => ({ ...m, key: `m${m.g.id}.${m.ply}`, b: .3 - Math.min(.8, m.cost) }));
  return out;
}
// ready to play: the game up to there and both clocks, brought to 15 to 30 seconds
export function dressSprint(m) {
  let ch; try { ch = board(m.g, m.ply); } catch (e) { return null; } if (ch.isGameOver()) return null;
  const base = parseInt(m.g.tc, 10), left = i => (i < 0 ? base : m.g.clk[i] ?? base), mine = m.g.c === 'w' ? 0 : 1, a = m.ply - 1, my = left(a % 2 === mine ? a : a - 1), op = left(a % 2 === mine ? a - 1 : a);
  const T = Math.max(15, Math.min(24, my * 30 / Math.max(30, base))), O = Math.max(8, Math.min(30, T * Math.max(.1, op) / Math.max(1, my)));
  return { ...m, ch, fen: ch.fen(), me: m.g.c, T: Math.round(T), O: Math.round(O), elo: m.g.or || m.g.r || 1500, my: m.g.r || 1500, opp: m.g.opp, yours: ch.turn() === m.g.c, played: m.g.san[m.ply] || null };
}
