// Hypechess — the Clone League: who plays whom and when, and how a result counts (AGPL-3.0-or-later)
// Only rules, no server: league.js keeps it, plays the games and answers the site. Tested on its own in tools/league-test.mjs.
export const MIN = 60e3, BASE = 60, KINDS = { u: 'somebody’s clone', m: 'a master’s clone', h: 'a house clone' };
// how far apart two ratings really are in this league (tools/flash/scale.c), so that a rating keeps its meaning at both ends of the table
const AT = [400, 600, 800, 1000, 1200, 1400, 1600, 1800, 2000, 2200, 2400, 2600, 2800, 3000, 3200, 3400], REAL = [0, 162, 309, 414, 576, 761, 921, 1059, 1177, 1278, 1367, 1428, 1489, 1538, 1590, 1615];
const real = r => { if (r <= AT[0]) return REAL[0] - (AT[0] - r) * .8; for (let i = 1; i < AT.length; i++) if (r < AT[i]) return REAL[i - 1] + (REAL[i] - REAL[i - 1]) * (r - AT[i - 1]) / (AT[i] - AT[i - 1]); return REAL.at(-1) + (r - AT.at(-1)) * .12; };
export const expected = (a, b) => 1 / (1 + 10 ** ((real(b) - real(a)) / 400));
// a Lichess rating as chess.com would count it (Lichess numbers are higher, most of all for beginners)
export const fromLichess = r => Math.round(Math.max(200, Math.min(3400, r < 2500 ? 1.33 * r - 870 : r - 45)));
export const keyOf = (name, li) => (li ? 'li:' : '') + String(name).toLowerCase();
const FIELDS = ['i', 'k', 'n', 't', 'cc', 's', 'e', 'w', 'd', 'l', 'pk', 'nx', 'mk', 'st', 'y', 'a', 'ti', 'lo', 'sn', 'q']; // id, key, name, kind, country, strength, rating, won, drawn, lost, best, next game, joined, streak, rating this morning, picture, title, last opponents, when its owner last looked, the strength at which it really plays as well as its owner
const pack = c => FIELDS.map(f => (f === 'e' || f === 'y' || f === 'pk' ? Math.round(c[f] * 10) / 10 : c[f])), unpack = a => Object.fromEntries(FIELDS.map((f, i) => [f, a[i]]));

// habits make a clone play better or worse than its owner's rating. A few quick games against somebody ordinary with that rating show by how much, and the strength is set so that it comes out even
const SLOPE = [[1000, .75], [1400, .9], [1800, .75], [2200, .7], [2600, .35], [9999, .24]];
export function tune(E, who, r, rounds = [60, 140]) {
  let q = r; const k = SLOPE.find(x => r < x[0])[1]; for (const n of rounds) { let s = 0; for (let i = 0; i < n; i++) { const me = { r: q, who }, he = { r }, g = E.game(i % 2 ? { white: he, black: me } : { white: me, black: he }); s += i % 2 ? 1 - g.res : g.res; } s = Math.max(.06, Math.min(.94, s / n)); q -= Math.max(-200, Math.min(200, .85 * (400 * Math.log10(s / (1 - s)) - 12) / k)); } return Math.round(Math.max(150, r - 260, Math.min(3500, r + 260, q)));
}

