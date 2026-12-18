// Hypechess — the founder's "free moves" switch: move any piece anywhere, ignoring the rules (AGPL-3.0-or-later)
// Shared by the server (the referee) and the browser, so both boards stay identical. Kings can't be
// captured (the bot needs a king to play on). After the move it is `next`'s turn (the bot's).
export function freeMove(ch, uci, next) {
  const from = uci.slice(0, 2), to = uci.slice(2, 4);
  if (!/^[a-h][1-8]$/.test(from) || !/^[a-h][1-8]$/.test(to) || from === to) return null;
  const piece = ch.get(from), target = ch.get(to);
  if (!piece || (target && target.type === 'k')) return null;
  ch.remove(from); ch.remove(to);
  const promo = piece.type === 'p' && (to[1] === '8' || to[1] === '1');
  ch.put({ type: promo ? (uci[4] || 'q') : piece.type, color: piece.color }, to);
  const parts = ch.fen().split(' ');
  parts[1] = next;
  // castling rights survive only while king and rook are still on their home squares
  const at = (sq, t, c) => { const p = ch.get(sq); return p && p.type === t && p.color === c; };
  let cr = '';
  if (at('e1', 'k', 'w') && at('h1', 'r', 'w') && parts[2].includes('K')) cr += 'K';
  if (at('e1', 'k', 'w') && at('a1', 'r', 'w') && parts[2].includes('Q')) cr += 'Q';
  if (at('e8', 'k', 'b') && at('h8', 'r', 'b') && parts[2].includes('k')) cr += 'k';
  if (at('e8', 'k', 'b') && at('a8', 'r', 'b') && parts[2].includes('q')) cr += 'q';
  parts[2] = cr || '-'; parts[3] = '-'; parts[4] = '0';
  try { ch.load(parts.join(' '), { skipValidation: true }); } catch (e) { return null; }
  return { from, to, piece: piece.type, captured: target ? target.type : undefined, free: true };
}
