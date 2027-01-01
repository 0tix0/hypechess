// hypechess — analysis: what was played in this position, in master games, in tournaments since 2020 and by one player; the opening book; and the endgame tables (AGPL-3.0-or-later)
import { h, prefs, fint, sleep } from '../../util.js';
import * as DB from '../../otb/db.js';
import { seen } from '../../otb/book.js';

// ---------- asking other sites: one question at a time, every answer kept ----------
const KEPT = new Map(); let chain = Promise.resolve(), calm = 0;
export function ask(url, text = false) {
  if (KEPT.has(url)) return KEPT.get(url); const p = chain.then(async () => { if (Date.now() < calm) throw new Error('slow'); const r = await fetch(url, { signal: AbortSignal.timeout ? AbortSignal.timeout(9000) : undefined }); if (r.status === 429) calm = Date.now() + 60e3; if (!r.ok) throw new Error(r.status === 429 ? 'slow' : 'no answer'); return text ? r.text() : r.json(); });
  chain = p.catch(() => {}).then(() => sleep(60)); KEPT.set(url, p); p.catch(() => KEPT.delete(url)); if (KEPT.size > 600) KEPT.delete(KEPT.keys().next().value); return p;
}
const q = encodeURIComponent, pieces = fen => fen.split(' ')[0].replace(/[^a-z]/gi, '').length;
// the book: chessdb.cn, an open collection of computer-checked opening positions. Scores as White sees them
export async function bookOf(fen) { const r = await ask(`https://www.chessdb.cn/cdb.php?action=queryall&board=${q(fen)}&json=1`), m = new Map(), w = fen.split(' ')[1] === 'w' ? 1 : -1; for (const x of r.moves || []) if (Number.isFinite(+x.score)) m.set(x.uci, { v: w * +x.score, top: x.rank === 2 }); return m; }

// share of White's wins, draws and Black's wins
export const split = (w, d, b) => { const n = w + d + b || 1, p = x => 100 * x / n, one = (c, x) => h('i', { class: c, style: `width:${p(x).toFixed(1)}%` }, p(x) >= 17 ? Math.round(p(x)) + '%' : ''); return h('div', { class: 'wdb', role: 'img', 'aria-label': `White ${Math.round(p(w))}%, draw ${Math.round(p(d))}%, Black ${Math.round(p(b))}%` }, one('w', w), one('d', d), one('b', b)); };
const many = n => (n >= 1e6 ? (n / 1e6).toFixed(1) + 'M' : n >= 1e4 ? Math.round(n / 1e3) + 'k' : fint(n)), val = v => (Math.abs(v) > 2e4 ? (v > 0 ? 'M' : '-M') : (v > 0 ? '+' : '') + (v / 100).toFixed(2)), year = d => String(d).slice(0, 4);
const person = p => [p.title ? h('span', { class: 'ttl' }, p.title + ' ') : null, p.name, p.elo || p.rating ? h('span', { class: 'dim' }, ' ' + (p.elo || p.rating)) : null];

