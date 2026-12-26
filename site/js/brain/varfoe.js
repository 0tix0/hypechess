// Hypechess — the computer sitting at the table of a mode: hears what the referee says, thinks in var-worker.js, and answers at a human pace (AGPL-3.0-or-later)
// It knows what a player in its seat knows and nothing more. how: its character (foes.js) · tell: what it wants to say (talk.js) · saw: the piece you picked, for the one who copies you
import { Pos, follow, hide, newDay, clear, accuse, suspects, late, look, side, CLEAN } from '../shared/variant.js';
import { choose } from './varbot.js';
import { Doubt } from './doubt.js';
let W = null, n = 0; const wait = new Map();
const ask = (kind, g, o) => new Promise(res => { if (!W) { W = new Worker(new URL('./var-worker.js', import.meta.url), { type: 'module' }); W.onmessage = e => { const f = wait.get(e.data.id); wait.delete(e.data.id); if (e.data.err) console.error(e.data.err); if (f) f(e.data.r); }; } const id = ++n; wait.set(id, res); W.postMessage({ id, kind, g, o }); });
// what a turn costs: quick when there is little to think about, hurried when the clock runs down, slower where the rule makes you think
const pace = (left, base, lv, hard) => { const r = Math.random(), full = base < 60 ? base / 60 : 1 + Math.log2(base / 60) * .34, t = (.22 + 1.15 * r ** 2.2 + hard * .5) * full * (1.12 - lv * .014), low = left / 1000; return Math.max(.09, Math.min(low < 4 ? .12 + .2 * r : low < 10 ? .3 + .35 * r : 9, t)); };
export function varFoe(level, mode, { how = {}, tell = () => {}, saw = () => null } = {}) {
  let p = null, me = 1, clk = null, base = 60, gen = 0, dead = false, doubt = null, day = 0, blamed = -1, copy = false; const B = { send: () => {}, end() { dead = true; gen++; }, level(l) { level = l; } }, soon = (f, ms) => { const g = gen; setTimeout(() => { if (g === gen && !dead && p) f(); }, ms); }, mine = () => p && p.t === me;
  // what the character does tonight: some of them take their time before they go for the big ones
  const mood = () => ({ ...how, want: typeof how.want === 'function' ? how.want(day) : how.want, belief: doubt ? doubt.list(p) : undefined, ...(blamed === p.d0 ? { nerve: null } : {}) });
  async function think(first = false) {
    const g = ++gen, t0 = performance.now(), left = clk ? clk[me ? 'b' : 'w'] : 30e3, r = await ask('move', p.save(), { lv: level, how: mood() }); if (g !== gen || dead || !p || !r || r.m == null) return;
    if (r.blame != null && blamed !== p.d0 && suspects(p, me).includes(r.blame)) { blamed = p.d0; const at = r.blame; tell('accuse', { k: look(p.b[at]), at }); return soon(() => B.send({ t: 'acc', at, n: p.n }), 1250); }
    const secs = pace(left, base, level, mode === 'traitor' && late(p) ? .3 : .15) + (first ? .35 : 0), ms = Math.max(0, secs * 1000 - (performance.now() - t0)); setTimeout(() => { if (g === gen && !dead && p) B.send({ t: 'mv', m: r.m, n: p.n, ms: Math.round(secs * 1000) }); }, ms);
  }
  // the one who copies you waits until you have picked, and takes the same kind
  function pick() {
    copy = false; if (how.mirror) { const at = saw(); if (at == null) { copy = true; return; } const k = look(p.b[at]), L = [...p.b.keys()].filter(i => p.b[i] > 0 && side(p.b[i]) !== me && look(p.b[i]) === k); if (L.length) return soon(() => B.send({ t: 'spy', at: L[Math.floor(Math.random() * L.length)] }), 500 + Math.random() * 500); }
    const at = choose(p, me); if (at >= 0) soon(() => B.send({ t: 'spy', at }), day > 1 ? 450 + Math.random() * 900 : 1000 + Math.random() * 1500);
  }
  // it hears what a player in its seat hears, and knows no more than that
  B.hear = m => {
    if (m.t === 'room') { gen++; if (m.phase !== 'play') { p = null; return; } const g = m.g; me = m.col.b === 'b' ? 1 : 0; p = new Pos(g.p); clk = g.clk; base = g.base / 1000; if (p.n === 0 && g.st === 'spy') { day = 1; blamed = -1; } if (p.traitor) doubt = new Doubt(p, me); if (g.st === 'spy' && g.mine == null) return pick(); if (g.st === 'play' && mine()) think(true); return; }
    if (!p) return; if (m.clk) clk = m.clk;
    if (m.t === 'mv') {
      if (m.n > p.n) { const t = p.t, d = doubt && t !== me ? doubt.see(p, m.m) : null; if (d && d[1] > 190 && !p.fin[1 - me]) tell('doubt', { k: look(p.b[d[0]]), at: d[0] }); follow(p, m).make(m.m); p.log.length = p.back.length = 0; if (doubt) doubt.moved(m.m & 63, m.m >> 6 & 63); if (m.dead) p.fin[t] = 3; if (m.ok != null) p.b[m.ok] |= CLEAN; } if (mine() && p.win < 0 && !m.hold) think(); else gen++; return;
    }
    if (m.t === 'got') { if (copy && m.seat === 'a') pick(); return; }
    if (m.t === 'dawn') { gen++; newDay(p); for (const t of [0, 1]) if (m.none[t]) p.fin[t] = 4; doubt = new Doubt(p, me); day++; if (m.until && !m.none[me]) pick(); else if (!m.until && mine()) think(); return; }
    if (m.t === 'day') { gen++; if (m.mine != null) hide(p, me, m.mine); if (mine()) think(true); return; }
    if (m.t === 'eve') { gen++; for (const t of [0, 1]) if (m.no[t]) clear(p, t, m.no[t]); return; } if (m.t === 'dusk') { gen++; return; }
    if (m.t === 'acc') { gen++; accuse(p, m.at, m.right); return; } if (m.t === 'go') { if (mine() && p.win < 0) think(true); return; } if (m.t === 'over') { gen++; p = null; }
  };
  // which kind of piece it picked today: only for those who can't keep it to themselves, and those who lie about it
  B.secret = () => (p && p.spy[me] >= 0 ? look(p.b[p.spy[me]]) : 0);
  return B;
}
