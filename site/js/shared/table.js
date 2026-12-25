// Hypechess — the referee of the modes with turns: whose move, whose time, whose secret (AGPL-3.0-or-later)
// The rules themselves are in variant.js. A Table belongs to a Room (room.js), which knows who sits where; the same code runs on the server and
// in the browser. What a player must not know (which piece is the traitor, the queen, the king, where the ghost stands) never leaves the referee.
import { Pos, begin, hide, at, side, look, KINDS, ROYAL, K, HOP, N, EP, OPEN, BLIND, PROMO, SHORT, LONG, PICKS, CARDS, SECRET, deal, take } from './variant.js';
const LAG = 400; export const PICK_MS = 12e3, SPY_MS = 15e3, SHOW_MS = 1500, HOLD_MS = 1500; // SHOW: the chosen cards are on the board, the clocks still stand · HOLD: a secret came out, and time stands still so both can see it
const C = 'wb', num = c => (c === 'b' ? 1 : 0);
// Kxe7, exd8=Q, O-O: what stands in the list of moves. A ghost that moved is only a question mark
export function name(p, m) { const w = m >> 12, a = m & 63, b = m >> 6 & 63; if (w === BLIND) return '?'; const c = p.b[a], k = w === OPEN ? 4 : look(c); if (w === SHORT) return 'O-O'; if (w === LONG) return 'O-O-O'; const x = (p.b[b] > 0 && side(p.b[b]) !== p.t) || w === EP; return (k > 0 ? KINDS[k].toUpperCase() : x ? at(a)[0] : '') + (x ? 'x' : '') + at(b) + (w === PROMO ? '=Q' : ''); }

export class Table {
  constructor(room) { this.r = room; const g = room.s.g; this.p = g && g.p ? new Pos(g.p) : null; }
  get g() { return this.r.s.g; }
  seat(t) { return this.r.s.col.a === C[t] ? 'a' : 'b'; } turnOf(seat) { return seat === 'a' || seat === 'b' ? num(this.r.s.col[seat]) : -1; }
  start(now) {
    const s = this.r.s, base = (s.opt.base || 60) * 1000; this.p = new Pos(begin(s.mode)); s.g = { p: this.p.save(), first: this.p.save(), clk: { w: base, b: base }, base, since: now, last: null, san: [], st: 'play', cards: { w: [], b: [] } };
    if (SECRET[s.mode]) { this.g.st = 'spy'; this.g.until = now + SPY_MS; this.g.spies = { a: null, b: null }; } else if (s.mode === 'powers') this.deal(now, false); this.r.dirty = true; this.r.all(now);
  }
  keep() { this.g.p = this.p.save(); this.r.dirty = true; }
  // the position as this seat may know it
  hidden(p, seat) {
    if (!SECRET[p.m] || this.r.s.phase === 'over') return p; const t = this.turnOf(seat), q = { ...p, b: [...p.b], spy: p.spy.map((z, s) => (s === t ? z : -1)) };
    for (const s of [0, 1]) { const z = p.spy[s]; if (s === t || z < 0) continue; if (p.m === 'ghost') q.b[z] = 0; else if (p.m === 'secret-king') q.b[z] &= ~ROYAL; } return q;
  }
  // the last move as this seat saw it: of a ghost's move only where it came from
  shown(m, seat, blind) { return blind != null && this.turnOf(seat) !== blind ? (m & 63) * 65 | BLIND << 12 : m; }
  view(seat, now) {
    const g = this.g, end = this.r.s.phase === 'over', t = this.turnOf(seat); return { p: this.hidden(g.p, seat), first: g.first, clk: this.clocks(now), base: g.base, last: g.last == null ? null : end ? g.last : this.shown(g.last, seat, g.blind), felt: t >= 0 && this.p.felt(t), st: g.st, until: g.until || 0, ids: g.ids || null, got: g.picks ? { a: !!g.picks.a, b: !!g.picks.b } : g.spies ? { a: g.spies.a != null, b: g.spies.b != null } : null, mine: (g.picks && g.picks[seat]) ?? (g.spies && g.spies[seat]) ?? null, cards: g.cards, spies: end ? g.was || null : null };
  }
  clocks(now) { const g = this.g, c = { ...g.clk }, t = C[this.p.t]; if (this.r.s.phase === 'play' && g.st === 'play') c[t] = Math.max(0, c[t] - Math.max(0, now - g.since)); return c; }
  due() { const g = this.g; return g.st === 'play' ? Math.max(g.since, 0) + g.clk[C[this.p.t]] : g.until; }
  tick(now) {
    const g = this.g; if (g.st === 'play') { const c = C[this.p.t]; if (now >= g.since + g.clk[c]) { g.clk[c] = 0; g.since = now; this.r.over(this.seat(1 - this.p.t), 'time', now); } return; }
    if (now < g.until) return; if (g.st === 'spy') { for (const x of ['a', 'b']) if (g.spies[x] == null) g.spies[x] = this.anySpy(this.turnOf(x)); return this.spiesIn(now); }
    if (g.st === 'pick') { for (const x of ['a', 'b']) if (!g.picks[x]) g.picks[x] = g.ids[Math.floor(this.r.rnd() * g.ids.length)]; return this.dealt(now); } if (g.st === 'show' || g.st === 'hold') this.go(now);
  }
  go(now) { const g = this.g; g.st = 'play'; g.since = now; g.until = 0; this.r.dirty = true; this.r.say('*', { t: 'go', clk: this.clocks(now), now }); }

