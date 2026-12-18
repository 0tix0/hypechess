// hypechess — chess helpers, per-move hyperbullet analysis (AGPL-3.0-or-later)
import { Chess } from 'https://cdn.jsdelivr.net/npm/chess.js@1.4.0/dist/esm/chess.js';
import { wp, tick } from './util.js';
export { Chess };

export const VAL = { p: 1, n: 3, b: 3, r: 5, q: 9, k: 0 };
export const START = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1';
const FILES = 'abcdefgh';
export const sqName = (f, r) => FILES[f] + (r + 1);
export const sqXY = s => [s.charCodeAt(0) - 97, s.charCodeAt(1) - 49];

// board(): chess.js 8x8 array, row 0 = rank 8
export function pieceAt(B, sq) { const [f, r] = sqXY(sq); return B[7 - r][f]; }
// squares attacked by the piece on sq
export function attacksFrom(B, sq) {
  const p = pieceAt(B, sq); if (!p) return [];
  const [f, r] = sqXY(sq), out = [];
  const on = (x, y) => x >= 0 && x < 8 && y >= 0 && y < 8;
  const add = (x, y) => { if (on(x, y)) out.push(sqName(x, y)); };
  const ray = dirs => { for (const [dx, dy] of dirs) { let x = f + dx, y = r + dy; while (on(x, y)) { out.push(sqName(x, y)); if (B[7 - y][x]) break; x += dx; y += dy; } } };
  switch (p.type) {
    case 'p': { const d = p.color === 'w' ? 1 : -1; add(f - 1, r + d); add(f + 1, r + d); break; }
    case 'n': for (const [dx, dy] of [[1, 2], [2, 1], [2, -1], [1, -2], [-1, -2], [-2, -1], [-2, 1], [-1, 2]]) add(f + dx, r + dy); break;
    case 'b': ray([[1, 1], [1, -1], [-1, 1], [-1, -1]]); break;
    case 'r': ray([[1, 0], [-1, 0], [0, 1], [0, -1]]); break;
    case 'q': ray([[1, 1], [1, -1], [-1, 1], [-1, -1], [1, 0], [-1, 0], [0, 1], [0, -1]]); break;
    case 'k': for (let dx = -1; dx <= 1; dx++) for (let dy = -1; dy <= 1; dy++) if (dx || dy) add(f + dx, r + dy); break;
  }
  return out;
}
export function attackersOf(B, sq, color) {
  const out = [];
  for (let y = 0; y < 8; y++) for (let x = 0; x < 8; x++) { const p = B[7 - y][x]; if (p && p.color === color) { const from = sqName(x, y); if (attacksFrom(B, from).includes(sq)) out.push(from); } }
  return out;
}
// pieces of `color` (not pawns/king) that hang: attacked and (undefended or attacked by a cheaper piece)
export function hanging(B, color) {
  const opp = color === 'w' ? 'b' : 'w', out = [];
  for (let y = 0; y < 8; y++) for (let x = 0; x < 8; x++) {
    const p = B[7 - y][x]; if (!p || p.color !== color || p.type === 'k' || p.type === 'p') continue;
    const sq = sqName(x, y), att = attackersOf(B, sq, opp); if (!att.length) continue;
    const def = attackersOf(B, sq, color);
    const lo = Math.min(...att.map(a => VAL[pieceAt(B, a).type] || 99));
    if (!def.length || lo < VAL[p.type]) out.push(sq);
  }
  return out;
}
// is moving `from`→`to` safe by a simple exchange test (destination not hanging afterwards)
export function destSafe(fen, from, to) {
  const ch = new Chess(fen); let mv; try { mv = ch.move({ from, to, promotion: 'q' }); } catch (e) { return null; }
  const B = ch.board(), me = mv.color, opp = me === 'w' ? 'b' : 'w';
  const p = pieceAt(B, to); const att = attackersOf(B, to, opp); if (!att.length) return true;
  const def = attackersOf(B, to, me);
  const lo = Math.min(...att.map(a => VAL[pieceAt(B, a).type] || 99));
  const gain = mv.captured ? VAL[mv.captured] : 0;
  if (!def.length) return gain >= VAL[p.type];
  return lo >= VAL[p.type] || gain >= VAL[p.type];
}
export function material(fen) {
  const b = fen.split(' ')[0]; let w = 0, k = 0;
  for (const c of b) { const v = VAL[c.toLowerCase()]; if (v == null) continue; if (c === c.toUpperCase()) w += v; else k += v; }
  return { w, b: k };
}
export function mating(ch, color) { // chess.com timeout rule: does `color` have mating material
  let minors = 0, knights = 0;
  for (const row of ch.board()) for (const p of row) { if (!p || p.color !== color || p.type === 'k') continue; if ('pqr'.includes(p.type)) return true; minors++; if (p.type === 'n') knights++; }
  return minors >= 2 && !(minors === 2 && knights === 2);
}
export function dests(ch) { const m = new Map(); for (const mv of ch.moves({ verbose: true })) { if (!m.has(mv.from)) m.set(mv.from, []); m.get(mv.from).push(mv.to); } return m; }

