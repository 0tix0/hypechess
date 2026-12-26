// Hypechess — No turns on the page: every piece of yours can move as soon as it has rested (AGPL-3.0-or-later)
import { h } from './util.js';
import { col } from './board.js';
import { START } from './chesslib.js';
import { reach, restFor, where, put, fenOf } from './shared/room.js';
import { play as sound, moveSound } from './sound.js';
import { jolt } from './feel.js';
import { bears } from './brain/freebot.js';

const KIND = 'PNBRQK';
export function freeGame(ui, net, { tell = () => {} } = {}) {
  const { cg } = ui, restEl = h('div', { class: 'nt-rest', 'aria-hidden': 'true' }); ui.boardEl.append(restEl);
  let srv = {}, men = {}, me = 'w', on = false, pend = [], queue = {}, at = 0, last, timer = 0, danger = false, fast = 0, shown = '', base = 2; const R = new Map(), T = () => Date.now() + net.off, copy = m => { const o = {}; for (const i in m) o[i] = { ...m[i] }; return o; };
  // what the referee has confirmed, plus what you have done since
  const build = () => { men = copy(srv); pend = pend.filter(p => { if (!men[p.i] || !reach(men, p.i).includes(p.to)) return false; put(men, p.i, p.to, p.until); return true; }); };
  function draw() {
    const W = where(men), D = new Map(); let king = null; for (const i in men) { const q = men[i]; if (q.p === me + 'K') king = q; if (on && q.p[0] === me) { const L = reach(men, i, W); if (L.length) D.set(q.s, L); } }
    const was = danger; danger = !!king && Object.values(men).some(q => q.p[0] !== me && bears(q, king.s, W)); if (danger && !was && on) sound('check', { gain: .8 });
    for (const i in queue) if (!men[i]) delete queue[i];
    cg.set({ fen: fenOf(men, me), turnColor: col(me), lastMove: last, check: danger ? col(me) : false, premovable: { enabled: false }, movable: { free: false, color: on ? col(me) : undefined, dests: D, events: { after: hand } }, drawable: { autoShapes: Object.entries(queue).map(([i, to]) => ({ orig: men[i].s, dest: to, brush: 'blue' })) } });
    const f = fenOf(men).split(' ')[0]; if (f.replace(/[\d/]/g, '').length !== shown.length) { shown = f.replace(/[\d/]/g, ''); ui.reset(fenOf(men), []); } rests();
  }
  // a shade over every piece that is still resting; it drains as the piece wakes up
  function rests() {
    const t = T(), keepIt = new Set(), black = cg.orientation === 'black'; let next = Infinity;
    for (const i in men) { const q = men[i], left = q.r - t; if (left <= 15) continue; next = Math.min(next, q.r); const k = `${i}:${q.r}:${q.s}:${black}`; keepIt.add(k); if (R.has(k)) continue; const x = q.s.charCodeAt(0) - 97, y = +q.s[1] - 1, e = h('b', { style: `left:${(black ? 7 - x : x) * 12.5}%;top:${(black ? y : 7 - y) * 12.5}%` }, h('i', { style: `animation-duration:${Math.round(left)}ms` })); restEl.append(e); R.set(k, e); }
    for (const [k, e] of R) if (!keepIt.has(k)) { e.remove(); R.delete(k); } clearTimeout(timer); if (next < Infinity) timer = setTimeout(wake, Math.max(4, next - t + 4));
  }
  function wake() { if (!on) return rests(); for (const i of Object.keys(queue)) { const q = men[i]; if (!q) { delete queue[i]; continue; } if (q.r <= T() + 6) { const to = queue[i]; delete queue[i]; if (reach(men, i).includes(to)) shoot(i, to); } } draw(); }
  function hand(from, to) { const i = where(men)[from]; if (!on || !i) return draw(); if (men[i].r > T() + 6) { queue[i] = to; sound('premove'); return draw(); } delete queue[i]; shoot(i, to); draw(); }
  function shoot(i, to) { const took = where(men)[to], w = took && men[took].p, from = men[i].s; pend.push({ i, to, until: T() + restFor(T() - at, base) }); build(); last = [from, to]; moveSound({ san: w ? 'x' : '', to, captured: !!w, color: me }); tell(w ? 'took' : 'moved', { k: w ? KIND.indexOf(w[1]) : null, to }); net.send({ t: 'mv', i, to }); }
  const begin = (V, who, watch, go1) => { on = go1 && !watch; me = V.col[who]; ui.orient(me); pend = []; queue = {}; last = undefined; base = (V.opt && V.opt.base) || 2; fast = 1000; shown = ''; danger = false; srv = V.g ? V.g.men : null; at = V.g ? V.now - V.g.el : T(); for (const e of R.values()) e.remove(); R.clear(); if (srv) { build(); draw(); } else { men = {}; cg.set({ fen: START, turnColor: 'white', lastMove: undefined, check: false, movable: { color: undefined, dests: new Map() }, drawable: { autoShapes: [] } }); ui.reset(START, []); } };
  return {
    ready: (V, who, watch) => begin(V, who, watch, false), begin: (V, who, watch) => begin(V, who, watch, V.phase === 'play'), resync: () => draw(),
    hear(m) {
      if (m.t === 'no') { srv = m.men; pend = pend.filter(p => p.i !== m.i); build(); draw(); return sound('error'); } if (m.t !== 'mv') return; const mine = srv[m.i] && srv[m.i].p[0] === me; put(srv, m.i, m.to, m.r);
      if (mine) { const k = pend.findIndex(p => p.i === m.i && p.to === m.to); if (k >= 0) pend.splice(k, 1); else last = [m.from, m.to]; } else { last = [m.from, m.to]; moveSound({ san: m.cap ? 'x' : '', to: m.to, captured: !!m.cap, color: me === 'w' ? 'b' : 'w' }); if (m.what && m.what[0] === me && m.what[1] !== 'P') jolt(ui.boardEl.parentNode, .8); tell(m.what && m.what[0] === me ? 'lost' : 'answered', { k: m.what ? KIND.indexOf(m.what[1]) : null, to: m.to }); }
      const rest = restFor(T() - at, base) / 1000, f = Math.round(base * 1000 / Math.max(.01, rest)); if (f !== fast) { const up = f > fast; fast = f; if (up) ui.notice(`Faster: pieces rest ${rest.toFixed(1)} seconds now`, 'good'); sound('low'); } build(); draw();
    },
    over(m) { on = false; queue = {}; pend = []; if (m.g) { srv = m.g.men; build(); } draw(); clearTimeout(timer); for (const e of R.values()) e.remove(); R.clear(); },
    facts: () => ({ queen: Object.values(men).some(q => q.p === me + 'Q') }), kill() { on = false; clearTimeout(timer); },
  };
}
