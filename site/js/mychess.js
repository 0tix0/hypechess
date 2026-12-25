// Hypechess — what a player's games say about them, for the profile page (AGPL-3.0-or-later)
// Plain counting on the games themselves: nothing here needs an engine. Points are always compared with what the two ratings predict,
// so a good hour is not just an hour with weak opponents.
export const VERSION = 4;
const HOW = { checkmated: 'mate', timeout: 'time', resigned: 'resign' }, expected = g => 1 / (1 + 10 ** ((g.or - g.r) / 400));
export const dayOf = t => { const d = new Date(t * 1000); return Math.floor((d.getTime() - d.getTimezoneOffset() * 6e4) / 864e5); };
const baseOf = tc => +String(tc).split('+')[0], moves = g => Math.ceil((g.san || []).length / 2);
// the clock after a player's own last move
function lastClock(g) { const p = g.c === 'w' ? 0 : 1, C = g.clk || []; for (let i = (g.san || []).length - 1; i >= 0; i--) if (i % 2 === p && C[i] != null) return C[i]; return null; }
// "Kings Indian Defense Normal Variation 6.Be2" is the King's Indian Defense
export function opening(e) {
  if (!e) return ''; let s = String(e).split(':')[0].replace(/\.{2,3}.*$/, '').replace(/\s\d+\..*$/, '').trim(); const m = s.match(/^(.*?\b(?:Defense|Defence|Opening|Game|Gambit|Attack|System|Countergambit|Counterattack|Formation|Declined|Accepted))\b/); if (m) s = m[1];
  return s.replace(/\bKings\b/g, "King's").replace(/\bQueens\b/g, "Queen's").replace(/\bBishops\b/g, "Bishop's").replace(/\bPetrovs\b/, "Petrov's").replace(/\bAlekhines\b/, "Alekhine's").replace(/\bBirds\b/, "Bird's").replace(/\bOwens\b/, "Owen's").replace(/\bVan t\b/, "Van 't").replace(/\bReti\b/, 'Réti').replace(/\bGrunfeld\b/, 'Grünfeld').replace(/\bCaro Kann\b/, 'Caro-Kann').replace(/\bNimzo Indian\b/, 'Nimzo-Indian').replace(/\bNimzowitsch Larsen\b/, 'Nimzowitsch-Larsen').replace(/\bScandinavian Defense\b.*/, 'Scandinavian Defense').trim();
}
export const SESSION = [[1, 1, '1st'], [2, 3, '2nd, 3rd'], [4, 10, '4 to 10'], [11, 30, '11 to 30'], [31, 60, '31 to 60'], [61, 1e9, 'after 60']];
const bucket = () => ({ n: 0, x: 0 }), slim = g => ({ id: g.id, s: g.s, opp: g.opp, or: g.or, r: g.r, end: g.end, how: g.how, tc: g.tc, site: g.site }), short = (g, v) => ({ v, id: g.id, opp: g.opp, or: g.or, end: g.end }), whole = (g, v) => ({ ...short(g, v), c: g.c, san: g.init ? null : g.san }); // whole: with its moves, to be shown on a board

