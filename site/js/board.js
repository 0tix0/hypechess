// hypechess — board, clocks and live mini-games on chessground (AGPL-3.0-or-later)
import { Chessground } from 'https://cdn.jsdelivr.net/npm/chessground@9.2.1/dist/chessground.min.js';
import { Chess, dests, mating } from './chesslib.js';
import { h, now, sleep, rnd, prefs, liveGames } from './util.js';
import { play, moveSound, endSound } from './sound.js';

export const col = t => (t === 'w' ? 'white' : 'black');
export function makeBoard(el, cfg = {}) {
  const cg = Chessground(el, Object.assign({ animation: { enabled: prefs.get('anim', 80) > 0, duration: prefs.get('anim', 80) }, coordinates: prefs.get('coords', true), autoCastle: true, highlight: { lastMove: true, check: true },
    premovable: { enabled: true, showDests: true }, drawable: { enabled: true, visible: true }, movable: { free: false, showDests: true } }, cfg));
  const ro = new ResizeObserver(() => { if (!el.isConnected) return ro.disconnect(); if (el.clientWidth) cg.redrawAll(); }); ro.observe(el);
  cg.__ro = ro;
  return cg;
}
export function boardBox(extra = '') { return h('div', { class: 'board-wrap ' + extra }, h('div', { class: 'cg-board-el' })); }

// ---------- promotion picker (or auto-queen) ----------
export function needsPromo(ch, from, to) { const p = ch.get(from); return p && p.type === 'p' && (to[1] === '8' || to[1] === '1'); }
export function pickPromotion(boardEl, color, to, flipped) {
  if (prefs.get('autoQueen', true)) return Promise.resolve('q');
  return new Promise(res => {
    const wrap = boardEl.closest('.cg-wrap') || boardEl.parentElement;
    const f = to.charCodeAt(0) - 97, fromTop = (to[1] === '8') !== flipped;
    const box = h('div', { class: 'promo', style: `left:${(flipped ? 7 - f : f) * 12.5}%;${fromTop ? 'top:0' : 'bottom:0'}` },
      ...['q', 'n', 'r', 'b'].map(p => h('button', { class: 'promo-p', 'aria-label': p, onclick: e => { e.stopPropagation(); box.remove(); res(p); } }, h('piece', { class: `${color} ${({ q: 'queen', n: 'knight', r: 'rook', b: 'bishop' })[p]}` }))));
    const veil = h('div', { class: 'promo-veil', onclick: () => { veil.remove(); box.remove(); res('q'); } });
    wrap.append(veil, box);
  });
}

// ---------- chess clock ----------
export class Clock {
  constructor(elMe, elOp) { this.el = { me: elMe, op: elOp }; this.t = { me: 0, op: 0 }; this.run = null; this.since = 0; this.raf = 0; this.onFlag = null; }
  setup(me, op) { this.stop(); this.t = { me, op }; this.t0me = me; this.warned = false; this.draw(); }
  left(s) { return this.t[s] - (this.run === s ? (now() - this.since) / 1000 : 0); }
  start(s) { this.stop(); this.run = s; this.since = now(); this.loop(); }
  stop() { if (this.run) this.t[this.run] -= (now() - this.since) / 1000; this.run = null; cancelAnimationFrame(this.raf); this.draw(); }
  charge(s, v) { this.t[s] -= v; this.draw(); }
  loop() { this.draw(); if (!this.run) return; if (this.left(this.run) <= 0) { const s = this.run; this.stop(); this.t[s] = 0; this.draw(); this.onFlag && this.onFlag(s); return; } this.raf = requestAnimationFrame(() => this.loop()); }
  draw() { if (this.run === 'me' && !this.warned && this.left('me') < Math.min(5, this.t0me * 0.2 || 5)) { this.warned = true; play('low'); }
    for (const s of ['me', 'op']) { const e = this.el[s]; if (!e) continue; const v = Math.max(0, this.left(s)); e.textContent = v >= 10 ? v.toFixed(0) : v.toFixed(1); e.classList.toggle('low', v < 5); e.classList.toggle('running', this.run === s); } }
}