  // ---------- the modes with a secret: each points at one piece ----------
  canSpy(t, i) { const S = SECRET[this.p.m], c = this.p.b[i]; return c > 0 && (side(c) !== t) === !!S.theirs && S.kinds.includes(look(c)); }
  anySpy(t) { const L = [...this.p.b.keys()].filter(i => this.canSpy(t, i)); return L[Math.floor(this.r.rnd() * L.length)]; }
  spiesIn(now) { const g = this.g; for (const x of ['a', 'b']) hide(this.p, this.turnOf(x), g.spies[x]); g.was = { w: g.spies[this.seat(0)], b: g.spies[this.seat(1)] }; g.st = 'play'; g.since = now; g.until = 0; this.keep(); this.r.all(now); }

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
    if (g.st !== 'play') return m.t === 'mv' ? no() : undefined; if (m.t !== 'mv') return;
    // what is allowed is what the player can see: nobody is told "not there" by a ghost
    const p = this.p; if (p.win >= 0 || p.t !== t || m.n !== p.n || !Number.isInteger(m.m) || !(p.ghost ? new Pos(this.hidden(g.p, seat)) : p).gen().includes(m.m)) return no();
    // the time it took, with a little of the way through the network forgiven; no move costs less than a tenth
    const c = C[t], real = now - g.since, used = Math.max(100, real - Math.max(0, Math.min(LAG, real - (+m.ms >= 0 ? +m.ms : real)))); if (g.clk[c] - used <= 0) { g.clk[c] = 0; g.since = now; return r.over(this.seat(1 - t), 'time', now); } g.clk[c] -= used; g.since = now;
    const mv = p.bump(m.m), from = mv & 63, gone = mv >> 12 === EP ? (mv >> 6 & 63) + (t ? 8 : -8) : mv >> 6 & 63, what = p.b[gone], own = p.spy[t] === from, takes = what > 0, blind = p.ghost && own && !takes, out = { t: 'mv', m: mv, by: seat, n: p.n + 1, san: name(p, mv), now };
    if (p.traitor && own) out.spy = true; if (!p.traitor && takes && p.spy[1 - t] === gone) out.hit = true; if (p.crown && takes && what & ROYAL && look(what) !== 5) out.king = true; if (p.ghost && own && takes) out.show = true; if (mv !== m.m) out.bump = true;
    p.make(mv); g.last = mv; g.blind = blind ? t : null; g.san.push(out.san); this.keep(); out.clk = { ...g.clk }; const end = this.end(t, what);
    if (!end && (out.spy || out.hit || out.king || out.show || out.bump || mv >> 12 === OPEN)) { g.st = 'hold'; g.until = out.hold = now + HOLD_MS; }
    if (!p.ghost) r.say('*', out); else for (const x of ['a', 'b', 's']) { const y = this.turnOf(x), q = this.shown(mv, x, g.blind); r.say(x, { ...out, m: q, ...(q !== mv ? { san: '?' } : {}), felt: y >= 0 && p.felt(y) }); }
    if (end) return r.over(end[0] == null ? null : this.seat(end[0]), end[1], now); if (p.m === 'powers' && PICKS.includes(p.n)) this.deal(now);
  }
  // is it over after a move of side t? → [side that won or null, why]
  end(t, what) {
    const p = this.p, o = 1 - t; if (p.win >= 0) return p.win === 2 ? [null, 'both'] : [p.win, p.bomb && p.win === o ? 'boom' : p.crown && look(what) !== 5 ? 'found' : 'king'];
    if (!(p.ghost ? new Pos(this.hidden(this.g.p, this.seat(o))) : p).gen().length) return [t, 'stuck']; let men = 0; for (const c of p.b) if (c > 0 && (!(c & ROYAL) || p.can(c) !== K)) men++; return !men ? [null, 'kings'] : p.still >= 100 ? [null, 'still'] : null;
  }
}
