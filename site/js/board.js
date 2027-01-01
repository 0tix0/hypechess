// hypechess — the board with its settings, clocks, and a game against the computer (AGPL-3.0-or-later)
import { Board } from './chessboard.js';
import { Chess, dests, mating } from './chesslib.js';
import { h, now, sleep, rnd, prefs, liveGames } from './util.js';
import { play, moveSound } from './sound.js';

export const PREMOVE_S = 0.1; // what a premove costs, as on chess.com
export const col = t => (t === 'w' ? 'white' : 'black');
export const other = t => (t === 'w' ? 'b' : 'w');

export function makeBoard(el, cfg = {}) {
  const ms = prefs.get('anim', 80);
  return Board(el, {
    animation: { enabled: ms > 0, duration: ms }, coordinates: prefs.get('coords', true), premax: [false, 'off'].includes(prefs.get('premoves', true)) ? 0 : 99, ...cfg,
    events: { premove: () => play('move'), illegal: () => play('error'), ...cfg.events },
  });
}

// ---------- promotion ----------
export const isPromotion = (ch, from, to) => { const p = ch.get(from); return !!p && p.type === 'p' && (to[1] === '8' || to[1] === '1'); };
// which piece a pawn becomes; gone() says the game ended while they were choosing
export function pickPromotion(cg, color, to, gone = () => false) {
  if (prefs.get('autoQueen', true)) return Promise.resolve('q');
  return new Promise(res => {
    const flipped = cg.orientation === 'black', file = to.charCodeAt(0) - 97, top = (to[1] === '8') !== flipped;
    const end = p => { clearInterval(watch); veil.remove(); box.remove(); res(p); };
    const veil = h('div', { class: 'promo-veil', style: 'pointer-events:auto', onclick: () => end(null) });
    const box = h('div', { class: 'promo', style: `inset:auto;pointer-events:auto;left:${(flipped ? 7 - file : file) * 12.5}%;${top ? 'top' : 'bottom'}:0` },
      ...['q', 'n', 'r', 'b'].map(p => h('button', { type: 'button', 'aria-label': { q: 'Queen', n: 'Knight', r: 'Rook', b: 'Bishop' }[p], onclick: e => { e.stopPropagation(); end(p); } }, h('i', { class: 'hbp ' + color + p.toUpperCase() }))));
    for (const e of [veil, box]) for (const t of ['mousedown', 'pointerdown']) e.addEventListener(t, x => x.stopPropagation());
    const watch = setInterval(() => { if (gone() || !cg.el.isConnected) end(null); }, 120);
    cg.el.append(veil, box);
  });
}

// ---------- clocks ----------
export function clockText(s) {
  s = Math.max(0, s);
  if (s < 10) return `0:0${(Math.floor(s * 10) / 10).toFixed(1)}`;
  const t = Math.ceil(s - 1e-9); return `${Math.floor(t / 60)}:${String(t % 60).padStart(2, '0')}`;
}
export class Clock {
  constructor(me, op) { this.el = { me, op }; this.t = { me: 0, op: 0 }; this.run = null; this.since = 0; this.raf = 0; this.onFlag = null; }
  setup(me, op) { this.stop(); this.t = { me, op }; this.low = Math.min(10, me / 3); this.warned = false; this.draw(); }
  left(s) { return this.t[s] - (this.run === s ? (now() - this.since) / 1000 : 0); }
  start(s) { this.stop(); this.run = s; this.since = now(); this.loop(); }
  stop() { if (this.run) this.t[this.run] = this.left(this.run); this.run = null; cancelAnimationFrame(this.raf); this.draw(); }
  add(s, v) { this.t[s] += v; this.draw(); }
  loop() {
    this.draw(); if (!this.run) return;
    if (this.left(this.run) <= 0) { const s = this.run; this.stop(); this.t[s] = 0; this.draw(); if (this.onFlag) this.onFlag(s); return; }
    this.raf = requestAnimationFrame(() => this.loop());
  }
  draw() {
    for (const s of ['me', 'op']) {
      const e = this.el[s]; if (!e) continue; const v = this.left(s);
      e.textContent = clockText(v); e.classList.toggle('run', this.run === s); e.classList.toggle('low', v < this.low);
    }
    if (this.run === 'me' && !this.warned && this.left('me') < this.low / 2) { this.warned = true; play('low'); }
  }
}

