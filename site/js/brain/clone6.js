// Hypechess — a clone at the board (AGPL-3.0-or-later)
// While you think, it thinks too: as soon as it has moved it decides whether to premove, which move, and how long into your think it would
// have clicked it — without knowing what you will play. So its premoves can fail, or be mistakes, exactly like a person's.
import { Hype, context, OSP } from './hype.js';
import * as B5 from './book5.js';
import { EDGE, level, stage, cap, uci, moveOdds, timeOdds, premoves, softmax } from './persona6.js';
import { Look } from './look.js';
import { Chess } from '../chesslib.js';
const sg = x => 1 / (1 + Math.exp(-x)), hist8 = ch => { const v = ch.history({ verbose: true }).slice(-7).map(m => m.before); v.push(ch.fen()); return v; };
const draw = (p, r) => { let x = r() * p.reduce((a, b) => a + b, 0); for (let i = 0; i < p.length; i++) { x -= p[i]; if (x <= 0) return i; } return p.indexOf(Math.max(...p)); };
// how often people move instantly, by the length of the game (from 940,000 real games)
const usual = base => (base <= 45 ? .26 : base <= 150 ? .14 : base <= 240 ? .07 : base <= 450 ? .035 : .013);
export class ClonePlayer6 {
  // base: the clock of this game. At a speed the clone was not built from, the moves are still theirs and the engine's own sense of the clock sets the pace
  constructor(P, { rand = Math.random, M = Hype, look = null, base = 0, borrowed = false } = {}) { this.how = { base, borrowed }; this.learn(P); this.r = rand; this.M = M; this.eye = look || new Look(1); this.t = []; this.ot = []; this.lost = 0; this.n = Array(12).fill(0); this.k = Array(12).fill(0); this.stats = { book: 0, human: 0, premoves: 0 }; this.plan = null; this.was = null; }
  // take a persona in; also in the middle of a game, when the full one is ready and the game was started on the early one
  learn(P) { const { base, borrowed } = this.how; if (borrowed) P = { ...P, tilt: Array(12).fill([0, 0, 0]), pre: Array(12).fill(0), real: Array(12).fill(usual(base)) }; else if (base) { const k = usual(base) / usual(+String(P.tc).split('+')[0]); if (k !== 1) P = { ...P, real: P.real.map(x => Math.min(.75, x * k)) }; } this.P = P; this.B = { ...P.book, seen: new Set(P.book.seen || []) }; }
  end() { this.eye.end(); this.over = true; }
  // their openings: only what they really play. A line they tried once or twice in a position they know well is left out
  opening(ch, ucis, sans, afterF, p, ply) {
    if (ply >= B5.BOOK_PLIES) return null; const h = ch.history(), key = B5.posKey(ch.fen()), bare = s => s.replace(/[+#]/g, ''), o = B5.openingDist(this.B, key, ucis, sans, p, { op: ply ? bare(h[ply - 1]) : '^', prev: ply > 1 ? bare(h[ply - 2]) : '^', ply }, this.B.b > 0 ? afterF.map(B5.posKey) : null);
    if (o.src === 'book' && o.A >= 25 && ply < 16) { const top = Math.max(...o.p), q = o.p.map(x => x < .06 && x < top / 4 ? 0 : x), s = q.reduce((a, b) => a + b, 0); return { ...o, p: q.map(x => x / s) }; } return o;
  }
  ctx(own, opp, c, ply, pre) { return context({ own, opp, base: c.base, inc: c.inc || 0, ply, t: this.t, ot: this.ot, site: this.P.site, pre }); }
  // called right after the clone has moved; c: { left, oppLeft, base, inc, oppElo }
  ponder(ch, c) {
    const P = this.P, ply = ch.history().length + 1, me = ch.turn() === 'w' ? 'b' : 'w', cell = level(c.left, c.base) * 3 + stage(ply), at = performance.now(); if (ply < 2 || ch.isGameOver()) return this.plan = null;
    const moves = premoves(ch.fen(), me), plan = this.plan = { ply, u: this.r(), at }; if (!moves.length) return this.plan = null;
    plan.ready = this.M.run([{ hist: hist8(ch), me, self: cap(P.rating), oppo: cap(c.oppElo || P.rating), osp: 1, pre: true, moves, ctx: this.ctx(c.left, c.oppLeft, c, ply, true) }]).then(([r]) => {
      // each instant move makes the next likelier; never let that run away from the share they really have
      const n = this.n[cell], bal = Math.min(1.6, (P.real[cell] * (n + 5) + .1) / (this.k[cell] + P.real[cell] * 5 + .1)); plan.chance = r.premove.map(l => Math.min(.97, 1.08 * bal * sg(l + P.pre[cell]))); plan.uci = moves[draw(moveOdds(r, P.W, 0), this.r)]; return plan; }).catch(() => null); }
  // did it premove, if the opponent thought for T seconds?
  committed(plan, T) { if (!plan || !plan.chance) return false; let i = 0; while (i < OSP.length - 2 && T > OSP[i + 1]) i++; const f = Math.max(0, Math.min(1, Math.log(Math.max(.05, T) / OSP[i]) / Math.log(OSP[i + 1] / OSP[i]))), best = Math.max(...plan.chance.slice(0, i + 1)); return plan.u < Math.max(best, plan.chance[i] + (plan.chance[i + 1] - plan.chance[i]) * f); }
  // → { move: { from, to, promotion }, secs (what it costs), ms (when to play it), pre, why } or { resign, ms }
  async pick(ch, c) {
    const P = this.P, V = ch.history({ verbose: true }), ply = V.length, last = V.at(-1), all = ch.moves({ verbose: true }), ucis = all.map(uci), lv = level(c.left, c.base), cell = lv * 3 + stage(ply), T = this.was != null && last ? Math.max(0, this.was - c.oppLeft + (c.inc || 0)) : null, t0 = performance.now(); if (T != null && ply > 2) this.ot.unshift(T);
    const go = (m, secs, why, pre = false) => { if (ply > 1) { this.t.unshift(secs); this.n[cell]++; if (secs <= .105) this.k[cell]++; } this.was = c.oppLeft; this.last = { move: { from: m.from, to: m.to, promotion: m.promotion }, secs, ms: pre ? 35 : secs * 1000, pre, why }; if (pre) this.stats.premoves++; return this.last; };
    const plan = this.plan && this.plan.ply === ply ? this.plan : null; this.plan = null; if (plan) await Promise.race([plan.ready, new Promise(r => setTimeout(r, 120))]); const did = this.committed(plan, T ?? 0), node = ply < B5.BOOK_PLIES && this.B.tree[B5.posKey(ch.fen())], known = node ? Object.values(node).reduce((a, e) => a + e[1], 0) : 0; let failed = false;
    if (did) { // the premove was clicked before this position was on the board: it is played if it is legal, good or bad
      const could = new Set(last ? premoves(last.before, last.color === 'w' ? 'b' : 'w') : []); let i = ucis.indexOf(plan.uci);
      if (known >= 3) { const p = this.opening(ch, ucis, all.map(m => m.san), all.map(m => m.after), ucis.map(() => 1 / ucis.length), ply).p.map((x, j) => could.has(ucis[j]) && node[ucis[j]] ? x : 0); i = p.some(x => x > 0) ? draw(p, this.r) : -1; }
      if (i >= 0) { this.stats[known >= 3 ? 'book' : 'human']++; return go(all[i], .1, 'premove', true); } failed = true; }
    const look = ply > 8 ? this.eye.cost(ch.fen(), ucis, c.left < 5 ? 6000 : undefined).catch(() => null) : null, [r] = await this.M.run([{ hist: hist8(ch), me: ch.turn(), self: cap(P.rating), oppo: cap(c.oppElo || P.rating), osp: T, moves: ucis, ctx: this.ctx(c.left, c.oppLeft, c, ply, false) }]), cost = look && await look;
    if (cost) { this.lost = cost.best < .05 ? this.lost + 1 : 0; if (this.lost >= 3 && ply > 20 && c.oppLeft > Math.min(15, c.base / 4) && this.r() < P.resign * .35) return { resign: true, ms: 400 + 900 * this.r(), move: null }; }
    let p = moveOdds(r, P.W, lv, cost && cost.q), why = 'their style'; const o = this.opening(ch, ucis, all.map(m => m.san), all.map(m => m.after), p, ply); if (o) { p = o.p; if (o.src === 'book') why = 'their repertoire'; } this.stats[why === 'their repertoire' ? 'book' : 'human']++;
    const i = draw(p, this.r), m = all[i]; if (ply < 2) return go(m, c.base < 60 ? .3 + .5 * this.r() : .5 + 1.2 * this.r(), why); // the first move has no clock to learn from
    const q = timeOdds(r.time, i, P.tilt[cell]); q[0] = 0; if (failed) q[1] *= .3; const b = draw(q, this.r), lo = EDGE[b - 1] ?? .105, hi = EDGE[b] ?? Math.min(150, c.base / 4); let s = lo * (hi / lo) ** this.r(); if (!(s > 0)) s = .3;
    return go(m, Math.max(.11, Math.min(s, Math.max(.12, c.left * .45))), why);
  }
}
