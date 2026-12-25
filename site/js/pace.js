// Hypechess — where the clock goes: a player's real bullet games against 533,000 others (AGPL-3.0-or-later)
// Everything here reads only moves and clock times, no engine, so a thousand games take a moment.
// data/pace.json: how long players of each rating take, by kind of move, measured on real rated chess.com games
// (177,000 of 30 seconds, 357,000 of 1 minute; tools/pace has the programs). One rating scale for real games and for training.
let T = null; export const loadPace = () => (T ||= fetch('/data/pace.json').then(r => { if (!r.ok) throw 0; return r.json(); }).catch(() => { T = null; throw new Error('Could not load the speed table. Check your connection.'); }));

// ---------- the five parts of a bullet clock ----------
export const STAGES = {
  open: { path: 'opening', name: 'Opening', what: 'your first eight moves' },
  ans: { path: 'answers', name: 'Reaction time', short: 'Reactions', what: 'when they take, check or attack' },
  mid: { path: 'middlegame', name: 'Middlegame', what: 'moves where nothing is forced' },
  won: { path: 'winning', name: 'Winning positions', short: 'Winning', what: 'when you are a rook or more up' },
  low: { path: 'scramble', name: 'Time scramble', what: 'a sixth of your clock left' },
};
export const KEYS = Object.keys(STAGES), stageOf = path => KEYS.find(k => STAGES[k].path === path) || null;
// how often each kind of move comes up after the opening, the same for everyone, so a different style of game doesn't look like a different speed
const MIX = { ans: { take: .085, check: .045, threat: .121 }, mid: { free: .04, end: .122, quiet: .301 }, won: { won: 1 } }, GAME = { ans: 6.9, mid: 12.8, won: 2.3 }; // moves in a 30-move game

// ---------- the table ----------
const at = (R, row, r) => { r = Math.max(R[0], Math.min(R.at(-1), r)); const i = Math.min(R.length - 2, Math.floor((r - R[0]) / (R[1] - R[0]))), f = (r - R[i]) / (R[i + 1] - R[i]); return row[i] * (1 - f) + row[i + 1] * f; };
export const norm = (P, base, kind, r) => at(P.r, P[base][kind], r); // seconds a player of this rating takes for one move of this kind ('open': all eight)
export const stageNorm = (P, base, k, r) => (k === 'open' || k === 'low' ? norm(P, base, k, r) : Object.entries(MIX[k]).reduce((a, [q, w]) => a + w * norm(P, base, q, r), 0) / Object.values(MIX[k]).reduce((a, b) => a + b, 0));
// the rating whose f(r) is v; f falls as rating rises. Past the ends of the table it goes on a little and stops
export function invert(f, v) { let lo = 400, hi = 3000; const g = r => (r < 600 ? f(600) + (600 - r) * (f(600) - f(800)) / 200 : r > 2800 ? f(2800) - (r - 2800) * (f(2600) - f(2800)) / 200 : f(r)); if (v >= g(lo)) return lo; if (v <= g(hi)) return hi; for (let i = 0; i < 30; i++) { const m = (lo + hi) / 2; if (g(m) > v) lo = m; else hi = m; } return Math.round((lo + hi) / 2); }
export const baseFor = tc => { const b = parseInt(tc, 10); return !/\+[1-9]/.test(String(tc)) && b === 30 ? 30 : !/\+[1-9]/.test(String(tc)) && b === 60 ? 60 : 0; };