export function openings(cx) {
  const el = h('div', { class: 'tab' }), body = h('div'), head = h('div', { class: 'row tight' }); let seq = 0, src = prefs.get('book', 'masters'), since = prefs.get('since', '');
  const from = h('select', { 'aria-label': 'Years', onchange: () => { since = from.value; prefs.set('since', since); show(); } }, ...[['', 'All years'], ['2015', 'Since 2015'], ['2020', 'Since 2020'], ['2024', 'Since 2024']].map(([v, t]) => h('option', { value: v }, t))); from.value = since;
  const tabs = () => { const o = cx.opponent && cx.opponent(), L = [['masters', 'Masters'], ['otb', 'Tournaments'], ...(o ? [['them', o.short]] : [])]; if (src === 'them' && !o) src = 'masters'; head.replaceChildren(h('div', { class: 'pick small' }, ...L.map(([k, t]) => h('button', { type: 'button', 'aria-pressed': src === k, onclick: () => { src = k; if (k !== 'them') prefs.set('book', k); show(); } }, t))), src === 'masters' ? from : ''); };
  const name = h('p', { class: 'small', style: 'min-height:20px' });
  el.append(head, name, body);
  const line = (x, all, col) => h('tr', { class: 'go', onclick: () => cx.play([x.uci]), onmouseenter: () => cx.hint(x.uci), onmouseleave: () => cx.hint(null) }, h('td', null, h('button', { type: 'button', class: 'san' }, x.san)), h('td', { class: 'r' }, many(x.n)), h('td', { class: 'r dim' }, all ? Math.round(100 * x.n / all) + '%' : ''), h('td', { class: 'w' }, x.bar || ''), h('td', { class: 'r dim hide-s' }, col || ''), h('td', { class: 'r bk', 'data-u': x.uci }));
  const table = (rows, all, cols) => h('table', { class: 'ex' }, h('thead', null, h('tr', null, h('th', null, 'Move'), h('th', { class: 'r' }, 'Games'), h('th'), h('th', null, cols[0]), h('th', { class: 'r hide-s' }, cols[1]), h('th', { class: 'r', title: 'Computer-checked score from the open book chessdb.cn, as White sees it' }, 'Book'))), h('tbody', null, ...rows.map(x => line(x, all, x.col))));
  async function marks(fen, my, had) { let B; try { B = await bookOf(fen); } catch (e) { return; } if (my !== seq) return; for (const c of body.querySelectorAll('.bk')) { const b = B.get(c.dataset.u); if (b) c.replaceChildren(h('span', { class: b.top ? 'good' : 'dim' }, val(b.v))); }
    if (!had && B.size) { const L = [...B].slice(0, 8); body.replaceChildren(h('p', { class: 'dim small' }, 'No games from here. The book knows these moves.'), h('table', { class: 'ex' }, h('tbody', null, ...L.map(([u, b]) => h('tr', { class: 'go', onclick: () => cx.play([u]), onmouseenter: () => cx.hint(u), onmouseleave: () => cx.hint(null) }, h('td', null, h('button', { type: 'button', class: 'san' }, cx.san(u))), h('td', { class: 'r' }, h('span', { class: b.top ? 'good' : 'dim' }, val(b.v)))))))); } }
  const list = (L, title) => (L.length ? [h('h3', { class: 'sub' }, title), h('div', { class: 'gl' }, ...L)] : []), row = (w, b, r, y, f) => h('button', { type: 'button', class: 'g1', onclick: f }, h('span', { class: 'nm' }, h('span', null, ...person(w)), h('span', null, ...person(b))), h('b', { class: 'n' }, r), h('span', { class: 'dim n' }, y));
  async function show() {
    const my = ++seq, fen = cx.fen(), n = pieces(fen); tabs(); name.textContent = cx.opening() || ''; await sleep(KEPT.size ? 90 : 0); if (my !== seq) return;
    if (n <= 7) { try { await table7(fen, my); return; } catch (e) { /* then the games */ } } if (my !== seq) return;
    try {
      if (src === 'masters') {
        const r = await ask(`https://explorer.lichess.org/masters?fen=${q(fen)}&moves=14&topGames=10${since ? '&since=' + since : ''}`); if (my !== seq) return; const all = r.white + r.draws + r.black;
        if (!all) { body.replaceChildren(h('p', { class: 'dim' }, 'No master games from here.')); marks(fen, my, false); return; }
        body.replaceChildren(table(r.moves.map(x => ({ uci: fix(x.uci, x.san), san: x.san, n: x.white + x.draws + x.black, bar: split(x.white, x.draws, x.black), col: x.averageRating })), all, [`White, draw, Black`, 'Rating']), h('p', { class: 'dim small' }, `${fint(all)} games by players over 2200`), ...list((r.topGames || []).map(g => row(g.white, g.black, g.winner === 'white' ? '1-0' : g.winner === 'black' ? '0-1' : '½-½', g.year, () => cx.openMaster(g.id))), 'Best games'));
      } else if (src === 'otb') {
        const path = cx.path(); if (!path) { body.replaceChildren(h('p', { class: 'dim' }, 'Tournament games can be followed from the normal start position.')); marks(fen, my, false); return; } const r = await DB.explore(path); if (my !== seq || !r) return;
        if (!r.n) { body.replaceChildren(h('p', { class: 'dim' }, 'No tournament games from here.')); marks(fen, my, false); return; }
        body.replaceChildren(table(r.moves.slice(0, 14).map(x => ({ uci: x.uci, san: x.san, n: x.n, bar: x.w == null ? '' : split(x.w, x.d, x.b), col: x.elo ? Math.round(x.elo) : '' })), r.n, ['White, draw, Black', 'Rating']), h('p', { class: 'dim small' }, `${fint(r.n)} tournament ${r.n === 1 ? 'game' : 'games'} since 2020`), ...list(r.best.map(g => row(g.white, g.black, DB.RESULT[g.r], year(g.d), () => cx.openOtb(g.g))), 'Best games'));
      } else {
        const o = cx.opponent(), path = cx.path(), r = path && o.book && seen(o.book, path); if (!r || !r.n) { body.replaceChildren(h('p', { class: 'dim' }, `${o.short} has no games from here.`)); marks(fen, my, false); return; }
        body.replaceChildren(table(r.moves.map(x => ({ uci: x.uci, san: x.san, n: x.n, bar: score(x.s), col: x.or ? Math.round(x.or) : '' })), r.n, [`${o.short}'s score`, 'Against']), h('p', { class: 'dim small' }, `${fint(r.n)} ${r.n === 1 ? 'game' : 'games'} of ${o.short}`), ...list(r.games.slice(0, 12).map(g => o.row(g)), 'Their games'));
      }
      marks(fen, my, true);
    } catch (e) { if (my !== seq) return; body.replaceChildren(h('p', { class: 'dim' }, src === 'masters' ? (e.message === 'slow' ? 'The master games take a short break. Tournaments still works.' : 'The master games do not answer right now. Tournaments still works.') : 'The games could not be loaded. Try again in a moment.')); marks(fen, my, true); }
  }
  // Lichess writes castling as the king taking its rook
  const fix = (u, san) => (/^O-O/.test(san) ? u.slice(0, 2) + (san.startsWith('O-O-O') ? 'c' : 'g') + u[1] : u), score = s => h('div', { class: 'wdb one', role: 'img', 'aria-label': Math.round(100 * s) + '%' }, h('i', { style: `width:${(100 * s).toFixed(1)}%` }), h('span', null, Math.round(100 * s) + '%'));
  async function table7(fen, my) {
    const r = await ask(`https://tablebase.lichess.ovh/standard?fen=${q(fen)}`); if (my !== seq) return; const say = c => ({ win: 'Win', loss: 'Loss', draw: 'Draw', 'cursed-win': 'Win, but 50 moves pass', 'blessed-loss': 'Loss, saved by 50 moves', 'maybe-win': 'Win', 'maybe-loss': 'Loss', 'syzygy-win': 'Win', 'syzygy-loss': 'Loss' })[c] || 'Unknown', turn = { win: 'loss', loss: 'win', 'cursed-win': 'blessed-loss', 'blessed-loss': 'cursed-win', 'maybe-win': 'maybe-loss', 'maybe-loss': 'maybe-win', 'syzygy-win': 'syzygy-loss', 'syzygy-loss': 'syzygy-win' };
    const far = x => (x.checkmate ? 'Mate' : x.dtm != null && x.dtm !== 0 ? `mate in ${Math.ceil(Math.abs(x.dtm) / 2)}` : x.dtz ? `${Math.abs(x.dtz)} to capture or pawn move` : ''); body.replaceChildren(h('p', null, h('b', null, `${fen.split(' ')[1] === 'w' ? 'White' : 'Black'} to move: ${say(r.category).toLowerCase()}`), ' with perfect play'), h('table', { class: 'ex' }, h('tbody', null, ...(r.moves || []).map(x => { const c = turn[x.category] || x.category; return h('tr', { class: 'go', onclick: () => cx.play([x.uci]), onmouseenter: () => cx.hint(x.uci), onmouseleave: () => cx.hint(null) }, h('td', null, h('button', { type: 'button', class: 'san' }, x.san)), h('td', { class: /win/.test(c) ? 'good' : /loss/.test(c) ? 'bad' : 'dim' }, say(c)), h('td', { class: 'r dim' }, far(x))); }))));
  }
  return { el, show, use: k => { src = k; } };
}
