// Hypechess — the computer sitting at the table of a mode: hears what the referee says, thinks in var-worker.js, and answers at a human pace (AGPL-3.0-or-later)
import { Pos, look, side, CARDS, SPIES } from '../shared/variant.js';
let W = null, n = 0; const wait = new Map();
const ask = (kind, g, o) => new Promise(res => { if (!W) { W = new Worker(new URL('./var-worker.js', import.meta.url), { type: 'module' }); W.onmessage = e => { const f = wait.get(e.data.id); wait.delete(e.data.id); if (e.data.err) console.error(e.data.err); if (f) f(e.data.r); }; } const id = ++n; wait.set(id, res); W.postMessage({ id, kind, g, o }); });
// what a turn costs: quick when there is little to think about, hurried when the clock runs down, slower where the rule makes you think
const pace = (left, base, lv, hard) => { const r = Math.random(), full = Math.min(base, 60) / 60, t = (.22 + 1.15 * r ** 2.2 + hard * .5) * full * (1.12 - lv * .014), low = left / 1000; return Math.max(.09, Math.min(low < 4 ? .12 + .2 * r : low < 10 ? .3 + .35 * r : 9, t)); };
export function varFoe(level, mode) {
  let p = null, me = 1, prev = null, last = null, clk = null, base = 60, gen = 0, dead = false, spy = -1; const B = { send: () => {}, end() { dead = true; gen++; }, level(l) { level = l; } }, soon = (f, ms) => { const g = gen; setTimeout(() => { if (g === gen && !dead) f(); }, ms); };
  async function think(first = false) {
    const g = ++gen, t0 = performance.now(), left = clk ? clk[me ? 'b' : 'w'] : 30e3, r = await ask('move', p.save(), { lv: level, prev, last }); if (g !== gen || dead || !p) return; if (!r || (r.m == null && !r.no)) return;
    const hard = r.no ? .5 : mode === 'recruit' || mode === 'powers' ? .35 : .15, secs = pace(left, base, level, hard) + (first ? .35 : 0), ms = Math.max(0, secs * 1000 - (performance.now() - t0)); setTimeout(() => { if (g !== gen || dead) return; if (r.no) B.send({ t: 'no' }); else B.send({ t: 'mv', m: r.m, n: p.n, ms: Math.round(secs * 1000) }); }, ms);
  }
  const mine = () => p && p.t === me;
  B.hear = m => {
    if (m.t === 'room') { gen++; if (m.phase !== 'play') { p = null; return; } const g = m.g; me = m.col.b === 'b' ? 1 : 0; p = new Pos(g.p); spy = p.spy[me]; prev = null; last = null; clk = g.clk; base = g.base / 1000; if (g.st === 'spy' && g.mine == null) return pickSpy(); if (g.st === 'pick' && !g.mine) return pick(g.ids); if (g.st === 'play' && mine()) think(true); return; }
    if (!p) return; if (m.clk) clk = m.clk;
    if (m.t === 'mv') { if (m.n > p.n) { prev = p.save(); if (m.spy) p.spy[p.t] = m.m & 63; last = m.m; p.make(m.m); } if (mine() && (p.win < 0 || p.no[me])) think(); else gen++; } else if (m.t === 'no') { const s = p.spy[me]; p = new Pos(m.p); p.spy[me] = s; prev = null; last = null; if (mine()) think(); else gen++; }
    else if (m.t === 'deal') { gen++; pick(m.ids); } else if (m.t === 'dealt') { const s = p.spy[me]; p = new Pos(m.p); p.spy[me] = s; prev = null; last = null; } else if (m.t === 'go') { if (mine()) think(true); } else if (m.t === 'over') { gen++; p = null; }
  };
  async function pick(ids) { const g = gen, id = await ask('card', p.save(), { t: me, ids, lv: level }); if (g !== gen) return; soon(() => B.send({ t: 'pick', id: CARDS[id] ? id : ids[0] }), 700 + Math.random() * 1500); }
  function pickSpy() { const L = [...p.b.keys()].filter(i => p.b[i] > 0 && side(p.b[i]) !== me && SPIES.includes(look(p.b[i]))), v = i => (look(p.b[i]) === 1 ? 1.2 : 1) * (.3 + Math.random()), at = L.sort((a, b) => v(b) - v(a))[0]; soon(() => B.send({ t: 'spy', at }), 1300 + Math.random() * 2600); }
  return B;
}