// Replay a record: returns fens (before each ply + final) and uci per ply
export function replay(g) {
  const ch = new Chess(g.init || START); const fens = [ch.fen()], uci = [], sanOk = [];
  for (const m of g.san) { let mv; try { mv = ch.move(m); } catch (e) { break; } uci.push(mv.from + mv.to + (mv.promotion || '')); sanOk.push(mv.san); fens.push(ch.fen()); }
  return { fens, uci, san: sanOk };
}
// time spent per ply from remaining clocks
export function spentArr(g) {
  const base = +String(g.tc).split('+')[0] || 0, inc = +String(g.tc).split('+')[1] || 0;
  const last = [base, base], out = [];
  for (let i = 0; i < g.san.length; i++) { const side = i % 2, c = g.clk[i]; if (c == null || !base) { out.push(null); continue; } out.push(+(last[side] - c + (i > 1 ? inc : 0)).toFixed(2)); last[side] = c; }
  return out;
}
export const precise = g => g.site === 'cc' || g.clk.some(c => c != null && c % 1 !== 0);

// Per-move analysis of one game with engine evals (white POV). Cached.
const cache = new Map();
export function analyse(g, e) {
  if (!e) return null;
  const hit = cache.get(g.id); if (hit && hit.e === e) return hit.a;
  const { fens, uci } = replay(g); const sp = spentArr(g); const pre = precise(g);
  const n = Math.min(fens.length - 1, e.ev.length - 1);
  const me = g.c, sign = me === 'w' ? 1 : -1, base = +String(g.tc).split('+')[0] || 0;
  const W = i => wp(sign * e.ev[i]);
  const moves = []; let peak = 0, peak5 = 0, low = 1; const clocks = { w: base, b: base };
  let prevOpp = null;
  for (let i = 0; i < n; i++) {
    const mover = fens[i].split(' ')[1];
    const myC = clocks[me], opC = clocks[me === 'w' ? 'b' : 'w'];
    if (g.clk[i] != null) clocks[mover] = g.clk[i];
    if (mover !== me) { prevOpp = { uci: uci[i], ply: i }; continue; }
    const before = W(i), after = W(i + 1);
    peak = Math.max(peak, before); low = Math.min(low, before); if (myC >= 5) peak5 = Math.max(peak5, before);
    const m = { ply: i, n: (i >> 1) + 1, san: g.san[i], uci: uci[i], fen: fens[i], spent: sp[i], myClk: myC, opClk: opC, before, after, loss: before - after,
      best: e.bm[i] || null, oppBest: e.bm[i + 1] || null, mtB: e.mt[i] || 0, mtA: e.mt[i + 1] || 0, prevOpp, tags: [], gainNext: i + 1 < n ? W(i + 2) - W(i + 1) : null };
    if (m.loss >= 0.1) m.tags = tagMove(m, fens, me, pre);
    moves.push(m);
  }
  const fin = W(n);
  const a = { moves, peak, peak5, low, final: fin, fens, uci };
  cache.set(g.id, { e, a });
  return a;
}
function tagMove(m, fens, me, pre) {
  const t = [];
  if (pre && m.spent != null && m.spent <= 0.1) t.push('premove');
  if (m.myClk < 5) t.push('under5');
  const ch = new Chess(m.fen); const B0 = ch.board();
  const myMate = x => x && (me === 'w' ? x > 0 : x < 0), oppMate = x => x && (me === 'w' ? x < 0 : x > 0);
  if (myMate(m.mtB) && !myMate(m.mtA)) t.push(Math.abs(m.mtB) <= 3 ? 'missedMate' : 'missedLongMate');
  if (oppMate(m.mtA) && Math.abs(m.mtA) <= 3 && !oppMate(m.mtB)) t.push('walkedIntoMate');
  let mv; try { mv = ch.move({ from: m.uci.slice(0, 2), to: m.uci.slice(2, 4), promotion: m.uci[4] || 'q' }); } catch (e) { return t; }
  if (mv.captured) t.push('capture');
  if (m.oppBest && !ch.isGameOver()) {
    const B1 = ch.board(); const to = m.oppBest.slice(2, 4), from = m.oppBest.slice(0, 2);
    const victim = pieceAt(B1, to);
    if (victim && victim.color === me && VAL[victim.type] >= 3) t.push(to === m.uci.slice(2, 4) ? 'movedIntoCapture' : 'leftHanging');
    try {
      const c2 = new Chess(ch.fen()); c2.move({ from, to, promotion: m.oppBest[4] || 'q' });
      const B2 = c2.board(); const hits = attacksFrom(B2, to).filter(s => { const p = pieceAt(B2, s); return p && p.color === me && (VAL[p.type] >= 3 || p.type === 'k'); });
      if (hits.length >= 2) t.push('fork');
    } catch (e) {}
    if (m.prevOpp && from === m.prevOpp.uci.slice(2, 4)) t.push('ignoredThreat');
  }
  if (m.best && m.best !== m.uci) {
    const v = pieceAt(B0, m.best.slice(2, 4));
    if (v && v.color !== me && VAL[v.type] >= 3) t.push('missedCapture');
  }
  return t;
}
export const TAG = {
  ignoredThreat: "Ignored the threat from their last move", movedIntoCapture: 'Moved a piece onto an attacked square', leftHanging: 'Left another piece hanging',
  missedCapture: 'Missed a free piece', fork: 'Allowed a fork', walkedIntoMate: 'Walked into a quick mate', missedMate: 'Missed a mate in 1–3', missedLongMate: 'Missed a longer mate',
  premove: 'Was a premove', under5: 'With under 5s left', capture: 'Was a capture',
};
// Analyse many games in chunks (keeps the page responsive)
export async function analyseAll(games, evals, onProgress) {
  const out = [];
  for (let i = 0; i < games.length; i++) {
    const g = games[i], e = evals.get(g.id); if (!e) continue;
    const a = analyse(g, e); if (a) out.push([g, a]);
    if (i % 40 === 39) { onProgress && onProgress(i + 1, games.length); await tick(); }
  }
  return out;
}
// Move classification with hyperbullet context
export function classify(m) {
  if (!m) return null;
  const l = m.loss;
  if (m.tags.includes('missedMate')) return ['miss', 'Missed mate'];
  if (l >= 0.2) return m.gainNext != null && m.gainNext >= l * 0.8 ? ['trick', 'Blunder, but it paid off'] : ['blunder', 'Blunder'];
  if (l >= 0.1) return m.gainNext != null && m.gainNext >= l * 0.8 ? ['trick', 'Risky, paid off'] : ['mistake', 'Mistake'];
  if (l >= 0.05) return ['inacc', 'Inaccuracy'];
  if (m.best && m.best === m.uci) return ['best', 'Best'];
  return ['good', 'Good'];
}
