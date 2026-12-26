// Hypechess — a party: many people behind one link, always the next game, one table (AGPL-3.0-or-later)
// Only the rules: who plays whom, what a win is worth, when it is over. It runs on the server (worker/src/party.js), which opens the rooms,
// and in tools/test-party.mjs with invented people. Nothing here touches a network: what has to be done comes out in `out`, and due()
// says when tick() has to be called next.
export const KINDS = {
  all: { name: 'Everybody plays', line: 'Whoever is free gets the next game.' },
  hill: { name: 'Winner stays', line: 'One board. The winner stays, everybody else watches and waits in line.' },
  host: { name: 'Me against everybody', line: 'One board. You play them one after the other.' },
};
export const MIX = ['traitor', 'undercover-queen', 'secret-king', 'ghost', 'bomb', 'level-up', 'no-turns', 'powers']; // mode 'mix': a different one every game
export const WIN = 2, DRAW = 1, HOT = 2, MAX = 200; // two wins in a row, and the next ones count double
const BREAK = 5000, SIT = 25e3, ALONE = 12e3, LATE = 300e3, STAY = 15e3;
export const freshParty = (id, now, o = {}) => ({ id, name: o.name || 'Party', host: o.host || 0, mode: o.mode || 'traitor', base: o.base || 180, kind: KINDS[o.kind] ? o.kind : 'all', at: now, starts: o.starts || 0, ends: o.ends || 0, over: 0, people: {}, line: [], king: 0, games: {}, last: [], n: 0, k: 0 });

export class Desk {
  constructor(s, { newId, rnd = Math.random } = {}) { this.s = s; this.newId = newId; this.rnd = rnd; this.out = []; this.dirty = false; }
  begun(now) { const s = this.s; return !s.over && now >= s.starts; }
  // free to play right now
  can(u, now) { const p = this.s.people[u]; return !!p && p.on && !p.rest && !p.out && !p.room && p.free <= now; }
  queue(u) { const s = this.s; if (s.kind === 'all' || (s.kind === 'host' && u === s.host) || (s.kind === 'hill' && u === s.king)) return; if (!s.line.includes(u)) s.line.push(u); }

  // ---------- people ----------
  join(u, name, now) {
    const s = this.s; let p = s.people[u]; if (p && p.out) return null; if (!p) { if (Object.keys(s.people).length >= MAX) return null; p = s.people[u] = { k: ++s.k, n: name, p: 0, w: 0, d: 0, l: 0, s: 0, b: 0, g: 0, on: false, rest: false, room: null, free: now, gone: 0, last: 0, at: now }; }
    p.n = name; if (!p.on && !p.room) p.free = Math.max(p.free, now + 1200); p.on = true; p.gone = 0; if (!p.rest && !p.room) this.queue(u); this.dirty = true; this.tick(now); return p;
  }
  leave(u, now) { const p = this.s.people[u]; if (!p) return; p.on = false; p.gone = now; this.dirty = true; }
  rest(u, on, now) { const s = this.s, p = s.people[u]; if (!p || p.rest === !!on) return; p.rest = !!on; if (on) { s.line = s.line.filter(x => x !== u); if (s.king === u) s.king = 0; } else { p.free = Math.min(p.free, now + 800); this.queue(u); } this.dirty = true; this.tick(now); }
  next(u, now) { const p = this.s.people[u]; if (p && !p.room && p.free > now) { p.free = now; this.dirty = true; this.tick(now); } }
  kick(u, now) { const s = this.s, p = s.people[u]; if (!p || u === s.host) return; p.out = true; p.on = false; s.line = s.line.filter(x => x !== u); if (s.king === u) s.king = 0; this.dirty = true; this.tick(now); }
  set(o, now) { const s = this.s; if (o.mode) s.mode = o.mode; if (o.base) s.base = o.base; if (KINDS[o.kind] && o.kind !== s.kind) { s.kind = o.kind; s.king = 0; s.line = []; if (o.kind !== 'all') Object.entries(s.people).filter(([, p]) => p.on && !p.rest && !p.out && !p.room).sort((a, b) => a[1].free - b[1].free).forEach(([u]) => this.queue(+u)); } this.dirty = true; this.tick(now); }

  // ---------- who plays whom ----------
  open(a, b, now) { const s = this.s, id = this.newId(), P = s.people, L = MIX.filter(m => m !== s.was), mode = s.mode === 'mix' ? L[Math.floor(this.rnd() * L.length)] : s.mode; s.was = mode; s.games[id] = { a, b, at: now, ok: false, mode, base: s.base }; P[a].room = P[b].room = id; s.line = s.line.filter(u => u !== a && u !== b); this.out.push(['open', { id, mode, base: s.base, a: { uid: a, name: P[a].n }, b: { uid: b, name: P[b].n } }]); this.dirty = true; }
  pair(now) {
    const s = this.s, P = s.people, free = Object.keys(P).map(Number).filter(u => this.can(u, now)).sort((a, b) => P[a].free - P[b].free); if (free.length < 2) return;
    if (s.kind === 'all') {
      const busy = Object.keys(s.games).length; while (free.length > 1) {
        const x = free.shift(), others = free.filter(u => u !== P[x].last); let y = others.sort((a, b) => Math.abs(P[a].p - P[x].p) - Math.abs(P[b].p - P[x].p) || P[a].free - P[b].free)[0];
        if (y == null) { if (busy && now - P[x].free < ALONE) continue; y = free[0]; } free.splice(free.indexOf(y), 1); this.open(x, y, now); // the same two again only if nobody else is coming
      } return;
    }
    if (Object.keys(s.games).length) return; const top = s.kind === 'host' ? s.host : s.king, L = s.line.filter(u => u !== top && this.can(u, now));
    if (top) { if (this.can(top, now) && L.length) return this.open(top, L[0], now); const k = P[top]; if (s.kind === 'host' || (k && k.on && !k.rest)) return; if (k && !k.rest && now - k.gone < STAY) return; s.king = 0; }
    if (L.length > 1) this.open(L[0], L[1], now);
  }

