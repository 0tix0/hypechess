// Hypechess — the referee of the modes with turns: whose move, whose time, whose secret (AGPL-3.0-or-later)
// The rules themselves are in variant.js. A Table belongs to a Room (room.js), which knows who sits where; the same code runs on the server and
// in the browser. What a player must not know (which piece is their traitor, what the other one is choosing) never leaves the referee.
import { Pos, begin, at, sq, side, look, KINDS, ROYAL, EP, PROMO, SHORT, LONG, PICKS, CARDS, SPIES, deal, take } from './variant.js';
const LAG = 400, STEAL = [1, 3, 3, 5, 9, 0]; export const PICK_MS = 12e3, SPY_MS = 15e3, SHOW_MS = 1500; // SHOW: the chosen cards are on the board, the clocks still stand
const C = 'wb', num = c => (c === 'b' ? 1 : 0);
// Kxe7, exd8=Q, O-O: what stands in the list of moves
export function name(p, m) { const w = m >> 12, a = m & 63, b = m >> 6 & 63, c = p.b[a], k = look(c); if (w === SHORT) return 'O-O'; if (w === LONG) return 'O-O-O'; const x = (p.b[b] > 0 && side(p.b[b]) !== p.t) || w === EP; return (k ? KINDS[k].toUpperCase() : x ? at(a)[0] : '') + (x ? 'x' : '') + at(b) + (w === PROMO ? '=Q' : ''); }
// the same army for both, never the same twice: a king and seven others worth about as much as usual
export function army(rnd) { for (;;) { const L = Array.from({ length: 7 }, () => { const r = rnd(); return r < .34 ? 'n' : r < .66 ? 'b' : r < .87 ? 'r' : 'q'; }), v = L.reduce((a, k) => a + { n: 3, b: 3, r: 5, q: 9 }[k], 0); if (v < 28 || v > 41 || L.every((k, i) => k === L[0]) || L.filter(k => k === 'q').length > 3) continue; L.splice(1 + Math.floor(rnd() * 6), 0, 'k'); return L; } }

export class Table {
  constructor(room) { this.r = room; const g = room.s.g; this.p = g && g.p ? new Pos(g.p) : null; }
  get g() { return this.r.s.g; }
  seat(t) { return this.r.s.col.a === C[t] ? 'a' : 'b'; } turnOf(seat) { return num(this.r.s.col[seat]); }
  start(now) {
    const s = this.r.s, base = (s.opt.base || 60) * 1000, rnd = this.r.rnd; this.p = new Pos(begin(s.mode, s.mode === 'random-army' ? { army: army(rnd) } : {}));
    s.g = { p: this.p.save(), first: this.p.save(), clk: { w: base, b: base }, base, since: now, last: null, san: [], st: 'play', cards: { w: [], b: [] } };
    if (s.mode === 'traitor') { this.g.st = 'spy'; this.g.until = now + SPY_MS; this.g.spies = { a: null, b: null }; } else if (s.mode === 'powers') this.deal(now, false); this.r.dirty = true; this.r.all(now);
  }
  keep() { this.g.p = this.p.save(); this.r.dirty = true; }
  hidden(p, seat) { const q = { ...p }, t = seat === 'a' || seat === 'b' ? this.turnOf(seat) : -1; if (this.r.s.phase !== 'over') q.spy = [t === 0 ? p.spy[0] : -1, t === 1 ? p.spy[1] : -1]; return q; }
  // what this seat may see
  view(seat, now) { const g = this.g, end = this.r.s.phase === 'over'; return { p: this.hidden(g.p, seat), first: g.first, clk: this.clocks(now), base: g.base, last: g.last, san: g.san, st: g.st, until: g.until || 0, ids: g.ids || null, got: g.picks ? { a: !!g.picks.a, b: !!g.picks.b } : g.spies ? { a: g.spies.a != null, b: g.spies.b != null } : null, mine: (g.picks && g.picks[seat]) ?? (g.spies && g.spies[seat]) ?? null, cards: g.cards, ban: g.p.ban, spies: end ? g.was || null : null }; }
  clocks(now) { const g = this.g, c = { ...g.clk }, t = C[this.p.t]; if (this.r.s.phase === 'play' && g.st === 'play') c[t] = Math.max(0, c[t] - Math.max(0, now - g.since)); return c; }
  due() { const g = this.g; return g.st === 'play' ? Math.max(g.since, 0) + g.clk[C[this.p.t]] : g.until; }
  tick(now) {
    const g = this.g; if (g.st === 'play') { const c = C[this.p.t]; if (now >= g.since + g.clk[c]) { g.clk[c] = 0; g.since = now; this.r.over(this.seat(1 - this.p.t), 'time', now); } return; }
    if (now < g.until) return; if (g.st === 'spy') { for (const x of ['a', 'b']) if (g.spies[x] == null) g.spies[x] = this.anySpy(this.turnOf(x)); return this.spiesIn(now); }
    if (g.st === 'pick') { for (const x of ['a', 'b']) if (!g.picks[x]) g.picks[x] = g.ids[Math.floor(this.r.rnd() * g.ids.length)]; return this.dealt(now); } if (g.st === 'show') this.go(now);
  }
  go(now) { const g = this.g; g.st = 'play'; g.since = now; g.until = 0; this.r.dirty = true; this.r.say('*', { t: 'go', clk: this.clocks(now), now }); }

