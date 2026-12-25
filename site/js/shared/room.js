// Hypechess — the modes: rules and referee in one place (AGPL-3.0-or-later)
// A Room is a match between seat 'a' and seat 'b'. The same code runs on the server (two friends, worker/src/mode.js) and in the browser
// (you against the computer, js/views/modes.js), so a game can never follow different rules in the two places.
// Nothing here touches a network or a page: messages go in through msg(), what everyone should hear comes out in `out`, and due() says when
// tick() has to be called next.
import { WON } from './won.js';
export const MODES = {
  'prove-it': { name: 'Prove it', line: 'White is winning. A clock counts up: the first to press gets White with that many seconds, and has to checkmate in time. First to 3 points.', to: 3 },
  'no-turns': { name: 'No turns', line: 'Both sides move at the same time. A piece that has moved rests for two seconds. Take the king to win.' },
  'time-thief': { name: 'Time thief', line: 'Thirty seconds each. Every piece you take steals its value in seconds from their clock.' },
  'time-bomb': { name: 'Time bomb', line: 'Every move passes the bomb on. Whoever holds it when it goes off loses their best piece.' },
  'missed-mates': { name: 'Missed mates', line: 'Mate in one. A real player had each of these and missed it.', race: 12 },
  'free-or-trap': { name: 'Free or trap', line: 'A piece looks free. Take it, or leave it if it is a trap.', race: 15 },
};
export const VAL = { p: 1, n: 3, b: 3, r: 5, q: 9, k: 0 };
const START = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1', F = 'abcdefgh', sq = (x, y) => F[x] + (y + 1), xy = s => [F.indexOf(s[0]), +s[1] - 1], on = (x, y) => x >= 0 && x < 8 && y >= 0 && y < 8;
export const other = s => (s === 'a' ? 'b' : 'a'), flip = c => (c === 'w' ? 'b' : 'w');

// ---------- No turns: thirty-two pieces that each mind their own clock ----------
// men: { id: { s: square, p: 'wN', r: rests until, m: has moved } }
// Prove it: a moment to look, then the clock counts from 1 s to 30 s. The other side always has 20 s, so nobody can sit and wait
export const PV = { look: 1200, from: 1000, most: 29e3, wait: 170, ready: 1500, other: 20e3, show: 2600 };
export const REST = [[60e3, 2000], [120e3, 1200], [Infinity, 700]], restFor = el => REST.find(x => el < x[0])[1], NT_END = 300e3;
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

// ---------- Time bomb ----------
// the piece the bomb takes: the best one that can go without leaving the other king standing in check
export function victim(Chess, fen, rnd = Math.random) {
  const ch = new Chess(fen), c = ch.turn(), L = ch.board().flat().filter(p => p && p.color === c && p.type !== 'k').sort((a, b) => VAL[b.type] - VAL[a.type] || rnd() - .5), king = ch.board().flat().find(p => p && p.color !== c && p.type === 'k');
  for (const p of L) { const t = new Chess(fen); t.remove(p.square); if (!king || !t.isAttacked(king.square, c)) return { s: p.square, p: p.type, fen: t.fen(), left: L.length - 1 }; } return null;
}
const lone = (ch, c) => ch.board().flat().filter(p => p && p.color === c).length === 1;

// ---------- the match ----------
const COUNT = 3000, AWAY = 12000, THIEF = 30e3, RACE_MS = 90e3, LAG = 400;
export const fresh = (id, mode, now, opt = {}) => ({ id, mode, opt, phase: 'wait', uid: { a: null, b: null }, names: { a: null, b: null }, here: { a: false, b: false }, away: { a: 0, b: 0 }, score: { a: 0, b: 0, d: 0 }, col: null, again: { a: false, b: false }, round: 0, at: now, startAt: 0, win: null, why: null, g: null });

