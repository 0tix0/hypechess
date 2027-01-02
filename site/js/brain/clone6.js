// Hypechess — a clone at the board (AGPL-3.0-or-later)
// It knows who sits opposite: against someone weaker it opens the way they do against weaker players, allows itself more, and looks for
// moves that you, at your rating, are likely to answer wrongly (tricks.js). A trick it has ready is played at once, and so is the punishment.
// While you think, it thinks too: as soon as it has moved it decides whether to premove, which move, and how long into your think it would
// have clicked it — without knowing what you will play. So its premoves can fail, or be mistakes, exactly like a person's.
import { Hype, context, OSP } from './hype.js';
import * as B5 from './book5.js';
import { EDGE, level, stage, cap, uci, moveOdds, timeOdds, premoves, softmax, rushOf, spend, awake, easier } from './persona6.js';
import { feel, timeFrom } from './own.js';
import { Look } from './look.js';
import { Swift } from './flash.js';
import { hard, isTrick } from './tricks.js';
import { Chess } from '../chesslib.js';
import { squares, see, idx } from '../tactics.js';
const sg = x => 1 / (1 + Math.exp(-x)), hist8 = ch => { const v = ch.history({ verbose: true }).slice(-7).map(m => m.before); v.push(ch.fen()); return v; };
const draw = (p, r) => { let x = r() * p.reduce((a, b) => a + b, 0); for (let i = 0; i < p.length; i++) { x -= p[i]; if (x <= 0) return i; } return p.indexOf(Math.max(...p)); };
// how often people move instantly, by the length of the game (from 940,000 real games)
const usual = base => (base <= 45 ? .26 : base <= 150 ? .14 : base <= 240 ? .07 : base <= 450 ? .035 : .013);
// a move nobody thinks about: the only one, taking back, a piece for nothing, the way out of a check, or what nearly everybody would play.
// p: how likely they are to play each move. The real players take their time over some of these; at the board that only feels like a computer waiting
export function plainMove(ch, all, i, p, last) {
  if (all.length === 1) return true; const m = all[i], x = p[i]; if (x >= .8) return true; if (x < .4) return false;
  if (last && last.san.includes('+') && all.length <= 3) return true; if (!m.captured) return false;
  const wins = m.flags.includes('e') ? 1 : see(squares(ch.fen()), idx(m.to), m.color, idx(m.from)); return last && last.captured && m.to === last.to ? wins >= 0 : wins >= 2 && x >= .5;
}
// how long the hand needs for one, in seconds: a little longer in slower games
const reflex = (base, r) => (base <= 45 ? .26 : base <= 120 ? .33 : base <= 240 ? .55 : base <= 450 ? .8 : 1.2) * Math.exp(.35 * Math.sqrt(-2 * Math.log(1 - r())) * Math.cos(2 * Math.PI * r()));
export class ClonePlayer6 {
  // base: the clock of this game. At a speed the clone was not built from, the moves are still theirs and the engine's own sense of the clock sets the pace
  constructor(P, { rand = Math.random, M = Hype, look = null, swift = Swift, base = 0, borrowed = false, off = 0, pace = 1 } = {}) { this.swift = swift; swift && swift.load().then(() => { this.sharp = true; }, () => {}); /* sharp: ready to be asked */ this.how = { base, borrowed }; this.pace = pace; /* below 1: they got less time than you and hurry from the first move */ this.off = off; /* moves played before the position it starts from */ this.learn(P); this.r = rand; this.M = M; this.eye = look || new Look(1); this.spare = 0; /* seconds saved on plain moves, for the hard ones */ if (!look) this.eye.go('rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1', 1, 500, true); /* starting Stockfish takes half a second: not in the middle of the game */ this.t = []; this.ot = []; this.lost = 0; this.n = Array(12).fill(0); this.k = Array(12).fill(0); this.stats = { book: 0, human: 0, premoves: 0 }; this.rn = Array(9).fill(0); this.rk = Array(9).fill(0); this.av = Array(9).fill(null); this.slow = null; this.bad = [2.1, 6]; /* premoves that could not be played, of all it made */ this.plan = null; this.was = null; this.tricks = []; this.prep = new Map(); this.bait = null; this.gen = 0; }
  // take a persona in; also in the middle of a game, when the full one is ready and the game was started on the early one
  learn(P) { const { base, borrowed } = this.how; P = awake(P); if (borrowed) P = { ...P, clock: null, tilt: Array(12).fill([0, 0, 0]), pre: Array(12).fill(0), real: Array(12).fill(usual(base)) }; else if (base) { const k = usual(base) / usual(+String(P.tc).split('+')[0]); if (k !== 1) P = { ...P, real: P.real.map(x => Math.min(.75, x * k)) }; }
    // known from their one-minute games and now playing thirty seconds: measured against masters' real 30-second games, they were an eighth too slow and premoved too little
    this.quick = !borrowed && base > 0 && base <= 45 && +String(P.tc).split('+')[0] >= 60; if (this.quick) P = { ...P, real: P.real.map(x => Math.min(.75, x * 1.28)) }; this.P = P; this.B = { ...P.book, seen: new Set(P.book.seen || []) }; }
  end() { this.gen++; this.eye.end(); this.over = true; }
  // how far below them the opponent is, and how much of that they use: 0 = they play you like an equal, 1 = every trick in the book
  gap(c) { return this.P.rating - (c.oppElo || this.P.rating); }
  sly(c) { const k = this.P.rating >= 1900 ? 1 : this.P.rating >= 1500 ? .5 : 0; return k * Math.max(0, Math.min(1, (this.gap(c) - 100) / 200)); }
  // their style, a little less careful against someone weaker
  weights(c) { const W = this.P.W, x = 1 - (1 - (W.loose || .85)) * Math.max(0, Math.min(1, (this.gap(c) - 100) / 200)); return x === 1 ? W : { ...W, care: W.care.map(v => v * x), ...(W.price ? { price: easier(x)(W.price) } : {}) }; }
  // a game that is already under way: how long the last moves of both took (newest first), and what the other side's clock said after the clone's last move
  resume({ t = [], ot = [], was = null }) { this.t = t.slice(0, 6); this.ot = ot.slice(0, 6); this.was = was; }
  opp(c, ply, think) { return context({ own: c.oppLeft, opp: c.left, base: c.base, inc: c.inc || 0, ply, t: this.ot, ot: this.t, site: this.P.site }); }
  // their openings: only what they really play. A line they tried once or twice in a position they know well is left out
  opening(ch, ucis, sans, afterF, p, ply) {
    if (ply >= B5.BOOK_PLIES || this.off) return null; const h = ch.history(), key = B5.posKey(ch.fen()), bare = s => s.replace(/[+#]/g, ''), o = B5.openingDist(this.B, key, ucis, sans, p, { op: ply ? bare(h[ply - 1]) : '^', prev: ply > 1 ? bare(h[ply - 2]) : '^', ply }, this.B.b > 0 ? afterF.map(B5.posKey) : null);
    if (o.src === 'book' && o.A >= 25 && ply < 16) { const top = Math.max(...o.p), q = o.p.map(x => x < .06 && x < top / 4 ? 0 : x), s = q.reduce((a, b) => a + b, 0); return { ...o, p: q.map(x => x / s) }; } return o;
  }
  ctx(own, opp, c, ply, pre) { return context({ own, opp, base: c.base, inc: c.inc || 0, ply, t: this.t, ot: this.ot, site: this.P.site, pre }); }
  // called right after the clone has moved; c: { left, oppLeft, base, inc, oppElo }
  ponder(ch, c) {
    const P = this.P, ply = ch.history().length + 1 + this.off, me = ch.turn() === 'w' ? 'b' : 'w', cell = level(c.left, c.base) * 3 + stage(ply), at = performance.now(); if (ply < 2 || ch.isGameOver()) return this.plan = null;
    const moves = premoves(ch.fen(), me), plan = this.plan = { ply, u: this.r(), at }; if (!moves.length) return this.plan = null;
    plan.ready = this.M.run([{ hist: hist8(ch), me, self: cap(P.rating), oppo: cap(c.oppElo || P.rating), osp: 1, pre: true, moves, own: true, ctx: this.ctx(c.left, c.oppLeft, c, ply, true) }]).then(([r]) => {
      // each instant move makes the next likelier; never let that run away from the share they really have
      const b = rushOf(c.left); if (P.rush && b < 8 && c.base <= 200) { // in a hurry: as often at once as they really do with this much time left, and more on the moves that ask for it
        const T = Math.max(.1, Math.min(2, this.ot.length ? this.ot.slice(0, 3).reduce((a, x) => a + x, 0) / Math.min(3, this.ot.length) : .4)), L = p => Math.log(p / (1 - p)), aim = P.rush.inst[b], want = Math.max(.03, Math.min(.98, aim * 1.06 / (1 - this.bad[0] / this.bad[1]) + (aim * this.rn[b] - this.rk[b]) * .3)), now = this.at(r.premove, T); this.av[b] = this.av[b] == null ? now : this.av[b] + .2 * (now - this.av[b]); const push = L(want) - this.av[b]; plan.chance = r.premove.map(l => Math.min(.985, sg(l + push))); }
      else { const n = this.n[cell], bal = Math.min(1.6, (P.real[cell] * (n + 5) + .1) / (this.k[cell] + P.real[cell] * 5 + .1)); plan.chance = r.premove.map(l => Math.min(.97, 1.08 * bal * sg(l + P.pre[cell]))); }
      plan.uci = moves[draw(moveOdds(r, P.W, 0), this.r)]; return plan; }).catch(() => null); this.scout(ch, c, ply, plan.ready); }
  // while you think: the punishment for the trick just played, then tricks against the two answers you are most likely to give
  async scout(ch, c, ply, first) {
    const gen = ++this.gen, stop = () => gen !== this.gen || this.over, sly = this.sly(c), P = this.P, you = ch.turn(), me = you === 'w' ? 'b' : 'w'; this.prep.clear(); this.eye.drop && this.eye.drop(); if (!sly) return; await first; if (stop()) return;
    try {
      const b = this.bait; if (b && b.ply === ply - 2) for (const w of b.wrong) { const m = await this.eye.go(w.fen, 1, 12000, true); if (m.size) w.punish = [...m.keys()][0]; if (stop()) return; }
      if (c.left < 1.5 || ply < 6) return; const all = ch.moves({ verbose: true }), us = all.map(uci), hist = hist8(ch); if (all.length < 2) return;
      const [r] = await this.M.run([{ hist, me: you, self: cap(c.oppElo), oppo: cap(P.rating), osp: this.last ? this.last.secs : .5, moves: us, time: false, ctx: this.opp(c, ply - 1) }]); if (stop()) return;
      const p = softmax(r.logits), L = p.map((_, i) => i).sort((x, y) => p[y] - p[x]).slice(0, 2);
      for (const j of L) {
        if (p[j] < .12) break; const c2 = new Chess(all[j].after), mv = c2.moves({ verbose: true }), u2 = mv.map(uci); if (mv.length < 4) continue; const h2 = [...hist.slice(-7), all[j].after], own = Math.max(.3, c.left), left = Math.max(.3, c.oppLeft - .7);
        const [[r2], cost] = await Promise.all([this.M.run([{ hist: h2, me, self: cap(P.rating), oppo: cap(c.oppElo), osp: .7, moves: u2, time: false, own: true, ctx: this.ctx(own, left, c, ply, false) }]), this.eye.cost(all[j].after, u2, 12000, true)]); if (stop()) return;
        const odds = moveOdds(r2, this.weights(c), level(own, c.base), cost.q, cost.best, ply + 1), H = await hard({ M: this.M, eye: this.eye, hist: h2, all: mv, odds, q: cost.q, lim: cost.best > .88 ? .05 : .17, me, self: cap(P.rating), oppo: cap(c.oppElo), ctx: this.opp({ ...c, oppLeft: left }, ply + 1), stop }); if (stop()) return;
        this.prep.set(all[j].after, { H, cost });
      }
    } catch (e) { /* no tricks this time */ }
  }
  // a row given for some opponent think times, read at T seconds
  at(row, T) { let i = 0; while (i < OSP.length - 2 && T > OSP[i + 1]) i++; const f = Math.max(0, Math.min(1, Math.log(Math.max(.05, T) / OSP[i]) / Math.log(OSP[i + 1] / OSP[i]))); return row[i] + (row[i + 1] - row[i]) * f; }
  // did it premove, if the opponent thought for T seconds?
  committed(plan, T) { if (!plan || !plan.chance) return false; let i = 0; while (i < OSP.length - 2 && T > OSP[i + 1]) i++; return plan.u < Math.max(...plan.chance.slice(0, i + 1), this.at(plan.chance, T)); }
  // → { move: { from, to, promotion }, secs (what it costs), ms (when to play it), pre, why } or { resign, ms }
  async pick(ch, c) {
    const P = this.P, V = ch.history({ verbose: true }), ply = V.length + this.off, last = V.at(-1), all = ch.moves({ verbose: true }), ucis = all.map(uci), lv = level(c.left, c.base), cell = lv * 3 + stage(ply), sly = this.sly(c), W = this.weights(c), here = ch.fen(), ready = this.prep.get(here), T = this.was != null && last ? Math.max(0, this.was - c.oppLeft + (c.inc || 0)) : null, t0 = performance.now(); if (T != null && ply > 2) this.ot.unshift(T); this.gen++; this.prep.clear(); this.eye.drop && this.eye.drop(); this.B.vs = B5.VS(this.gap(c)); if (this.B.vs === 2 && this.B.m < 3) this.B.m = 3;
    const go = (m, secs, why, pre = false) => { if (ply > 1) { this.t.unshift(secs); this.n[cell]++; this.rn[rushOf(c.left)]++; if (secs <= .105) { this.k[cell]++; this.rk[rushOf(c.left)]++; } } this.was = c.oppLeft; this.last = { move: { from: m.from, to: m.to, promotion: m.promotion }, secs, ms: pre ? 35 : secs * 1000, pre, why }; if (pre) this.stats.premoves++; return this.last; };
    // the last trick: did you fall for it? Then the answer has been waiting
    const bait = this.bait; this.bait = null; if (bait && bait.ply === ply - 2) { const w = bait.wrong.find(x => x.fen === here); bait.log.reply = last.san; bait.log.fell = !!w; if (w) { bait.log.loss = w.loss; const m = w.punish && all[ucis.indexOf(w.punish)]; if (m) { this.plan = null; bait.log.punish = m.san; this.stats.human++; return go(m, Math.max(.11, Math.min(c.left * .3, .12 + .3 * this.r() ** 2)), 'punish'); } } }
    const plan = this.plan && this.plan.ply === ply ? this.plan : null; this.plan = null; if (plan) await Promise.race([plan.ready, new Promise(r => setTimeout(r, 120))]); const did = this.committed(plan, T ?? 0), node = ply < B5.BOOK_PLIES && this.B.tree[B5.posKey(ch.fen())], known = node ? Object.values(node).reduce((a, e) => a + e[1], 0) : 0; let failed = false;
    if (did) { // the premove was clicked before this position was on the board: it is played if it is legal, good or bad
      const could = new Set(last ? premoves(last.before, last.color === 'w' ? 'b' : 'w') : []); let i = ucis.indexOf(plan.uci);
      if (known >= 3) { const p = this.opening(ch, ucis, all.map(m => m.san), all.map(m => m.after), ucis.map(() => 1 / ucis.length), ply).p.map((x, j) => could.has(ucis[j]) && node[ucis[j]] ? x : 0); i = p.some(x => x > 0) ? draw(p, this.r) : -1; }
      this.bad[1]++; if (i >= 0) { this.stats[known >= 3 ? 'book' : 'human']++; return go(all[i], .1, 'premove', true); } this.bad[0]++; failed = true; }
    // little time on either clock: every move they think of is played on in no time, with both clocks running, and what wins most often is what they go for
    const rush = this.sharp && P.rating >= 1900 && ply > 8 && all.length > 1 && c.base <= 200 && Math.min(c.left, c.oppLeft) < Math.min(15, c.base * .3), dirty = rush ? this.swift.choose({ fen: here, left: ch.turn() === 'w' ? { w: c.left, b: c.oppLeft } : { w: c.oppLeft, b: c.left }, r: ch.turn() === 'w' ? { w: P.rating, b: c.oppElo || P.rating } : { w: c.oppElo || P.rating, b: P.rating }, base: c.base, inc: c.inc || 0, ply, t: { [ch.turn()]: this.t.slice(0, 2), [ch.turn() === 'w' ? 'b' : 'w']: this.ot.slice(0, 2) }, hist: V.slice(-2).map(uci), cap: !!(last && last.captured) }, 7, c.left < 2 ? 16 : 28, c.left < 5 ? .15 : .3, c.left < 1.5 ? 2 : 3).catch(() => null) : null;
    const look = ready ? Promise.resolve(ready.cost) : ply > 8 ? this.eye.cost(here, ucis, c.left < 5 ? 6000 : undefined).catch(() => null) : null, [r] = await this.M.run([{ hist: hist8(ch), me: ch.turn(), self: cap(P.rating), oppo: cap(c.oppElo || P.rating), osp: T, moves: ucis, own: true, ctx: this.ctx(c.left, c.oppLeft, c, ply, false) }]), cost = look && await look;
    if (cost) { this.lost = cost.best < .05 ? this.lost + 1 : 0; if (this.lost >= 3 && ply > 20 && c.oppLeft > Math.min(15, c.base / 4) && this.r() < P.resign * .35) return { resign: true, ms: 400 + 900 * this.r(), move: null }; }
    let p = moveOdds(r, W, lv, cost && cost.q, cost ? cost.best : .5, ply); const D = dirty && await Promise.race([dirty, new Promise(z => setTimeout(z, 160, null))]); if (D && D.length > 1) { const best = Math.max(...D.map(x => x.w)), grip = Math.max(0, Math.min(1, (P.rating - 1900) / 700)) * 9, m = new Map(D.map(x => [x.uci, x.w])), hang = new Map(D.map(x => [x.uci, x.v || 0])); /* v: what it loses in the next moves, in pawns: even with seconds left they rarely hang a piece */ p = p.map((x, i) => x * Math.exp(-grip * Math.min(.5, best - (m.get(ucis[i]) ?? Math.min(best - .12, ...D.map(y => y.w)))) - grip / 9 * Math.min(6, hang.get(ucis[i]) ?? .7))); const sum = p.reduce((a, b) => a + b, 0); p = p.map(x => x / sum); this.stats.rush = (this.stats.rush || 0) + 1; }
    let why = 'their style', H = ready && ready.H; const nerve = sly * .75 * W.care[lv], bend = () => { let base = null; for (const [i, h] of H) if (cost.q[i] < .02 && (base == null || p[i] > p[base])) base = i; const b0 = base == null ? .03 : H.get(base).T; const q = p.map((x, i) => (H.has(i) ? x * Math.exp(Math.min(3, nerve * (H.get(i).T - b0))) : x)), s = q.reduce((a, b) => a + b, 0); return q.map(x => x / s); };
    const go4 = () => { // most of the time they go for it: the trick that promises most, as long as it is worth at least as much as the plain move
      if (this.r() > sly * (this.P.W.bold ?? .62)) return -1; let base = 0, b = -1, top = -1; for (const [j, x] of H) if (cost.q[j] < .02) base = Math.max(base, x.T); for (const [j, x] of H) if (isTrick(j, cost.q, H)) { const v = x.T - cost.q[j] - base; if (v > -.035 && v + .04 * this.r() > top) { top = v; b = j; } } return b; };
    const o = this.opening(ch, ucis, all.map(m => m.san), all.map(m => m.after), p, ply); if (o) { p = o.p; if (o.src === 'book') why = 'their repertoire'; } const mine = why === 'their repertoire'; let want = -1; if (H && H.size && !mine) { p = bend(); want = go4(); } else H = null; this.stats[why === 'their repertoire' ? 'book' : 'human']++;
    let i = want >= 0 ? want : draw(p, this.r), m = all[i]; if (ply < 2) return go(m, c.base < 60 ? .3 + .5 * this.r() : .5 + 1.2 * this.r(), why); // the first move has no clock to learn from
    const plain = !(cost && cost.q[i] > .12) && plainMove(ch, all, i, p, last), rb = rushOf(c.left); let s;
    if (P.clock && r.hid) { // their own clock layer: how long this person takes over a move like this one, here and now
      const q = P.clock.odds({ T: r.time.subarray(i * 32, i * 32 + 32), h: r.hid.subarray(i * 128, i * 128 + 128), f: feel(softmax(r.logits), i, { prev: last, to: m.to, took: !!m.captured, check: m.san.includes('+'), left: c.left, oleft: c.oppLeft, base: c.base, osp: T, ply, known }) });
      // some moves they have on the board before you let go of yours far more often than others (taking back, above all): what the premoves above left out, for a move that could have been one
      const had = plan && plan.chance ? this.at(plan.chance, T ?? 0) : 0; if (!failed && last && q[0] > had && this.r() < (q[0] - had) / (1 - had) && premoves(last.before, last.color === 'w' ? 'b' : 'w').includes(ucis[i].slice(0, 4) + (m.promotion === 'q' ? 'q' : ''))) return go(m, .1, why, true);
      // nobody wants to watch a computer stare at the one obvious move: over those it is never as slow as the person sometimes is, and what that saves goes to the hard ones
      const u = this.r(), full = timeFrom(q, u, c.base, true); s = plain ? timeFrom(q, u * .7, c.base, true) : full; if (plain) this.spare += full - s; else if (this.spare > 0 && c.left > c.base * .3 && Math.max(...p) < .4) { const more = Math.min(this.spare, s * .2); this.spare -= more; s += more; }
    } else {
    const q = timeOdds(r.time, i, P.tilt[cell]); q[0] = 0; if (failed) q[1] *= .3; const b = draw(q, this.r), lo = EDGE[b - 1] ?? .105, hi = EDGE[b] ?? Math.min(150, c.base / 4); s = lo * (hi / lo) ** this.r(); if (!(s > 0)) s = .3;
    // in a hurry they are as quick as they really are with this much time left; which moves take longer the engine knows
    if (P.rush && rb < 8 && c.base <= 200 && ply > 8) { let mt = 0; for (let k = 1; k < 32; k++) mt += q[k] * k; mt /= Math.max(1e-6, 1 - q[0]); this.slow = this.slow == null ? mt : this.slow + .15 * (mt - this.slow); s = spend(P.rush.q[rb], Math.max(0, Math.min(1, this.r() * .86 + .07 + .05 * (mt - this.slow)))); }
    // positions they know are played faster, the more so the later in the game (measured on their games)
    else if (ply >= 4) s *= known < 1 ? 1.04 : ply < 10 ? .78 : ply < 16 ? (known < 3 ? .75 : .62) : (known < 3 ? .66 : .48);
    if (plain) { const quick = reflex(c.base, this.r); if (s > quick) { this.spare += s - quick; s = quick; } } // what is saved goes where a person really stops to think
    else if (this.spare > 0 && c.left > c.base * .3 && Math.max(...p) < .4) { const more = Math.min(this.spare, s * .35); this.spare -= more; s += more; }
    }
    if (this.quick && !(P.rush && rb < 8)) s *= .88; if (this.pace !== 1 && c.left > 2.5) s *= this.pace;
    s = Math.max(.11, Math.min(s, Math.max(.12, c.left * (this.pace < 1 ? .2 : .45)))); const by = H ? 'ready' : 'thought';
    // no trick ready, but they are going to think anyway: they look for one now
    if (!H && !mine && !plain && sly && cost && s > .55 && c.left > 3 && cost.best > .15) { const t1 = performance.now(), end = t1 + Math.min(1800, s * 850 - (t1 - t0)); if (end - t1 > 180) { H = await Promise.race([hard({ M: this.M, eye: this.eye, hist: hist8(ch), all, odds: p, q: cost.q, lim: cost.best > .88 ? .05 : .17, me: ch.turn(), self: cap(P.rating), oppo: cap(c.oppElo), ctx: this.opp(c, ply + 1), osp: Math.min(3, s), stop: () => this.over || performance.now() > end }).catch(() => null), new Promise(r1 => setTimeout(r1, end - t1, null))]); if (H && H.size) { p = bend(); want = go4(); i = want >= 0 ? want : draw(p, this.r); m = all[i]; } else H = null; } }
    const pet = P.pets && P.pets[B5.posKey(here) + '|' + ucis[i]], trap = H && isTrick(i, cost.q, H);
    if (pet || trap) { const log = { ply, san: m.san, fell: null, pet: pet ? pet[0] : 0, by }; this.tricks.push(log); if (trap) { const h = H.get(i); log.fall = +h.fall.toFixed(2); this.bait = { ply, wrong: h.wrong, log }; if (by === 'ready') s = Math.max(.11, Math.min(s, .12 + .3 * this.r())); } why = 'trick'; }
    return go(m, s, why);
  }
}
