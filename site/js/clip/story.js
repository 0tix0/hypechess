// Hypechess — the film studio: a game as a story: who stands where, who goes where, who falls, and which moment it is all about (AGPL-3.0-or-later)
import { Pos, begin, hide, find, follow, side, look, ROYAL, KINDS, at, sq, FRESH } from '../shared/variant.js';

export const codes = b => Array.from(b, c => c > 0 ? (side(c) ? 'b' : 'w') + KINDS[look(c)].toUpperCase() : null);
const WORTH = { P: 1, N: 3, B: 3, R: 5, Q: 9, K: 40 };
// boards: the position before the first move and after every move, 64 of 'wP' or null · moves: [from, to] · hero: whose film it is
// what[i]: 'traitor' | 'queen' | 'king' | 'ghost' | 'boom' | 'level' … when something out of the ordinary happened at move i
export function storyOf({ mode = '', boards, moves, hero = 'w', what = {}, key = null, spies = {}, over = '', names = {}, win = hero }) {
  const men = [], on = Array(64).fill(null), acts = []; let id = 0; const add = (c, s) => { const m = { id: id++, k: c[1], c: c[0], at: s }; men.push(m); on[s] = m; return m; }; boards[0].forEach((c, s) => { if (c) add(c, s); });
  moves.forEach(([a, z], i) => {
    const A = boards[i], B = boards[i + 1], m = on[a], act = { m: m ? m.id : null, a, z, took: [], also: [], became: null, what: what[i] || '' }; if (!m) { acts.push(act); return; }
    const gone = []; for (let s = 0; s < 64; s++) if (s !== a && on[s] && (B[s] === null || s === z || B[s] !== A[s])) gone.push(on[s]);
    const turn = what[i] === 'traitor' && B[z] && B[z][0] !== m.c, lands = B[z] && (B[z][0] === m.c || turn); if (turn) act.turns = B[z][0]; on[a] = null;
    for (let s = 0; s < 64; s++) if (s !== z && B[s] && A[s] !== B[s]) { const r = gone.find(g => g.c + g.k === B[s]); if (r) { gone.splice(gone.indexOf(r), 1); act.also.push([r.id, r.at2 ?? r.at, s]); on[r.at2 ?? r.at] = null; r.at2 = s; on[s] = r; } } // castling: the rook goes along
    for (const g of gone) { act.took.push(g.id); on[g.at2 ?? g.at] = null; } if (lands) { on[z] = m; m.at2 = z; if (B[z][1] !== m.k0 && B[z][1] !== (m.now || m.k)) { act.became = B[z][1]; m.now = B[z][1]; } } else act.dies = true; act.gain = gone.reduce((v, g) => v + (g.c === m.c ? -1 : 1) * WORTH[g.now || g.k], 0); acts.push(act);
  }); men.forEach(m => { delete m.at2; delete m.now; });
  if (key == null) { const L = Object.keys(what).map(Number); key = L.length ? L[L.length - 1] : acts.reduce((b, x, i) => { const mine = x.m != null && men[x.m].c === hero, v = (mine ? 1 : .2) * (x.gain || 0) + i * .01; return v > b[0] ? [v, i] : b; }, [-1, acts.length - 1])[1]; }
  return { mode, men, acts, key, hero, spies, over, names, win };
}
// a game told move by move, played by the real rules of the mode: 'e2e4 e7e5 …' · spy: { w: 'a2' } the square where the secret starts
export function tell(mode, line, { spy = {}, hero = 'w', ...more } = {}) {
  const p = new Pos(begin(mode)); if (spy.w) hide(p, 0, sq(spy.w)); if (spy.b) hide(p, 1, sq(spy.b)); const boards = [codes(p.b)], moves = [], what = {};
  line.trim().split(/\s+/).forEach((u, i) => { const m = find(p, u); if (m == null) throw new Error(`${mode}: ${u} is not a move (${line})`); const a = m & 63, z = m >> 6 & 63, was = p.b[a], t = p.t, hit = p.b[z] > 0 ? p.b[z] : 0; if (side(was) !== t) what[i] = 'traitor'; else if (hit & ROYAL) what[i] = 'king'; else if (p.bomb && p.spy[1 - t] === z) what[i] = 'boom'; else if (p.ghost && p.spy[t] === a && hit) what[i] = 'ghost'; else if (look(was) === 0 && p.spy[t] === a && mode === 'undercover-queen' && Math.abs((a & 7) - (z & 7)) !== 1 && (a & 7) !== (z & 7)) what[i] = 'queen';
    p.make(m); boards.push(codes(p.b)); moves.push([a, z]); }); return storyOf({ mode, boards, moves, hero, what, spies: { w: spy.w ? sq(spy.w) : null, b: spy.b ? sq(spy.b) : null }, ...more });
}