export class Room {
  constructor(s, { Chess, rnd = Math.random }) { this.s = s; this.Chess = Chess; this.rnd = rnd; this.out = []; this.dirty = false; this.ch = s.g && s.g.fen ? new Chess(s.g.fen) : null; }
  say(to, m) { this.out.push([to, m]); }
  // everything a page needs to draw the match, as this seat sees it
  view(seat, now) { const s = this.s; return { t: 'room', id: s.id, mode: s.mode, you: seat, names: s.names, here: s.here, score: s.score, phase: s.phase, col: s.col, again: s.again, round: s.round, in: s.phase === 'count' ? Math.max(0, s.startAt - now) : 0, win: s.win, why: s.why, g: this.seen(now), now }; }
  seen(now) {
    const g = this.s.g; if (!g) return null; if (this.s.mode === 'prove-it') return { st: g.st, n: g.n, pts: g.pts, fen: g.fen, last: g.last, san: g.san, who: g.who, secs: g.secs, at: g.at, until: g.until, res: g.res, clk: g.st === 'play' ? this.clocks(now) : g.clk };
    if (this.s.mode === 'no-turns') return { men: g.men, el: now - g.at };
    if (this.s.mode === 'time-bomb') return { fen: g.fen, last: g.last, san: g.san, hot: g.hot, booms: g.booms }; // when it goes off stays a secret
    if (this.s.mode === 'time-thief') return { fen: g.fen, last: g.last, san: g.san, clk: this.clocks(now) }; return { deck: g.deck, right: g.right, wrong: g.wrong, left: Math.max(0, g.end - now) };
  }
  all(now) { for (const x of ['a', 'b', 's']) this.say(x, this.view(x, now)); }

  // ---------- coming, going, starting ----------
  sit(seat, uid, name, now) { const s = this.s; s.uid[seat] = uid; s.names[seat] = name; s.here[seat] = true; s.away[seat] = 0; this.dirty = true; if (s.phase === 'wait' && s.here.a && s.here.b) return this.count(now); this.all(now); }
  leave(seat, now) { const s = this.s; s.here[seat] = false; s.again[seat] = false; if (s.phase === 'play' || s.phase === 'count') s.away[seat] = now + AWAY; this.dirty = true; this.say('*', { t: 'here', here: s.here, again: s.again }); }
  count(now) { const s = this.s; s.phase = 'count'; s.startAt = now + COUNT; s.col = s.col ? { a: flip(s.col.a), b: flip(s.col.b) } : this.rnd() < .5 ? { a: 'w', b: 'b' } : { a: 'b', b: 'w' }; s.round++; s.again = { a: false, b: false }; s.win = s.why = null; s.g = null; this.ch = null; this.dirty = true; this.all(now); }
  begin(now) {
    const s = this.s, m = s.mode; s.phase = 'play'; for (const x of ['a', 'b']) if (!s.here[x]) s.away[x] = now + AWAY;
    if (m === 'no-turns') s.g = { men: setup(), at: now, n: 0 };
    else if (m === 'time-thief') { s.g = { fen: START, last: null, san: [], clk: { w: THIEF, b: THIEF }, since: now }; this.ch = new this.Chess(); }
    else if (m === 'prove-it') { s.g = { n: 0, pts: { a: 0, b: 0 }, used: [] }; return this.deal(now); }
    else if (m === 'time-bomb') { s.g = { fen: START, last: null, san: [], hot: false, booms: [], at: now }; this.ch = new this.Chess(); this.fuse(now, 2500); }
    else s.g = { deck: Array.from({ length: 60 }, (_, i) => +Math.max(0, Math.min(.999, (s.opt.lv ?? .06) + i * .013 + (this.rnd() - .5) * .05)).toFixed(4)), right: { a: 0, b: 0 }, wrong: { a: 0, b: 0 }, end: now + RACE_MS };
    this.dirty = true; this.all(now);
  }
  over(win, why, now) { const s = this.s; if (s.phase !== 'play') return; s.phase = 'over'; s.win = win; s.why = why; s.score[win || 'd']++; s.away = { a: 0, b: 0 }; this.dirty = true; this.say('*', { t: 'over', win, why, score: s.score, g: this.seen(now), now }); }

