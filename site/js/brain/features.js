// hypechess — move "style" features and the per-player style fit (AGPL-3.0-or-later)
// Maia already knows how a typical player of a rating moves. These features capture how ONE player
// differs from that: more captures, more checks, early queen, retreats, leaving pieces en prise …
// A small weight per feature is fitted on the player's own games (conditional logit with Maia's
// logits as a fixed offset), so with little data the weights stay near 0 and the clone stays "Maia".
import { Chess, VAL, attackersOf, pieceAt } from '../chesslib.js';

export const FEATURES = ['capture', 'check', 'pawn move', 'knight move', 'bishop move', 'rook move', 'queen move', 'king move',
  'castling', 'forward move', 'retreat', 'attack toward the king', 'recapture', 'equal trade', 'early queen', 'leaves a piece en prise',
  'promotion', 'long move'];
export const K = FEATURES.length;
// plain words for the profile card: [when the weight is positive, when negative]
export const TRAITS = [['captures more', 'captures less'], ['checks more', 'checks less'], ['pushes pawns more', 'pushes pawns less'], ['moves knights more', 'moves knights less'],
  ['moves bishops more', 'moves bishops less'], ['moves rooks more', 'moves rooks less'], ['moves the queen more', 'moves the queen less'], ['moves the king more', 'moves the king less'],
  ['castles more', 'castles less'], ['plays forward more', 'plays forward less'], ['retreats more', 'retreats less'], ['attacks toward the king more', 'attacks toward the king less'],
  ['recaptures more', 'recaptures less'], ['trades pieces more', 'avoids trades'], ['brings the queen out early', 'keeps the queen home early'], ['leaves pieces hanging more', 'leaves pieces hanging less'],
  ['promotes more', 'promotes less'], ['makes long moves more', 'makes long moves less']];
const PI = { p: 2, n: 3, b: 4, r: 5, q: 6, k: 7 };
const rankOf = s => s.charCodeAt(1) - 49, fileOf = s => s.charCodeAt(0) - 97;

// board after a move, on a copy of chess.js' 8×8 array (castling rook / en passant are ignored: fine for features)
function after(B, mv) {
  const C = B.map(r => r.slice()); const [ff, fr] = [fileOf(mv.from), rankOf(mv.from)], [tf, tr] = [fileOf(mv.to), rankOf(mv.to)];
  const p = C[7 - fr][ff]; C[7 - fr][ff] = null; C[7 - tr][tf] = mv.promotion ? { type: mv.promotion, color: p.color } : p; return C;
}
function kingSq(B, color) { for (let y = 0; y < 8; y++) for (let x = 0; x < 8; x++) { const p = B[7 - y][x]; if (p && p.type === 'k' && p.color === color) return [x, y]; } return [4, color === 'w' ? 0 : 7]; }

// legal moves (chess.js verbose) of the position `fen` → Float32Array(moves × K), same order as `moves`.
// last = the previous move ({to, captured}) for "recapture"; ply = move number (0-based half-moves)
export function moveFeatures(fen, moves, ply, last) {
  const ch = typeof fen === 'string' ? new Chess(fen) : fen;
  if (typeof fen !== 'string') { const hv = ch.history({ verbose: true }); last = last ?? hv.at(-1); ply = ply ?? hv.length; }
  const B = ch.board(), me = ch.turn(), opp = me === 'w' ? 'b' : 'w', fwd = me === 'w' ? 1 : -1;
  const [ekx] = kingSq(B, opp);
  const F = new Float32Array(moves.length * K);
  moves.forEach((mv, i) => {
    const o = i * K, dr = (rankOf(mv.to) - rankOf(mv.from)) * fwd, dist = Math.max(Math.abs(fileOf(mv.to) - fileOf(mv.from)), Math.abs(dr));
    if (mv.captured) F[o] = 1;
    if (mv.san.includes('+') || mv.san.includes('#')) F[o + 1] = 1;
    F[o + PI[mv.piece]] = 1;
    if (mv.flags.includes('k') || mv.flags.includes('q')) F[o + 8] = 1;
    if (dr > 0) F[o + 9] = 1; if (dr < 0) F[o + 10] = 1;
    if (dr > 0 && Math.abs(fileOf(mv.to) - ekx) <= 1) F[o + 11] = 1;
    if (mv.captured && last && last.captured && last.to === mv.to) F[o + 12] = 1;
    if (mv.captured && VAL[mv.captured] === VAL[mv.piece]) F[o + 13] = 1;
    if (mv.piece === 'q' && ply < 20) F[o + 14] = 1;
    if (mv.piece !== 'k' && mv.piece !== 'p') { // simple exchange test on the destination
      const A = after(B, mv), att = attackersOf(A, mv.to, opp);
      if (att.length) { const def = attackersOf(A, mv.to, me), lo = Math.min(...att.map(a => VAL[pieceAt(A, a).type] || 99)), v = VAL[mv.promotion || mv.piece];
        const gain = mv.captured ? VAL[mv.captured] : 0; if ((!def.length || lo < v) && gain < v) F[o + 15] = 1; }
    }
    if (mv.promotion) F[o + 16] = 1;
    if (dist >= 4) F[o + 17] = 1;
  });
  return F;
}

// rows: [{F: Float32Array(n×K), off: logits (n), y: played index}] → weights (K). L2 keeps weights small.
export async function fitStyle(rows, { iters = 220, l2 = 0.02, onTick } = {}) {
  const w = new Float64Array(K), g = new Float64Array(K), m = new Float64Array(K), v = new Float64Array(K);
  const lr = 0.08, b1 = 0.9, b2 = 0.999;
  for (let it = 1; it <= iters; it++) {
    g.fill(0);
    for (const r of rows) {
      const n = r.off.length; let mx = -Infinity; const z = new Float64Array(n);
      for (let j = 0; j < n; j++) { let s = r.off[j]; for (let k = 0; k < K; k++) s += r.F[j * K + k] * w[k]; z[j] = s; if (s > mx) mx = s; }
      let tot = 0; for (let j = 0; j < n; j++) { z[j] = Math.exp(z[j] - mx); tot += z[j]; }
      for (let j = 0; j < n; j++) { const d = z[j] / tot - (j === r.y ? 1 : 0); if (!d) continue; for (let k = 0; k < K; k++) g[k] += d * r.F[j * K + k]; }
    }
    let gmax = 0; // stop once it has settled (same weights to 3 decimals, a fraction of the rounds)
    for (let k = 0; k < K; k++) gmax = Math.max(gmax, Math.abs(g[k] / rows.length + l2 * w[k]));
    if (it > 25 && gmax < 3e-4) break;
    for (let k = 0; k < K; k++) { // Adam step on the mean gradient + L2
      const gk = g[k] / rows.length + l2 * w[k];
      m[k] = b1 * m[k] + (1 - b1) * gk; v[k] = b2 * v[k] + (1 - b2) * gk * gk;
      w[k] -= lr * (m[k] / (1 - b1 ** it)) / (Math.sqrt(v[k] / (1 - b2 ** it)) + 1e-8);
    }
    if (onTick && it % 20 === 0) await onTick(it / iters);
  }
  return Array.from(w, x => +x.toFixed(4));
}
// add style weights to Maia's logits for these moves
export function styled(logits, F, w) {
  if (!w) return Array.from(logits);
  return Array.from(logits, (x, j) => { let s = x; for (let k = 0; k < K; k++) s += F[j * K + k] * w[k]; return s; });
}
