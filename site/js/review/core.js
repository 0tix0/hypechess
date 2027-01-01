// hypechess — a whole game read by Stockfish: a score for every position and a label for every move (AGPL-3.0-or-later)
//
// Two engine passes. First every position (two best lines), shared between a few engines so a bullet game takes
// seconds. Then a much deeper look at the moves whose label matters. Labels use chess.com's published bands on
// expected points lost (0 / 0.02 / 0.05 / 0.10 / 0.20). Brilliant needs a real sacrifice: material the other side can
// win outright after the move, not a trade, a recapture, or a piece that was lost anyway.
// Accuracy is fitted to the accuracy chess.com gave 142 sides of real games (see accuracy.js).
import { Chess } from '../chesslib.js';
import { Pool } from '../engine.js';
import { bookPlies, openingName } from '../openingbook.js';
import { accuracyOf, slopeFor } from '../accuracy.js';
import { bestGrab, risk, squares, see, idx, V, other } from '../tactics.js';
import { kv } from '../util.js';

// the mark beside a move. Moves without one are fine
export const KINDS = { brilliant: ['Brilliant', '!!'], great: ['Great', '!'], best: ['Best', ''], excellent: ['Excellent', ''], good: ['Good', ''], book: ['Book', ''], forced: ['Forced', ''], inaccuracy: ['Inaccuracy', '?!'], mistake: ['Mistake', '?'], miss: ['Missed chance', '?'], blunder: ['Blunder', '??'] };
export const BAD = ['mistake', 'blunder', 'miss'];
// expected points for the side to move, from a score in centipawns or a mate count
// k: how steeply an advantage turns into points. Stronger players convert more, as in chess.com's rating-based model
export const ep = (s, k = 0.00368208) => s == null ? 0.5 : s.mate != null ? (s.mate > 0 ? 1 : s.mate < 0 ? 0 : 0.5) : 1 / (1 + Math.exp(-k * Math.max(-1500, Math.min(1500, s.cp))));
// white's point of view, for the bar and the graph
export const whiteEp = (s, stm) => stm === 'w' ? ep(s) : 1 - ep(s);
export function scoreText(s, stm) {
  if (!s) return '0.0';
  if (s.mate != null) { const m = stm === 'w' ? s.mate : -s.mate; return m === 0 ? '#' : (m > 0 ? 'M' : '-M') + Math.abs(m); }
  const v = (stm === 'w' ? s.cp : -s.cp) / 100; return (v > 0 ? '+' : '') + v.toFixed(1);
}
const san = (fen, uci) => { try { const c = new Chess(fen); return c.move({ from: uci.slice(0, 2), to: uci.slice(2, 4), promotion: uci[4] || 'q' }).san; } catch (e) { return uci; } };

// positions that end the game need no engine
function finalOf(fen) {
  const c = new Chess(fen);
  if (c.isCheckmate()) return { lines: [], final: { mate: 0, cp: null, lost: true } };
  if (c.isStalemate() || c.isInsufficientMaterial()) return { lines: [], final: { cp: 0, mate: null } };
  return null;
}
const linesOf = r => ({ lines: [1, 2].map(k => r.pvs[k]).filter(Boolean).map(p => ({ move: p.move, pv: p.pv.slice(0, 12), cp: p.cp, mate: p.mate })) });
const top = e => e.final ? (e.final.lost ? { mate: -0, cp: null, lostMate: true } : e.final) : e.lines[0] || { cp: 0 };
// expected points for the side to move in a position record (a mated side scores 0)
const epOf = (e, k) => (e.final && e.final.lost ? 0 : ep(top(e), k));