  // ---------- time ----------
  due() {
    const s = this.s, g = s.g, L = [s.away.a, s.away.b].filter(Boolean); if (s.phase === 'count') L.push(s.startAt);
    if (s.phase === 'play') L.push(s.mode === 'no-turns' ? g.at + NT_END : s.mode === 'time-thief' ? g.since + g.clk[this.ch.turn()] : s.mode === 'time-bomb' ? (g.hot ? g.boomAt : g.hotAt) : s.mode === 'prove-it' ? (g.st === 'bid' ? g.at + PV.most : g.st === 'play' ? g.since + g.clk[this.ch.turn()] : g.until) : g.end); return L.length ? Math.min(...L) : null;
  }
  tick(now) {
    const s = this.s; if (s.phase === 'count' && now >= s.startAt) this.begin(now); if (s.phase !== 'play') return;
    for (const x of ['a', 'b']) if (s.away[x] && now >= s.away[x]) return s.here[other(x)] ? this.over(other(x), 'left', now) : this.over(null, 'left', now); const g = s.g;
    if (s.mode === 'no-turns' && now >= g.at + NT_END) { const w = worth(g.men, 'w'), b = worth(g.men, 'b'); this.over(w === b ? null : this.seat(w > b ? 'w' : 'b'), 'material', now); }
    else if (s.mode === 'time-thief') { const c = this.ch.turn(); if (now >= g.since + g.clk[c]) { g.clk[c] = 0; g.since = now; this.over(this.seat(flip(c)), 'time', now); } }
    else if (s.mode === 'time-bomb') { if (!g.hot && now >= g.hotAt) { g.hot = true; this.say('*', { t: 'hot' }); } if (g.hot && now >= g.boomAt) this.boom(now); }
    else if (s.mode === 'prove-it') this.proveTick(now);
    else if (g.end && now >= g.end) { const v = x => g.right[x] - g.wrong[x] / 100; this.over(v('a') === v('b') ? null : v('a') > v('b') ? 'a' : 'b', 'race', now); }
  }
  seat(c) { const g = this.s.g; if (this.s.mode === 'prove-it') return c === 'w' ? g.who : other(g.who); return this.s.col.a === c ? 'a' : 'b'; }
  clocks(now) { const g = this.s.g, c = { ...g.clk }, t = this.ch.turn(); if (this.s.phase === 'play') c[t] = Math.max(0, c[t] - (now - g.since)); return c; }
  // a hidden fuse; it starts to glow a moment before the end, so the last seconds are a scramble
  fuse(now, more = 0) { const g = this.s.g, late = now - g.at > 60e3, len = (late ? 3500 : 5000) + this.rnd() * (late ? 5000 : 7500) + more; g.boomAt = Math.round(now + len); g.hotAt = Math.round(g.boomAt - 1300 - this.rnd() * 2500); g.hot = false; }
  boom(now) {
    const g = this.s.g, c = this.ch.turn(), seat = this.seat(c), v = victim(this.Chess, g.fen, this.rnd); this.dirty = true; if (!v) return this.over(other(seat), 'bare', now);
    g.fen = v.fen; this.ch = new this.Chess(v.fen); g.booms.push([g.san.length, v.s, c + v.p.toUpperCase()]); this.fuse(now); this.say('*', { t: 'boom', s: v.s, p: c + v.p.toUpperCase(), fen: v.fen, by: seat, now });
    if (!v.left) return this.over(other(seat), 'bare', now); if (this.ch.isCheckmate()) return this.over(other(seat), 'mate', now); if (this.ch.isStalemate()) this.over(null, 'stalemate', now);
  }

