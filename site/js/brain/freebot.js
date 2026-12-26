// Hypechess — the computer in No turns: no search, only eyes and a reaction time (AGPL-3.0-or-later)
// It looks at the board every so often, weighs what each rested piece could do right now, and picks the best it sees. A higher level looks
// more often and overlooks less.
import { reach, put, where, restFor, VAL } from '../shared/room.js';
const F = 'abcdefgh', L4 = [[1, 0], [-1, 0], [0, 1], [0, -1]], D4 = [[1, 1], [1, -1], [-1, 1], [-1, -1]], val = p => VAL[p[1].toLowerCase()];
// does this piece bear on square s, whoever stands there?
export function bears(q, s, W) {
  const x = F.indexOf(q.s[0]), y = +q.s[1] - 1, dx = F.indexOf(s[0]) - x, dy = +s[1] - 1 - y, a = Math.abs(dx), b = Math.abs(dy), k = q.p[1]; if (!a && !b) return false;
  if (k === 'N') return a * b === 2; if (k === 'K') return a < 2 && b < 2; if (k === 'P') return a === 1 && dy === (q.p[0] === 'w' ? 1 : -1);
  if (a && b && a !== b) return false; if ((a && b) ? k === 'R' : k === 'B') return false; const sx = Math.sign(dx), sy = Math.sign(dy); for (let i = 1; i < Math.max(a, b); i++) if (W[F[x + sx * i] + (y + sy * i + 1)]) return false; return true;
}
const copy = men => { const o = {}; for (const i in men) o[i] = { ...men[i] }; return o; };
// → [id, square] or null. t: now, wild: how much it misjudges, late: how long pieces rest at the moment
export function choose(men, c, t, { wild = 2, late = 2000 } = {}) {
  const W = where(men), mine = Object.keys(men).filter(i => men[i].p[0] === c), foes = Object.keys(men).filter(i => men[i].p[0] !== c), king = mine.find(i => men[i].p[1] === 'K'), fk = foes.find(i => men[i].p[1] === 'K'), hot = (M, W1, s, by) => foes.some(j => M[j] && M[j].r <= by && bears(M[j], s, W1));
  const inDanger = king && hot(men, W, men[king].s, t + 1000); let best = null, top = -1e9;
  for (const i of mine) { const q = men[i]; if (q.r > t) continue; const under = hot(men, W, q.s, t + 1300);
    for (const to of reach(men, i, W)) {
      const cap = W[to] && men[W[to]]; let v = (Math.random() - .5) * wild * 2; if (cap) v += cap.p[1] === 'K' ? 1000 : val(cap.p) * 2 + (cap.r > t + 300 ? .4 : 0);
      const M = copy(men); put(M, i, to, t + late); const W2 = where(M), k = M[king]; if (hot(M, W2, to, t + late)) v -= q.p[1] === 'K' ? 60 : val(q.p) * 1.75; if (under && q.p[1] !== 'K') v += val(q.p) * 1.4;
      if (k && hot(M, W2, k.s, t + 900)) v -= 45; else if (inDanger) v += 30; if (M[fk] && bears(M[i], M[fk].s, W2)) v += M[fk].r > t + late ? 8 : 1.6;
      for (const j of foes) if (M[j] && val(M[j].p) > val(q.p) && bears(M[i], M[j].s, W2)) v += .5;
      const [x, y] = [F.indexOf(to[0]), +to[1] - 1]; v += .16 * (3.5 - Math.abs(x - 3.5)) + (q.m ? 0 : q.p[1] === 'P' ? (x > 1 && x < 6 ? .5 : 0) : q.p[1] === 'K' ? -1.5 : .7) + (q.p[1] === 'P' ? .05 * (c === 'w' ? y : 7 - y) ** 1.5 : 0); if (v > top) { top = v; best = [i, to]; }
    } }
  return best;
}
// level 0 … 12
export function freeBot(level) {
  let men = null, c = 'b', timer = 0, at = 0, dead = false, base = 2, rest = 1; const B = { send: () => {}, end() { dead = true; clearTimeout(timer); }, level(l) { slow = 1900 * .84 ** l + 190; wild = 5.5 * .78 ** l; } }; let slow = 1900 * .84 ** level + 190, wild = 5.5 * .78 ** level;
  const plan = (ms = slow * (.6 + .8 * Math.random())) => { clearTimeout(timer); if (!dead && men) timer = setTimeout(look, ms * (.6 + base * .2)); };
  function look() { if (dead || !men) return; const t = Date.now(), m = choose(men, c, t, { wild, late: restFor(t - at, base) * rest }); if (m) B.send({ t: 'mv', i: m[0], to: m[1] }); plan(); }
  B.hear = m => {
    if (m.t === 'room') { if (m.phase === 'play') { men = copy(m.g.men); c = m.col.b; at = m.now - m.g.el; base = (m.opt && m.opt.base) || 2; rest = (m.opt && m.opt.rest) || 1; plan(slow * .7 + 250); } else { men = null; clearTimeout(timer); } }
    else if (m.t === 'mv' && men) { put(men, m.i, m.to, m.r); const k = Object.keys(men).find(i => men[i].p === c + 'K'), q = men[m.i]; if (q && q.p[0] !== c && k && bears(q, men[k].s, where(men))) plan(Math.min(slow, 260 + slow * .45 * (.7 + .6 * Math.random()))); } // the king is attacked: look at once
    else if (m.t === 'no') men = copy(m.men); else if (m.t === 'over') { men = null; clearTimeout(timer); } };
  return B;
}