export class League {
  constructor(state = null, rnd = Math.random) { const s = state || {}; this.rnd = rnd; this.id = s.id || 1; this.gid = s.gid || 1; this.day = s.day || 0; this.played = s.played || 0; this.open = s.open || []; this.no = new Set(s.no || []); this.all = new Map(); this.by = new Map(); for (const a of s.all || []) this.put(unpack(a)); }
  state() { return { id: this.id, gid: this.gid, day: this.day, played: this.played, open: this.open, no: [...this.no], all: [...this.all.values()].map(pack) }; }
  put(c) { this.all.set(c.i, c); this.by.set(c.k, c); return c; }
  find(k) { return this.by.get(String(k || '').toLowerCase()) || null; }
  add({ k, n, t, cc = '', s, a = '', ti = '', q = 0 }, now) { const c = { i: this.id++, k, n, t, cc, s, e: s, w: 0, d: 0, l: 0, pk: s, nx: now + (t === 'u' ? 4e3 : this.rnd() * 40 * MIN), mk: now, st: 0, y: s, a, ti, lo: [], sn: now, q }; return this.put(c); }
  drop(c) { this.all.delete(c.i); this.by.delete(c.k); this.open = this.open.filter(g => g.w !== c.i && g.b !== c.i); }
  playing(i) { return this.open.find(g => g.w === i || g.b === i) || null; }
  table() { if (!this.rank) this.rank = [...this.all.values()].sort((x, y) => y.e - x.e || x.i - y.i); return this.rank; }
  place(c) { return this.table().indexOf(c) + 1; }
  // your place among the people of your country (only clones of people who joined)
  home(c) { if (!c.cc || c.t !== 'u') return null; const L = this.table().filter(x => x.t === 'u' && x.cc === c.cc); return { n: L.length, at: L.indexOf(c) + 1 }; }

  // ---------- when, and against whom ----------
  // how long somebody's clone rests between two games: about 40 minutes, longer once there are very many, and longer when nobody has looked after it for weeks
  rest(c, now) { const away = (now - (c.sn || c.mk)) / 864e5; let u = 0; for (const c of this.all.values()) if (c.t === 'u') u++; return Math.max(this.pause || 40, u / 10) * MIN * (.7 + .6 * this.rnd()) * (away > 60 ? 12 : away > 14 ? 4 : 1); }
  foe(c, busy, now, giant = false) {
    let best = null, sum = 0, near = null, gap = 1e9; for (const x of this.all.values()) { if (x === c || busy.has(x.i) || (giant && x.t !== 'm')) continue; if (x.t === 'u' && x.nx - now > 25 * MIN) continue; const d = Math.abs(x.e - c.e); if (c.lo.includes(x.i)) { continue; } if (d < gap) { gap = d; near = x; } if (!giant && d > 420) continue; const w = giant ? 1 : (x.t === 'u' ? 4 : x.t === 'm' ? 1.4 : 1) * Math.exp(-((d / 150) ** 2)) + 1e-4; sum += w; if (this.rnd() * sum < w) best = x; }
    return best || near;
  }
  // the games that begin in the next minute: [[one, other], …], at least `least` so there is always something to watch
  arrange(now, { least = 2, most = 8 } = {}) {
    const busy = new Set(this.open.flatMap(g => [g.w, g.b])), out = [], add = (a, b) => { busy.add(a.i); busy.add(b.i); out.push(this.rnd() < .5 ? [a, b] : [b, a]); for (const [x, y] of [[a, b], [b, a]]) { x.lo = [y.i, ...x.lo].slice(0, 3); x.nx = now + (x.t === 'u' ? this.rest(x, now) : x.t === 'm' ? (60 + 60 * this.rnd()) * MIN : (15 + 30 * this.rnd()) * MIN); } };
    const due = [...this.all.values()].filter(c => c.t !== 'h' && c.nx <= now + MIN && !busy.has(c.i)).sort((x, y) => (x.t === 'u' ? 0 : 1) - (y.t === 'u' ? 0 : 1) || x.nx - y.nx);
    for (const c of due) { if (out.length >= most) break; if (busy.has(c.i)) continue; const f = this.foe(c, busy, now, c.t === 'u' && c.w + c.d + c.l > 3 && this.rnd() < .07); if (f) add(c, f); }
    if (out.length < least) for (const c of [...this.all.values()].filter(c => c.t !== 'u' && !busy.has(c.i)).sort((x, y) => x.nx - y.nx)) { if (out.length >= least) break; if (busy.has(c.i)) continue; const f = this.foe(c, busy, now); if (f) add(c, f); } return out;
  }
  // a game that has been played (it is shown in real time from `at` on, and only counts when it is over)
  begin(white, black, g, at) { const o = { g: this.gid++, at, end: at + long(g), w: white.i, b: black.i, res: g.res, how: g.how, n: g.n, x: story(g) }; this.open.push(o); return o; }

