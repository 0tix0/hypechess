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

// this line becomes the main one, all the way up
export function promote(n) { for (; n.up; n = n.up) { const k = n.up.kids, i = k.indexOf(n); if (i > 0) { k.splice(i, 1); k.unshift(n); } } }
export const pathTo = n => { const L = []; for (; n.up; n = n.up) L.unshift(n); return L; };
export const walk = (n, f) => { f(n); for (const k of n.kids) walk(k, f); };

// ---------- writing it down ----------
// A node may carry text, nags (1 good, 2 mistake, 3 very good, 4 blunder, 5 interesting, 6 dubious, 10 equal, 13 unclear, 14–19 who is better) and shapes (arrows and circles)
export const NAG = { 1: '!', 2: '?', 3: '!!', 4: '??', 5: '!?', 6: '?!', 7: '□', 10: '=', 13: '∞', 14: '⩲', 15: '⩱', 16: '±', 17: '∓', 18: '+−', 19: '−+', 146: 'N' };
const HUE = { green: 'G', red: 'R', blue: 'B', yellow: 'Y' }, EUH = { G: 'green', R: 'red', B: 'blue', Y: 'yellow' };
const words = n => { const S = n.shapes || [], a = S.filter(x => x.dest && x.dest !== x.orig).map(x => (HUE[x.brush] || 'G') + x.orig + x.dest), c = S.filter(x => !x.dest || x.dest === x.orig).map(x => (HUE[x.brush] || 'G') + x.orig), t = [n.text && n.text.replace(/[{}]/g, m => (m === '{' ? '(' : ')')).trim(), c.length && `[%csl ${c.join(',')}]`, a.length && `[%cal ${a.join(',')}]`].filter(Boolean).join(' '); return t ? `{${t}}` : ''; };
export function toPgn(r, H = {}) {
  const tag = (k, v) => (v ? `[${k} "${String(v).replace(/["\\]/g, '')}"]\n` : ''), head = tag('Event', H.event || 'Hypechess analysis') + tag('Site', 'https://hypechess.pro') + tag('Date', H.date) + tag('White', H.white || '?') + tag('Black', H.black || '?') + tag('Result', H.result || '*') + (r.fen !== START ? tag('SetUp', '1') + tag('FEN', r.fen) : '') + tag('TimeControl', H.tc) + '\n';
  const one = (n, num) => [num.replace('…', '...'), n.san, ...(n.nags || []).map(x => '$' + x), words(n)].filter(Boolean).join(' ');
  const run = (n, first) => { const out = []; let k = n.kids[0], again = first; while (k) { out.push(one(k, number(k, again))); again = !!words(k); for (const s of k.up.kids.slice(1)) { out.push('(' + [one(s, number(s, true)), run(s, !!words(s))].filter(Boolean).join(' ') + ')'); again = true; } k = k.kids[0]; } return out.join(' '); };
  return head + [words(r), run(r, true), H.result || '*'].filter(Boolean).join(' ') + '\n';
}
// every game of a PGN, with side lines, comments, signs and arrows → [{ tags, root, cut }]. cut: the move that could not be read, if there was one
export function fromPgn(text) {
  const out = []; let T = {}, r = null, cur = null, stack = [], cut = '', any = false; const begin = () => { if (!r) { let c = null; if (T.FEN) { try { c = new Chess(T.FEN).fen(); } catch (e) { cut = T.FEN; } } r = cur = root(c || START); } };
  const done = () => { if (r && (any || T.FEN)) out.push({ tags: T, root: r, cut }); T = {}; r = cur = null; stack = []; cut = ''; any = false; };
  const re = /^\s*\[(\w+)\s+"((?:[^"\\]|\\.)*)"\]|\{([^}]*)\}|;([^\n]*)|(\()|(\))|\$(\d+)|(1-0|0-1|1\/2-1\/2|\*)(?=\s|$)|([a-hNBRQKO0][^\s(){}$;]*)|([!?]{1,2})/gm; let m, dead = 0;
  while ((m = re.exec(text))) {
    if (m[1]) { if (r) done(); T[m[1]] = m[2].replace(/\\(.)/g, '$1'); continue; }
    if (m[3] != null || m[4] != null) { begin(); if (dead) continue; let t = (m[3] ?? m[4]).replace(/\s+/g, ' '); const S = []; t = t.replace(/\[%c([as])l ([^\]]*)\]/g, (_, k, L) => { for (const x of L.split(',')) { const y = x.trim(); if (y.length > 2) S.push({ orig: y.slice(1, 3), dest: k === 'a' ? y.slice(3, 5) : undefined, brush: EUH[y[0]] || 'green' }); } return ''; }).replace(/\[%[^\]]*\]/g, '').trim(); if (S.length) cur.shapes = [...(cur.shapes || []), ...S]; if (t) cur.text = cur.text ? cur.text + ' ' + t : t; continue; }
    if (m[5]) { begin(); stack.push([cur, dead]); if (!dead) cur = cur.up || cur; continue; }
    if (m[6]) { if (stack.length) [cur, dead] = stack.pop(); continue; }
    if (m[7]) { if (r && !dead && cur !== r && +m[7] < 250) (cur.nags ||= []).push(+m[7]); continue; }
    if (m[8]) { begin(); if (!stack.length) done(); continue; }
    if (m[10]) { if (r && !dead && cur !== r) { const k = Object.keys(NAG).find(x => NAG[x] === m[10]); if (k) (cur.nags ||= []).push(+k); } continue; }
    begin(); if (dead) continue; const g = /^(.*?)([!?]{1,2})?$/.exec(m[9]), n = add(cur, g[1].replace(/0/g, 'O')) || (/^[a-h]/.test(g[1]) || /0/.test(g[1]) ? add(cur, g[1]) : null); if (!n) { if (/^[a-h]?[NBRQKO]?[a-h1-8x=+#-]+/.test(g[1])) { dead = 1; cut ||= g[1]; } continue; } any = true; cur = n; if (g[2]) { const k = Object.keys(NAG).find(x => NAG[x] === g[2]); if (k && !(n.nags || []).includes(+k)) (n.nags ||= []).push(+k); }
  }
  done(); return out;
}
