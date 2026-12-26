// Hypechess — the modes: rules and referee in one place (AGPL-3.0-or-later)
// A Room is a match between seat 'a' and seat 'b'. The same code runs on the server (two friends, worker/src/mode.js) and in the browser
// (you against the computer, js/views/modes.js), so a game can never follow different rules in the two places.
// Nothing here touches a network or a page: messages go in through msg(), what everyone should hear comes out in `out`, and due() says when
// tick() has to be called next.
import { Table } from './table.js';
// line: the rule in one or two sentences. turns: a game in turns, refereed by table.js. race: puzzles against the clock (they live with the trainer)
export const MODES = {
  'traitor': { name: 'Traitor', line: 'One of their knights or bishops secretly works for you. From move six on you can move it as your own, once.', turns: true },
  'undercover-queen': { name: 'Undercover queen', line: 'One of your pawns is secretly a queen. Move it like a queen whenever you like. They don’t know which one it is.', turns: true },
  'secret-king': { name: 'Secret king', line: 'One of your pieces is secretly a second king. Lose either one and you lose. They don’t know which piece it is.', turns: true },
  'ghost': { name: 'Ghost', line: 'One of your knights is invisible until it takes something. They only see where it jumped from.', turns: true },
  'bomb': { name: 'Bomb', line: 'One of your pieces carries a bomb. Whatever takes it is gone too, even a king.', turns: true },
  'level-up': { name: 'Level up', line: 'A piece that takes another piece learns its moves and keeps them.', turns: true },
  'no-turns': { name: 'No turns', line: 'Both sides move at the same time. A piece that has moved has to rest first.', bases: [1, 2, 4] },
  'powers': { name: 'Powers', line: 'You both choose from the same three powers, now and after every six moves. Knights that walk, rooks that jump, a king with two lives.', turns: true },
  'missed-mates': { name: 'Missed mates', line: 'Mate in one. A real player had each of these and missed it.', race: 12 },
  'free-or-trap': { name: 'Free or trap', line: 'A piece looks free. Take it, or leave it if it is a trap.', race: 15 },
};
// what you can choose: seconds on the clock; in No turns the seconds a piece rests
export const BASES = [30, 60, 180, 300, 600], basesOf = m => MODES[m].bases || BASES, baseFor = (m, b) => { const L = basesOf(m); return L.includes(b) ? b : MODES[m].bases ? 2 : 180; };
export const EMO = ['😂', '😱', '😎', '😭', '🤔', '👏'];
export const VAL = { p: 1, n: 3, b: 3, r: 5, q: 9, k: 0 };
const F = 'abcdefgh', sq = (x, y) => F[x] + (y + 1), xy = s => [F.indexOf(s[0]), +s[1] - 1], on = (x, y) => x >= 0 && x < 8 && y >= 0 && y < 8;
export const other = s => (s === 'a' ? 'b' : 'a'), flip = c => (c === 'w' ? 'b' : 'w');

