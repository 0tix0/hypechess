// hypechess — the clone: plays like one specific person (AGPL-3.0-or-later)
//
// Each move goes through four layers, all built from the person's own games at this speed (see persona.js):
//   1. Book     — in a position they've reached before, pick from the moves THEY played there, newest games
//                 counting most (blended with Maia so one-off moves don't dominate). Falls back to their games
//                 at other speeds.
//   2. Human    — otherwise ask Maia-3 "what would a player of their rating play here?" (last 8 positions).
//   3. Style    — tilt Maia's odds by their personal habits, with their own randomness at this clock level.
//   4. Errors   — at their current clock level, make "bad" moves as much more (or less) likely as they really are.
// Then the move is sampled (not "best"). The wait is copied from the most similar real moments in their games:
// same clock left, same stage of the game, same lead/deficit on the clock, same kind of move, and the same rhythm
// (how long their previous move took). Premoves, scramble speed and flagging all come from their real games.
import { Maia, historyFens, softmax, entropy, sample, score, clockBucket, uciOf } from './maia.js';
import { moveFeatures, styled } from './features.js';
import { posKey, bookMix, drawTime, timeQuery } from './persona.js';
import { Chess } from '../chesslib.js';

const BAD = 0.15;
// could this move have been premoved? (legal for us in the position before the opponent's last move, and not an answer to a check)
function premovable(ch, last, mv) {
  if (!last || ch.inCheck()) return !last;
  const f = last.before.split(' '); f[1] = f[1] === 'w' ? 'b' : 'w'; f[3] = '-';
  try { const c = new Chess(f.join(' ')); return c.moves({ verbose: true }).some(m => m.from === mv.from && m.to === mv.to); } catch (e) { return false; }
}
export class ClonePlayer {
  constructor(persona, { elo, rand = Math.random } = {}) { this.P = persona; this.elo = elo || persona.elo; this.r = rand; this.last = null; this.prev = null; this.stats = { book: 0, human: 0, errorsTilted: 0 }; }
  reset() { this.prev = null; }

  // ch: chess.js game (clone to move). ctx: {left, oppLeft, base, oppElo}. Returns {move, ms, why}
  async pick(ch, ctx) {
    const t0 = performance.now();
    const P = this.P, moves = ch.moves({ verbose: true }), ucis = moves.map(uciOf), ply = ch.history().length;
    const bucket = clockBucket(ctx.left, ctx.base);
    if (moves.length === 1) return this.done(ch, moves[0], 'only move', ctx, ply, 0, t0);
    const [res] = await Maia.run([{ hist: historyFens(ch), self: this.elo, oppo: (ctx.oppElo || P.rating) + (P.dElo || 0), moves: ucis }]);
    const F = moveFeatures(ch, moves, ply);
    let p = softmax(styled(res.logits, F, P.style), (P.tempB && P.tempB[bucket]) || P.temp || 1);
    const H = entropy(softmax(res.logits));
    // 1. book: their own moves in positions they've seen before (this speed first, then their other speeds)
    const k = posKey(ch.fen()), own = P.tree[k], node = own || (P.back && P.back[k]);
    if (node) {
      p = bookMix(p, ucis, node, own ? 2 : 4);
      const i = sample(p, this.r); this.stats.book++;
      const W = Object.values(node).reduce((a, b) => a + b, 0);
      return this.done(ch, moves[i], `book: their move here ${Math.round(100 * (node[ucis[i]] || 0) / W)}% of the time`, ctx, ply, H, t0);
    }
    // 4. their mistake rate at this clock level (only if this device has time to look one move ahead)
    const mult = P.err && P.err.mult ? P.err.mult[bucket] : 1;
    const plannedMs = this.thinkSeconds(ctx, ply, H, { inCheck: ch.inCheck() }, true) * 1000;
    if (Math.abs(Math.log(mult)) > 0.12 && Maia.cost(5) < plannedMs * 0.6) {
      const cand = p.map((x, i) => i).sort((a, b) => p[b] - p[a]).slice(0, 5);
      const after = cand.map(i => { const c2 = new Chess(moves[i].after); return { fen: moves[i].after, fixed: c2.isCheckmate() ? 1 : c2.isDraw() ? 0.5 : null }; });
      const hist = historyFens(ch), live = after.filter(a => a.fixed == null);
      const out = await Maia.run(live.map(a => ({ hist: [...hist, a.fen].slice(-8), self: (ctx.oppElo || P.rating) + (P.dElo || 0), oppo: this.elo, moves: [] }))); let j = 0;
      const v = after.map(a => a.fixed != null ? a.fixed : 1 - score(out[j++].wdl)), best = Math.max(...v);
      let changed = false;
      cand.forEach((i, c) => { if (best - v[c] >= BAD) { p[i] *= mult; changed = true; } });
      if (changed) { const s = p.reduce((a, b) => a + b, 0); p = p.map(x => x / s); this.stats.errorsTilted++; }
    }
    const i = sample(p, this.r, 0.98); this.stats.human++;
    return this.done(ch, moves[i], 'their style', ctx, ply, H, t0, plannedMs);
  }

  // how long they'd take here, copied from the most similar real moments (seconds)
  // sit: {inCheck, obvious}. peek = planning only (don't touch the rhythm)
  thinkSeconds(ctx, ply, H, sit = {}, peek = false) {
    const P = this.P, T = P.tm;
    if (ply < 2) return 0.25 + 0.6 * this.r(); // first move: chess.com doesn't time it, so there's no data; humans take a beat
    if (!T || !T.n) return Math.max(0.15, 0.012 * ctx.base);
    // a different clock from the one they usually play: compare at the same share of the clock while there's time,
    // but at the same real seconds in a scramble (reaction time doesn't scale)
    const nb = (T.bases || [T.base]).reduce((a, b) => Math.abs(Math.log(b / ctx.base)) < Math.abs(Math.log(a / ctx.base)) ? b : a);
    const rb = nb / ctx.base, f = Math.min(1, (ctx.left / ctx.base) / 0.2), sc = rb ** f;
    const q = timeQuery({ clkBefore: ctx.left * sc, oppLeft: (ctx.oppLeft ?? ctx.left) * sc, base: nb, prev: this.prev == null ? null : this.prev * sc, ply, inCheck: sit.inCheck, obvious: sit.obvious });
    let s = drawTime(T, q, this.r) / (sc ** 0.85);
    if (s <= 0.11) return 0.06 + 0.06 * this.r(); // a premove
    s *= 0.92 + 0.16 * this.r();
    if (P.cplx && H) s *= Math.max(0.7, Math.min(1.5, Math.exp(P.cplx * (H - P.hMean))));
    return Math.max(0.15, s);
  }
  done(ch, mv, why, ctx, ply, H, t0, planned = null) {
    const last = ch.history({ verbose: true }).at(-1), recap = !!(mv.captured && last && last.captured && last.to === mv.to);
    let s = planned != null && !recap ? planned / 1000 : this.thinkSeconds(ctx, ply, H, { inCheck: ch.inCheck(), obvious: recap || why === 'only move' });
    let w = s;
    // a premove only works for a move they could have queued before the opponent moved; otherwise they need a human reaction
    if (w <= 0.13 && !premovable(ch, last, mv)) w = 0.17 + 0.16 * this.r();
    this.prev = w; s = w;
    // the caller waits ms from when pick() started, so model time already spent counts towards it
    this.last = { move: { from: mv.from, to: mv.to, promotion: mv.promotion }, ms: Math.max(40, s * 1000), why };
    return this.last;
  }
}