// Is this move a real sacrifice? After it, the other side can win at least two points of material with a capture that
// holds up (both sides take in the best order), and taking it doesn't just start a trade.
function sacrifice(fen, uci, prevUci) {
  const before = new Chess(fen), me = before.turn(); if (before.inCheck() || uci[4]) return false; // getting out of check, promoting
  const r = risk(fen, uci); if (r.ch.isGameOver() || r.lose < 2 || !r.by) return false;
  if (r.took && prevUci && prevUci.slice(2, 4) === uci.slice(2, 4)) return false; // taking back
  const sq = r.by.to, v = V[r.by.captured]; if (v < 3) return false; // a pawn is not a sacrifice
  // they take it: if we can win the same back at once, it was a trade
  const after = new Chess(r.ch.fen()); after.move({ from: r.by.from, to: r.by.to, promotion: r.by.promotion || 'q' }); if (after.isCheckmate()) return false;
  if (!after.isGameOver() && bestGrab(after).gain >= r.lose - 1) return false;
  // a piece that was already lost: hanging before the move, and no other move would have saved it
  if (sq !== uci.slice(2, 4) && see(squares(fen), idx(sq), other(me)) >= 2) { const saved = before.moves({ verbose: true }).some(m => { const u = m.from + m.to + (m.promotion || ''); return u !== uci && risk(fen, u).lose <= r.lose - 3; }); if (!saved) return false; }
  if (sq === uci.slice(2, 4)) { const from = idx(uci.slice(0, 2)), B = squares(fen); if (see(B, from, other(me)) >= 2) { const saved = before.moves({ verbose: true }).some(m => m.from + m.to !== uci.slice(0, 4) && risk(fen, m.from + m.to + (m.promotion || '')).lose <= 0); if (!saved) return false; } } // selling a lost piece
  return true;
}
// classify every move. evals[i] is the position before move i (evals.length = moves + 1); book = number of book moves
export function classifyGame(fens, ucis, evals, { white = null, black = null, book = 0 } = {}) {
  const out = [], K = { w: slopeFor(white), b: slopeFor(black) };
  for (let i = 0; i < ucis.length; i++) {
    const u = ucis[i], before = evals[i], after = evals[i + 1], fen = fens[i], stm = fen.split(' ')[1], k = K[stm];
    const legal = new Chess(fen).moves().length, best = before.lines[0], second = before.lines[1];
    const epBest = epOf(before, k), epAfter = 1 - epOf(after, k), isBest = !!best && best.move === u, loss = isBest ? 0 : Math.max(0, epBest - epAfter);
    const r = { ply: i, uci: u, san: san(fen, u), stm, epBest, epAfter, loss, best: best ? best.move : null, bestSan: best ? san(fen, best.move) : null, bestLine: best ? best.pv : [], kind: 'good' };
    out.push(r); const prev = out[i - 1], retake = !!prev && prev.uci.slice(2, 4) === u.slice(2, 4) && squares(fen)[idx(u.slice(2, 4))] !== '' && prev.took; r.took = squares(fen)[idx(u.slice(2, 4))] !== '';
    if (i < book) { r.kind = 'book'; continue; }
    if (legal === 1) { r.kind = 'forced'; continue; }
    r.kind = isBest || loss < 0.002 ? 'best' : loss < 0.02 ? 'excellent' : loss < 0.05 ? 'good' : loss < 0.1 ? 'inaccuracy' : loss < 0.2 ? 'mistake' : 'blunder';
    const mateFor = best && best.mate > 0, mateNext = !after.final && after.lines[0] && after.lines[0].mate > 0; // they have a forced mate now
    if (mateNext && !(best && best.mate != null && best.mate < 0) && loss >= 0.05 && epBest >= 0.15) r.kind = 'blunder';
    // Miss: they had just slipped (or a mate was there), you could have been winning, and you are still not worse than before
    if (['mistake', 'blunder'].includes(r.kind) && epAfter >= 0.4 && ((prev && BAD.includes(prev.kind) && epBest >= 0.7 && epAfter >= 1 - prev.epBest - 0.03) || mateFor)) r.kind = 'miss';
    if (r.kind !== 'best' || !second || epAfter < 0.4) continue;
    const alt = ep(second, k), sac = epAfter >= 0.5 && alt < 0.9 && !(best.mate > 0 && second.mate > 0) && isBest && sacrifice(fen, u, prev && prev.uci);
    if (sac) { r.kind = 'brilliant'; continue; }
    // Great: the only move that keeps the game where it is. Taking back, taking something free and getting out of check are not finds
    const free = r.took && see(squares(fen), idx(u.slice(2, 4)), stm, idx(u.slice(0, 2))) > 0;
    if (isBest && epBest - alt >= 0.12 && epBest < 0.95 && !retake && !free && legal > 3 && !new Chess(fen).inCheck()) r.kind = 'great';
  }
  return out;
}