// ---------- a live game on a board vs a scripted/engine opponent ----------
// opts: {cg, clock, fen, me:'w'|'b', myTime, opTime, pick: async(chess)=>move, delay: ()=>ms, onEnd(res, why, game), afterMine(mv, premove, game)}
let GEN = 0;
export class Live {
  constructor(o) { Object.assign(this, o); this.ch = new Chess(o.fen); this.over = false; this.moves = 0; this.gen = ++GEN; this.log = []; }
  begin() {
    const { cg } = this; if (!this.counted) { this.counted = true; liveGames.n++; }
    this.clock.setup(this.myTime, this.opTime); this.clock.onFlag = s => this.flag(s);
    cg.set({ fen: this.ch.fen(), orientation: col(this.me), turnColor: col(this.ch.turn()), lastMove: undefined, check: this.ch.inCheck() ? col(this.ch.turn()) : false,
      drawable: { autoShapes: [], shapes: [] }, viewOnly: false,
      premovable: { enabled: true, showDests: true, castle: true },
      movable: { free: false, color: col(this.me), dests: this.ch.turn() === this.me ? dests(this.ch) : new Map(), showDests: true, events: { after: (o, d, m) => this.userMove(o, d, m) } } });
    play('start');
    if (this.ch.turn() === this.me) this.clock.start('me'); else this.oppMove();
  }
  sync(mv) {
    this.cg.set({ fen: this.ch.fen(), turnColor: col(this.ch.turn()), lastMove: mv ? [mv.from, mv.to] : undefined, check: this.ch.inCheck() ? col(this.ch.turn()) : false,
      movable: { color: col(this.me), dests: this.ch.turn() === this.me ? dests(this.ch) : new Map() } });
  }
  async userMove(o, d, meta) {
    if (this.over || this.ch.turn() !== this.me) return;
    let promo = 'q';
    if (needsPromo(this.ch, o, d) && !(meta && meta.premove)) { promo = await pickPromotion(this.cg.state.dom.elements.board, col(this.me), d, this.me === 'b'); if (this.over) return; }
    let mv = null; try { mv = this.ch.move({ from: o, to: d, promotion: promo }); } catch (e) {}
    if (!mv) { this.sync(); return; }
    const pre = !!(meta && meta.premove);
    this.clock.stop(); if (pre) this.clock.charge('me', 0.02); // premoves cost 0.02s (Lichess charges ~0)
    this.moves++; this.log.push({ san: mv.san, by: 'me', pre, left: this.clock.t.me });
    this.sync(mv); moveSound(mv); this.onMove && this.onMove(this);
    this.afterMine && this.afterMine(mv, pre, this);
    if (this.over || this.checkEnd()) return;
    this.oppMove();
  }
  async oppMove() {
    if (this.over) return;
    const g = this.gen; this.clock.start('op');
    const t0 = now(); let mv = await this.pick(this.ch);
    const wait = this.delay(this.ch) - (now() - t0); if (wait > 0) await sleep(wait);
    if (this.over || g !== GEN) return;
    this.clock.stop(); if (this.clock.t.op <= 0) return;
    let m = null; try { m = mv && this.ch.move(mv); } catch (e) {}
    if (!m) m = this.ch.move(rnd(this.ch.moves({ verbose: true })));
    this.log.push({ san: m.san, by: 'op', left: this.clock.t.op });
    this.sync(m); moveSound(m); this.onMove && this.onMove(this);
    if (this.checkEnd()) return;
    this.clock.start('me');
    this.cg.playPremove();
  }
  flag(side) {
    if (this.over) return;
    const loser = side === 'me' ? this.me : (this.me === 'w' ? 'b' : 'w'), winner = loser === 'w' ? 'b' : 'w';
    const draw = !mating(this.ch, winner);
    this.finish(draw ? 'draw' : side === 'me' ? 'loss' : 'win', side === 'me' ? (draw ? 'You flagged, but they had no mating material.' : 'You flagged.') : (draw ? 'They flagged, but you had no mating material.' : 'They flagged.'));
  }
  checkEnd() {
    const c = this.ch;
    if (c.isCheckmate()) { const mated = c.turn() === this.me; this.finish(mated ? 'loss' : 'win', mated ? 'You got mated.' : 'Checkmate.'); return true; }
    if (c.isStalemate()) { this.finish('draw', c.turn() === this.me ? 'Stalemate: you had no moves.' : 'Stalemate: you stalemated them.', 'stalemate'); return true; }
    if (c.isInsufficientMaterial() || c.isThreefoldRepetition() || c.isDraw()) { this.finish('draw', 'Draw.'); return true; }
    return false;
  }
  finish(res, why, kind) { if (this.over) return; this.over = true; this.uncount(); endSound(res); this.clock.stop(); this.cg.cancelPremove(); this.cg.set({ movable: { color: undefined, dests: new Map() } }); this.onEnd && this.onEnd(res, why, this, kind); }
  uncount() { if (this.counted) { this.counted = false; liveGames.n = Math.max(0, liveGames.n - 1); } }
  kill() { this.over = true; this.uncount(); GEN++; this.clock.stop(); }
}
// human-ish bot delay for bullet: fast on recaptures and forced moves, slower otherwise
export function bulletDelay(base = 300, spread = 500) {
  return ch => { const n = ch.moves().length; if (n <= 2) return 80 + Math.random() * 120; const last = ch.history({ verbose: true }).pop(); if (last && last.captured) return 120 + Math.random() * 250; return base + Math.random() * spread; };
}
