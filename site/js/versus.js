// Hypechess — a game between two computer players, on clocks that run as fast as you want to watch, and how you step into it (AGPL-3.0-or-later)
import { now, sleep, rnd, liveGames } from './util.js';
import { Chess, START, mating } from './chesslib.js';
import { Live } from './board.js';
import { confirmBtn, winnerOf, reasonWord } from './round.js';
export const other = c => (c === 'w' ? 'b' : 'w');
// bots, r: { w, b } — the players (brain/clone6.js) and their ratings; T: seconds each; speed(): 1 is real time, 0 does not wait at all
export class Versus {
  constructor({ bots, r, T, speed = () => 1, onMove = null, onEnd = null, onStop = null }) { Object.assign(this, { bots, r, T, speed, onMove, onEnd, onStop }); this.ch = new Chess(); this.t = { w: T, b: T }; this.log = []; this.last = null; this.pend = null; this.over = false; this.gen = 0; liveGames.n++; this.live = true; }
  // the move being thought about: how much of its time has gone by. Nothing moves while the page is out of sight
  step() { const p = this.pend; if (!p || !p.secs) return; const t = now(), k = this.speed(); p.used = k ? (document.hidden ? p.used : Math.min(p.secs, p.used + (t - p.at) / 1000 * k)) : p.secs; p.at = t; }
  left(c) { const p = this.pend; return Math.max(0, this.t[c] - (p && p.side === c ? p.used : 0)); }
  async run() {
    const my = ++this.gen, on = () => this.gen === my && !this.over;
    while (on()) {
      const c = this.ch.turn(), o = other(c), t0 = now(), p = this.pend = { side: c, had: this.t[c], used: 0, secs: 0, at: t0, p: null };
      p.p = this.bots[c].pick(this.ch, { left: p.had, oppLeft: this.t[o], base: this.T, inc: 0, oppElo: this.r[o] }).catch(e => { console.error(e); return null; }); const m = await p.p; if (!on()) return;
      if (!m) { this.stop(); return this.onStop && this.onStop(); } if (m.resign) { if (this.speed()) await sleep(m.ms / this.speed()); if (on()) this.end(o, c === 'w' ? 'White resigned' : 'Black resigned'); return; }
      p.secs = Math.max(m.pre ? .1 : .11, m.secs); p.used = this.speed() ? Math.min(p.secs, (now() - t0) / 1000 * this.speed()) : p.secs; p.at = now();
      while (p.used < p.secs && p.used < p.had) { const k = this.speed(); await sleep(k ? Math.max(4, Math.min(140, (p.secs - p.used) / k * 1000)) : 0); if (!on()) return; this.step(); }
      this.pend = null; if (p.secs >= p.had) { this.t[c] = 0; return this.end(mating(this.ch, o) ? o : 'd', 'Time out'); }
      this.t[c] = p.had - p.secs; let mv = null; try { mv = this.ch.move(m.move); } catch (e) {} if (!mv) mv = this.ch.move(rnd(this.ch.moves({ verbose: true }))); this.last = mv; this.log.push({ san: mv.san, by: c, left: this.t[c] }); this.onMove && this.onMove(this, mv);
      const x = this.ch; if (x.isGameOver()) return this.end(x.isCheckmate() ? c : 'd', x.isCheckmate() ? 'Checkmate' : x.isStalemate() ? 'Stalemate' : x.isThreefoldRepetition() ? 'Threefold repetition' : 'Draw');
      this.bots[c].ponder(x, { left: this.t[c], oppLeft: this.t[o], base: this.T, inc: 0, oppElo: this.r[o] });
    }
  }
  end(w, why) { if (this.over) return; this.over = true; this.res = w; this.why = why; this.done(); this.bots.w.end(); this.bots.b.end(); this.onEnd && this.onEnd(this, w, why); } // w: 'w', 'b' or 'd'
  done() { if (this.live) { this.live = false; liveGames.n = Math.max(0, liveGames.n - 1); } }
  stop() { this.gen++; this.over = true; this.done(); this.bots.w.end(); this.bots.b.end(); }
}
// somebody else's clocks on the game screen: me is the side at the bottom
export function showClocks(ui, m, me) { const c = ui.clock, o = other(me); c.t.me = m.left(me); c.t.op = m.left(o); c.draw(); const run = m.over ? null : m.ch.turn(); c.el.me.classList.toggle('running', run === me); c.el.op.classList.toggle('running', run === o); }
// you go on for one side: the same position, the same clocks, against the other player. bonus: seconds you get on top
export function takeOver({ ui, m, side, elo = 1500, bonus = 0, onMove = null, onEnd }) {
  const op = other(side), B = m.bots[op], T = m.T; m.step(); const left = { [side]: m.left(side) + bonus, [op]: m.left(op) }; let hold = m.pend && m.pend.side === op ? m.pend : null, cur = null; const L = m.log.slice(), sans = m.ch.history(), last = m.last; m.gen++; m.over = true; m.done(); m.bots[side].end();
  ui.clock.el.me.classList.remove('running'); ui.clock.el.op.classList.remove('running'); if (!ui.live) ui.view(ui.list.length); const clock = ui.clock, c1 = () => ({ left: clock.left('op'), oppLeft: clock.left('me'), base: T, inc: 0, oppElo: elo });
  const g = new Live({ cg: ui.cg, clock, fen: START, me: side, myTime: left[side], opTime: left[op], inc: 0, isPast: () => !ui.live,
    // the move it was already thinking about is not thought again
    pick: async ch => { let r; if (hold) { const h0 = hold; hold = null; r = await h0.p; if (r && r.move) { const s = Math.max(.1, (r.secs || .1) - h0.used); r = { ...r, secs: s, ms: s * 1000 }; } } else r = await B.pick(ch, c1()).catch(() => null); if (!r) { g.finish('abort', 'The clone engine stopped.'); return new Promise(() => {}); } if (r.resign) { setTimeout(() => { if (!g.over) g.finish('win', 'They resigned.', 'oppresign'); }, r.ms); return new Promise(() => {}); } cur = r; return r.move; },
    delay: () => (cur ? cur.ms : 300), cost: () => (cur ? cur.secs : null),
    onMove: x => { const v = x.ch.history({ verbose: true }).at(-1); ui.push(v.san, x.ch.fen(), [v.from, v.to]); if (!x.over && x.ch.turn() === side) B.ponder(x.ch, { left: clock.t.op, oppLeft: clock.t.me, base: T, inc: 0, oppElo: elo }); onMove && onMove(x, v); },
    onEnd: (res, why, x, kind) => { B.end(); const w = winnerOf(res, side), line = kind === 'resign' ? (side === 'w' ? 'White resigned' : 'Black resigned') : kind === 'oppresign' ? (op === 'w' ? 'White resigned' : 'Black resigned') : why; onEnd(res, w, reasonWord(line), { ch: x.ch, log: [...L, ...x.log.slice(L.length)], from: L.length }); } });
  for (const s of sans) g.ch.move(s); g.log = L.map(l => ({ ...l, by: l.by === side ? 'me' : 'op' })); g.lastMv = last; ui.controls(confirmBtn('flag', 'Resign', () => g.finish('loss', 'You resigned.', 'resign'))); g.begin(); clock.t0me = T; g.sync(last); return { g, left };
}
