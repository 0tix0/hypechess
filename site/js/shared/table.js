// Hypechess — the referee of the modes with turns: whose move, whose time, whose secret (AGPL-3.0-or-later)
// The rules themselves are in variant.js. A Table belongs to a Room (room.js), which knows who sits where; the same code runs on the server and
// in the browser. What a player must not know (which piece is the traitor, the queen, the king, where the ghost stands) never leaves the referee.
import { Pos, begin, hide, at, side, look, KINDS, ROYAL, K, HOP, N, EP, OPEN, BLIND, PROMO, SHORT, LONG, PICKS, CARDS, SECRET, deal, take, talk, accuse, suspects, newDay, rumour, dawn, dusk, eve, late } from './variant.js';
const LAG = 400; export const PICK_MS = 12e3, SPY_MS = 15e3, SHOW_MS = 1500, HOLD_MS = 1500, BLAME_MS = 2600, EVE_MS = 1700, DUSK_MS = 1500, AGAIN_MS = 12e3; // SHOW: the chosen cards are on the board, the clocks still stand · HOLD: a secret came out, and time stands still so both can see it · BLAME: somebody points at one of their own pieces
const C = 'wb', num = c => (c === 'b' ? 1 : 0);
// Kxe7, exd8=Q, O-O: what stands in the list of moves. A ghost that moved is only a question mark
export function name(p, m) { const w = m >> 12, a = m & 63, b = m >> 6 & 63; if (w === BLIND) return '?'; const c = p.b[a], k = w === OPEN ? 4 : look(c); if (w === SHORT) return 'O-O'; if (w === LONG) return 'O-O-O'; const x = (p.b[b] > 0 && side(p.b[b]) !== p.t) || w === EP; return (k > 0 ? KINDS[k].toUpperCase() : x ? at(a)[0] : '') + (x ? 'x' : '') + at(b) + (w === PROMO ? '=Q' : ''); }

export class Table {
  constructor(room) { this.r = room; const g = room.s.g; this.p = g && g.p ? new Pos(g.p) : null; }
  get g() { return this.r.s.g; }
  seat(t) { return this.r.s.col.a === C[t] ? 'a' : 'b'; } turnOf(seat) { return seat === 'a' || seat === 'b' ? num(this.r.s.col[seat]) : -1; }
  start(now) {
    const s = this.r.s, base = (s.opt.base || 60) * 1000; this.p = new Pos(begin(s.mode, { perk: s.opt.perk && [num(s.col.b), s.opt.perk] })); s.g = { p: this.p.save(), first: this.p.save(), clk: { w: base, b: base }, base, since: now, last: null, san: [], st: 'play', cards: { w: [], b: [] } };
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
    const g = this.g, end = this.r.s.phase === 'over', t = this.turnOf(seat); return { p: this.hidden(g.p, seat), first: g.first, clk: this.clocks(now), base: g.base, last: g.last == null ? null : end ? g.last : this.shown(g.last, seat, g.blind), felt: t >= 0 && this.p.felt(t), st: g.st, until: g.until || 0, ids: g.ids || null, got: g.picks ? { a: !!g.picks.a, b: !!g.picks.b } : g.spies ? { a: g.spies.a != null, b: g.spies.b != null } : null, mine: (g.picks && g.picks[seat]) ?? (g.spies && g.spies[seat]) ?? null, cards: g.cards, none: g.none || null, spies: end ? g.was || null : null, days: end ? g.days || null : null, blamed: g.blamed || [-1, -1] };
  }
  clocks(now) { const g = this.g, c = { ...g.clk }, t = C[this.p.t]; if (this.r.s.phase === 'play' && g.st === 'play') c[t] = Math.max(0, c[t] - Math.max(0, now - g.since)); return c; }
  due() { const g = this.g; return g.st === 'play' ? Math.max(g.since, 0) + g.clk[C[this.p.t]] : g.until; }
  tick(now) {
    const g = this.g; if (g.st === 'play') { const c = C[this.p.t]; if (now >= g.since + g.clk[c]) { g.clk[c] = 0; g.since = now; this.r.over(this.seat(1 - this.p.t), 'time', now); } return; }
    if (now < g.until) return; if (g.st === 'spy') { for (const x of ['a', 'b']) if (g.spies[x] == null) g.spies[x] = this.anySpy(this.turnOf(x)); return this.spiesIn(now); }
    if (g.st === 'pick') { for (const x of ['a', 'b']) if (!g.picks[x]) g.picks[x] = g.ids[Math.floor(this.r.rnd() * g.ids.length)]; return this.dealt(now); } if (g.st === 'show' || g.st === 'hold') { if (g.next) { g.next = false; return this.sky(now); } this.go(now); }
  }
  go(now) { const g = this.g; g.st = 'play'; g.since = now; g.until = 0; this.r.dirty = true; this.r.say('*', { t: 'go', clk: this.clocks(now), now }); }

