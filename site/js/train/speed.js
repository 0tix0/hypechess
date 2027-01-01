// hypechess — mouse speed: which moves come next, and what is remembered (AGPL-3.0-or-later)
// A round is thirty seconds of moves taken from real games, in the order they were played, always from the same side of the board.
// Every move is timed against what its distance should take. Directions and lengths you are slow at come up more often; nothing on the page says so.
import { kv } from '../util.js';
import { S, loadUser } from '../data.js';
import { open } from '../who.js';
import { Chess } from '../chesslib.js';

export const SECONDS = 30, RUN = 14; // RUN: moves in a row from one game
const KEY = 'train:_mouse', blank = () => ({ v: 1, rounds: [], ways: {} }); // ways: kind of move → [how slow next to the others, times seen]
export const load = async () => ({ ...blank(), ...(await kv.get(KEY, null)) });
export const save = T => { T.rounds = T.rounds.slice(-400); return kv.set(KEY, T); };
export const best = T => T.rounds.reduce((a, r) => Math.max(a, r.n), 0);

const X = s => s.charCodeAt(0) - 97, Y = s => +s[1] - 1, far = (a, b) => Math.hypot(X(a) - X(b), Y(a) - Y(b));
// the direction as the hand sees it (eight of them), and short or long
export function way(from, to, side) { const f = side === 'w' ? 1 : -1, a = Math.round(Math.atan2((Y(to) - Y(from)) * f, (X(to) - X(from)) * f) / (Math.PI / 4)); return ((a + 8) % 8) + (far(from, to) > 2.9 ? 'l' : 's'); }
// milliseconds a hand needs: to the piece, then to its square (Fitts's law)
export const par = (last, from, to) => 180 + 130 * Math.log2(1 + (last ? far(last, from) : 3)) + 130 * Math.log2(1 + far(from, to));
export function learn(T, k, ratio) { const [v, n] = T.ways[k] || [1, 0], x = Math.max(.4, Math.min(3, ratio)); T.ways[k] = [+(v + (x - v) * Math.max(.06, 1 / (n + 2))).toFixed(3), n + 1]; }
const slow = (T, k) => { const all = Object.values(T.ways).filter(w => w[1] > 3); if (all.length < 4 || !T.ways[k]) return 0; const mean = all.reduce((a, w) => a + w[0], 0) / all.length, [v, n] = T.ways[k]; return (v / mean - 1) * n / (n + 6); };

// ---------- where the moves come from: your own bullet games, else some fast games that come with the site ----------
let games = null, whose = null;
export async function source(id) {
  if (games && whose === id) return games; let L = [];
  if (id) { open(id); await loadUser({ sync: false }).catch(() => {}); L = S.games.filter(g => g.cls === 'bullet' && !g.init && g.san && g.san.length >= 50).slice(-600).map(g => [g.c, g.san]); }
  if (L.length < 10) { const r = await fetch('/data/moves.json'); if (!r.ok) throw new Error('The moves could not be loaded. Check your connection.'); L = (await r.json()).map(([c, s]) => [c, s.split(' ')]); }
  whose = id; return (games = L);
}
// one run of moves: [{ fen, from, to, san }], each fen with the answer already on the board
export function cut([side, san], at) {
  const ch = new Chess(), out = []; try {
    for (let i = 0; i < san.length && out.length < RUN; i++) { const before = ch.fen(), turn = ch.turn(), m = ch.move(san[i]); if (i >= at && turn === side) { if (m.promotion && m.promotion !== 'q') break; out.push({ fen: before, from: m.from, to: m.to, san: m.san, side }); } }
  } catch (e) { return []; } return out;
}
// the next run: of eight, the one with most of what this hand is slow at
export function next(L, T, side, rnd = Math.random) {
  let top = null, high = -9;
  for (let i = 0; i < 24 && (i < 8 || !top); i++) {
    const g = L[Math.floor(rnd() * L.length)]; if (g[0] !== side) continue; const run = cut(g, 6 + Math.floor(rnd() * Math.max(1, g[1].length - 2 * RUN - 6))); if (run.length < 6) continue;
    const v = run.reduce((a, m) => a + slow(T, way(m.from, m.to, side)), 0) / run.length + .04 * rnd(); if (v > high) { high = v; top = run; }
  } return top;
}