  // ---------- what the players send ----------
  msg(seat, m, now) {
    const s = this.s; this.tick(now); if (seat !== 'a' && seat !== 'b') return;
    if (m.t === 'again') { if (s.phase !== 'over' || !s.here[other(seat)]) return; s.again[seat] = true; this.dirty = true; if (s.again.a && s.again.b) return this.count(now); return this.say('*', { t: 'here', here: s.here, again: s.again }); }
    if (s.phase !== 'play') { if (m.t === 'mv') this.say(seat, this.view(seat, now)); return; }
    if (m.t === 'quit') return this.over(other(seat), 'resign', now);
    if (m.t === 'hit' && s.g.deck) return this.hit(seat, m, now); if (s.mode === 'prove-it' && m.t === 'mine') return this.claim(seat, m, now); if (m.t !== 'mv' || (s.mode === 'prove-it' && s.g.st !== 'play')) return; return s.mode === 'no-turns' ? this.free(seat, m, now) : this.turn(seat, m, now);
  }
  free(seat, m, now) {
    const g = this.s.g, q = g.men[m.i], no = () => this.say(seat, { t: 'no', i: m.i, men: g.men, now }); if (!q || q.p[0] !== this.s.col[seat] || now < q.r - 160 || !reach(g.men, m.i).includes(m.to)) return no();
    const until = now + restFor(now - g.at), from = q.s, took = where(g.men)[m.to], what = took ? g.men[took].p : null, r = put(g.men, m.i, m.to, until); g.n++; this.say('*', { t: 'mv', i: m.i, from, to: m.to, r: until, cap: r.cap, what, pr: r.pr, rk: r.rk, n: g.n, now });
    if (what && what[1] === 'K') return this.over(seat, 'king', now); if (Object.values(g.men).every(x => x.p[1] === 'K')) this.over(null, 'kings', now);
  }
  turn(seat, m, now) {
    const s = this.s, g = s.g, proof = s.mode === 'prove-it', c = proof ? (seat === g.who ? 'w' : 'b') : s.col[seat], ch = this.ch, no = () => this.say(seat, this.view(seat, now)); if (ch.turn() !== c || m.n !== g.san.length || !/^[a-h][1-8][a-h][1-8][qrbn]?$/.test(m.u || '')) return no();
    let mv = null; try { mv = ch.move({ from: m.u.slice(0, 2), to: m.u.slice(2, 4), promotion: m.u[4] || 'q' }); } catch (e) { return no(); } const o = flip(c), msg = { t: 'mv', u: mv.from + mv.to + (mv.promotion || ''), san: mv.san, n: g.san.length + 1, by: seat, now };
    if (g.clk) { // the time it took, with a little of the way through the network forgiven; no move costs less than a tenth
      const real = now - g.since, used = Math.max(100, real - Math.max(0, Math.min(LAG, real - (+m.ms >= 0 ? +m.ms : real)))), v = mv.captured && !proof ? VAL[mv.captured] * 1000 : 0; g.clk[c] -= used; if (g.clk[c] <= 0) { g.clk[c] = 0; ch.undo(); g.since = now; return proof ? this.point(c === 'w' ? 'b' : 'w', 'time', now) : this.over(other(seat), 'time', now); }
      g.clk[c] += v; g.clk[o] = Math.max(0, g.clk[o] - v); g.since = now; msg.st = v / 1000; }
    g.fen = ch.fen(); g.last = [mv.from, mv.to]; g.san.push(mv.san); msg.fen = g.fen; if (g.clk) msg.clk = { ...g.clk }; this.dirty = true; this.say('*', msg);
    if (proof) { if (ch.isCheckmate()) this.point(c, 'mate', now); else if (ch.isStalemate()) this.point('b', 'stalemate', now); else if (ch.isThreefoldRepetition() || ch.isInsufficientMaterial() || ch.isDrawByFiftyMoves()) this.point('b', 'draw', now); return; }
    if (ch.isCheckmate()) return this.over(seat, 'mate', now); if (g.clk && g.clk[o] <= 0) return this.over(seat, 'stolen', now); if (s.mode === 'time-bomb' && mv.captured && lone(ch, o)) return this.over(seat, 'bare', now);
    if (ch.isStalemate()) return this.over(null, 'stalemate', now); if (ch.isThreefoldRepetition()) return this.over(null, 'repetition', now); if (ch.isInsufficientMaterial() || ch.isDrawByFiftyMoves()) this.over(null, 'draw', now);
  }
  // totals, not single answers: a message lost on the way costs nobody a point
  // ---------- Prove it: name your time, then do it ----------
  // bid: the clock counts up · claim: somebody pressed, and the other one's press may still be on its way · set: get ready · play · show: how it went
  prove(st, now, more, first = false) { const g = this.s.g; Object.assign(g, { st, res: null }, more); this.dirty = true; if (first) this.all(now); else this.say('*', { t: 'pv', g: this.seen(now), now }); }
  deal(now) { const g = this.s.g; g.n++; const lo = Math.min(.55, (g.n - 1) * .13), pick = WON.map((_, i) => i).filter(i => !g.used.includes(i) && i / WON.length >= lo && i / WON.length < lo + .45), i = pick[Math.floor(this.rnd() * pick.length)]; g.used.push(i); this.ch = null; this.prove('bid', now, { fen: WON[i][0] + ' w - - 0 1', last: null, san: [], who: null, secs: null, clk: null, at: now + PV.look }, g.n === 1); }
  claim(seat, m, now) {
    const g = this.s.g, said = (+m.s || 0) * 1000, real = now - g.at + PV.from; if ((g.st !== 'bid' && g.st !== 'claim') || now < g.at) return; const s = Math.floor(Math.max(PV.from, Math.min(real, Math.max(real - LAG - 200, said || real))) / 100 + .001) * 100; // the number that was on the screen when they pressed
    if (g.st === 'claim' && s >= g.secs) return; this.prove('claim', now, { who: seat, secs: s, until: g.st === 'claim' ? g.until : now + PV.wait });
  }
  proveTick(now) {
    const s = this.s, g = s.g; if (g.st === 'bid') { if (now >= g.at + PV.most) this.deal(now); return; } if (g.st === 'play') { const c = this.ch.turn(); if (now >= g.since + g.clk[c]) { g.clk[c] = 0; g.since = now; this.point(flip(c), 'time', now); } return; } if (now < g.until) return;
    if (g.st === 'claim') return this.prove('set', now, { until: now + PV.ready, clk: { w: g.secs, b: PV.other } });
    if (g.st === 'set') { this.ch = new this.Chess(g.fen); g.since = now; return this.prove('play', now, {}); }
    if (g.pts.a >= MODES[s.mode].to || g.pts.b >= MODES[s.mode].to) return this.over(g.pts.a > g.pts.b ? 'a' : 'b', 'points', now); this.deal(now);
  }
  point(c, why, now) { const g = this.s.g, seat = this.seat(c), left = g.clk ? { ...this.clocks(now) } : null; if (g.st !== 'play') return; g.pts[seat]++; this.prove('show', now, { until: now + PV.show, clk: left, res: { seat, why, white: c === 'w', left: left ? left.w : 0 } }); }
  hit(seat, m, now) { const g = this.s.g, goal = MODES[this.s.mode].race, up = (o, v) => { o[seat] = Math.max(o[seat], Math.min(60, Math.floor(+v) || 0)); }; up(g.right, Math.min(goal, m.r)); up(g.wrong, m.w); this.dirty = true; this.say('*', { t: 'hit', seat, right: g.right, wrong: g.wrong }); if (g.right[seat] >= goal) this.over(seat, 'race', now); }
}
// how a game ended, for the winner and for the other one
export function endText(why, res) {
  const w = res === 'win', d = res === 'draw';
  return { king: w ? 'You took the king' : 'They took your king', time: w ? 'They ran out of time' : 'You ran out of time', stolen: w ? 'You stole the last of their time' : 'They stole the last of your time', points: w ? 'You proved it' : 'They proved it', mate: 'Checkmate', bare: w ? 'Only their king is left' : 'Only your king is left', resign: w ? 'They resigned' : 'You resigned',
    left: d ? 'Both left' : w ? 'They left' : 'You were away too long', material: d ? 'Five minutes, equal pieces' : w ? 'Five minutes, and you have more left' : 'Five minutes, and they have more left', kings: 'Only the kings are left', stalemate: 'Stalemate', repetition: 'Threefold repetition', draw: 'Draw', race: d ? 'Neck and neck' : w ? 'You were faster' : 'They were faster' }[why] || '';
}
