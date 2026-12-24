// hypechess — deterministic bot core (AGPL-3.0-or-later)
// Everything random about a bot (book choice, slips, which engine line, how long it "thinks") comes from a
// per-game seed, so the server can time the bot itself and a nightly check can replay any rated game and
// confirm the bot's moves were not tampered with in the browser. Shared by browser and server.

// small fast PRNG: same seed → same sequence everywhere
export function rng(seed, ply, salt = 0) {
  let a = (seed ^ Math.imul(ply + 1, 0x9e3779b1) ^ Math.imul(salt + 7, 0x85ebca6b)) >>> 0;
  return () => { a = (a + 0x6d2b79f5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}
// strength by rating label: engine lines considered (k), softness of the choice in centipawns (T),
// search size (nodes), chance of a human slip (slip) and how deep the opening book goes (book)
const TABLE = [
  [800, { k: 4, T: 260, nodes: 2000, slip: 0.16, book: 6 }],
  [1000, { k: 4, T: 190, nodes: 4000, slip: 0.12, book: 6 }],
  [1200, { k: 4, T: 140, nodes: 8000, slip: 0.08, book: 8 }],
  [1400, { k: 3, T: 95, nodes: 15000, slip: 0.06, book: 8 }],
  [1600, { k: 3, T: 65, nodes: 30000, slip: 0.04, book: 10 }],
  [1800, { k: 3, T: 42, nodes: 60000, slip: 0.025, book: 10 }],
  [2000, { k: 2, T: 26, nodes: 100000, slip: 0.015, book: 12 }],
  [2200, { k: 2, T: 15, nodes: 150000, slip: 0.008, book: 12 }],
  [2500, { k: 1, T: 0, nodes: 300000, slip: 0.0, book: 14 }],
];
export const BOT_RATINGS = TABLE.map(([r]) => r);
export function strengthOf(R, knob = 0) {
  // knob: calibration steps (−3…+3) applied by the server without changing the bot's label
  let i = TABLE.findIndex(([r]) => r >= R); if (i < 0) i = TABLE.length - 1;
  const s = { ...TABLE[i][1] };
  if (knob) { s.T = Math.max(0, s.T * (1 - 0.15 * knob)); s.slip = Math.max(0, s.slip * (1 - 0.2 * knob)); s.nodes = Math.round(s.nodes * (1 + 0.25 * knob)); }
  return s;
}
// How long the bot takes on this move (ms). ctx: {ply, legal, recapture, clockMs, baseS, R}
// It paces itself like a person at that level: quick opening, slower middlegame, then it hurries as its
// clock drains. A hand needs time to move a piece, so in a long game its clock can really run out.
export function thinkMs(seed, ctx) {
  const r = rng(seed, ctx.ply, 1), base = ctx.baseS, left = ctx.clockMs / 1000, skill = Math.max(0, Math.min(1, (ctx.R - 800) / 1700));
  const hand = 0.44 - 0.2 * skill, low = left < Math.max(4, Math.min(12, base * 0.2)); // the fastest it can drag a piece; when it is in a hurry
  if (low && r() < 0.12 + 0.28 * skill) return 100; // a premove
  let mu = base * (ctx.ply < 14 ? 0.0095 : 0.024) * (1.12 - 0.32 * skill);
  if (ctx.ply >= 14) mu *= Math.max(0.2, Math.min(1.1, left / (base * 0.5)));
  if (ctx.legal <= 2) mu *= 0.35; else if (ctx.recapture) mu *= 0.45;
  if (r() < 0.05 - 0.03 * skill) mu *= 2.4; // now and then it freezes
  // log-normal around mu
  const u = Math.max(1e-9, r()), z = Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * r());
  const ms = Math.max(hand * (0.75 + 0.5 * r()), mu * Math.exp(0.5 * z)) * 1000;
  return Math.round(Math.max(100, left > 3 ? Math.min(ms, left * 400) : ms));
}
// choose the bot's move. opts: {ply, low, legal: [uci…] (sorted), book: [uci…] (candidates from the book,
// possibly repeated for weight), lines: [{uci, cp}] (engine lines, best first), strength}
export function choose(seed, o) {
  const r = rng(seed, o.ply, 2), s = o.strength;
  if (o.legal.length === 1) return { uci: o.legal[0], why: 'forced' };
  if (o.book && o.book.length && o.ply < s.book && r() < 0.85) return { uci: o.book[Math.floor(r() * o.book.length)], why: 'book' };
  if (r() < s.slip * (o.low ? 2 : 1)) return { uci: o.legal[Math.floor(r() * o.legal.length)], why: 'slip' };
  const L = (o.lines || []).slice(0, s.k);
  if (!L.length) return { uci: o.legal[Math.floor(r() * o.legal.length)], why: 'fallback' };
  if (!s.T || L.length === 1) return { uci: L[0].uci, why: 'engine' };
  const best = L[0].cp, w = L.map(x => Math.exp((x.cp - best) / s.T)), tot = w.reduce((a, b) => a + b, 0);
  let x = r() * tot; for (let i = 0; i < L.length; i++) { x -= w[i]; if (x <= 0) return { uci: L[i].uci, why: 'engine' }; }
  return { uci: L[0].uci, why: 'engine' };
}