// ---------- a player beside the board ----------
const START = { p: 8, n: 2, b: 2, r: 2, q: 1 }, VALUE = { p: 1, n: 3, b: 3, r: 5, q: 9 };
function taken(fen, side) { // what `side` has taken, and how far ahead it is
  const n = { w: {}, b: {} }; for (const c of fen.split(' ')[0]) { const l = c.toLowerCase(); if (l in START) { const s = c === l ? 'b' : 'w'; n[s][l] = (n[s][l] || 0) + 1; } }
  const opp = other(side), men = ['q', 'r', 'b', 'n', 'p'].flatMap(k => Array(Math.max(0, START[k] - (n[opp][k] || 0))).fill('w' + k.toUpperCase())), sum = s => Object.entries(n[s]).reduce((a, [k, x]) => a + x * VALUE[k], 0);
  return { men, lead: sum(side) - sum(opp) };
}
export function playerBar(name, side) {
  const label = h('b', null, name), mat = h('span', { class: 'mat' }), clock = h('span', { class: 'clock', role: 'timer' }, '–'), face = h('span', { class: 'face', hidden: true }), el = h('div', { class: 'pbar' }, h('div', { class: 'who' }, face, label, mat), clock);
  return { el, clock, side,
    name(t) { label.textContent = t; },
    // a player's own picture; without one, a pawn
    pic(u) { const plain = () => face.replaceChildren(h('i', { class: 'hbp wP' })); face.hidden = false; if (!u) return plain(); face.replaceChildren(h('img', { src: u, alt: '', width: 36, height: 36, referrerpolicy: 'no-referrer', onerror: plain })); },
    material(fen) { const { men, lead } = taken(fen, this.side); mat.replaceChildren(...men.map(m => h('i', { class: 'hbp ' + m })), ...(lead > 0 ? [h('em', null, '+' + lead)] : [])); } };
}