  // ---------- the modes with a secret: each points at one piece ----------
  canSpy(t, i) { const S = SECRET[this.p.m], c = this.p.b[i]; return c > 0 && (side(c) !== t) === !!S.theirs && S.kinds.includes(look(c)); }
  // (Traitor: among fewer than three nobody can hide, so there are no more traitors on that side)
  anySpy(t) { const L = [...this.p.b.keys()].filter(i => this.canSpy(t, i)); return L.length > (this.p.traitor ? 2 : 0) ? L[Math.floor(this.r.rnd() * L.length)] : null; }
  // Traitor: a new day. The clocks stand still, and both pick again. Whoever finds nobody to pick goes without
  newDay(now) {
    const g = this.g, p = this.p; g.clk = this.clocks(now); g.since = now; newDay(p); g.spies = { a: null, b: null }; g.none = [0, 1].map(t => this.anySpy(t) == null); for (const t of [0, 1]) if (g.none[t]) p.fin[t] = 4; this.keep();
    if (g.none[0] && g.none[1]) { this.r.say('*', { t: 'dawn', none: g.none, until: 0, clk: { ...g.clk }, now }); if (g.st !== 'play') this.go(now); return; } g.st = 'spy'; g.until = now + AGAIN_MS; this.r.say('*', { t: 'dawn', none: g.none, until: g.until, clk: { ...g.clk }, now });
  }
  // what the sky does after a move: dawn, the last move before the night, nightfall
  sky(now) {
    const g = this.g, p = this.p, back = () => { if (g.st !== 'play') this.go(now); }; if (dawn(p)) return this.newDay(now); if (p.fin[0] && p.fin[1]) return back();
    const e = eve(p), hold = (m, ms) => { g.clk = this.clocks(now); g.since = now; this.keep(); g.st = 'hold'; g.until = now + ms; this.r.say('*', { ...m, until: g.until, clk: { ...g.clk }, now }); }; if (!e && !dusk(p)) return back();
    if (e) hold({ t: 'eve', no: [0, 1].map(t => rumour(p, t, this.r.rnd)) }, EVE_MS); else hold({ t: 'dusk' }, DUSK_MS);
  }
  // has everybody who can pick done so?
  half(now) { const g = this.g, ok = x => g.spies[x] != null || (g.none && g.none[this.turnOf(x)]); if (ok('a') && ok('b')) this.spiesIn(now); }
  spiesIn(now) { const g = this.g; for (const x of ['a', 'b']) if (g.spies[x] != null) hide(this.p, this.turnOf(x), g.spies[x]); const was = { w: g.spies[this.seat(0)], b: g.spies[this.seat(1)] }; if (this.p.traitor) (g.days ||= []).push(was); g.was ||= was; g.st = 'play'; g.since = now; g.until = 0; this.keep(); if (!this.p.traitor || !this.p.n) return this.r.all(now); for (const x of ['a', 'b', 's']) this.r.say(x, { t: 'day', mine: g.spies[x] ?? null, clk: { ...g.clk }, now }); }

  // ---------- Powers: the same three cards for both ----------
  deal(now, say = true) { const g = this.g; g.clk = this.clocks(now); g.ids = deal(this.p, this.r.rnd); if (!g.ids.length) return; g.st = 'pick'; g.picks = { a: null, b: null }; g.until = now + PICK_MS; this.keep(); if (say) this.r.say('*', { t: 'deal', ids: g.ids, until: g.until, clk: g.clk, now }); }
  dealt(now) {
    const g = this.g, out = { t: 'dealt', now, was: [] }; for (const t of [this.p.t, 1 - this.p.t]) { const id = g.picks[this.seat(t)], ch = take(this.p, t, id, this.r.rnd); if (CARDS[id].s) g.clk[C[t]] += CARDS[id].s * 1000; g.cards[C[t]].push(id); out[C[t]] = id; out.was.push([C[t], ch]); }
    g.st = 'show'; g.until = now + SHOW_MS; g.picks = null; this.keep(); this.r.say('*', { ...out, p: this.hidden(g.p, 's'), clk: g.clk, cards: g.cards, until: g.until });
  }