  // ---------- results ----------
  count(c, d) { const n = c.w + c.d + c.l, K = c.t === 'h' ? 6 : n < 25 ? 24 : 12; let e = c.e + K * d; if (c.t === 'h') e += (c.s - e) * .03; const was = Math.round(c.e); c.e = Math.max(100, e); if (c.e > c.pk) c.pk = c.e; return Math.round(c.e) - was; }
  // o: a finished game. Returns what to write in both diaries: [[clone, line], …]
  close(o) {
    const W = this.all.get(o.w), B = this.all.get(o.b); this.open = this.open.filter(x => x !== o); if (!W || !B) return []; const ew = expected(W.e, B.e), rw = Math.round(W.e), rb = Math.round(B.e), dw = this.count(W, o.res - ew), db = this.count(B, 1 - o.res - (1 - ew)); this.played++; this.rank = null;
    for (const [c, r] of [[W, o.res], [B, 1 - o.res]]) { if (r === 1) { c.w++; c.st = c.st > 0 ? c.st + 1 : 1; } else if (r === 0) { c.l++; c.st = c.st < 0 ? c.st - 1 : -1; } else { c.d++; c.st = 0; } }
    const x = o.x, line = (me, foe, fr, col, r, d) => [o.g, o.end, foe.k, foe.n, foe.t, fr, col, r, o.how, Math.ceil(o.n / 2), d, col ? 100 - x[1] : x[0], col ? 100 - x[0] : x[1], x[2 + col], x[3 - col], o.took || 0]; return [[W, line(W, B, rb, 0, o.res, dw)], [B, line(B, W, rw, 1, 1 - o.res, db)]];
  }
  over(now) { return this.open.filter(o => (o.hold ? o.hold <= now : o.end <= now)); }
  // a new day: everybody's change counts from here
  dawn(now) { const d = Math.floor(now / 864e5); if (d === this.day) return false; this.day = d; for (const c of this.all.values()) c.y = c.e; return true; }
  // what the site may know about a clone
  pub(c) { return { k: c.k, n: c.n, t: c.t, cc: c.cc, r: Math.round(c.e), s: c.s, w: c.w, d: c.d, l: c.l, pk: Math.round(c.pk), up: Math.round(c.e) - Math.round(c.y), st: c.st, a: c.a, ti: c.ti, mk: c.mk }; }
  show(o) { const W = this.all.get(o.w), B = this.all.get(o.b); return W && B ? { id: o.g, at: o.at, end: o.end, w: this.pub(W), b: this.pub(B), took: o.took || 0 } : null; }
}
// how long it takes to watch, in milliseconds: every think, and when a clock ran out, what was left on it
export function long(g, base = BASE) { let t = 0, own = 0; const s = g.n % 2; for (let i = 0; i < g.n; i++) { t += g.cs[i]; if (i % 2 === s) own += g.cs[i]; } return Math.round(10 * (t + (g.how === 'time' ? Math.max(0, base * 100 - own) : 0))) + 1200; }
// what a game was like, in four numbers: White's worst and best chance after move 8 (0–100), and what was left on both clocks (seconds)
function story(g) { let lo = 100, hi = 0; for (let i = 16; i < g.w.length - 1; i++) { const v = g.w[i] / 2.5; if (v < lo) lo = v; if (v > hi) hi = v; } if (lo > hi) { lo = 50; hi = 50; } return [Math.round(lo), Math.round(hi), Math.round(10 * Math.max(0, g.left[0])) / 10, Math.round(10 * Math.max(0, g.left[1])) / 10]; }
