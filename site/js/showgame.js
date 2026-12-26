// Hypechess — a finished game, shown as if it were being played: live on the wall clock, or again at any speed (AGPL-3.0-or-later)
import { Chess } from './chesslib.js';
import { mating } from './chesslib.js';
import { now } from './util.js';
import { dec } from './brain/flash-core.js';
import { un64 } from './brain/light.js';
const other = c => (c === 'w' ? 'b' : 'w'), WHY = { mate: 'Checkmate', time: 'Time out', stalemate: 'Stalemate', repetition: 'Threefold repetition', fifty: 'Fifty-move rule', material: 'Draw', long: 'Draw' };
// the bytes of the server: every move, every think, White's chances
export function openGame(j) { const u = typeof j.b64 === 'string' ? un64(j.b64) : j.b64, n = j.n; return { ...j, mv: new Uint16Array(u.slice(0, 2 * n).buffer), cs: new Uint16Array(u.slice(2 * n, 4 * n).buffer), v: u.slice(4 * n) }; }
export const why = g => (g.how === 'resign' ? (g.res === 1 ? 'Black resigned' : 'White resigned') : g.how === 'time' && g.res === .5 ? 'Time out, but nothing left to mate with' : WHY[g.how] || 'Draw'), winner = g => (g.res === 1 ? 'w' : g.res === 0 ? 'b' : 'd');
export class Shown {
  // g: from openGame. at: when it began (Date.now() of this device), or null for a replay that starts now. onMove(shown, move, quiet), onEnd(shown)
  constructor({ g, at = null, base = 60, speed = 1, onMove = () => {}, onEnd = () => {} }) {
    Object.assign(this, { g, at, T: base, k: speed, onMove, onEnd }); this.ch = new Chess(); this.i = 0; this.log = []; this.last = null; this.over = false; this.gen = 0; this.pend = null; this.bots = { w: { end() {} }, b: { end() {} } }; this.used = 0; this.t0 = now();
    this.m = [0]; for (const c of g.cs) this.m.push(this.m.at(-1) + c * 10); this.had = { w: base, b: base }; const s = g.n % 2 ? 'b' : 'w', spent = [...g.cs].reduce((a, c, i) => a + ((i % 2 ? 'b' : 'w') === s ? c : 0), 0) / 100; this.stop_ = this.m.at(-1) + (g.how === 'time' ? Math.max(0, base - spent) * 1000 : g.how === 'resign' ? 900 : 60);
  }
  // how far into the game we are, in milliseconds
  gone() { if (this.at != null) return Math.max(0, Date.now() - this.at); const t = now(); if (!document.hidden) this.used += Math.min(400, t - this.t0) * this.k; this.t0 = t; return this.used; }
  speed(k) { this.gone(); this.k = k; }
  left(c) { if (this.ch.turn() !== c || this.over) return this.had[c]; return Math.max(0, this.had[c] - Math.max(0, this.gone() - this.m[this.i]) / 1000); }
  one(quiet) { const c = this.ch.turn(), u = dec(this.g.mv[this.i]); const v = this.ch.move({ from: u.slice(0, 2), to: u.slice(2, 4), promotion: u[4] }); this.had[c] = Math.max(0, this.had[c] - this.g.cs[this.i] / 100); this.i++; this.last = v; this.log.push({ san: v.san, by: c, left: this.had[c] }); this.onMove(this, v, quiet); }
  // everything that has happened by now, without a sound
  catchUp() { const t = this.gone(); while (this.i < this.g.n && this.m[this.i + 1] <= t) this.one(true); }
  run() {
    const my = ++this.gen; const beat = () => { if (this.gen !== my || this.over) return; const t = this.gone(); let n = 0; while (this.i < this.g.n && this.m[this.i + 1] <= t) { this.one(n++ > 0 && this.m[this.i + 1] < t - 700); if (this.gen !== my || this.over) return; } if (this.i >= this.g.n && t >= this.stop_) return this.finish(); const next = this.i < this.g.n ? this.m[this.i + 1] : this.stop_; this.timer = setTimeout(beat, Math.max(8, Math.min(document.hidden ? 1000 : 160, (next - t) / (this.at != null ? 1 : this.k)))); }; beat();
  }
  finish() { if (this.over) return; this.over = true; if (this.g.how === 'time') { const c = this.ch.turn(); this.had[c] = 0; } this.onEnd(this); }
  step() {} done() {} stop() { this.gen++; this.over = true; clearTimeout(this.timer); }
}
void mating; void other;