// ---------- No turns: thirty-two pieces that each mind their own clock ----------
// men: { id: { s: square, p: 'wN', r: rests until, m: has moved } }
// they rest less as the game goes on. base: 1 fast, 2 normal, 4 slow
export const REST = [[60e3, 2000], [120e3, 1200], [Infinity, 700]], restFor = (el, base = 2) => REST.find(x => el < x[0] * (base > 2 ? 2 : 1))[1] * base / 2, NT_END = 300e3, endOf = base => NT_END * (base > 2 ? 2 : 1);
export function setup() { const men = {}, B = 'RNBQKBNR'; for (let x = 0; x < 8; x++) { men['w' + x] = { s: sq(x, 0), p: 'w' + B[x], r: 0, m: 0 }; men['w' + (x + 8)] = { s: sq(x, 1), p: 'wP', r: 0, m: 0 }; men['b' + x] = { s: sq(x, 7), p: 'b' + B[x], r: 0, m: 0 }; men['b' + (x + 8)] = { s: sq(x, 6), p: 'bP', r: 0, m: 0 }; } return men; }
export const where = men => { const o = {}; for (const [i, q] of Object.entries(men)) o[q.s] = i; return o; };
const L4 = [[1, 0], [-1, 0], [0, 1], [0, -1]], D4 = [[1, 1], [1, -1], [-1, 1], [-1, -1]], HOP = [[1, 2], [2, 1], [-1, 2], [-2, 1], [1, -2], [2, -1], [-1, -2], [-2, -1]];
// where a piece can go right now. There is no check: a king may walk into danger
export function reach(men, id, W = where(men)) {
  const q = men[id]; if (!q) return []; const [c, k] = q.p, [x, y] = xy(q.s), out = [], own = s => W[s] && men[W[s]].p[0] === c;
  const go = (dirs, far) => { for (const [dx, dy] of dirs) for (let a = x + dx, b = y + dy; on(a, b); a += dx, b += dy) { const s = sq(a, b); if (own(s)) break; out.push(s); if (W[s] || !far) break; } };
  if (k === 'P') { const d = c === 'w' ? 1 : -1; if (on(x, y + d) && !W[sq(x, y + d)]) { out.push(sq(x, y + d)); if (y === (c === 'w' ? 1 : 6) && !W[sq(x, y + 2 * d)]) out.push(sq(x, y + 2 * d)); } for (const a of [x - 1, x + 1]) if (on(a, y + d)) { const s = sq(a, y + d); if (W[s] && !own(s)) out.push(s); } }
  else if (k === 'N') go(HOP, false); else if (k === 'B') go(D4, true); else if (k === 'R') go(L4, true); else if (k === 'Q') go([...L4, ...D4], true);
  else { go([...L4, ...D4], false); if (!q.m) for (const [rx, gap, to] of [[7, [5, 6], 6], [0, [1, 2, 3], 2]]) { const r = W[sq(rx, y)]; if (r && men[r].p === c + 'R' && !men[r].m && gap.every(g => !W[sq(g, y)])) out.push(sq(to, y)); } }
  return out;
}
// play it on the position. → { cap: id that was taken, pr: became a queen, rk: [rook id, square] when castling }
export function put(men, id, to, until = 0) {
  const W = where(men), q = men[id], cap = W[to] || null, [x, y] = xy(q.s), [tx, ty] = xy(to), out = { cap, pr: false, rk: null }; if (cap) delete men[cap];
  if (q.p[1] === 'K' && !q.m && Math.abs(tx - x) === 2 && ty === y) { const r = W[sq(tx > x ? 7 : 0, y)]; if (r && men[r]) { men[r].s = sq(tx > x ? 5 : 3, y); men[r].m = 1; men[r].r = until; out.rk = [r, men[r].s]; } }
  q.s = to; q.m = 1; q.r = until; if (q.p[1] === 'P' && (ty === 7 || ty === 0)) { q.p = q.p[0] + 'Q'; out.pr = true; } return out;
}
export const fenOf = (men, turn = 'w') => { const W = where(men), rows = []; for (let y = 7; y >= 0; y--) { let r = '', e = 0; for (let x = 0; x < 8; x++) { const i = W[sq(x, y)]; if (!i) { e++; continue; } if (e) r += e; e = 0; const [c, k] = men[i].p; r += c === 'w' ? k : k.toLowerCase(); } rows.push(r + (e || '')); } return rows.join('/') + ` ${turn} - - 0 1`; };
const worth = (men, c) => Object.values(men).reduce((a, q) => a + (q.p[0] === c ? VAL[q.p[1].toLowerCase()] : 0), 0);

// ---------- the match ----------
const COUNT = 3000, AWAY = 12000, RACE_MS = 90e3;
export const fresh = (id, mode, now, opt = {}) => ({ id, mode, opt, phase: 'wait', uid: { a: null, b: null }, names: { a: null, b: null }, here: { a: false, b: false }, away: { a: 0, b: 0 }, score: { a: 0, b: 0, d: 0 }, col: null, again: { a: false, b: false }, round: 0, at: now, startAt: 0, win: null, why: null, g: null });

