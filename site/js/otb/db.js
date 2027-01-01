// hypechess — reading the tournament database (site/otb, written by tools/otb/pack.mjs) (AGPL-3.0-or-later)
// The games come from the official Lichess broadcasts, CC BY-SA 4.0. Everything is a small packed file that is fetched when it is needed.
import { Mini } from './codec.js';
const BASE = '/otb/', HAD = new Map(), MAX = 120;
// every build of the database has a stamp, and its files are asked for with it: files of two builds never get mixed
async function bytes(p) { const { v } = await index(), r = await fetch(BASE + p + '?v=' + (v || 0)); if (r.status === 404 || /html/.test(r.headers.get('content-type') || '')) return null; if (!r.ok) throw new Error('The database did not answer. Try again in a moment.'); return new Uint8Array(await new Response(r.body.pipeThrough(new DecompressionStream('gzip'))).arrayBuffer()); }
// the last files that were read stay in memory; a failed one is asked for again
function file(p, make) { let x = HAD.get(p); if (x) { HAD.delete(p); HAD.set(p, x); return x; } x = bytes(p).then(b => b && make(b)); HAD.set(p, x); x.catch(() => HAD.delete(p)); if (HAD.size > MAX) HAD.delete(HAD.keys().next().value); return x; }
const box = b => { const n = new DataView(b.buffer).getUint32(0, true); return { m: JSON.parse(new TextDecoder().decode(b.subarray(4, 4 + n))), bin: b.subarray(4 + n) }; };
let about = null; export const index = () => about ||= fetch(BASE + 'index.json', { cache: 'no-cache' }).then(r => r.json()).catch(e => { about = null; throw e; });
export const RESULT = ['*', '1-0', '0-1', '½-½'], SPEED = ['Classical', 'Rapid', 'Blitz'];
export const plain = s => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/ø/g, 'o').replace(/ł/g, 'l').replace(/ß/g, 'ss').replace(/æ/g, 'ae').replace(/đ/g, 'd').replace(/[^a-z0-9\u0400-\u04ff]+/g, ' ').trim();
export const dayOf = d => (d > 1e7 ? { y: Math.floor(d / 1e4), m: Math.floor(d / 100) % 100, d: d % 100 } : null);

// ---------- people ----------
export async function find(text, most = 12) {
  const q = plain(text).split(' ').filter(Boolean), key = q.filter(w => w.length > 1).sort((a, b) => b.length - a.length)[0]; if (!key) return [];
  const D = await file(`n/${[...key.slice(0, 2)].map(c => c.charCodeAt(0).toString(16)).join('-')}.bin`, b => { const { m } = box(b); m.p = m.n.map(plain); return m; }); if (!D) return []; const out = [];
  for (let i = 0; i < D.i.length && out.length < 200; i++) { const w = D.p[i].split(' '); if (q.every(x => w.some(y => y.startsWith(x)))) out.push({ id: D.i[i], name: D.n[i], title: D.t[i], elo: D.r[i], n: D.c[i], fide: D.f[i], sure: q.every(x => w.includes(x)) }); }
  return out.sort((a, b) => b.sure - a.sure || (b.n >= 5) - (a.n >= 5) || b.elo - a.elo || b.n - a.n).slice(0, most);
}
// one player with all games, newest first: { id, name, title, fide, elo, top, games: [{ g, c: 'w' | 'b', opp, or, s: 1 | .5 | 0 | null, d, ev, k, early }] }
export async function player(id) {
  const { shards, early } = await index(), X = await file(`p/${id % shards}.bin`, box); if (!X) return null; let at = 0, p = null; for (const x of X.m.p) { if (x.i === id) { p = x; break; } at += x.g.length; } if (!p) return null; let day = 0;
  return { id, name: p.n, title: p.t, fide: p.f, elo: p.r, top: p.top, games: p.g.map((g, j) => { day -= p.d[j]; const c = p.c[j] === '0' ? 'w' : 'b', r = +p.s[j], e = X.bin.subarray((at + j) * early, (at + j + 1) * early), end = e.indexOf(255); return { g, c, opp: X.m.op[p.o[j]], or: p.or[j], s: r === 0 ? null : r === 3 ? .5 : (r === 1) === (c === 'w') ? 1 : 0, d: day, ev: X.m.ev[p.e[j]], k: +p.k[j], early: end < 0 ? e : e.subarray(0, end) }; }) };
}

// ---------- games ----------
export async function game(g) {
  const { block } = await index(), X = await file(`g/${Math.floor(g / block)}.bin`, b => { const x = box(b); let at = 0; x.at = x.m.l.map(l => (at += l) - l); return x; }); const i = g % block, m = X && X.m; if (!m || m.l[i] == null) return null; const w = m.who[m.w[i]], b = m.who[m.b[i]];
  return { g, white: { id: w[0], name: w[1], title: w[2], elo: m.we[i] }, black: { id: b[0], name: b[1], title: b[2], elo: m.be[i] }, r: m.r[i], d: m.d[i], ev: m.ev[m.e[i]], rd: m.rd[m.o[i]], k: m.s[i], code: X.bin.subarray(X.at[i], X.at[i] + m.l[i]) };
}
export const sanOf = code => { const M = new Mini(), out = []; for (const c of code) { const m = M.read(c); if (m < 0) break; out.push(M.name(m)); M.play(m); } return out; };
export const games = async L => (await Promise.all(L.map(g => game(g).catch(() => null)))).filter(Boolean);

