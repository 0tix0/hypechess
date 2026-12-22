// Hypechess — replay a stored move list the same way everywhere: server, live board, history (AGPL-3.0-or-later)
// A token is a normal move ("e2e4", "e7e8q") or a founder free move: "d1d7!b" = any piece anywhere, and it is
// now black's turn (so a free move can also be played out of turn). Older games have "d1d7!": the turn passed.
// Chess is passed in, because the server and the browser load chess.js from different places.
import { freeMove } from './freemove.js';
const other = c => (c === 'w' ? 'b' : 'w');
export function applyToken(ch, tok) {
  const i = tok.indexOf('!');
  if (i >= 0) {
    const uci = tok.slice(0, i), next = tok[i + 1] || other(ch.turn()), mv = freeMove(ch, uci, next);
    return mv && { ...mv, uci: tok, by: other(next), free: true, san: uci.slice(0, 2) + '-' + uci.slice(2, 4) + '!', fen: ch.fen(), last: [mv.from, mv.to] };
  }
  const by = ch.turn(); let mv = null;
  try { mv = ch.move({ from: tok.slice(0, 2), to: tok.slice(2, 4), promotion: tok[4] || 'q' }); } catch (e) { /* illegal */ }
  return mv && { from: mv.from, to: mv.to, piece: mv.piece, captured: mv.captured, promotion: mv.promotion, uci: mv.from + mv.to + (mv.promotion || ''), by, free: false, san: mv.san, fen: ch.fen(), last: [mv.from, mv.to] };
}
export function replay(Chess, tokens) {
  const ch = new Chess(), list = [];
  for (const t of tokens) { const mv = applyToken(ch, t); if (!mv) break; list.push(mv); }
  return { ch, list };
}
