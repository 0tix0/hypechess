// hypechess — clone v5: the player's own opening repertoire and move habits (AGPL-3.0-or-later)
//
// What a friend notices first is the clone playing a move THEY never play. So, in the opening the clone's move
// comes from the player, not from a generic model:
//  · Repertoire: every position the player has reached (first 40 plies, any move order: transpositions merge),
//    with how often they chose each move. Newer games count more; how much more (the half-life) is fitted per
//    player, because some change openings every week and some never do.
//  · Their own prior: in a position they rarely reached, the fallback is what they did there over all their games
//    and speeds, and only then a model — never "a generic 1400 would play…" while they have history there.
//  · Novelty: how often THIS player plays something new in a position they know (measured from their games), so
//    a rigid player stays rigid and an experimenter experiments.
//  · Who is sitting opposite: strong players open differently against weaker ones. Hikaru meets equals with …d5, …Nf6 and …e5, and players
//    500 points lower with …g6 and 1.b3. Every move keeps how often it was played against equals, weaker, much weaker and stronger opponents.
//  · Habits: in a position they never reached (the opponent deviated), moves that match their habits get pushed
//    up — the same move they play after the same last moves (…b6 and …Bb7 against everything), and moves that
//    lead back into positions they know.
// All the knobs are chosen on the player's own newer games, held apart while fitting.
import { Chess } from '../chesslib.js';

export const BOOK_PLIES = 40;
export const posKey = fen => fen.split(' ').slice(0, 4).join(' ');
const uciOf = m => m.from + m.to + (m.promotion || '');
const tcW = (g, P) => g.tc === P.tc ? 1 : g.cls === P.cls ? 0.6 : 0.15; // same clock / same speed / other speeds
export const DAY = 86400;
// the opponent, seen from the player: 0 about equal, 1 weaker, 2 much weaker, 3 stronger
export const VS = gap => (gap >= 400 ? 2 : gap >= 150 ? 1 : gap <= -200 ? 3 : 0), vsOf = g => (g.r && g.or ? VS(g.r - g.or) : 0);
// how much of a move's record counts for this kind of opponent: the same kind fully, the neighbouring kind partly
const NEAR = [[1, .25, 0, .25], [.2, 1, .5, 0], [0, .4, 1, 0], [.2, 0, 0, 1]];
export const near = (vs, by) => by.reduce((a, x, i) => a + NEAR[vs][i] * x, 0);