// one speed (or one time control of it). all: every game of the player in order, so a session counts all of them
function part(L, order) {
  const o = { n: L.length, w: 0, d: 0, l: 0, win: {}, loss: {}, hour: Array.from({ length: 24 }, bucket), week: Array.from({ length: 7 }, bucket), ses: SESSION.map(bucket), rec: {} }, R = o.rec, op = { w: {}, b: {} }, foes = {}, days = {}; let run = [], best = [];
  for (const g of L) {
    const k = g.s === 1 ? 'w' : g.s === 0 ? 'l' : 'd', end = HOW[g.how] || 'other', t = new Date(g.end * 1000), day = dayOf(g.end); o[k]++; if (k === 'w') o.win[end] = (o.win[end] || 0) + 1; else if (k === 'l') o.loss[end] = (o.loss[end] || 0) + 1;
    if (g.rated !== false && g.r && g.or) { const x = g.s - expected(g); for (const b of [o.hour[t.getHours()], o.week[(t.getDay() + 6) % 7], o.ses[SESSION.findIndex(([a, z]) => order.get(g) >= a && order.get(g) <= z)]]) if (b) { b.n++; b.x += x; } }
    if (k === 'w') { run.push(g); if (run.length > best.length) best = run.slice(); } else run = [];
    if (k === 'w' && g.rated !== false && g.or && (!R.foe || g.or > R.foe.v)) R.foe = whole(g, g.or);
    if (k === 'w' && end === 'mate' && !g.init && moves(g) > 3 && (!R.mate || moves(g) < R.mate.v)) R.mate = whole(g, moves(g));
    if (k === 'w' && (end === 'mate' || end === 'time')) { const c = lastClock(g); if (c != null && c > 0 && (!R.close || c < R.close.v || (c === R.close.v && g.or > R.close.or))) R.close = { ...whole(g, c), how: end }; }
    if ((g.san || []).length > 1 && (!R.long || moves(g) > R.long.v)) R.long = short(g, moves(g));
    (days[day] ||= { n: 0, w: 0, l: 0 }).n++; if (k !== 'd') days[day][k]++;
    const name = opening(g.eco); if (name && !g.init) { const q = (op[g.c][name] ||= { name, n: 0, w: 0, d: 0, l: 0, x: 0 }); q.n++; q[k]++; if (g.r && g.or) q.x += g.s - expected(g); }
    if (g.opp) { const q = (foes[g.opp.toLowerCase()] ||= { opp: g.opp, n: 0, w: 0, d: 0, l: 0 }); q.n++; q[k]++; q.or = g.or; q.end = g.end; q.tc = g.tc; }
  }
  if (best.length > 1) R.run = { v: best.length, id: best.at(-1).id, end: best.at(-1).end, opp: '' }; const busy = Object.entries(days).sort((a, b) => b[1].n - a[1].n)[0]; if (busy) R.day = { v: busy[1].n, day: +busy[0], w: busy[1].w, l: busy[1].l };
  const top = c => Object.values(op[c]).sort((a, b) => b.n - a.n).slice(0, 6).map(q => ({ ...q, x: +q.x.toFixed(2) })); o.open = { w: top('w'), b: top('b') }; o.foes = Object.values(foes).filter(q => q.n > 2).sort((a, b) => b.n - a.n || b.end - a.end).slice(0, 30);
  // against the player's own average, so a rating that is still climbing does not colour every bar
  const all = o.week.reduce((a, b) => ({ n: a.n + b.n, x: a.x + b.x }), bucket()), m = all.n ? all.x / all.n : 0; for (const b of [...o.hour, ...o.week, ...o.ses]) b.x = +(b.x - m * b.n).toFixed(2); return o;
}
// rating at the end of every day that had games
function road(L) { const D = []; for (const g of L) { if (g.rated === false || !g.r) continue; const d = dayOf(g.end), x = D.at(-1); if (x && x[0] === d) { x[1] = g.r; x[2]++; } else D.push([d, g.r, 1]); } return D; }

export function study(games) {
  const G = games.filter(g => g.s != null && ['bullet', 'blitz', 'rapid'].includes(g.cls)).sort((a, b) => a.end - b.end), order = new Map(); let k = 0, last = 0; for (const g of G) { k = g.end - last > 3600 + baseOf(g.tc) * 2 ? 1 : k + 1; last = g.end; order.set(g, k); }
  const by = {}; for (const g of G) (by[g.cls] ||= []).push(g); const S = { v: VERSION, at: Date.now(), n: G.length, since: G.length ? G[0].end : 0, last: G.slice(-64).map(slim), road: {}, part: {}, keys: [] };
  for (const [c, L] of Object.entries(by).sort((a, b) => b[1].length - a[1].length)) { S.road[c] = road(L); S.part[c] = part(L, order); S.keys.push(c); const tcs = {}; for (const g of L) (tcs[g.tc] ||= []).push(g); const T = Object.entries(tcs).filter(([, l]) => l.length >= 40).sort((a, b) => b[1].length - a[1].length); if (T.length > 1) for (const [tc, l] of T.slice(0, 3)) { S.part[c + ':' + tc] = part(l, order); S.keys.push(c + ':' + tc); } }
  return S;
}

// ---------- what may be said out loud ----------
const mean = b => (b.n ? b.x / b.n : 0), z = b => (b.n ? b.x / b.n / (.5 / Math.sqrt(b.n)) : 0), add = L => L.reduce((a, b) => ({ n: a.n + b.n, x: a.x + b.x }), { n: 0, x: 0 });
export const strong = (b, lim = 1.6) => b.n >= 30 && Math.abs(z(b)) >= lim, per100 = b => Math.round(mean(b) * 100);
// the best and the worst three hours in a row. 24 of them are compared, so a difference has to be clear before it is named
export function hoursSay(H) { const W = H.map((_, i) => ({ i, b: add([H[i], H[(i + 1) % 24], H[(i + 2) % 24]]) })).filter(w => w.b.n >= 60), sure = 2.7, up = W.slice().sort((a, b) => z(b.b) - z(a.b))[0], down = W.slice().sort((a, b) => z(a.b) - z(b.b))[0]; return { up: up && z(up.b) >= sure ? up : null, down: down && z(down.b) <= -sure ? down : null }; }
// the first game of a sitting against all the others, and the long tail
export function sessionSay(P) { const rest = add(P.ses.slice(1)), cold = { n: P.ses[0].n, x: P.ses[0].x - (rest.n ? rest.x / rest.n * P.ses[0].n : 0) }, before = add(P.ses.slice(0, 5)), late = { n: P.ses[5].n, x: P.ses[5].x - (before.n ? before.x / before.n * P.ses[5].n : 0) }; return { cold: cold.n >= 40 && z(cold) <= -1.65 ? cold : null, late: late.n >= 80 && z(late) <= -2 ? late : null }; }
