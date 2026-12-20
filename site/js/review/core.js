// Hypechess — Game Review: engine pass, move classification and the coach's words (AGPL-3.0-or-later)
//
// Every position is searched with two lines (MultiPV 2). A move is judged on expected points: the mover's
// chance of scoring from the position, before (best move) and after (the move played). Classes follow
// chess.com's Game Review: Brilliant, Great, Best, Excellent, Good, Book, Inaccuracy, Mistake, Miss, Blunder,
// Forced. Accuracy uses the Lichess formula (see accuracy.js).
import { Chess } from '../chesslib.js';
import { Eng } from '../engine.js';
import { bookCandidates, openingName } from '../openingbook.js';
import { accuracyFromWin } from '../accuracy.js';
import { kv } from '../util.js';

export const KINDS = {
  brilliant: { name: 'Brilliant', sym: '!!', c: '#26c2a3' },
  great: { name: 'Great', sym: '!', c: '#5b8bd6' },
  best: { name: 'Best', sym: '★', c: '#7fb04f' },
  excellent: { name: 'Excellent', sym: '✓', c: '#8fbf5a' },
  good: { name: 'Good', sym: '✓', c: '#93a586' },
  book: { name: 'Book', sym: '≡', c: '#b08a5c' },
  forced: { name: 'Forced', sym: '→', c: '#8c8a87' },
  inaccuracy: { name: 'Inaccuracy', sym: '?!', c: '#eec043' },
  mistake: { name: 'Mistake', sym: '?', c: '#e8902d' },
  miss: { name: 'Miss', sym: '✕', c: '#f06b5d' },
  blunder: { name: 'Blunder', sym: '??', c: '#d63b2f' },
};
export const ORDER = ['brilliant', 'great', 'best', 'excellent', 'good', 'book', 'inaccuracy', 'mistake', 'miss', 'blunder'];
const VAL = { p: 1, n: 3, b: 3, r: 5, q: 9, k: 0 };

// expected points for the side to move, from a score in centipawns or a mate count
export const ep = s => s == null ? 0.5 : s.mate != null ? (s.mate > 0 ? 1 : s.mate < 0 ? 0 : 0.5) : 1 / (1 + Math.exp(-0.00368208 * Math.max(-1500, Math.min(1500, s.cp))));
// white's point of view, for the bar and the graph
export const whiteEp = (s, stm) => stm === 'w' ? ep(s) : 1 - ep(s);
export function scoreText(s, stm) {
  if (!s) return '0.0';
  if (s.mate != null) { const m = stm === 'w' ? s.mate : -s.mate; return m === 0 ? '#' : (m > 0 ? 'M' : '-M') + Math.abs(m); }
  const v = (stm === 'w' ? s.cp : -s.cp) / 100; return (v > 0 ? '+' : '') + v.toFixed(1);
}
function materialOf(ch, color) { let t = 0; for (const row of ch.board()) for (const p of row) if (p && p.color === color) t += VAL[p.type]; return t; }
const san = (fen, uci) => { try { const c = new Chess(fen); return c.move({ from: uci.slice(0, 2), to: uci.slice(2, 4), promotion: uci[4] || 'q' }).san; } catch (e) { return uci; } };

// one position: two best lines; mate / stalemate positions are scored without the engine
export async function evalPos(fen, budget) {
  const c = new Chess(fen);
  if (c.isCheckmate()) return { lines: [], final: { mate: 0, cp: null, lost: true } };
  if (c.isStalemate() || c.isInsufficientMaterial() || c.isThreefoldRepetition()) return { lines: [], final: { cp: 0, mate: null } };
  const r = await Eng.go(fen, budget, 2);
  const lines = [1, 2].map(k => r.pvs[k]).filter(Boolean).map(p => ({ move: p.move, pv: p.pv.slice(0, 12), cp: p.cp, mate: p.mate }));
  return { lines };
}
const top = e => e.final ? (e.final.lost ? { mate: -0, cp: null, lostMate: true } : e.final) : e.lines[0] || { cp: 0 };
// expected points for the side to move in a position record (a mated side scores 0)
const epOf = e => (e.final && e.final.lost ? 0 : ep(top(e)));

