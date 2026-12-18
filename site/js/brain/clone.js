// hypechess — the clone: plays like one specific person (AGPL-3.0-or-later)
//
// Each move goes through four layers, all built from the person's own games (see persona.js):
//   1. Book     — in a position they've reached before, pick from the moves THEY played there, as often
//                 as they played them (blended with Maia so one-off moves don't dominate).
//   2. Human    — otherwise ask Maia-3 "what would a player of their rating play here?" (uses the last
//                 8 positions, both ratings).
//   3. Style    — tilt Maia's odds by their personal habits (more checks, early queen, retreats …).
//   4. Errors   — at their current clock level, make "bad" moves exactly as much more (or less) likely
//                 as they really are for this person. Bad = gives away ≥15% expected score (Maia's
//                 value head looking one move ahead).
// Then the move is sampled (not "best"), and the wait time is drawn from how long they really take in
// that phase, at that clock, in that kind of position — including premoves, scramble speed and flagging.
import { Maia, historyFens, softmax, entropy, sample, score, clockBucket, uciOf } from './maia.js';
import { moveFeatures, styled } from './features.js';
import { posKey, timeKey, QS } from './persona.js';
import { Chess } from '../chesslib.js';

const BAD = 0.15;
export class ClonePlayer {
  constructor(persona, { elo, rand = Math.random } = {}) { this.P = persona; this.elo = elo || persona.elo; this.r = rand; this.last = null; this.stats = { book: 0, human: 0, errorsTilted: 0 }; }

  // ch: chess.js game (clone to move). ctx: {left, base, oppElo}. Returns {move, ms, why}
  async pick(ch, ctx) {
    const P = this.P, moves = ch.moves({ verbose: true }), ucis = moves.map(uciOf), ply = ch.history().length;
    const bucket = clockBucket(ctx.left, ctx.base);
    if (moves.length === 1) return this.done(ch, moves[0], 'only move', ctx, ply, 0, true);
    // ratings on the model's scale: their fitted level, and the opponent shifted by the same amount
    const [res] = await Maia.run([{ hist: historyFens(ch), self: this.elo, oppo: (ctx.oppElo || P.rating) + (P.dElo || 0), moves: ucis }]);
    const F = moveFeatures(ch, moves, ply);
    let p = softmax(styled(res.logits, F, P.style), P.temp || 1);
    const H = entropy(softmax(res.logits));
    // 1. book: their own moves in positions they've seen before
    const node = P.tree[posKey(ch.fen())];
    if (node) {
      const tot = Object.values(node).reduce((a, b) => a + b, 0), A = 1.5; // A = how much the model can still pull
      p = p.map((q, i) => ((node[ucis[i]] || 0) + A * q) / (tot + A));
      const i = sample(p, this.r); this.stats.book++;
      return this.done(ch, moves[i], `book: played here in ${node[ucis[i]] || 0} of ${tot} games`, ctx, ply, H);
    }
    // 4. their mistake rate at this clock level (only if this device has time to look one move ahead)
    const mult = P.err && P.err.mult ? P.err.mult[bucket] : 1;
    const plannedMs = this.thinkSeconds(ctx, ply, H, false, ch.inCheck()) * 1000;
    if (Math.abs(Math.log(mult)) > 0.12 && Maia.cost(5) < plannedMs * 0.7) {
      const cand = p.map((x, i) => i).sort((a, b) => p[b] - p[a]).slice(0, 5);
      const after = cand.map(i => { const c2 = new Chess(moves[i].after); return { fen: moves[i].after, fixed: c2.isCheckmate() ? 1 : c2.isDraw() ? 0.5 : null }; });
      const hist = historyFens(ch), live = after.filter(a => a.fixed == null);
      const out = await Maia.run(live.map(a => ({ hist: [...hist, a.fen].slice(-8), self: (ctx.oppElo || P.rating) + (P.dElo || 0), oppo: this.elo, moves: [] }))); let k = 0;
      const v = after.map(a => a.fixed != null ? a.fixed : 1 - score(out[k++].wdl)), best = Math.max(...v);
      let changed = false;
      cand.forEach((i, j) => { if (best - v[j] >= BAD) { p[i] *= mult; changed = true; } });
      if (changed) { const s = p.reduce((a, b) => a + b, 0); p = p.map(x => x / s); this.stats.errorsTilted++; }
    }
    const i = sample(p, this.r, 0.98); this.stats.human++;
    return this.done(ch, moves[i], 'their style', ctx, ply, H, false, plannedMs);
  }

  // how long they'd take: sample their real distribution for this phase × clock × situation
  thinkSeconds(ctx, ply, H, obvious, inCheck) {
    const P = this.P, b = clockBucket(ctx.left, ctx.base), sit = inCheck ? 2 : obvious ? 1 : 0;
    const q = P.time.q[timeKey(ply < 16 ? 0 : 1, b, sit)] || P.time.q[timeKey(ply < 16 ? 0 : 1, b, 0)] || P.time.q[timeKey(1, b, 0)];
    let frac;
    if (q) { // inverse-CDF sampling: pick a probability u, find its segment between two stored quantiles, interpolate
      const u = Math.min(0.99, this.r()); let i = 0; while (i < QS.length - 2 && QS[i + 1] <= u) i++;
      frac = q[i] + (q[i + 1] - q[i]) * (u - QS[i]) / (QS[i + 1] - QS[i]); }
    else frac = 0.012;
    let s = frac * ctx.base;
    if (P.cplx && H) s *= Math.max(0.5, Math.min(2, Math.exp(P.cplx * (H - P.hMean)))); // slower where many moves look fine
    return s;
  }
  done(ch, mv, why, ctx, ply, H, forced = false, planned = null) {
    const last = ch.history({ verbose: true }).at(-1), recap = !!(mv.captured && last && last.captured && last.to === mv.to);
    const s = planned != null && !recap ? planned / 1000 : this.thinkSeconds(ctx, ply, H, forced || recap, ch.inCheck());
    this.last = { move: { from: mv.from, to: mv.to, promotion: mv.promotion }, ms: Math.max(40, s * 1000), why };
    return this.last;
  }
}