  // ---------- what the players send ----------
  msg(seat, m, now) {
    const g = this.g, r = this.r, t = this.turnOf(seat), no = () => r.say(seat, r.view(seat, now));
    if (m.t === 'spy') { if (g.st !== 'spy' || g.spies[seat] != null || !this.canSpy(t, m.at)) return; g.spies[seat] = m.at; r.dirty = true; r.say('*', { t: 'got', seat }); return this.half(now); }
    if (m.t === 'pick') { if (g.st !== 'pick' || g.picks[seat] || !g.ids.includes(m.id)) return; g.picks[seat] = m.id; r.dirty = true; if (g.picks.a && g.picks.b) return this.dealt(now); return r.say('*', { t: 'got', seat }); }
    if (g.st !== 'play') return m.t === 'mv' ? no() : undefined; if (m.t === 'acc') return this.blame(seat, t, m, now); if (m.t !== 'mv') return;
    // what is allowed is what the player can see: nobody is told "not there" by a ghost
    const p = this.p; if (p.win >= 0 || p.t !== t || m.n !== p.n || !Number.isInteger(m.m) || !(p.ghost ? new Pos(this.hidden(g.p, seat)) : p).gen().includes(m.m)) return no();
    // the time it took, with a little of the way through the network forgiven; no move costs less than a tenth
    const c = C[t], real = now - g.since, used = Math.max(100, real - Math.max(0, Math.min(LAG, real - (+m.ms >= 0 ? +m.ms : real)))); if (g.clk[c] - used <= 0) { g.clk[c] = 0; g.since = now; return r.over(this.seat(1 - t), 'time', now); } g.clk[c] -= used; g.since = now;
    const mv = p.bump(m.m), from = mv & 63, gone = mv >> 12 === EP ? (mv >> 6 & 63) + (t ? 8 : -8) : mv >> 6 & 63, what = p.b[gone], own = p.spy[t] === from, takes = what > 0, blind = p.ghost && own && !takes, out = { t: 'mv', m: mv, by: seat, n: p.n + 1, san: name(p, mv), now };
    if (p.traitor && own) out.spy = true; if (!p.traitor && takes && p.spy[1 - t] === gone) out.hit = true; if (p.crown && takes && what & ROYAL && look(what) !== 5) out.king = true; if (p.ghost && own && takes) out.show = true; if (mv !== m.m) out.bump = true;
    const own2 = p.traitor && takes && p.spy[t] === gone && !own; p.make(mv); if (own2) out.dead = true; else if (takes) { const z = talk(p, t, what, this.r.rnd); if (z >= 0) out.ok = z; } g.last = mv; g.blind = blind ? t : null; g.san.push(out.san); this.keep(); out.clk = { ...g.clk }; const end = this.end(t, what);
    if (!end && (out.spy || out.hit || out.king || out.show || out.bump || mv >> 12 === OPEN)) { g.st = 'hold'; g.until = out.hold = now + HOLD_MS; }
    if (!p.ghost) r.say('*', out); else for (const x of ['a', 'b', 's']) { const y = this.turnOf(x), q = this.shown(mv, x, g.blind); r.say(x, { ...out, m: q, ...(q !== mv ? { san: '?' } : {}), felt: y >= 0 && p.felt(y) }); }
    if (end) return r.over(end[0] == null ? null : this.seat(end[0]), end[1], now); if (p.m === 'powers' && PICKS.includes(p.n)) this.deal(now); if (p.traitor && (dawn(p) || dusk(p) || eve(p))) { if (g.st === 'hold') { g.next = true; this.r.dirty = true; } else this.sky(now); }
  }
  // Traitor: on your move from the evening on, you may accuse one of your own, once a night. The clock stands still while everybody looks
  blame(seat, t, m, now) {
    const g = this.g, p = this.p, i = m.at; if (!p.traitor || p.win >= 0 || p.t !== t || m.n !== p.n || !late(p) || (g.blamed ||= [-1, -1])[t] === p.d0 || !suspects(p, t).includes(i)) return this.r.say(seat, this.r.view(seat, now));
    g.clk = this.clocks(now); g.since = now; g.blamed[t] = p.d0; const right = accuse(p, i); g.san.push((right ? '!' : '?') + at(i)); this.keep(); g.st = 'hold'; g.until = now + BLAME_MS; g.next = dawn(p); this.r.say('*', { t: 'acc', by: seat, at: i, right, n: p.n, hold: g.until, clk: { ...g.clk }, now }); const end = this.end(1 - t, 0); if (end) this.r.over(end[0] == null ? null : this.seat(end[0]), end[1], now);
  }
  // is it over after a move of side t? → [side that won or null, why]
  end(t, what) {
    const p = this.p, o = 1 - t; if (p.win >= 0) return p.win === 2 ? [null, 'both'] : [p.win, p.bomb && p.win === o ? 'boom' : p.crown && look(what) !== 5 ? 'found' : 'king'];
    if (!(p.ghost ? new Pos(this.hidden(this.g.p, this.seat(o))) : p).gen().length) return [t, 'stuck']; let men = 0; for (const c of p.b) if (c > 0 && (!(c & ROYAL) || p.can(c) !== K)) men++; return !men ? [null, 'kings'] : p.still >= 100 ? [null, 'still'] : null;
  }
}