export class Room {
  constructor(s, { rnd = Math.random } = {}) { this.s = s; this.rnd = rnd; this.out = []; this.dirty = false; this.table = MODES[s.mode].turns ? new Table(this) : null; }
  say(to, m) { this.out.push([to, m]); }
  // everything a page needs to draw the match, as this seat sees it
  view(seat, now) { const s = this.s; return { t: 'room', id: s.id, mode: s.mode, you: seat, names: s.names, here: s.here, score: s.score, phase: s.phase, col: s.col, again: s.again, round: s.round, in: s.phase === 'count' ? Math.max(0, s.startAt - now) : 0, win: s.win, why: s.why, opt: s.opt, g: this.seen(now, seat), now }; }
  seen(now, seat) {
    const g = this.s.g; if (!g) return null; if (this.table) return this.table.view(seat, now); if (this.s.mode === 'no-turns') return { men: g.men, el: now - g.at };
    return { deck: g.deck, right: g.right, wrong: g.wrong, left: Math.max(0, g.end - now) };
  }
  all(now) { for (const x of ['a', 'b', 's']) this.say(x, this.view(x, now)); }

  // ---------- coming, going, starting ----------
  sit(seat, uid, name, now) { const s = this.s; s.uid[seat] = uid; s.names[seat] = name; s.here[seat] = true; s.away[seat] = 0; this.dirty = true; if (s.phase === 'wait' && s.here.a && s.here.b) return this.count(now); this.all(now); }
  leave(seat, now) { const s = this.s; s.here[seat] = false; s.again[seat] = false; if (s.phase === 'play' || s.phase === 'count') s.away[seat] = now + AWAY; this.dirty = true; this.say('*', { t: 'here', here: s.here, again: s.again }); }
  count(now) { const s = this.s; s.phase = 'count'; s.startAt = now + COUNT; s.col = s.col ? { a: flip(s.col.a), b: flip(s.col.b) } : this.rnd() < .5 ? { a: 'w', b: 'b' } : { a: 'b', b: 'w' }; s.round++; s.again = { a: false, b: false }; s.win = s.why = null; s.g = null; this.dirty = true; this.all(now); }
  begin(now) {
    const s = this.s, m = s.mode; s.phase = 'play'; for (const x of ['a', 'b']) if (!s.here[x]) s.away[x] = now + AWAY;
    if (this.table) return this.table.start(now); if (m === 'no-turns') s.g = { men: setup(), at: now, n: 0 };
    else s.g = { deck: Array.from({ length: 60 }, (_, i) => +Math.max(0, Math.min(.999, (s.opt.lv ?? .06) + i * .013 + (this.rnd() - .5) * .05)).toFixed(4)), right: { a: 0, b: 0 }, wrong: { a: 0, b: 0 }, end: now + RACE_MS };
    this.dirty = true; this.all(now);
  }
  over(win, why, now) { const s = this.s; if (s.phase !== 'play') return; s.phase = 'over'; s.win = win; s.why = why; s.score[win || 'd']++; s.away = { a: 0, b: 0 }; this.dirty = true; this.say('*', { t: 'over', win, why, score: s.score, g: this.seen(now, 's'), now }); }