// ---------- a game on the board against something that picks moves ----------
// { cg, clock, fen or ch (a game with its moves so far), last (the last move), me, myTime, opTime, inc, pick(ch) → move, delay(ch) → ms, cost() → seconds, onMove(game, move, by, fenBefore), onEnd(result, why, game) }
export class Live {
  constructor(o) { Object.assign(this, o); this.ch = o.ch || new Chess(o.fen); this.last = o.last; this.over = false; this.log = []; }
  begin() {
    liveGames.n++; this.counted = true;
    this.clock.setup(this.myTime, this.opTime); this.clock.onFlag = s => this.flag(s);
    this.cg.set({ fen: this.ch.fen(), orientation: col(this.me), viewOnly: false, drawable: { autoShapes: [], shapes: [] }, premovable: { enabled: true, showDests: true },
      movable: { free: false, color: col(this.me), dests: new Map(), showDests: true, events: { after: (a, b, m) => this.mine(a, b, m) } } });
    this.sync(this.last);
    if (this.ch.turn() === this.me) this.myTurn(); else this.theirs();
  }
  // isPast(): they are looking at an older move, so the board is left alone until they come back
  sync(mv) {
    this.last = mv; if (this.isPast && this.isPast()) return;
    const turn = this.ch.turn();
    this.cg.set({ fen: this.ch.fen(), turnColor: col(turn), lastMove: mv ? [mv.from, mv.to] : undefined, check: this.ch.inCheck() ? col(turn) : false,
      movable: { color: this.over ? undefined : col(this.me), dests: turn === this.me && !this.over ? dests(this.ch) : new Map() } });
  }
  myTurn() { this.had = this.clock.t.me; this.clock.start('me'); }
  async mine(from, to, meta) {
    if (this.over || this.ch.turn() !== this.me) return;
    const pre = !!(meta && meta.premove), before = this.ch.fen(); let promotion = 'q';
    if (!pre && isPromotion(this.ch, from, to)) { promotion = await pickPromotion(this.cg, this.me, to, () => this.over); if (this.over || this.ch.turn() !== this.me) return; if (!promotion) return this.sync(this.last); }
    let mv = null; try { mv = this.ch.move({ from, to, promotion }); } catch (e) { /* not legal */ }
    if (!mv) return this.sync(this.last);
    this.clock.stop(); const least = this.had - PREMOVE_S; this.clock.t.me = pre ? least : Math.min(this.clock.t.me, least); // no move costs less than a premove
    if (this.clock.t.me <= 0) { this.clock.t.me = 0; this.ch.undo(); this.sync(this.last); return this.flag('me'); }
    if (this.inc) this.clock.add('me', this.inc);
    this.log.push({ san: mv.san, by: 'me', pre, left: this.clock.t.me });
    this.sync(mv); moveSound(mv); if (this.onMove) this.onMove(this, mv, 'me', before);
    if (!this.over && !this.ended()) this.theirs();
  }
  async theirs() {
    const had = this.clock.t.op, t0 = now(), before = this.ch.fen(); this.clock.start('op');
    let mv = null; try { mv = await this.pick(this.ch); } catch (e) { console.error(e); }
    if (this.over) return;
    if (mv && mv.resign) { await sleep(mv.ms || 0); if (!this.over) this.finish('win', 'They resigned.', 'resign'); return; }
    const wait = this.delay(this.ch) - (now() - t0); if (wait > 0) await sleep(wait);
    if (this.over) return;
    this.clock.stop(); const cost = this.cost ? this.cost() : null; // what the move costs on their clock, unless this device was too slow to keep up
    if (cost != null && now() - t0 < cost * 1000 + 600) this.clock.t.op = had - cost;
    if (this.clock.t.op <= 0) { this.clock.t.op = 0; return this.flag('op'); }
    if (this.inc) this.clock.add('op', this.inc);
    let m = null; try { m = mv && this.ch.move(mv); } catch (e) { /* fall through */ }
    if (!m) m = this.ch.move(rnd(this.ch.moves({ verbose: true })));
    this.log.push({ san: m.san, by: 'op', left: this.clock.t.op });
    this.sync(m); moveSound(m); if (this.onMove) this.onMove(this, m, 'op', before);
    if (this.over || this.ended()) return;
    this.myTurn(); this.cg.playPremove();
  }
  flag(side) {
    if (this.over) return;
    const winner = side === 'me' ? other(this.me) : this.me, draw = !mating(this.ch, winner);
    this.finish(draw ? 'draw' : side === 'me' ? 'loss' : 'win', side === 'me' ? (draw ? 'Your time ran out, but they could not mate.' : 'Your time ran out.') : (draw ? 'Their time ran out, but you could not mate.' : 'Their time ran out.'), 'time');
  }
  ended() {
    const c = this.ch, mated = c.turn() === this.me;
    if (c.isCheckmate()) this.finish(mated ? 'loss' : 'win', mated ? 'You were mated.' : 'Checkmate.', 'mate');
    else if (c.isStalemate()) this.finish('draw', 'Stalemate.', 'stalemate');
    else if (c.isInsufficientMaterial() || c.isThreefoldRepetition() || c.isDraw()) this.finish('draw', 'Draw.', 'draw');
    else return false;
    return true;
  }
  finish(res, why, kind) {
    if (this.over) return; this.over = true; this.release(); this.clock.stop(); this.cg.cancelPremove(); this.cg.set({ movable: { color: undefined, dests: new Map() } });
    if (this.onEnd) this.onEnd(res, why, this, kind);
  }
  release() { if (this.counted) { this.counted = false; liveGames.n = Math.max(0, liveGames.n - 1); } }
  kill() { this.over = true; this.release(); this.clock.stop(); }
}
