// hypechess — board settings, clocks and live mini-games (AGPL-3.0-or-later)
import { Board } from './hypeboard.js';
import { Chess, dests, mating } from './chesslib.js';
import { h, now, sleep, rnd, prefs, liveGames } from './util.js';
import { play, moveSound } from './sound.js';
import { endGame } from './winfx.js';
import { PREMOVE_S } from './shared/config.js';

export const col = t => (t === 'w' ? 'white' : 'black');
export const makeBoard = (el, cfg = {}) => Board(el, { animation: { enabled: prefs.get('anim', 80) > 0, duration: prefs.get('anim', 80) }, coordinates: prefs.get('coords', true), hands: prefs.get('moveBy', 'both'), premax: { many: 99, one: 1, off: 0 }[prefs.get('premoves', 'many')] ?? 99, ...cfg, highlight: { lastMove: prefs.get('showLast', true), check: true, ...cfg.highlight },
  events: { premove: n => play('premove', 2 ** (Math.min(n - 1, 7) / 24)), cancel: () => play('cancel'), illegal: () => play('error'), ...cfg.events } });
export function boardBox(extra = '') { return h('div', { class: 'board-wrap ' + extra }, h('div', { class: 'cg-board-el' })); }

// ---------- promotion picker (or auto-queen) ----------
export function needsPromo(ch, from, to) { const p = ch.get(from); return p && p.type === 'p' && (to[1] === '8' || to[1] === '1'); }
// a flip button for boards outside the game screen; the f key does the same
export function flipBtn(cg) {
  const b = h('button', { class: 'flip-btn', type: 'button', title: 'Flip board (f)', 'aria-label': 'Flip board', onclick: () => cg.toggleOrientation() }, '⇅ Flip board');
  const key = e => { if (!b.isConnected) return document.removeEventListener('keydown', key); if (e.key === 'f' && !e.ctrlKey && !e.metaKey && !/INPUT|TEXTAREA|SELECT/.test(e.target.tagName)) cg.toggleOrientation(); };
  setTimeout(() => document.addEventListener('keydown', key), 0); return b;
}
// gone(): the game is over or the page has changed while they were still choosing
export function pickPromotion(boardEl, color, to, flipped, gone = () => false) {
  if (prefs.get('autoQueen', true)) return Promise.resolve('q');
  return new Promise(res => {
    const wrap = boardEl, done = p => { clearInterval(watch); veil.remove(); box.remove(); res(p); }, watch = setInterval(() => { if (gone() || !wrap.isConnected) done('q'); }, 120); wrap.querySelectorAll('.promo, .promo-veil').forEach(e => e.remove());
    const f = to.charCodeAt(0) - 97, fromTop = (to[1] === '8') !== flipped;
    const box = h('div', { class: 'promo', style: `left:${(flipped ? 7 - f : f) * 12.5}%;${fromTop ? 'top:0' : 'bottom:0'}` },
      ...['q', 'n', 'r', 'b'].map(p => h('button', { class: 'promo-p', 'aria-label': p, onclick: e => { e.stopPropagation(); done(p); } }, h('i', { class: `hbp ${color[0]}${p.toUpperCase()}` }))));
    const veil = h('div', { class: 'promo-veil', onclick: () => done('q') });
    wrap.append(veil, box);
  });
}

