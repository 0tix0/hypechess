// Hypechess — tricks: how a strong player plays against someone weaker (AGPL-3.0-or-later)
// Measured on real bullet games of grandmasters: against equals an unsound move gains nothing, but against a player a few hundred points
// lower the next mistake is about twice as big. So the question is not only "what does this move cost?" but "what will YOU play next, and what
// does that cost you?". For a handful of moves the engine predicts the answers of a player of your rating, Stockfish prices each answer, and
// the clone sees which moves are hard to meet. It does this while you think, for the replies you are most likely to make, so the trick is
// ready before you have moved, and so is the punishment.
import { softmax } from './persona6.js';
import { Chess } from '../chesslib.js';
const uci = m => m.from + m.to + (m.promotion || ''), KIDS = 7, WRONG = .12; // an answer that gives away 12% or more has fallen for it
// for the side to move in ch: how hard each candidate is to answer. o: { M, eye, hist (fens, current last), ucis, all, odds, q, who: { me, self, oppo }, ctx: after => context for the opponent, stop }
// lim: the most a candidate may cost; someone who is winning easily keeps it simple
// → Map index → { T: what the opponent is expected to give away, fall: how likely a real mistake is, wrong: [{ u, p, loss, fen }] }
export async function hard({ M, eye, hist, all, odds, q, me, self, oppo, ctx, osp = .5, lim = .17, n = KIDS, nodes = 7000, stop = () => false }) {
  const forcing = m => m.captured || /[+]/.test(m.san), pick = odds.map((p, i) => i).filter(i => q[i] <= lim && (odds[i] >= .007 || (forcing(all[i]) && odds[i] >= .0012))).sort((a, b) => odds[b] - odds[a]).slice(0, n); if (pick.length < 2) return new Map();
  const kids = pick.map(i => { const c = new Chess(all[i].after), mv = c.moves({ verbose: true }); return { i, fen: all[i].after, mv, us: mv.map(uci) }; }).filter(k => k.mv.length), you = me === 'w' ? 'b' : 'w'; if (stop()) return new Map();
  const R = await M.run(kids.map(k => ({ hist: [...hist.slice(-7), k.fen], me: you, self: oppo, oppo: self, osp, moves: k.us, time: false, ctx }))); if (stop()) return new Map();
  const out = new Map(); await Promise.all(kids.map(async (k, j) => { const p = softmax(R[j].logits), c = await eye.cost(k.fen, k.us, nodes, true); let T = 0, fall = 0; const wrong = []; p.forEach((x, z) => { T += x * c.q[z]; if (c.q[z] >= WRONG && x >= .02) { fall += x; wrong.push({ u: k.us[z], san: k.mv[z].san, p: x, loss: c.q[z], fen: k.mv[z].after }); } }); out.set(k.i, { T, fall, wrong: wrong.sort((a, b) => b.p * b.loss - a.p * a.loss).slice(0, 4) }); }));
  return out;
}
// is this choice a trick? It gives something away, or is far harder to meet than the plain good move, and you may well go wrong
export function isTrick(i, q, H) { const h = H.get(i); if (!h || h.fall < .2) return false; let best = null; for (const [j, x] of H) if (q[j] < .02 && (best == null || x.T < best)) best = x.T; return q[i] >= .03 || (best != null && h.T - best >= .06); }
