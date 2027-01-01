// Hypechess — a game with side lines: the moves as a tree (AGPL-3.0-or-later)
// A node is the position after a move: { san, uci, fen, last, ply, up, kids }. The first of the kids is the way the game went, the others are what you tried.
// ply counts half-moves as in the move numbers: after 1. e4 it is 1.
import { Chess, START } from './chesslib.js';

let ID = 0;
export const root = (fen = START) => { const f = fen.split(' '); return { id: ++ID, fen, ply: (Math.max(1, +f[5] || 1) - 1) * 2 + (f[1] === 'b' ? 1 : 0), kids: [], up: null, last: null }; };
const uciOf = m => m.from + m.to + (m.promotion || '');
export const play = (n, m) => { const c = new Chess(n.fen); try { return { m: /^[a-h][1-8][a-h][1-8][qrbn]?$/.test(m) ? c.move({ from: m.slice(0, 2), to: m.slice(2, 4), promotion: m[4] || 'q' }) : c.move(m), fen: c.fen() }; } catch (e) { return null; } };
// m: 'e2e4' or 'Nf3'. → the node after it (an old one, if that move was there already), or null
export function add(n, m) { const r = play(n, m); if (!r) return null; const uci = uciOf(r.m), old = n.kids.find(k => k.uci === uci); if (old) return old; const k = { id: ++ID, san: r.m.san, uci, fen: r.fen, last: [r.m.from, r.m.to], mv: r.m, ply: n.ply + 1, kids: [], up: n }; n.kids.push(k); return k; }
export const line = n => { const L = [n]; while (n.kids[0]) L.push(n = n.kids[0]); return L; }; // from here to the end of its own line
export const isMain = n => { for (; n.up; n = n.up) if (n.up.kids[0] !== n) return false; return true; };
export const fork = n => { while (n.up && !isMain(n)) n = n.up; return n; }; // where this side line left the game
export const drop = n => { const u = n.up; if (u) u.kids = u.kids.filter(k => k !== n); return u; };
export const number = (n, always = false) => { const p = n.ply - 1; return p % 2 ? (always ? (p >> 1) + 1 + '…' : '') : (p >> 1) + 1 + '.'; };
export const size = n => n.kids.reduce((a, k) => a + 1 + size(k), 0);

// ---------- writing it down ----------
export function toPgn(r, H = {}) {
  const tag = (k, v) => (v ? `[${k} "${String(v).replace(/["\\]/g, '')}"]\n` : ''), head = tag('Event', H.event || 'hypechess analysis') + tag('Site', 'https://hypechess.pro') + tag('White', H.white || '?') + tag('Black', H.black || '?') + tag('Result', H.result || '*') + (r.fen !== START ? tag('SetUp', '1') + tag('FEN', r.fen) : '') + tag('TimeControl', H.tc) + '\n';
  const walk = (n, first) => { const out = []; let k = n.kids[0], again = first; while (k) { out.push([number(k, again).replace('…', '...'), k.san].filter(Boolean).join(' ')); again = false; for (const s of k.up.kids.slice(1)) { out.push('(' + [number(s, true).replace('…', '...'), s.san, walk(s, false)].filter(Boolean).join(' ') + ')'); again = true; } k = k.kids[0]; } return out.join(' '); };
  return head + [walk(r, true), H.result || '*'].filter(Boolean).join(' ') + '\n';
}