// ---------- chess clock ----------
// 1:45, and tenths when it gets close (they matter in bullet): below ten seconds, or from where you want them
export function clockText(v, from = 10) { v = Math.max(0, v); if (v >= 10 && v < Math.min(60, from)) return `0:${(Math.floor(v * 10) / 10).toFixed(1)}`; if (v >= 10 || (v >= 1 && !from)) { const t = Math.ceil(v - 1e-9), m = Math.floor(t / 60); return `${m}:${String(t % 60).padStart(2, '0')}`; } return `0:0${(Math.floor(v * 10) / 10).toFixed(1)}`; }
// captured pieces and material lead for one side, chess.com style
const START = { p: 8, n: 2, b: 2, r: 2, q: 1 }, VAL = { p: 1, n: 3, b: 3, r: 5, q: 9 };
export function material(fen) {
  const board = fen.split(' ')[0], have = { w: { p: 0, n: 0, b: 0, r: 0, q: 0 }, b: { p: 0, n: 0, b: 0, r: 0, q: 0 } };
  for (const c of board) { const l = c.toLowerCase(); if (l in START) have[c === l ? 'b' : 'w'][l]++; }
  const took = side => { const opp = side === 'w' ? 'b' : 'w', out = []; for (const k of ['q', 'r', 'b', 'n', 'p']) for (let i = have[opp][k]; i < START[k]; i++) out.push(opp + k.toUpperCase()); return out; };
  const score = side => Object.entries(have[side]).reduce((a, [k, n]) => a + n * VAL[k], 0);
  return { w: took('w'), b: took('b'), lead: score('w') - score('b') };
}
// a player strip: picture, name, captured pieces on the left; the clock on the right
export function playerBar(name, { avatar = null, bot = false, flair = null } = {}) {
  const pic = bot ? null : avatar ? h('img', { class: 'avatar', src: avatar, alt: '' }) : h('span', { class: 'avatar letter' }, (name || '?')[0].toUpperCase());
  const mat = h('span', { class: 'mat' });
  const el = h('div', { class: 'pbar' }, h('div', { class: 'who' }, pic, h('div', { class: 'nm' }, h('b', null, name, flair ? h('img', { class: 'flair', src: flair, alt: '' }) : null), mat)), h('span', { class: 'clock', role: 'timer' }, '—'));
  el.setMaterial = (fen, side) => {
    const m = material(fen), set = document.documentElement.dataset.piece || 'cburnett', lead = side === 'w' ? m.lead : -m.lead;
    mat.replaceChildren(...m[side].map(p => h('i', { class: 'cap ' + p, style: `background-image:url(/piece/${set}/${p}.svg)` })), ...(lead > 0 ? [h('em', null, '+' + lead)] : []));
  };
  el.setName = n => { el.querySelector('.nm b').firstChild.textContent = n; };
  return el;
}
export class Clock {
  constructor(elMe, elOp) { this.el = { me: elMe, op: elOp }; this.t = { me: 0, op: 0 }; this.run = null; this.since = 0; this.raf = 0; this.onFlag = null; }
  setup(me, op) { this.stop(); this.t = { me, op }; this.t0me = me; this.warned = false; this.tenths = prefs.get('tenths', 10); this.warnAt = prefs.get('lowAt', 5); this.draw(); }
  left(s) { return this.t[s] - (this.run === s ? (now() - this.since) / 1000 : 0); }
  start(s) { this.stop(); this.run = s; this.since = now(); this.loop(); }
  stop() { if (this.run) this.t[this.run] -= (now() - this.since) / 1000; this.run = null; cancelAnimationFrame(this.raf); this.draw(); }
  charge(s, v) { this.t[s] -= v; this.draw(); }
  loop() { this.draw(); if (!this.run) return; if (this.left(this.run) <= 0) { const s = this.run; this.stop(); this.t[s] = 0; this.draw(); this.onFlag && this.onFlag(s); return; } this.raf = requestAnimationFrame(() => this.loop()); }
  draw() { if (this.run === 'me' && !this.warned && this.left('me') < Math.min(this.warnAt || 5, this.t0me * (this.warnAt > 5 ? .4 : .2) || 5)) { this.warned = true; play('low'); }
    const lowAt = Math.min(10, (this.t0me || 60) * 0.34);
    for (const s of ['me', 'op']) { const e = this.el[s]; if (!e) continue; const v = Math.max(0, this.left(s)); e.textContent = clockText(v, this.tenths ??= prefs.get('tenths', 10)); e.style.setProperty('--f', Math.max(0, Math.min(1, v / (this.t0me || v || 1))).toFixed(4)); e.classList.toggle('low', v < lowAt); e.classList.toggle('running', this.run === s); } }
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
    if (this.ch.turn() === this.me) this.myTurn(); else this.oppMove();
  }
  // isPast(): the player is looking at an older move, so leave the board alone until they come back
  resync() { this.sync(this.lastMv); }
  sync(mv) {
    this.lastMv = mv; if (this.isPast && this.isPast()) return;
    this.cg.set({ fen: this.ch.fen(), turnColor: col(this.ch.turn()), lastMove: mv ? [mv.from, mv.to] : undefined, check: this.ch.inCheck() ? col(this.ch.turn()) : false,
      movable: { color: col(this.me), dests: this.ch.turn() === this.me ? dests(this.ch) : new Map() } });
  }
  async userMove(o, d, meta) {
    if (this.over || this.ch.turn() !== this.me) return;
    let promo = 'q';
    if (needsPromo(this.ch, o, d) && !(meta && meta.premove)) { promo = await pickPromotion(this.cg.el, col(this.me), d, this.cg.orientation === 'black', () => this.over); if (this.over || this.ch.turn() !== this.me) return; }
    let mv = null; try { mv = this.ch.move({ from: o, to: d, promotion: promo }); } catch (e) {}
    if (!mv) { this.sync(); return; }
    const pre = !!(meta && meta.premove);
    this.clock.stop(); { const least = this.turnLeft - PREMOVE_S; this.clock.t.me = pre ? least : Math.min(this.clock.t.me, least); } // a premove costs exactly 0.1 s, like on chess.com; no move costs less
    if (this.clock.t.me <= 0) { this.clock.t.me = 0; this.ch.undo(); return this.flag('me'); }
    if (this.inc) this.clock.charge('me', -this.inc);
    this.moves++; this.log.push({ san: mv.san, by: 'me', pre, left: this.clock.t.me });
    this.sync(mv); moveSound(mv); this.onMove && this.onMove(this);
    this.afterMine && this.afterMine(mv, pre, this);
    if (this.over || this.checkEnd()) return;
    this.oppMove();
  }
  async oppMove() {
    if (this.over) return;
    const g = this.gen, had = this.clock.t.op; this.clock.start('op');
    const t0 = now(); let mv = await this.pick(this.ch);
    const wait = this.delay(this.ch) - (now() - t0); if (wait > 0) await sleep(wait);
    if (this.over || g !== GEN) return;
    this.clock.stop(); const cost = this.cost ? this.cost() : null; // what the move costs on their clock (a premove: 0.1 s), unless this device was too slow to keep up
    if (cost != null && now() - t0 < cost * 1000 + 600) this.clock.t.op = had - cost;
    if (this.clock.t.op <= 0) { this.clock.t.op = 0; return this.flag('op'); } // (in a hidden tab the clock's own timer is asleep)
    if (this.inc) this.clock.charge('op', -this.inc);
    let m = null; try { m = mv && this.ch.move(mv); } catch (e) {}
    if (!m) m = this.ch.move(rnd(this.ch.moves({ verbose: true })));
    this.log.push({ san: m.san, by: 'op', left: this.clock.t.op });
    this.sync(m); moveSound(m); this.onMove && this.onMove(this);
    if (this.checkEnd()) return;
    this.myTurn();
    this.cg.playPremove();
  }
  myTurn() { this.turnLeft = this.clock.t.me; this.clock.start('me'); }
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
  finish(res, why, kind) { if (this.over) return; this.over = true; this.uncount(); this.clock.stop(); this.cg.cancelPremove(); this.cg.set({ movable: { color: undefined, dests: new Map() } });
    endGame(this.cg, res, { title: this.ch.isCheckmate() ? 'Checkmate' : 'You win', loser: res === 'draw' ? null : col(res === 'win' ? (this.me === 'w' ? 'b' : 'w') : this.me), big: this.moves > 9 }); this.onEnd && this.onEnd(res, why, this, kind); }
  uncount() { if (this.counted) { this.counted = false; liveGames.n = Math.max(0, liveGames.n - 1); } }
  kill() { this.over = true; this.uncount(); GEN++; this.clock.stop(); }
}
// human-ish bot delay for bullet: fast on recaptures and forced moves, slower otherwise
export function bulletDelay(base = 300, spread = 500) {
  return ch => { const n = ch.moves().length; if (n <= 2) return 80 + Math.random() * 120; const last = ch.history({ verbose: true }).pop(); if (last && last.captured) return 120 + Math.random() * 250; return base + Math.random() * spread; };
}
