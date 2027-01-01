// hypechess — the rules of chess (chess.js) and a few helpers around them (AGPL-3.0-or-later)
import { Chess } from '../vendor/lib/chess-1.4.0.js';
export { Chess };

export const START = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1';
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
