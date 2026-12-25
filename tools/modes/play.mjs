// Hypechess — a mode played by the computer against itself: is it fair, how long is a game, how does it end? (AGPL-3.0-or-later)
// node tools/modes/play.mjs <mode> <games> <nodes> [seed]
import { Pos, begin, at, side, look, ROYAL, KINDS, RINGS, PICKS, CARDS, deal, take } from '../../site/js/shared/variant.js'; import { Brain, worth } from '../../site/js/brain/varbot.js';
const [, , mode = 'level-up', games = 20, nodes = 12000, seed = 1] = process.argv; let s = +seed * 7919 + 13; const rnd = () => { s = Math.imul(s ^ s >>> 15, 2246822519) + 0x9e3779b9 | 0; let t = Math.imul(s ^ s >>> 13, 3266489917); return ((t ^ t >>> 16) >>> 0) / 4294967296; };
const A = [new Brain(), new Brain()], R = { w: 0, b: 0, d: 0, n: [], kings: 0, spark: 0, swings: 0 }; const bal = p => { let v = 0; for (const c of p.b) if (c > 0 && !(c & ROYAL)) v += (side(c) ? -1 : 1) * worth(p.can(c)); return v; };
const C = {}; const army = () => { const L = []; while (L.length < 7) L.push('nbrq'[Math.floor(rnd() * 3.6)] || 'q'); L.splice(Math.floor(rnd() * 8), 0, 'k'); return L; };
for (let g = 0; g < +games; g++) {
  const p = new Pos(begin(mode, mode === 'random-army' ? { army: army() } : {})), seen = new Map(), moves = []; let was = 0, sw = 0, spark = 0; if (mode === 'traitor') for (const t of [0, 1]) { const L = [...p.b.keys()].filter(i => p.b[i] > 0 && side(p.b[i]) !== t && [1, 2].includes(look(p.b[i]))); p.spy[t] = L[Math.floor(rnd() * L.length)]; }
  while (p.win < 0 && p.n < 200) {
    if (mode === 'powers' && PICKS.includes(p.n)) { const L = deal(p, rnd, false), pick = [0, 1].map(t => { let best = -1e9, id = L[0]; for (const c of L) { const q = new Pos(p.save()); q.t = t; take(q, t, c, rnd); q.t = t; const v = A[t].look(q) + rnd() * 60; if (v > best) { best = v; id = c; } } return id; }); const t0 = p.t; for (const t of [0, 1]) take(p, t, pick[t], rnd); p.t = t0; moves.push(`[${L.join('/')} ${pick.join(' + ')}]`); for (const c of pick) C[c] = (C[c] || 0) + 1; }
    const r = A[p.t].root(p, { nodes: +nodes, ms: 1e9, wide: p.n < 6 ? 45 : 0 }); if (!r.list.length) { p.win = 1 - p.t; break; } let m = r.list[0].m; if (p.n < 6) { const L = r.list.filter(q => q.v > r.list[0].v - 40); m = L[Math.floor(rnd() * L.length)].m; }
    const before = p.log.length; const t = p.t, spyMove = p.spy[t] === (m & 63); p.make(m); moves.push(at(m & 63) + at(m >> 6 & 63)); if (spyMove || (p.log.length - before) > 4 && mode === 'recruit') spark++; p.log.length = 0; p.back.length = 0; const v = bal(p), q = v > 250 ? 1 : v < -250 ? -1 : 0; if (q && q !== was) { if (was) sw++; was = q; }
    const k = [...p.b].join() + p.t; seen.set(k, (seen.get(k) || 0) + 1); if (seen.get(k) >= 3 || p.still > 100) { p.win = 2; }
  }
  if (p.win === 0) R.w++; else if (p.win === 1) R.b++; else R.d++; R.n.push(p.n); R.swings += sw; R.spark += spark; if (process.env.SHOW) console.log(g, 'win', p.win, 'plies', p.n, moves.join(' '));
}
const n = R.n.sort((a, b) => a - b); console.log(`${mode}: white ${R.w} black ${R.b} draw ${R.d} | half-moves median ${n[n.length >> 1]}, ${n[Math.floor(n.length * .1)]}–${n[Math.floor(n.length * .9)]} | lead changes a game ${(R.swings / games).toFixed(1)} | special moves ${(R.spark / games).toFixed(1)}`);

if (mode === 'powers') console.log(Object.entries(C).sort((a, b) => b[1] - a[1]).map(x => x.join(' ')).join(', '));