// ---------- positions ----------
const vi = (b, o) => { let x = 0, s = 0, c; do { c = b[o.i++]; x |= (c & 127) << s; s += 7; } while (c & 128); return x >>> 0; };
// what was played here in all the games, or null when fewer than four came by. moves: [{ m, n, w, b, d, elo, g }], g: all of them when there are fewer than four. best: the strongest games
async function at(M) {
  const [a, h] = M.key(), b = await file(`e/${a & 4095}.bin`, x => x); if (!b) return null; const D = new DataView(b.buffer), n = D.getUint32(0, true), o = { i: 4 + 4 * n };
  for (let i = 0; i < n; i++) { const mine = D.getUint32(4 + 4 * i, true) === h, moves = []; for (let k = vi(b, o); k > 0; k--) { const c = b[o.i++], x = { c, n: vi(b, o), g: [] }; if (x.n < 4) { let p = 0; for (let j = 0; j < x.n; j++) x.g.push(p += vi(b, o)); } else { x.w = vi(b, o); x.b = vi(b, o); x.elo = 800 + 8 * b[o.i++]; } moves.push(x); } const best = []; let p = 0; for (let k = b[o.i++]; k > 0; k--) best.push(p += vi(b, o)); if (!mine) continue; for (const x of moves) x.m = M.placed(x.c); return { moves: moves.filter(x => x.m >= 0), best, n: moves.reduce((s, x) => s + x.n, 0) }; }
  return null;
}
const tally = (mv, m, r, elo) => { let x = mv.get(m); if (!x) mv.set(m, x = { m, n: 0, w: 0, b: 0, e: 0, g: [] }); x.n++; if (r === 1) x.w++; if (r === 2) x.b++; x.e += elo; return x; };
// path: the moves from the start as 'e2e4' …, so that even a position only one game reached can be followed back to that game
export async function explore(path) {
  const S = [new Mini()], codes = []; for (const u of path) { const M = new Mini().copy(S.at(-1)), n = M.gen(); let m = -1; for (let i = 0; i < n; i++) { const x = M.read(i); if (M.uci(x) === u) { m = x; break; } } if (m < 0) return null; codes.push(m); S.push(M.play(m)); }
  const M = S.at(-1), here = await at(M), mv = new Map(); let few = null;
  if (here) { const rare = await games(here.moves.filter(x => x.n < 4).slice(0, 8).flatMap(x => x.g)), by = new Map(rare.map(x => [x.g, x])); for (const x of here.moves) if (x.n < 4) { const L = x.g.map(g => by.get(g)).filter(Boolean); if (L.length) { x.w = L.filter(y => y.r === 1).length; x.b = L.filter(y => y.r === 2).length; const e = L.map(mean).filter(Boolean); x.elo = e.length ? e.reduce((p, q) => p + q, 0) / e.length : 0; } }
    return { n: here.n, moves: here.moves.map(x => ({ ...x, uci: M.uci(x.m), san: M.name(x.m), d: x.w == null ? null : x.n - x.w - x.b })), best: (await games([...new Set([...here.best, ...here.moves.filter(x => x.n < 4).flatMap(x => x.g)])].sort((a, b) => a - b).slice(0, 8))) }; }
  for (let i = S.length - 2; i >= 0 && !few; i--) { const r = await at(S[i]); if (r) { const x = r.moves.find(y => y.m === codes[i]); few = x ? (x.n < 4 ? x.g : [...new Set([...r.best, ...x.g])]) : []; } } if (!few || !few.length) return { n: 0, moves: [], best: [] };
  const L = await games(few), key = M.key().join(), T = new Mini(), best = []; for (const g of L) { T.reset(); for (let i = 0; i <= g.code.length; i++) { if (T.key().join() === key) { best.push(g); if (i < g.code.length) tally(mv, T.read(g.code[i]), g.r, mean(g)); break; } if (i < g.code.length) T.play(T.read(g.code[i])); } }
  return { n: best.length, moves: [...mv.values()].sort((a, b) => b.n - a.n).map(x => ({ ...x, d: x.n - x.w - x.b, elo: x.e / x.n, uci: M.uci(x.m), san: M.name(x.m) })), best };
}
// only which moves were played here and how often, without any games: quick enough to ask for a whole file
export async function played(path) { const M = new Mini(); for (const u of path) { const n = M.gen(); let m = -1; for (let i = 0; i < n; i++) if (M.uci(M.read(i)) === u) { m = M.read(i); break; } if (m < 0) return null; M.play(m); } const r = await at(M); return r ? { n: r.n, moves: r.moves.map(x => ({ uci: M.uci(x.m), san: M.name(x.m), n: x.n })) } : { n: 0, moves: [] }; }
const mean = g => (g.white.elo && g.black.elo ? (g.white.elo + g.black.elo) / 2 : g.white.elo || g.black.elo);
