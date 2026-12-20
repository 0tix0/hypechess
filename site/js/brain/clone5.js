// hypechess — clone v5: plays like one specific person (AGPL-3.0-or-later)
// Every move: (1) Maia asked to play as this player plays at THIS clock level (their fitted rating and randomness
// for plenty of time / tight / scramble / last seconds); (2) in the first 40 plies, their own repertoire, their
// own rate of trying something new, and their habits when the opponent leaves their book (book5.js);
// (3) the move is drawn, not "best"; (4) then the time, from their own speed model (time5.js), depending on
// their clock, their rhythm over the last moves and what kind of move it is — premoves included.
import { Maia, historyFens, softmax, sample, uciOf } from './maia.js';
import * as B5 from './book5.js';
import { moveFeatures, styled } from './features.js';
import { drawTime5 } from './time5.js';
import { bucketOf, withSlips } from './persona5.js';
import { Chess } from '../chesslib.js';

// could this move have been queued before the opponent's last move (a premove)? Not when answering a check.
function premovable(ch, last, mv) {
  if (!last) return true;
  if (ch.inCheck()) return false;
  const f = last.before.split(' '); f[1] = f[1] === 'w' ? 'b' : 'w'; f[3] = '-';
  try { const c = new Chess(f.join(' ')); return c.moves({ verbose: true }).some(m => m.from === mv.from && m.to === mv.to); } catch (e) { return false; }
}
const dest = s => (s.replace(/[+#]$/, '').replace(/=[QRBN]$/, '').match(/[a-h][1-8]$/) || [''])[0];

export class ClonePlayer5 {
  constructor(persona, { rand = Math.random, maia = Maia } = {}) {
    this.P = persona; this.r = rand; this.M = maia; this.last = null; this.prev = null; this.prev2 = null; this.oppAfter = null;
    this.B = { ...persona.book, seen: new Set(persona.book.seen || []) };
    this.stats = { book: 0, human: 0, errorsTilted: 0 };
  }
  reset() { this.prev = this.prev2 = this.oppAfter = null; }

  // ch: chess.js game (clone to move). ctx: {left, oppLeft, base, inc, oppElo}. Returns {move, ms, why}
  async pick(ch, ctx) {
    const P = this.P, moves = ch.moves({ verbose: true }), ucis = moves.map(uciOf), sans = moves.map(m => m.san), ply = ch.history().length;
    const b = bucketOf(ctx.left, ctx.base), hist = ch.history();
    // how long the opponent took over their last move (from their clock), for the rhythm of the reply
    const opPrev = this.oppAfter != null ? Math.max(0, this.oppAfter - ctx.oppLeft + (ctx.inc || 0)) : null;
    let i = 0, why = 'only move', bookMove = false;
    if (moves.length > 1) {
      const d = P.level[b].d;
      const [res] = await this.M.run([{ hist: historyFens(ch), self: P.elo[b], oppo: (ctx.oppElo || P.rating) + d, moves: ucis }]);
      let p = softmax(P.style ? styled(res.logits, moveFeatures(ch, moves), P.style) : res.logits, P.temp[b]); // their level and style at this clock
      why = 'their level at this clock';
      if (ply < B5.BOOK_PLIES) {
        const key = B5.posKey(ch.fen()), ctxS = { op: ply ? hist[ply - 1].replace(/[+#]/g, '') : '^', prev: ply > 1 ? hist[ply - 2].replace(/[+#]/g, '') : '^', ply };
        const after = this.B.b > 0 ? moves.map(m => B5.posKey(m.after)) : null;
        const o = B5.openingDist(this.B, key, ucis, sans, p, ctxS, after); p = o.p;
        if (o.src === 'book') { why = 'their repertoire'; this.stats.book++; } else { why = 'their habits'; this.stats.human++; }
      } else this.stats.human++;
      p = withSlips(p, P.level[b].e || 0); // their rate of slips at this clock
      i = sample(p, this.r);
      const node = this.B.tree[B5.posKey(ch.fen())], e = node && node[ucis[i]]; bookMove = !!(e && e[1] >= 3);
    }
    const mv = moves[i], last = ch.history({ verbose: true }).at(-1), s = mv.san;
    const ls = last ? last.san : '';
    const m = { clk: ctx.left, opp: ctx.oppLeft ?? ctx.left, base: ctx.base, ply, prev: this.prev, prev2: this.prev2, opPrev,
      inCheck: ch.inCheck(), recap: s.includes('x') && ls.includes('x') && dest(s) === dest(ls), capture: s.includes('x'), check: /[+#]$/.test(s), book: bookMove };
    // chess.com doesn't time the first move of each side, so there is no data: a human beat
    let secs = ply < 2 ? 0.3 + 0.7 * this.r() : drawTime5(P.time, m, this.r, premovable(ch, last, mv));
    if (moves.length === 1 && secs > 0.4) secs = 0.2 + 0.2 * this.r(); // a forced move takes no thought
    this.prev2 = this.prev; this.prev = secs;
    this.oppAfter = ctx.oppLeft; // their clock when we move; their next move's time is measured from here
    this.last = { move: { from: mv.from, to: mv.to, promotion: mv.promotion }, ms: Math.max(40, secs * 1000), why, secs };
    return this.last;
  }
}