// the first BOOK_PLIES of a game on a board, once per game (shared table for lines many games follow)
const NEXT = new Map(); let NEXT_N = 0;
export function lineOf(g) {
  if (g._l) return g._l;
  if (NEXT_N > 600000) { NEXT.clear(); NEXT_N = 0; }
  const keys = [], ucis = [], after = []; let fen = new Chess().fen(), ch = null, synced = false;
  for (let i = 0; i < Math.min(BOOK_PLIES, g.san.length); i++) {
    const san = g.san[i]; let row = NEXT.get(fen), hit = row && row.get(san);
    if (!hit) {
      if (!ch) ch = new Chess(fen); else if (!synced) ch.load(fen);
      let mv; try { mv = ch.move(san); } catch (e) { break; }
      hit = [ch.fen(), uciOf(mv)]; if (!row) NEXT.set(fen, row = new Map()); row.set(san, hit); NEXT_N++; synced = true;
    } else synced = false;
    keys.push(posKey(fen)); ucis.push(hit[1]); fen = hit[0]; after.push(posKey(fen));
  }
  return (g._l = { keys, ucis, after });
}
// a SAN without check marks: "Bb7", "O-O", "exd5"
const bare = s => s.replace(/[+#!?]/g, '');

// Build the raw material once (counts with each game's age and clock), then weight it for a given half-life.
// games: all usable games, newest last. P: {cls, tc} of the clone.
export function collect(games, P) {
  const nodes = new Map(), habit = { tri: new Map(), bi: new Map(), uni: new Map() }, seen = new Set();
  const newest = games.at(-1).end || 0;
  for (const g of games) {
    const { keys, ucis, after } = lineOf(g), mine = g.c === 'w' ? 0 : 1, age = Math.max(0, newest - (g.end || newest)) / DAY, w = tcW(g, P), vs = vsOf(g);
    for (let i = mine; i < keys.length; i += 2) {
      let n = nodes.get(keys[i]); if (!n) nodes.set(keys[i], n = new Map());
      let e = n.get(ucis[i]); if (!e) n.set(ucis[i], e = []);
      e.push(age, w, vs); seen.add(after[i]); // positions they steer into
      // habits: their move (as written) after the same last two moves, after the opponent's last move, and by stage
      if (w < 0.5) continue;
      const own = bare(g.san[i]), op = i ? bare(g.san[i - 1]) : '^', prev = i > 1 ? bare(g.san[i - 2]) : '^', st = i < 12 ? 0 : i < 24 ? 1 : 2;
      bump(habit.tri, op + '|' + prev, own); bump(habit.bi, op, own); bump(habit.uni, st + '', own);
    }
  }
  return { nodes, habit, seen };
}
function bump(map, ctx, san) { let m = map.get(ctx); if (!m) map.set(ctx, m = new Map()); m.set(san, (m.get(san) || 0) + 1); }

// The repertoire for one half-life: per position, recent weight per move (this speed counts most) and all-time count.
export function weigh(raw, halfLife) {
  const tree = {};
  for (const [k, n] of raw.nodes) {
    const o = {};
    for (const [u, e] of n) { let w = 0, c = 0; const by = [0, 0, 0, 0]; for (let j = 0; j < e.length; j += 3) { const x = e[j + 1] * 0.5 ** (e[j] / halfLife); w += x; by[e[j + 2]] += x; c++; }
      const r = [+w.toFixed(3), c, ...by.slice(1).map(x => +x.toFixed(2))]; while (r.length > 2 && !r.at(-1)) r.pop(); o[u] = r; } // [weight, times played, of it against weaker, much weaker, stronger]
    tree[k] = o;
  }
  return tree;
}
// habits as plain objects (saved with the clone): context → {san: count}
export const habitsOf = raw => ({ tri: obj(raw.habit.tri), bi: obj(raw.habit.bi), uni: obj(raw.habit.uni) });
const obj = m => { const o = {}; for (const [k, v] of m) { if ([...v.values()].reduce((a, b) => a + b, 0) >= 2) o[k] = Object.fromEntries(v); } return o; };

// How often this player plays a move they have never played before in a position they already know, replaying
// their games in order, by how well they know it: reached 1–2 times, 3–9 times, 10+ times. Real players try
// something new far more in a position they barely know. A small prior keeps a short history from saying 0%.
export const NU_BINS = A => A < 3 ? 0 : A < 10 ? 1 : 2;
export function noveltyRate(games) {
  const seen = new Map(), news = [0, 0, 0], tot = [0, 0, 0];
  for (const g of games) {
    const { keys, ucis } = lineOf(g), mine = g.c === 'w' ? 0 : 1;
    for (let i = mine; i < keys.length; i += 2) {
      let n = seen.get(keys[i]); if (!n) seen.set(keys[i], n = new Map());
      let v = 0; for (const c of n.values()) v += c;
      if (v >= 1) { const b = NU_BINS(v); tot[b]++; if (!n.has(ucis[i])) news[b]++; }
      n.set(ucis[i], (n.get(ucis[i]) || 0) + 1);
    }
  }
  const prior = [0.4, 0.12, 0.04];
  return news.map((x, b) => +((x + 10 * prior[b]) / (tot[b] + 10)).toFixed(4));
}

// ---- the opening move distribution ----
// pm: the model's probabilities for the legal moves (ucis), sans: their SAN, ctx: {op, prev, ply} last moves as SAN.
// B: {tree, habits, seen, nu:[by familiarity], alpha, a, b}. afterKeys: position key after each legal move.
export function openingDist(B, key, ucis, sans, pm, ctx, afterKeys) {
  // their habits for moves in positions they never reached: same reply to the same moves, then the same stage
  const hb = habitScores(B.habits, sans, ctx);
  let model = pm.map((q, i) => q * Math.pow(hb[i] + 0.02, B.a) * (afterKeys && B.seen && B.seen.has(afterKeys[i]) ? Math.exp(B.b) : 1));
  model = norm(model);
  const node = B.tree[key];
  if (!node) return { p: model, src: 'habit' };
  let C = 0, A = 0; let known = ucis.map(u => node[u] || null);
  // against this kind of opponent: what they played against others like that counts more (B.m, fitted)
  if (B.m) known = known.map(e => { if (!e) return e; const by = [0, e[2] || 0, e[3] || 0, e[4] || 0]; by[0] = Math.max(0, e[0] - by[1] - by[2] - by[3]); return [e[0] + B.m * near(B.vs || 0, by), e[1]]; });
  // a position they know well: one-off tries don't belong to the repertoire
  const all = known.reduce((s, e) => s + (e ? e[1] : 0), 0), wall = known.reduce((s, e) => s + (e ? e[0] : 0), 0); if (all >= 20) known = known.map(e => e && e[1] / all < 0.04 && e[0] / wall < 0.04 ? null : e);
  for (const e of known) if (e) { C += e[0]; A += e[1]; }
  if (A === 0) return { p: model, src: 'habit' };
  const alpha = B.alpha, book = ucis.map((u, i) => known[i] ? (known[i][0] + alpha * known[i][1] / A) / (C + alpha) : 0);
  // a new move: the model's choice among the moves they have NOT played here, at their own novelty rate
  const fresh = norm(model.map((q, i) => known[i] ? 0 : q)), anyFresh = fresh.some(x => x > 0);
  // a new move here as often as THIS player plays one in a position they know this well
  const nu = anyFresh ? B.nu[NU_BINS(A)] : 0;
  const p = ucis.map((u, i) => (1 - nu) * book[i] + nu * fresh[i]);
  return { p: norm(p), src: 'book', C, A };
}
// the same distribution from precomputed parts (used when fitting the knobs on many positions)
// pre: {pm, hb, seenAfter:[0/1], known:[[recentW, count, weight against opponents like this one]|null]}
export function openingDistFast(k, pre) {
  let model = pre.pm.map((q, i) => q * Math.pow(pre.hb[i] + 0.02, k.a) * (pre.seenAfter[i] ? Math.exp(k.b) : 1));
  model = norm(model);
  const W = e => e[0] + (k.m || 0) * (e[2] || 0); let C = 0, A = 0; for (const e of pre.known) if (e) { C += W(e); A += e[1]; }
  if (A === 0) return model;
  const book = pre.known.map(e => e ? (W(e) + k.alpha * e[1] / A) / (C + k.alpha) : 0);
  const fresh = norm(model.map((q, i) => pre.known[i] ? 0 : q)), nu = fresh.some(x => x > 0) ? k.nu[NU_BINS(A)] : 0;
  return norm(model.map((q, i) => (1 - nu) * book[i] + nu * fresh[i]));
}
export function habitScores(H, sans, ctx) {
  const tri = H.tri[(ctx.op || '^') + '|' + (ctx.prev || '^')], bi = H.bi[ctx.op || '^'], uni = H.uni[(ctx.ply < 12 ? 0 : ctx.ply < 24 ? 1 : 2) + ''];
  const f = (m, s) => { if (!m) return 0; let t = 0; for (const v of Object.values(m)) t += v; return (m[s] || 0) / t; };
  return sans.map(s0 => { const s = bare(s0); return 0.5 * f(tri, s) + 0.3 * f(bi, s) + 0.2 * f(uni, s); });
}
const norm = a => { const s = a.reduce((x, y) => x + y, 0); return s > 0 ? a.map(x => x / s) : a.map(() => 1 / a.length); };