// did the move give up material that the engine's line does not win back? (the heart of a Brilliant)
function sacrifice(fenBefore, uci, after) {
  const ch = new Chess(fenBefore), me = ch.turn();
  const start = materialOf(ch, me) - materialOf(ch, me === 'w' ? 'b' : 'w');
  const mv = ch.move({ from: uci.slice(0, 2), to: uci.slice(2, 4), promotion: uci[4] || 'q' }); if (!mv) return false;
  if (mv.promotion) return false;
  const line = (after.lines[0] && after.lines[0].pv) || [];
  let low = Infinity, n = 0;
  for (const u of line.slice(0, 6)) {
    try { ch.move({ from: u.slice(0, 2), to: u.slice(2, 4), promotion: u[4] || 'q' }); } catch (e) { break; }
    n++; if (n % 2 === 1) low = Math.min(low, materialOf(ch, me) - materialOf(ch, me === 'w' ? 'b' : 'w'));
  }
  if (low === Infinity) return false;
  // the material stays down after the reply (not a trade), by at least a minor piece... or the exchange
  return start - low >= 2;
}

// classify every move. evals[i] is the position before move i (evals.length = moves + 1)
export async function classifyGame(fens, ucis, evals) {
  const out = []; let inBook = true; const played = [];
  for (let i = 0; i < ucis.length; i++) {
    const u = ucis[i], before = evals[i], after = evals[i + 1], fen = fens[i], stm = fen.split(' ')[1];
    const legal = new Chess(fen).moves().length;
    const best = before.lines[0], second = before.lines[1];
    const epBest = epOf(before), epAfter = 1 - epOf(after); // after the move, from the mover's side
    const isBest = best && best.move === u;
    let loss = isBest ? 0 : Math.max(0, epBest - epAfter);
    const r = { ply: i, uci: u, san: san(fen, u), stm, epBest, epAfter, loss, best: best ? best.move : null, bestSan: best ? san(fen, best.move) : null, bestLine: best ? best.pv : [], kind: 'good' };
    // book: still inside known opening theory
    if (inBook && i < 30) { const c = await bookCandidates(played); if (c.includes(u)) { r.kind = 'book'; played.push(u); out.push(r); continue; } }
    inBook = false; played.push(u);
    if (legal === 1) r.kind = 'forced';
    else if (loss >= 0.2) r.kind = 'blunder';
    else if (loss >= 0.1) r.kind = 'mistake';
    else if (loss >= 0.05) r.kind = 'inaccuracy';
    else if (isBest || loss < 0.005) r.kind = 'best';
    else if (loss < 0.02) r.kind = 'excellent';
    else r.kind = 'good';
    // walking into a forced mate the best move avoided is a blunder, even from a bad position
    const mateNext = after.final && after.final.lost ? false : after.lines[0] && after.lines[0].mate > 0;
    if (mateNext && !(best && best.mate != null && best.mate < 0) && loss >= 0.05 && r.kind !== 'forced') r.kind = 'blunder';
    // Miss: the opponent just erred and you let it go (still not worse than before their error)
    const prev = out[i - 1];
    if ((r.kind === 'mistake' || r.kind === 'blunder' || r.kind === 'inaccuracy') && prev && ['mistake', 'blunder', 'miss'].includes(prev.kind) && epBest >= 0.6 && epAfter >= 1 - prev.epBest - 0.02 && epAfter >= 0.35) r.kind = 'miss';
    // a mate in reach that got away, while still fine
    if ((r.kind === 'mistake' || r.kind === 'blunder') && best && best.mate > 0 && epAfter >= 0.35) r.kind = 'miss';
    // Great: the only good move in a position that wasn't already decided
    if (r.kind === 'best' && second && legal > 1 && epBest < 0.92 && epBest - ep(second) >= 0.16 && epAfter > 0.35) r.kind = 'great';
    // Brilliant: a sound sacrifice (best or nearly), not in an already crushing position
    if ((r.kind === 'best' || r.kind === 'great' || r.kind === 'excellent') && epAfter >= 0.5 && 1 - epOf(before) > 0.03 && epBest < 0.97 && sacrifice(fen, u, after)) r.kind = 'brilliant';
    out.push(r);
  }
  return out;
}

// accuracy per side from the mover-view expected points (Lichess formula on win%)
export function accuracies(evals, fens) {
  const wp = evals.map((e, i) => 100 * (fens[i].split(' ')[1] === 'w' ? epOf(e) : 1 - epOf(e)));
  return accuracyFromWin(wp, fens[0].split(' ')[1] === 'w');
}
// a rough "played like" rating from accuracy (chess.com shows a game rating; ours is an estimate)
export const perfFromAcc = a => a == null ? null : Math.round(Math.max(100, Math.min(3200, 3200 * Math.pow(Math.max(0, (a - 30) / 70), 1.8) + 250)) / 50) * 50;