// ---------- a small fast board: 64 squares, + white, - black, 1 pawn … 6 king ----------
const VAL = [0, 1, 3, 3, 5, 9, 100], LET = { N: 2, B: 3, R: 4, Q: 5, K: 6 }, KN = [[1, 2], [2, 1], [-1, 2], [-2, 1], [1, -2], [2, -1], [-1, -2], [-2, -1]];
export const fresh = () => { const s = new Int8Array(64); [4, 2, 3, 5, 6, 3, 2, 4].forEach((p, i) => { s[i] = p; s[8 + i] = 1; s[48 + i] = -1; s[56 + i] = -p; }); return s; };
export const sqn = q => 'abcdefgh'[q & 7] + ((q >> 3) + 1);
function lva(s, sq, c) { // the least valuable piece of side c that attacks sq
  const x = sq & 7, y = sq >> 3; let b = -1, v = 1000; const Y0 = y - c; if (Y0 >= 0 && Y0 < 8) { if (x > 0 && s[Y0 * 8 + x - 1] === c) return Y0 * 8 + x - 1; if (x < 7 && s[Y0 * 8 + x + 1] === c) return Y0 * 8 + x + 1; }
  for (const [a, d] of KN) { const X = x + a, Y = y + d; if (X >= 0 && X < 8 && Y >= 0 && Y < 8 && s[Y * 8 + X] === c * 2) return Y * 8 + X; }
  for (let dx = -1; dx < 2; dx++) for (let dy = -1; dy < 2; dy++) { if (!dx && !dy) continue; let X = x + dx, Y = y + dy, n = 1; while (X >= 0 && X < 8 && Y >= 0 && Y < 8) { const p = s[Y * 8 + X]; if (p) { if (p * c > 0) { const a = Math.abs(p), diag = dx && dy; if ((a === 5 || (a === 3 && diag) || (a === 4 && !diag) || (a === 6 && n === 1)) && VAL[a] < v) { v = VAL[a]; b = Y * 8 + X; } } break; } X += dx; Y += dy; n++; } }
  return b;
}
export function seeAt(s0, sq, c) { // what side c wins on sq if both take in the best order
  let a = lva(s0, sq, c); if (a < 0 || !s0[sq]) return 0; const s = s0.slice(), g = [VAL[Math.abs(s[sq])]]; let cur = VAL[Math.abs(s[a])], side = -c, n = 1; s[sq] = s[a]; s[a] = 0;
  while (n < 30) { const q = lva(s, sq, side); if (q < 0) break; if (cur >= 100) { n--; break; } g[n] = cur - g[n - 1]; cur = VAL[Math.abs(s[q])]; s[sq] = s[q]; s[q] = 0; side = -side; n++; }
  if (n <= 0) return 0; while (--n) g[n - 1] = -Math.max(-g[n - 1], g[n]); return g[0];
}
export function bestTake(s, c) { let b = 0; for (let q = 0; q < 64; q++) if (s[q] * c < 0 && s[q] !== -6 * c) { const v = seeAt(s, q, c); if (v > b) b = v; } return b; }
const checked = (s, c) => { const k = s.indexOf(6 * c); return k >= 0 && lva(s, k, -c) >= 0; };
const material = s => { let m = 0; for (const p of s) if (p && p !== 6 && p !== -6) m += (p > 0 ? 1 : -1) * VAL[Math.abs(p)]; return m; };
// play one move written in SAN; returns { a, z, pr, cap } or null when it makes no sense here
export function step(s, san, c) {
  const t = san.replace(/[+#!?]/g, ''); if (t[0] === 'O') { const r = c > 0 ? 0 : 56, long = t.length > 3, a = r + 4, z = r + (long ? 2 : 6); if (s[a] !== 6 * c) return null; s[z] = 6 * c; s[a] = 0; s[r + (long ? 3 : 5)] = 4 * c; s[r + (long ? 0 : 7)] = 0; return { a, z, pr: '', cap: 0 }; }
  const eq = t.indexOf('='), body = eq > 0 ? t.slice(0, eq) : t, pr = eq > 0 ? LET[t[eq + 1]] : 0, z = body.charCodeAt(body.length - 2) - 97 + 8 * (body.charCodeAt(body.length - 1) - 49), type = LET[body[0]] || 1; if (!(z >= 0 && z < 64)) return null; let a = -1, cap = Math.abs(s[z]);
  if (type === 1) { if (body.includes('x')) { a = (z >> 3) * 8 - 8 * c + body.charCodeAt(0) - 97; if (!cap) { s[z - 8 * c] = 0; cap = 1; } } else { a = z - 8 * c; if (s[a] !== c) a -= 8 * c; } if (s[a] !== c) return null; }
  else { const hint = body.slice(1, -2).replace('x', ''), L = [], x = z & 7, y = z >> 3, add = q => { if (hint && ![...hint].every(h => (h > '9' ? h.charCodeAt(0) - 97 === (q & 7) : h.charCodeAt(0) - 49 === q >> 3))) return; L.push(q); };
    if (type === 2) { for (const [p, d] of KN) { const X = x + p, Y = y + d; if (X >= 0 && X < 8 && Y >= 0 && Y < 8 && s[Y * 8 + X] === 2 * c) add(Y * 8 + X); } }
    else for (let dx = -1; dx < 2; dx++) for (let dy = -1; dy < 2; dy++) { if ((!dx && !dy) || (type === 3 && !(dx && dy)) || (type === 4 && dx && dy)) continue; let X = x + dx, Y = y + dy, n = 1; while (X >= 0 && X < 8 && Y >= 0 && Y < 8) { const p = s[Y * 8 + X]; if (p) { if (p === type * c && (type < 6 || n === 1)) add(Y * 8 + X); break; } X += dx; Y += dy; n++; } }
    if (!L.length) return null; a = L[0]; if (L.length > 1) for (const q of L) { const u = s.slice(); u[z] = u[q]; u[q] = 0; if (!checked(u, c)) { a = q; break; } } }
  s[z] = pr ? pr * c : s[a]; s[a] = 0; return { a, z, pr: pr ? 'nbrq'[pr - 2] : '', cap };
}
export const uciOf = m => sqn(m.a) + sqn(m.z) + m.pr;

// ---------- one game: how long each of my moves took, and what kind of move it was ----------
export function readGame(g, base, on) {
  const s = fresh(), mine = g.c === 'w' ? 0 : 1, C = mine ? -1 : 1; let last = [base, base], cap = 0, to = -1, best = 0;
  for (let i = 0; i < g.san.length; i++) {
    const c = i & 1 ? -1 : 1, k = i & 1, clk = g.clk[i]; let info = null;
    if (k === mine) {
      if (clk == null) return best; const t = Math.max(0, last[k] - clk), left = last[k], n = (i >> 1) + 1, bal = material(s) * c, chk = checked(s, c), danger = bestTake(s, -c), free = bestTake(s, c);
      info = { i, n, t, left, opp: last[1 - k], bal, chk, danger, free, take: false, kind: '' }; if (bal > best) best = bal; let men = 0; for (const p of s) { const a = Math.abs(p); if (a > 1 && a < 6) men++; } info.men = men; info.cap = cap; info.to = to;
    }
    const m = step(s, g.san[i], c); if (!m) return best;
    if (info) { info.take = info.cap > 0 && m.z === info.to && m.cap > 0; info.kind = info.left < base / 6 ? 'low' : info.n <= 8 ? 'open' : info.take ? 'take' : info.chk ? 'check' : info.danger >= 2 ? 'threat' : info.free >= 2 ? 'free' : info.bal >= 5 ? 'won' : info.men <= 5 ? 'end' : 'quiet'; info.clk = clk; info.hung = info.n > 4 ? bestTake(s, -c) : 0; info.hung = info.hung >= 3 && info.hung > (m.cap ? VAL[m.cap] : 0) ? info.hung : 0; on(info, m, s); }
    if (clk != null) last[k] = clk; cap = m.cap; to = m.z;
  }
  return best;
}
export const fits = (g, base) => baseFor(g.tc) === base && !g.init && g.clk && g.san && g.san.length >= 12;
// many games → { n, stages: { open: { v: seconds, r: rating }, … }, … }
export function measure(P, games, base) {
  const G = games.filter(g => fits(g, base)), S = {}, add = (k, t) => { const c = S[k] ||= [0, 0]; c[0]++; c[1] += t; }; let o8 = [0, 0], lost = 0, threw = 0, thrownTime = 0, flag = 0, frz = 0, frzT = 0, all = 0, n = 0, R = 0, hung = 0, hn = 0;
  for (const g of G) {
    const up = readGame(g, base, x => { add(x.kind, x.t); if (x.n > 4) { hn++; if (x.hung) hung++; } if (x.n > 2) { n++; all += x.t; if (x.t >= base * .05) { frz++; frzT += x.t; } } if (x.n === 8) { o8[0]++; o8[1] += base - x.clk; } });
    R += g.r || 0; if (g.s === 0) { lost++; if (g.how === 'timeout') flag++; if (up >= 5) { threw++; if (g.how === 'timeout') thrownTime++; } }
  }
  if (!G.length) return null; const r = R / G.length, st = {};
  for (const k of KEYS) {
    let v = null, c = 0; if (k === 'open') { c = o8[0]; if (c >= 5) v = o8[1] / c; } else if (k === 'low') { c = S.low ? S.low[0] : 0; if (c >= 15) v = S.low[1] / c; }
    else { let w = 0, a = 0; for (const [q, p] of Object.entries(MIX[k])) { const z = S[q]; if (z) c += z[0]; if (z && z[0] >= 8) { a += p * (z[1] / z[0] - norm(P, base, q, r)); w += p; } } if (w && c >= 15) v = stageNorm(P, base, k, r) + a / w; }
    st[k] = v == null ? null : { v, n: c, r: invert(x => stageNorm(P, base, k, x), v) };
  }
  st.hang = hn < 60 ? null : { v: 30 * hung / hn, n: hung, r: invert(x => norm(P, base, 'hang', x), 30 * hung / hn) };
  return { n: G.length, r: Math.round(r), base, stages: st, lost, threw, thrownTime, flag, frz: n ? 30 * frz / n : 0, frzShare: all ? frzT / all : 0 };
}
// seconds used in a normal 30-move game, part by part, at these speeds
export const budget = (P, base, v) => ({ open: v('open'), ans: GAME.ans * v('ans'), mid: GAME.mid * v('mid'), won: GAME.won * v('won') });

// what every part costs you in a 30-move game against a player rated `goal`, all in seconds: a hung piece counts at the time you would need to make up for it
export function leaks(P, M, goal) {
  const b = M.base, S = M.stages, out = [], at1 = (k, r) => (k === 'hang' ? norm(P, b, 'hang', r) : stageNorm(P, b, k, r));
  for (const k of [...KEYS, 'hang']) { const s = S[k]; if (!s) continue; const g = at1(k, goal), sec = k === 'open' ? s.v - g : k === 'low' ? .6 * b / 6 * (1 - g / s.v) : k === 'hang' ? (s.v - g) * 3 * norm(P, b, 'pawn', M.r) : GAME[k] * (s.v - g); out.push({ k, v: s.v, r: s.r, g, sec }); }
  return out.sort((x, y) => y.sec - x.sec);
}

// ---------- the moves you froze on: real positions from your own games, to play again at speed ----------
export function freezes(games, base, { want = 60, months = 6 } = {}) {
  const out = [], since = Date.now() / 1000 - months * 30 * 86400; for (const g of games) { if (!fits(g, base) || g.end < since) continue; let b = null;
    readGame(g, base, x => { if (x.n < 7 || x.n > 32 || x.t < base * .06 || x.left < base * .28 || Math.abs(x.bal) > 4 || x.i < 2) return; if (!b || x.t > b.t) b = { gid: String(g.id), ply: x.i, t: +x.t.toFixed(1), c: g.c, opp: g.opp, end: g.end, left: x.left, ol: x.opp, kind: x.kind }; }); if (b) out.push(b); if (out.length >= want) break; }
  return out;
}
// games you lost on time with a rook or more in hand: the last moment you still had time to win it
export function thrown(games, base, { want = 30, months = 9 } = {}) {
  const out = [], since = Date.now() / 1000 - months * 30 * 86400; for (const g of games) { if (!fits(g, base) || g.end < since || g.s !== 0 || g.how !== 'timeout') continue; let b = null;
    readGame(g, base, x => { if (x.n < 10 || x.bal < 5 || x.danger >= 3 || x.chk || x.i < 2 || x.left < base * .13 || x.left > base * .4 || x.opp < base * .08) return; b = { gid: String(g.id), ply: x.i, opp: g.opp, T: +x.left.toFixed(1), O: +Math.min(x.opp, x.left * 1.6).toFixed(1) }; }); if (b) out.push(b); if (out.length >= want) break; }
  return out;
}
// ---------- your opening as you really play it: what they answer, and where you stop to think ----------
export const posKey = (s, c) => s.join('') + c;
export function repertoire(games, base, side) {
  const B = new Map(), G = games.filter(g => g.c === side && g.san && !g.init && /^(15|20|30|60|120|180)\b/.test(String(g.tc))).slice(0, 1200);
  for (const g of G) { const s = fresh(), b0 = parseInt(g.tc, 10), me = side === 'w' ? 0 : 1; let last = b0;
    for (let i = 0; i < Math.min(17, g.san.length); i++) { const c = i & 1 ? -1 : 1, k = posKey(s, c), m = step(s, g.san[i], c); if (!m) break; const e = B.get(k) || B.set(k, { n: 0, m: {}, t: 0, tn: 0 }).get(k), u = uciOf(m); e.n++; e.m[u] = (e.m[u] || 0) + 1; if ((i & 1) === me && g.clk && g.clk[i] != null) { if (b0 === base) { e.t += Math.max(0, last - g.clk[i]); e.tn++; } last = g.clk[i]; } } }
  return { n: G.length, B };
}

// ---------- for training: what kind of moment is this, for the side to move ----------
export function fromFen(fen) { const s = new Int8Array(64); let r = 7, f = 0; for (const c of fen.split(' ')[0]) { if (c === '/') { r--; f = 0; } else if (c > '0' && c < '9') f += +c; else { const u = c.toUpperCase(), p = LET[u] || 1; s[r * 8 + f++] = c === u ? p : -p; } } return s; }
export function momentOf(fen, takenOn = null, playedTo = null) {
  const s = fromFen(fen), c = fen.split(' ')[1] === 'w' ? 1 : -1; if (takenOn && playedTo === takenOn) return 'take'; if (checked(s, c)) return 'check'; if (bestTake(s, -c) >= 2) return 'threat'; if (bestTake(s, c) >= 2) return 'free'; if (material(s) * c >= 5) return 'won';
  let men = 0; for (const p of s) { const a = Math.abs(p); if (a > 1 && a < 6) men++; } return men <= 5 ? 'end' : 'quiet';
}
