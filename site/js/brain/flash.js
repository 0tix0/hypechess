// Hypechess — plays a position on, again and again, the way the two people at the board would (AGPL-3.0-or-later)
// Our own small network (which move, how long they think, who wins), trained on 1.4 million real games with both ratings and both clocks.
// It runs on this device, in a few helpers beside the page (flash-worker.js), and one future takes about a thousandth of a second.
import { Chess } from '../chesslib.js';
export { dec } from './flash-core.js';
const TYPE = { p: 1, n: 2, b: 3, r: 4, q: 5, k: 6 }, sq = s => s.charCodeAt(0) - 97 + (s.charCodeAt(1) - 49) * 8, PR = { q: 1, r: 2, b: 3, n: 4 };
export const enc = u => sq(u) | sq(u.slice(2)) << 6 | (u[4] ? PR[u[4]] : 0) << 12;
// a position as the engine wants it. left, r: { w, b }; t: { w: [last, the one before], b: […] } in seconds; hist: the moves before, newest last (uci)
export function start({ fen, left, r, base, inc = 0, ply = 0, site = 0, t = {}, hist = [], cap = false }) {
  const [b, stm, cr, ep, half] = fen.split(' '), on = new Uint8Array(64); let y = 7, x = 0; for (const c of b) { if (c === '/') { y--; x = 0; } else if (c < '9') x += +c; else { const l = c.toLowerCase(); on[y * 8 + x++] = TYPE[l] + (c === l ? 6 : 0); } } const T = c => { const a = t[c] || []; return [a[0] ?? -1, a[1] ?? -1]; };
  return { on, i: [stm === 'b' ? 1 : 0, (cr.includes('K') ? 1 : 0) | (cr.includes('Q') ? 2 : 0) | (cr.includes('k') ? 4 : 0) | (cr.includes('q') ? 8 : 0), ep === '-' ? -1 : sq(ep), +half || 0, ply, site, hist.length ? enc(hist.at(-1)) : 0, hist.length > 1 ? enc(hist.at(-2)) : 0, cap ? 1 : 0, 0, 0], f: [Math.max(.1, left.w), Math.max(.1, left.b), base, inc, r.w, r.b, ...T('w'), ...T('b')] };
}
// the story of a whole game: what the engine wants to know before every move. g: { moves (uci), clocks (left after each move, seconds), base, inc, r: { w, b }, site, startFen }
export function story(g) {
  const ch = new Chess(g.startFen || undefined), out = [], left = { w: g.base, b: g.base }, t = { w: [], b: [] }, hist = [], fens = [ch.fen()]; let cap = false;
  for (let i = 0; i <= g.moves.length; i++) { out.push({ fen: ch.fen(), left: { ...left }, t: { w: t.w.slice(0, 2), b: t.b.slice(0, 2) }, r: g.r, base: g.base, inc: g.inc || 0, ply: i, site: g.site || 0, hist: hist.slice(-2), cap }); const u = g.moves[i]; if (!u) break; const c = ch.turn(); let m = null; try { m = ch.move({ from: u.slice(0, 2), to: u.slice(2, 4), promotion: u[4] || 'q' }); } catch (e) {} if (!m) break;
    const k = g.clocks && g.clocks[i]; if (k != null) { const s = Math.max(0, left[c] - k + (i > 1 ? g.inc || 0 : 0)); if (i > 1) t[c].unshift(s); left[c] = Math.max(.1, k); } cap = !!m.captured; hist.push(u); fens.push(ch.fen()); } return out;
}
const REASON = ['mate', 'time', 'resign', 'stalemate', 'repetition', 'fifty', 'material', 'long'];
export class Flash {
  constructor(n = 0) { const c = navigator.hardwareConcurrency || 2; this.n = n || Math.max(1, Math.min(4, matchMedia('(pointer: coarse)').matches ? Math.min(2, c - 1) : c - 1)); this.w = []; this.id = 0; this.wait = new Map(); }
  load() { return this.ready ||= Promise.all(Array.from({ length: this.n }, () => this.add())).then(() => this).catch(e => { this.ready = null; throw e; }); }
  add() { const w = new Worker(new URL('./flash-worker.js', import.meta.url), { type: 'module' }); w.onmessage = e => { const m = e.data, f = this.wait.get(m.id); if (f) f(m); }; w.onerror = e => { e.preventDefault(); for (const f of this.wait.values()) f({ error: 'The engine stopped' }); }; this.w.push(w); return this.call(w, 'load'); }
  call(w, t, x = {}) { return new Promise((res, rej) => { const id = ++this.id; this.wait.set(id, m => { if (m.error) { this.wait.delete(id); return rej(new Error(m.error)); } if (m.done) { this.wait.delete(id); res(m.out); } else x.on && x.on(m.out); }); const { on, ...rest } = x; w.postMessage({ id, t, ...rest }); }); }
  // what people like these two do here: [{ uci, p, t }], and win, draw, loss for the side to move. For many positions at once
  async look(list) { await this.load(); return this.call(this.w[0], 'look', { list: list.map(start) }); }
  // the k moves people like them think of first, each played on n times: [{ uci, p, w (how often the side to move wins) }]. Fast enough for a player in time trouble
  async choose(s, k, n, cost, far) { await this.load(); return this.call(this.w[0], 'choose', { s: start(s), k, n, cost, far }); }
  // the next move of one person (their bytes, from learn): { uci, secs, win }
  async play(s, who) { await this.load(); return this.call(this.w[0], 'play', { s: start(s), who }); }
  // somebody's openings, habits and pace, learned from their games in about a second: { who, games, moves }
  async learn(list) { await this.load(); return this.call(this.w[0], 'learn', { list }); }
  // n futures from s. on(games): as they come. first: a move that is played (uci), cost: the seconds it took. Returns a function that stops it
  roll(s, n, on, { first = null, cost = -1, end = null } = {}) {
    let dead = false; const jobs = []; const me = { stop: () => { if (dead) return; dead = true; for (const [w, id] of jobs) { w.postMessage({ t: 'stop', stop: id }); this.wait.delete(id); } } };
    this.load().then(() => { if (dead) return; const S = start(s), k = this.w.length; let open = k; this.w.forEach((w, i) => { const m = Math.floor(n / k) + (i < n % k ? 1 : 0); if (!m) { open--; return; } const p = this.call(w, 'roll', { s: S, n: m, first: first ? enc(first) : 0, cost, on: o => { if (!dead) on(o); } }); jobs.push([w, this.id]); p.then(() => { if (!--open && !dead) end && end(); }, e => { if (!dead) { dead = true; end && end(e); } }); }); }).catch(e => { if (!dead) { dead = true; end && end(e); } }); return me;
  }
  end() { for (const w of this.w) w.terminate(); this.w = []; this.ready = null; this.wait.clear(); }
}
// a batch from the helpers → games: { n, res (2 white wins, 1 draw, 0 black wins), how, left, mv, cs, w }
export function games(o) { const L = []; let a = 0; for (let i = 0; i < o.meta.length; i += 5) { const n = o.meta[i]; L.push({ n, res: o.meta[i + 1], how: REASON[o.meta[i + 2]], left: { w: o.meta[i + 3] / 100, b: o.meta[i + 4] / 100 }, mv: o.mv.subarray(a, a + n), cs: o.cs.subarray(a, a + n), w: o.w.subarray(a, a + n) }); a += n; } return L; }
let one = null; export const Swift = { load: () => (one ||= new Flash(1)).load(), choose: (...a) => (one ||= new Flash(1)).choose(...a) }; // one helper for the computer players