// the coach line for one move
export function coach(r, nextR) {
  const K = KINDS[r.kind], m = r.san;
  switch (r.kind) {
    case 'book': return `${m} is a book move.`;
    case 'forced': return `${m} is the only legal move.`;
    case 'brilliant': return `${m} is brilliant! A sacrifice that works.`;
    case 'great': return `${m} is a great move — the only one that holds the position.`;
    case 'best': return `${m} is the best move.`;
    case 'excellent': return `${m} is excellent.`;
    case 'good': return `${m} is a good move. ${r.bestSan} was best.`;
    case 'inaccuracy': return `${m} is an inaccuracy. ${r.bestSan} was best.`;
    case 'mistake': return `${m} is a mistake. ${r.bestSan} was best.`;
    case 'miss': return r.bestSan ? `${m} misses a chance. ${r.bestSan} was the punishing move.` : `${m} misses a chance.`;
    case 'blunder': return `${m} is a blunder. ${r.bestSan} was best.`;
  }
  return K ? `${m}: ${K.name}` : m;
}

// the whole review, cached per game
export async function review(game, { onProgress, budget = { nodes: 220000, movetime: 300 }, stop } = {}) {
  const ck = 'rev2:' + game.key;
  const cached = game.key && await kv.get(ck, null);
  const ch = new Chess(game.startFen || undefined), fens = [ch.fen()], ucis = [];
  for (const s of game.moves) { let mv = null; try { mv = typeof s === 'string' && /^[a-h][1-8][a-h][1-8][qrbn]?$/.test(s) ? ch.move({ from: s.slice(0, 2), to: s.slice(2, 4), promotion: s[4] || 'q' }) : ch.move(s); } catch (e) {} if (!mv) break; ucis.push(mv.from + mv.to + (mv.promotion || '')); fens.push(ch.fen()); }
  let evals = cached && cached.n === fens.length ? cached.evals : null;
  if (!evals) {
    evals = [];
    for (let i = 0; i < fens.length; i++) {
      if (stop && stop()) return null;
      evals.push(await evalPos(fens[i], budget));
      onProgress && onProgress((i + 1) / fens.length, evals);
    }
    if (game.key) kv.set(ck, { n: fens.length, evals }).catch(() => {});
  }
  const moves = await classifyGame(fens, ucis, evals);
  const acc = accuracies(evals, fens);
  const op = await openingName(fens).catch(() => null);
  const counts = { w: {}, b: {} }; for (const m of moves) counts[m.stm][m.kind] = (counts[m.stm][m.kind] || 0) + 1;
  return { fens, ucis, evals, moves, acc, counts, opening: op };
}

// ---------- PGN ----------
const CLK = /\[%clk\s+(\d+):(\d+):(\d+(?:\.\d+)?)\]/;
export function parsePgn(text) {
  text = String(text || '').replace(/\r/g, '').trim();
  const games = text.split(/\n\s*\n(?=\[)/).filter(x => x.trim());
  const g = games[0] || ''; const H = {};
  for (const m of g.matchAll(/^\s*\[(\w+)\s+"([^"]*)"\]\s*$/gm)) H[m[1]] = m[2];
  let body = g.replace(/^\s*\[.*\]\s*$/gm, '');
  // comments keep clocks; variations (possibly nested) and NAGs go
  const clocks = []; const tokens = [];
  let depth = 0, i = 0;
  while (i < body.length) {
    const c = body[i];
    if (c === '{') { const j = body.indexOf('}', i); const cm = body.slice(i + 1, j < 0 ? body.length : j); if (!depth) { const k = CLK.exec(cm); if (k && tokens.length) clocks[tokens.length - 1] = (+k[1]) * 3600 + (+k[2]) * 60 + (+k[3]); } i = j < 0 ? body.length : j + 1; continue; }
    if (c === ';') { const j = body.indexOf('\n', i); i = j < 0 ? body.length : j + 1; continue; }
    if (c === '(') { depth++; i++; continue; } if (c === ')') { depth = Math.max(0, depth - 1); i++; continue; }
    if (/\s/.test(c)) { i++; continue; }
    let j = i; while (j < body.length && !/[\s{}();]/.test(body[j])) j++;
    const t = body.slice(i, j); i = j;
    if (depth) continue;
    if (/^\$\d+$/.test(t) || /^\d+\.+$/.test(t) || /^(1-0|0-1|1\/2-1\/2|\*)$/.test(t)) continue;
    const t2 = t.replace(/^\d+\.+/, '').replace(/[?!]+$/, ''); if (t2) tokens.push(t2);
  }
  const start = H.SetUp === '1' && H.FEN ? H.FEN : null;
  const ch = new Chess(start || undefined), moves = [];
  for (const t of tokens) { let mv = null; try { mv = ch.move(t); } catch (e) {} if (!mv) break; moves.push(mv.san); }
  if (!moves.length && !start) throw new Error('No moves found in that PGN.');
  return { headers: H, moves, clocks, startFen: start, count: games.length };
}