// accuracy per side (0–100)
export function accuracies(moves) { const of = c => accuracyOf(moves.filter(m => m.stm === c).map(m => m.loss)); return { w: of('w'), b: of('b') }; }
// one line about a move
export function say(r) {
  const better = r.bestSan && r.bestSan !== r.san ? ` ${r.bestSan} was better.` : '';
  return { book: `${r.san} is a known opening move.`, forced: `${r.san} was the only legal move.`, brilliant: `${r.san} gives up material, and it works.`, great: `${r.san} was the only good move.`, best: `${r.san} is the best move.`, excellent: `${r.san} is a good move.`, good: `${r.san} is a good move.`,
    inaccuracy: `${r.san} is slightly inaccurate.${better}`, mistake: `${r.san} is a mistake.${better}`, miss: `${r.san} misses a chance.${better}`, blunder: `${r.san} is a blunder.${better}` }[r.kind] || r.san;
}

// the whole review, cached per game. onProgress(share, evals so far); quick results come back from onFirst before the deep pass
const PASS1 = 90000, PASS2 = 700000;
export async function review(game, { onProgress = () => {}, onFirst = null, stop = () => false } = {}) {
  const ck = 'rev3:' + game.key, cached = game.key && await kv.get(ck, null);
  const ch = new Chess(game.startFen || undefined), fens = [ch.fen()], ucis = [];
  for (const s of game.moves) { let mv = null; try { mv = typeof s === 'string' && /^[a-h][1-8][a-h][1-8][qrbn]?$/.test(s) ? ch.move({ from: s.slice(0, 2), to: s.slice(2, 4), promotion: s[4] || 'q' }) : ch.move(s); } catch (e) {} if (!mv) break; ucis.push(mv.from + mv.to + (mv.promotion || '')); fens.push(ch.fen()); }
  const book = game.startFen ? 0 : await bookPlies(fens, ucis), op = await openingName(fens).catch(() => null);
  const finish = evals => { const moves = classifyGame(fens, ucis, evals, { white: game.white, black: game.black, book }), counts = { w: {}, b: {} }; for (const m of moves) counts[m.stm][m.kind] = (counts[m.stm][m.kind] || 0) + 1; return { fens, ucis, evals, moves, acc: accuracies(moves), counts, opening: op }; };
  if (cached && cached.n === fens.length) return finish(cached.evals);
  const pool = new Pool(), evals = fens.map(finalOf); let done = 0;
  try {
    const todo = fens.map((_, i) => i).filter(i => !evals[i]), one = (nodes, share) => async i => { if (stop()) return; evals[i] = linesOf(await pool.go(fens[i], { nodes }, 2)); done += share; onProgress(Math.min(1, done), evals); };
    await Promise.all(todo.map(one(PASS1, 0.6 / (todo.length || 1)))); if (stop()) return null;
    const R1 = finish(evals); if (onFirst) onFirst(R1);
    // second pass: both positions around every move whose label matters or sits close to a border
    const deep = new Set(); R1.moves.forEach((m, i) => { const near = [0.02, 0.05, 0.1, 0.2].some(b => Math.abs(m.loss - b) < 0.012); if (['brilliant', 'great', 'miss', 'mistake', 'blunder'].includes(m.kind) || (near && m.kind !== 'book')) { deep.add(i); deep.add(i + 1); } });
    const again = [...deep].filter(i => !evals[i].final).slice(0, 60); done = 0.6;
    await Promise.all(again.map(one(PASS2, 0.4 / (again.length || 1)))); if (stop()) return null;
  } finally { pool.end(); }
  if (game.key) kv.set(ck, { n: fens.length, evals }).catch(() => {});
  return finish(evals);
}
