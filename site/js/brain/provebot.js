// Hypechess — the computer in "Prove it": it knows roughly how long it needs, dares a little more or less, and can fail (AGPL-3.0-or-later)
import { Chess } from '../chesslib.js';
import { WON } from '../shared/won.js';
import { PV } from '../shared/room.js';
import { Eng } from '../engine.js';
const FAR = new Map(WON.map(w => [w[0], w[1]])), gauss = () => Math.sqrt(-2 * Math.log(1 - Math.random())) * Math.cos(2 * Math.PI * Math.random());
const pace = lv => 1.1 * Math.exp(-lv * .092); // seconds a move: about 1.1 at level 0, 0.75 at 4, 0.36 at 12
export function proveBot(lv) {
  let ch = null, side = 'b', n = 0, gen = 0, clk = { w: 0, b: 0 }; const B = { send: () => {}, end() { gen++; } }, after = (f, ms) => { const g = gen; setTimeout(() => { if (g === gen) f(); }, Math.max(0, ms)); };
  Eng.go('8/8/8/8/8/2k5/8/K6Q w - - 0 1', { nodes: 100 }).catch(() => {}); // awake before the first round
  async function think() {
    const g = gen, t0 = Date.now(), M = ch.moves({ verbose: true }); if (!M.length) return; let u = null; const slip = Math.random() < (side === 'w' ? .13 : .22) * Math.exp(-lv * .24);
    if (!slip) try { const r = await Eng.go(ch.fen(), { nodes: side === 'w' ? 24000 : 5000 }); u = r && r.best; } catch (e) { /* any move, then */ } if (g !== gen) return;
    const m = u ? { from: u.slice(0, 2), to: u.slice(2, 4), promotion: u[4] } : M[Math.floor(Math.random() * M.length)], left = clk[side] / 1000, few = M.length < 4 ? .55 : 1; let s = side === 'w' ? pace(lv) * .8 * few * Math.exp(.33 * gauss()) : (.24 + pace(lv) * .42) * few * Math.exp(.35 * gauss()); if (left < 1.6) s *= .6; s = Math.max(.12, s);
    after(() => B.send({ t: 'mv', u: m.from + m.to + (m.promotion || ''), n, ms: Math.round(s * 1000) }), s * 1000 - (Date.now() - t0));
  }
  function state(g, now) {
    gen++; ch = null; if (g.st === 'bid') { const far = FAR.get(g.fen.split(' ')[0]) || 5, need = (.45 + far * pace(lv) * Math.exp(.2 * gauss())) * (.92 + Math.random() * .4), s = Math.max(1.3, Math.min(27, need)); after(() => B.send({ t: 'mine', s: +s.toFixed(1) }), g.at - now + (s * 1000 - PV.from)); }
    if (g.st === 'play') { ch = new Chess(g.fen); side = g.who === 'b' ? 'w' : 'b'; n = g.san.length; clk = g.clk; if (ch.turn() === side) think(); }
  }
  B.hear = m => {
    if (m.t === 'room') { if (m.phase === 'play' && m.g) state(m.g, m.now); else gen++; } else if (m.t === 'pv') state(m.g, m.now); else if (m.t === 'over') { gen++; ch = null; }
    else if (m.t === 'mv' && ch) { n = m.n; if (m.clk) clk = m.clk; try { ch.move({ from: m.u.slice(0, 2), to: m.u.slice(2, 4), promotion: m.u[4] }); } catch (e) { ch = new Chess(m.fen); } if (!ch.isGameOver() && ch.turn() === side) think(); }
  };
  return B;
}