  // ---------- Traitor: each picks one of the other's pieces, in secret ----------
  canSpy(t, i) { const c = this.p.b[i]; return c > 0 && side(c) !== t && SPIES.includes(look(c)); }
  anySpy(t) { const L = [...this.p.b.keys()].filter(i => this.canSpy(t, i)); return L[Math.floor(this.r.rnd() * L.length)]; }
  spiesIn(now) { const g = this.g; for (const x of ['a', 'b']) this.p.spy[this.turnOf(x)] = g.spies[x]; g.was = { w: g.spies[this.seat(0)], b: g.spies[this.seat(1)] }; g.st = 'play'; g.since = now; g.until = 0; this.keep(); this.r.all(now); }

  // ---------- Powers: the same three cards for both ----------
  deal(now, say = true) { const g = this.g; g.clk = this.clocks(now); g.ids = deal(this.p, this.r.rnd); if (!g.ids.length) return; g.st = 'pick'; g.picks = { a: null, b: null }; g.until = now + PICK_MS; this.keep(); if (say) this.r.say('*', { t: 'deal', ids: g.ids, until: g.until, clk: g.clk, now }); }
  dealt(now) {
    const g = this.g, out = { t: 'dealt', now, was: [] }; for (const t of [this.p.t, 1 - this.p.t]) { const id = g.picks[this.seat(t)], ch = take(this.p, t, id, this.r.rnd); if (CARDS[id].s) g.clk[C[t]] += CARDS[id].s * 1000; g.cards[C[t]].push(id); out[C[t]] = id; out.was.push([C[t], ch]); }
    g.st = 'show'; g.until = now + SHOW_MS; g.picks = null; this.keep(); this.r.say('*', { ...out, p: this.hidden(g.p, 's'), clk: g.clk, cards: g.cards, until: g.until });
  }

  // ---------- what the players send ----------
  msg(seat, m, now) {
    const g = this.g, r = this.r, t = this.turnOf(seat), no = () => r.say(seat, r.view(seat, now));
    if (m.t === 'spy') { if (g.st !== 'spy' || g.spies[seat] != null || !this.canSpy(t, m.at)) return; g.spies[seat] = m.at; r.dirty = true; if (g.spies.a != null && g.spies.b != null) return this.spiesIn(now); return r.say('*', { t: 'got', seat }); }
    if (m.t === 'pick') { if (g.st !== 'pick' || g.picks[seat] || !g.ids.includes(m.id)) return; g.picks[seat] = m.id; r.dirty = true; if (g.picks.a && g.picks.b) return this.dealt(now); return r.say('*', { t: 'got', seat }); }
    if (g.st !== 'play') return m.t === 'mv' ? no() : undefined; if (m.t === 'no') return this.refuse(seat, now); if (m.t !== 'mv') return;
    const p = this.p; if (p.win >= 0 || p.t !== t || m.n !== p.n || !Number.isInteger(m.m) || !p.gen().includes(m.m)) return no();
    // the time it took, with a little of the way through the network forgiven; no move costs less than a tenth
    const c = C[t], o = C[1 - t], real = now - g.since, used = Math.max(100, real - Math.max(0, Math.min(LAG, real - (+m.ms >= 0 ? +m.ms : real)))); if (g.clk[c] - used <= 0) { g.clk[c] = 0; g.since = now; return r.over(this.seat(1 - t), 'time', now); } g.clk[c] -= used; g.since = now;
    const spy = p.spy[t] === (m.m & 63), what = p.b[m.m >> 6 & 63], san = name(p, m.m), out = { t: 'mv', m: m.m, by: seat, n: p.n + 1, san, spy, now }; g.prev = p.save(); p.make(m.m);
    if (r.s.mode === 'time-thief' && what > 0 && side(what) !== t) { const v = STEAL[look(what)] * 1000; g.clk[c] += v; g.clk[o] = Math.max(0, g.clk[o] - v); out.st = v / 1000; }
    g.last = m.m; g.san.push(san); this.keep(); out.clk = { ...g.clk }; const end = this.end(t, what); r.say('*', out); if (end) return r.over(end[0] == null ? null : this.seat(end[0]), end[1], now); if (r.s.mode === 'powers' && PICKS.includes(p.n)) this.deal(now);
  }
  // is it over? → [side that won or null, why]
  end(t, what) {
    const p = this.p, g = this.g, o = 1 - t; if (p.win >= 0 && !(p.no[o] && p.win === t)) return p.win === 2 ? [null, 'both'] : [p.win, p.falling && !(what > 0 && what & ROYAL) ? 'fell' : p.turncoat ? 'joined' : 'king'];
    if (g.clk[C[o]] <= 0) return [t, 'stolen']; if (p.win < 0 && !p.gen().length) return [t, 'stuck']; return null; // no draws: the clocks bring every game to an end
  }
  // Say no: the other one takes the move back and has to play a different one. Their clock runs again
  refuse(seat, now) {
    const g = this.g, p = this.p, t = this.turnOf(seat), r = this.r; if (p.t !== t || !p.no[t] || !g.prev || g.last == null || p.ban.length) return; const q = new Pos(g.prev), m = g.last; q.ban = [...q.ban, m]; if (!q.gen().length) return r.say(seat, { t: 'only', now }); // it was the only move there is
    const c = C[t], left = this.clocks(now)[c]; g.clk[c] = left; q.no = [...p.no]; q.no[t]--; this.p = q; g.prev = null; g.last = null; g.san.pop(); g.since = now; this.keep(); r.say('*', { t: 'no', by: seat, m, p: this.hidden(g.p, 's'), clk: { ...g.clk }, now });
  }
}