  // ---------- what the rooms report ----------
  result(id, win, why, now) {
    const s = this.s, g = s.games[id]; if (!g) return; delete s.games[id]; const P = s.people, void0 = !win && why === 'left';
    for (const x of ['a', 'b']) { const p = P[g[x]]; p.room = null; p.free = now + BREAK; p.last = g[x === 'a' ? 'b' : 'a']; if (void0 || s.over) continue; p.g++; if (win === x) { p.p += p.s >= HOT ? 2 * WIN : WIN; p.s++; p.w++; p.b = Math.max(p.b, p.s); } else { p.s = 0; if (win) p.l++; else { p.d++; p.p += DRAW; } } }
    if (why === 'left' && win) P[g[win === 'a' ? 'b' : 'a']].rest = !P[g[win === 'a' ? 'b' : 'a']].on || P[g[win === 'a' ? 'b' : 'a']].rest; // whoever left a game is not paired again before they come back
    if (s.kind === 'hill') { const stay = win ? g[win] : s.king === g.a || s.king === g.b ? s.king : 0; s.king = stay; for (const x of ['a', 'b']) if (g[x] !== stay && !P[g[x]].rest) this.queue(g[x]); } else if (s.kind === 'host') for (const x of ['a', 'b']) if (!P[g[x]].rest) this.queue(g[x]);
    if (!void0) { s.n++; s.last = [{ a: P[g.a].n, b: P[g.b].n, win: win || '', mode: g.mode, at: now }, ...s.last].slice(0, 6); } this.dirty = true; this.tick(now);
  }
  // some time after a room opened: did both come? here: { a, b }, on: the game has started
  sat(id, here, on, now) {
    const s = this.s, g = s.games[id]; if (!g) return; if (on) { g.ok = true; this.dirty = true; return; } delete s.games[id];
    for (const x of ['a', 'b']) { const p = s.people[g[x]]; p.room = null; p.free = now; if (!here[x]) p.rest = true; else this.queue(g[x]); } if (s.king && s.people[s.king].rest) s.king = 0; this.out.push(['void', { id }]); this.dirty = true; this.tick(now);
  }

  // ---------- time ----------
  stop(now) { const s = this.s; if (s.over || (s.ends && s.ends <= now)) return; s.ends = now; this.dirty = true; this.tick(now); } // the host has had enough: the games that run are the last ones
  finish(now) { const s = this.s; if (s.over) return; s.over = now; this.dirty = true; }
  tick(now) {
    const s = this.s; if (s.over || now < s.starts) return; for (const [id, g] of Object.entries(s.games)) if (!g.ok && !g.asked && now >= g.at + SIT) { g.asked = true; this.out.push(['check', { id }]); }
    if (s.ends && now >= s.ends) { if (!Object.keys(s.games).length || now >= s.ends + LATE) this.finish(now); return; } this.pair(now);
  }
  due(now) {
    const s = this.s; if (s.over) return null; const L = []; if (now < s.starts) return s.starts; if (s.ends) L.push(now < s.ends ? s.ends : s.ends + LATE); for (const g of Object.values(s.games)) if (!g.ok && !g.asked) L.push(g.at + SIT);
    const free = Object.values(s.people).filter(p => p.on && !p.rest && !p.out && !p.room); if (free.length > 1 && !(s.kind !== 'all' && Object.keys(s.games).length)) for (const p of free) L.push(p.free > now ? p.free : now + 3000); if (s.king && !(s.people[s.king] || {}).on) L.push(now + STAY); return L.length ? Math.min(...L) : null;
  }

  // ---------- what everybody sees. A person is a small number here, never their account ----------
  view(now) {
    const s = this.s, P = s.people, k = u => (P[u] ? P[u].k : 0), all = Object.values(P).filter(p => !p.out && (p.on || p.g)).sort((a, b) => b.p - a.p || b.w - a.w || a.l - b.l || a.k - b.k);
    return { t: 'party', id: s.id, name: s.name, host: k(s.host), mode: s.mode, base: s.base, kind: s.kind, starts: s.starts, ends: s.ends, over: s.over, king: k(s.king), line: s.line.map(k), n: s.n, last: s.last, now, games: Object.entries(s.games).map(([id, g]) => [id, k(g.a), k(g.b), g.mode]),
      people: all.map(p => [p.k, p.n, p.p, p.w, p.d, p.l, p.s, (p.on ? 1 : 0) + (p.rest ? 2 : 0) + (p.room ? 4 : 0), p.b]) };
  }
}
export const seatOf = ([k, n, p, w, d, l, s, f, b]) => ({ k, n, p, w, d, l, s, b, on: !!(f & 1), rest: !!(f & 2), plays: !!(f & 4) });