  // ---------- time ----------
  due() {
    const s = this.s, g = s.g, L = [s.away.a, s.away.b].filter(Boolean); if (s.phase === 'count') L.push(s.startAt);
    if (s.phase === 'play') L.push(this.table ? this.table.due() : s.mode === 'no-turns' ? g.at + endOf(s.opt.base) : g.end); return L.length ? Math.min(...L) : null;
  }
  tick(now) {
    const s = this.s; if (s.phase === 'count' && now >= s.startAt) this.begin(now); if (s.phase !== 'play') return;
    for (const x of ['a', 'b']) if (s.away[x] && now >= s.away[x]) return s.here[other(x)] ? this.over(other(x), 'left', now) : this.over(null, 'left', now); const g = s.g;
    if (this.table) return this.table.tick(now); if (s.mode === 'no-turns' && now >= g.at + endOf(s.opt.base)) { const w = worth(g.men, 'w'), b = worth(g.men, 'b'); this.over(w === b ? null : this.seat(w > b ? 'w' : 'b'), 'material', now); }
    else if (g.end && now >= g.end) { const v = x => g.right[x] - g.wrong[x] / 100; this.over(v('a') === v('b') ? null : v('a') > v('b') ? 'a' : 'b', 'race', now); }
  }
  seat(c) { return this.s.col.a === c ? 'a' : 'b'; }

  // ---------- what the players send ----------
  msg(seat, m, now) {
    const s = this.s; this.tick(now); if (seat !== 'a' && seat !== 'b') return;
    if (m.t === 'again') { if (s.opt.party || s.phase !== 'over' || !s.here[other(seat)]) return; s.again[seat] = true; this.dirty = true; if (s.again.a && s.again.b) return this.count(now); return this.say('*', { t: 'here', here: s.here, again: s.again }); }
    if (m.t === 'emo') { if (EMO[m.i]) this.say('*', { t: 'emo', seat, i: m.i }); return; } // a friend laughs
    if (s.phase !== 'play') { if (m.t === 'mv') this.say(seat, this.view(seat, now)); return; }
    if (m.t === 'quit') return this.over(other(seat), 'resign', now);
    if (this.table) return this.table.msg(seat, m, now); if (m.t === 'hit' && s.g.deck) return this.hit(seat, m, now); if (m.t === 'mv') this.free(seat, m, now);
  }
  free(seat, m, now) {
    const g = this.s.g, q = g.men[m.i], no = () => this.say(seat, { t: 'no', i: m.i, men: g.men, now }); if (!q || q.p[0] !== this.s.col[seat] || now < q.r - 160 || !reach(g.men, m.i).includes(m.to)) return no();
    const until = now + restFor(now - g.at, this.s.opt.base), from = q.s, took = where(g.men)[m.to], what = took ? g.men[took].p : null, r = put(g.men, m.i, m.to, until); g.n++; this.say('*', { t: 'mv', i: m.i, from, to: m.to, r: until, cap: r.cap, what, pr: r.pr, rk: r.rk, n: g.n, now });
    if (what && what[1] === 'K') return this.over(seat, 'king', now); if (Object.values(g.men).every(x => x.p[1] === 'K')) this.over(null, 'kings', now);
  }
  // totals, not single answers: a message lost on the way costs nobody a point
  hit(seat, m, now) { const g = this.s.g, goal = MODES[this.s.mode].race, up = (o, v) => { o[seat] = Math.max(o[seat], Math.min(60, Math.floor(+v) || 0)); }; up(g.right, Math.min(goal, m.r)); up(g.wrong, m.w); this.dirty = true; this.say('*', { t: 'hit', seat, right: g.right, wrong: g.wrong }); if (g.right[seat] >= goal) this.over(seat, 'race', now); }
}
// how a game ended, for the winner and for the other one
export function endText(why, res) {
  const w = res === 'win', d = res === 'draw';
  return { king: w ? 'You took the king' : 'They took your king', found: w ? 'You found their secret king' : 'They found your secret king', boom: w ? 'Their king took the bomb' : 'Your king took the bomb', both: 'Both kings are gone', stuck: w ? 'They have no move left' : 'You have no move left', time: w ? 'They ran out of time' : 'You ran out of time', resign: w ? 'They resigned' : 'You resigned',
    left: d ? 'Both left' : w ? 'They left' : 'You were away too long', material: d ? 'Time is up, equal pieces' : w ? 'Time is up, and you have more left' : 'Time is up, and they have more left', kings: 'Only the kings are left', still: 'Fifty moves without a capture', race: d ? 'Neck and neck' : w ? 'You were faster' : 'They were faster' }[why] || '';
}
