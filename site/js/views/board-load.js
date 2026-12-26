// Hypechess — the analysis board: opening a game and setting up a position (AGPL-3.0-or-later)
// One box takes whatever you have: a PGN, a list of moves, a position (FEN), a link to a game, or a name.
import { h, toast, bus, go, kv, prefs } from '../util.js';
import { S, setUser, loadUser, player, lastSync, reviewLink, isLi, nameOf, baseOf, oneGame, ccSync } from '../data.js';
import { Chess, START } from '../chesslib.js';
import { root as newTree, add } from '../tree.js';
import { parsePgn } from '../review/core.js';
import { whoBox, setMyId, myId, photo } from '../who.js';
import { openReview } from './review.js';
import { CLASSICS } from '../classics.js';

const TCN = b => { b = +b; return b < 60 ? b + ' sec' : b % 60 ? (b / 60).toFixed(1) + ' min' : b / 60 + ' min'; };
const ago = t => { const d = (Date.now() / 1000 - t) / 86400; return d < 1 ? (d * 24 < 1 ? Math.max(1, Math.round(d * 1440)) + ' min' : Math.round(d * 24) + ' h') : d < 60 ? Math.round(d) + (Math.round(d) === 1 ? ' day' : ' days') : new Date(t * 1000).toLocaleDateString('en-GB', { month: 'short', year: '2-digit' }); };
const uid = () => (S.site === 'lc' ? 'li:' : '') + S.user;

// a position written without its last fields: White moves, and whoever still stands at home may castle
export function wholeFen(t) {
  const f = t.trim().split(/\s+/), R = f[0].split('/'), row = r => r.replace(/\d/g, d => '.'.repeat(+d)), a = row(R[7] || ''), b = row(R[0] || ''), may = (a[4] === 'K' ? (a[7] === 'R' ? 'K' : '') + (a[0] === 'R' ? 'Q' : '') : '') + (b[4] === 'k' ? (b[7] === 'r' ? 'k' : '') + (b[0] === 'r' ? 'q' : '') : '');
  return [f[0], f[1] || 'w', f[2] || may || '-', f[3] || '-', /^\d+$/.test(f[4]) ? f[4] : 0, /^\d+$/.test(f[5]) ? f[5] : 1].join(' ');
}
// → what is wrong with it, or nothing
export function fault(fen) {
  const p = fen.split(' ')[0]; if ((p.match(/K/g) || []).length !== 1 || (p.match(/k/g) || []).length !== 1) return 'Each side needs exactly one king.'; if (/[pP]/.test(p.split('/')[0] + p.split('/')[7])) return 'A pawn cannot stand on the first or the last row.';
  let c; try { c = new Chess(fen); } catch (e) { return 'This is not a position the engine can read.'; } const f = fen.split(' '); f[1] = f[1] === 'w' ? 'b' : 'w'; f[3] = '-'; try { if (new Chess(f.join(' ')).inCheck()) return `${f[1] === 'w' ? 'White' : 'Black'} is in check, so it has to be ${f[1] === 'w' ? 'White' : 'Black'} to move.`; } catch (e) { return 'The two kings stand next to each other.'; } if ((p.match(/[A-Z]/g) || []).length > 16 || (p.match(/[a-z]/g) || []).length > 16) return 'There are more than 16 pieces on one side.'; return c.moves().length || c.isGameOver() ? '' : 'Nobody can move here.';
}
// a PGN with names is a game: it gets a page of its own and is checked. Loose moves go on the board
async function pgn(text, open) {
  const p = parsePgn(text), H = p.headers; if (p.count > 1) toast(`${p.count} games in there. This is the first one.`);
  if (!H.White && !H.Black && p.moves.length < 10) { const r = newTree(p.startFen || START); let n = r; for (const m of p.moves) n = add(n, m) || n; return open({ root: r, at: n }); }
  await openReview({ white: { name: H.White || 'White', rating: +H.WhiteElo || null }, black: { name: H.Black || 'Black', rating: +H.BlackElo || null }, moves: p.moves, clocks: p.clocks, startFen: p.startFen, tc: H.TimeControl && /^\d/.test(H.TimeControl) ? +H.TimeControl.split('+')[0] : null, result: H.Result && H.Result !== '*' ? H.Result.replace('1/2-1/2', '½-½') : '', reason: H.Termination && H.Termination.length < 22 ? H.Termination : '', back: '/analysis' }, 'pgn');
}
async function understand(text, open, tell) {
  const t = text.trim(); if (!t) return; let m;
  if ((m = /lichess\.org\/(?:embed\/)?(?:game\/)?([A-Za-z0-9]{8})(?:[A-Za-z0-9]{4})?(?:\/(white|black))?(?:[/#?]|$)/.exec(t))) { tell('Getting the game from Lichess…'); const r = await fetch(`https://lichess.org/game/export/${m[1]}?clocks=true&evals=false&literate=false`, { headers: { Accept: 'application/x-chess-pgn' } }); if (!r.ok) throw new Error('Lichess has no game at this address.'); return pgn(await r.text(), open); }
  if (/chess\.com\//i.test(t) && (m = /(\d{6,})/.exec(t))) { // chess.com gives a game only by the name of one of its players
    const ids = [...new Set([S.user && S.site !== 'li' ? uid() : '', myId()].filter(x => x && !isLi(x)))]; const hit = L => (L || []).find(g => String(g.url || '').endsWith('/' + m[1])); let g = hit(S.games), who = g ? uid() : ''; for (const id of ids) { if (g) break; tell(`Looking through ${nameOf(id)}’s games…`); g = hit(await ccSync(nameOf(id), () => {}, { months: 2 }).catch(() => null)); who = id; }
    if (g) return go(reviewLink(who, g.id)); const e = new Error(ids.length ? `This game is not among the last games of ${ids.map(nameOf).join(' or ')}. Open it from the list of one of its players, or paste its PGN.` : 'chess.com only gives a game together with a player’s name. Type the name of one of the two players.'); throw e;
  }
  if (/^([pnbrqkPNBRQK1-8]+\/){7}[pnbrqkPNBRQK1-8]+(\s|$)/.test(t)) { const f = wholeFen(t), w = fault(f); if (w) throw new Error(w); return open({ root: newTree(new Chess(f).fen()) }); }
  if (/^(@|li:)?[A-Za-z0-9_-]{2,30}$/.test(t) && !/^[a-hNBRQKO]([a-h1-8x+#=O-]){1,6}$/.test(t)) return go('/u/' + encodeURIComponent(t.replace(/^@/, ''))); if (/\bhttps?:/.test(t) && !/^\s*\[/.test(t)) throw new Error('That address is not a game on chess.com or Lichess.'); return pgn(text, open);
}

export function loadPanel(el, { alive, last, open, setup }) {
  const err = h('p', { class: 'ab-e', role: 'status' }), inp = h('textarea', { class: 'input', rows: '1', placeholder: 'Paste a game, a position or a link', 'aria-label': 'Paste a game, a position, a link or a name', spellcheck: 'false', autocomplete: 'off' }), tell = (t, bad) => { err.textContent = t || ''; err.classList.toggle('bad', !!bad); };
  const run = async () => { const t = inp.value; if (!t.trim()) return inp.focus(); tell(''); try { await understand(t, open, tell); if (alive()) tell(''); } catch (e) { if (alive()) tell(e.message, true); } };
  inp.addEventListener('keydown', e => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); run(); } }); inp.addEventListener('paste', () => setTimeout(run, 0));
  const file = h('input', { type: 'file', accept: '.pgn,text/plain', hidden: true, onchange: async e => { const f = e.target.files[0]; if (f) { inp.value = await f.text(); run(); } } }), box = h('div', { class: 'ab-gs' }), old = h('div');
  el.replaceChildren(h('section', { class: 'ab-l' }, h('h1', null, 'Analysis'), h('p', null, 'Move a piece to begin, or open a game.'), h('div', { class: 'ab-in' }, inp, h('button', { type: 'button', class: 'button', onclick: run }, 'Open')), err, old, h('div', { class: 'ab-q' }, h('button', { type: 'button', class: 'linkish', onclick: setup }, 'Set up a position'), h('button', { type: 'button', class: 'linkish', onclick: () => file.click() }, 'Open a file'), file)), box);
  last().then(o => { if (o && alive()) old.replaceChildren(h('button', { type: 'button', class: 'button button-empty ab-o', onclick: o.open }, h('span', null, 'Go on where you stopped'), h('small', null, `${o.n} move${o.n === 1 ? '' : 's'}`))); }).catch(() => {});

  // ---------- your games, one click from a review ----------
  let n = 12; const mineId = myId();
  const famous = () => h('div', { class: 'ab-f' }, h('h2', null, 'Or a famous one'), ...Object.entries(CLASSICS).slice(0, 4).map(([k, g]) => h('a', { href: '/analysis/famous/' + k }, h('b', null, g.name), h('small', null, g.by), h('span', null, g.line))));
  function noName() { box.replaceChildren(h('h2', null, 'Your games'), whoBox({ hint: 'Your last games appear here, each one click from a free review.', pick: id => { if (!myId()) setMyId(id); setUser(isLi(id) ? 'lc' : 'cc', nameOf(id)); bus.emit('user'); games(); } }), famous()); }
  const row = g => h('a', { class: 'ab-g', href: reviewLink(uid(), g.id) }, h('i', { class: 'an-res ' + (g.s === 1 ? 'w' : g.s === 0 ? 'l' : 'd') }, g.s === 1 ? '1' : g.s === 0 ? '0' : '½'), photo((isLi(uid()) ? 'li:' : '') + g.opp, 'xs', g.opp), h('b', null, g.opp), h('small', null, g.or ? String(g.or) : ''), h('span', null, TCN(baseOf(g.tc))), h('time', null, ago(g.end)));
  function draw(word = '') {
    const L = S.games.slice().sort((a, b) => b.end - a.end), other = h('button', { type: 'button', class: 'linkish', onclick: () => { const w = whoBox({ focus: true, placeholder: 'Whose games?', pick: id => { setUser(isLi(id) ? 'lc' : 'cc', nameOf(id)); bus.emit('user'); games(); } }); box.replaceChildren(h('h2', null, 'Whose games?'), w); } }, 'Someone else');
    box.replaceChildren(h('div', { class: 'ab-h' }, h('h2', null, mineId && uid().toLowerCase() === mineId.toLowerCase() ? 'Your games' : S.user), h('span', null, word), other), h('div', { class: 'ab-ls' }, ...L.slice(0, n).map(row), L.length > n ? h('button', { type: 'button', class: 'an-more', onclick: () => { n += 30; draw(word); } }, 'Show more') : '', !L.length && !word ? h('p', { class: 'muted' }, 'No games here yet.') : ''), S.games.length > 9 ? h('a', { class: 'ab-n', href: '/analysis/numbers' }, h('span', null, 'What these games say about you'), h('em', null, 'Numbers')) : '');
  }
  async function games() {
    if (!S.user && myId()) setUser(isLi(myId()) ? 'lc' : 'cc', nameOf(myId())); if (!S.user) return noName(); const who = uid(); if (!S.games.length) draw('Getting them…'); else draw();
    try { await player(); if (!alive() || uid() !== who) return; draw(); if (S.site !== 'li' && Date.now() - (await lastSync() || 0) > 60e3) { draw('Looking for new ones…'); await loadUser({ sync: true, months: 1 }); } } catch (e) { if (alive() && uid() === who) { if (!S.games.length) { prefs.set('user', ''); S.user = ''; noName(); toast(e.message, 'bad'); return; } } } if (alive() && uid() === who) draw();
  }
  games();
}

// ---------- a position of your own ----------
export function setupPanel(el, cg, { fen, done }) {
  const P = new Map(), read = f => { P.clear(); f.split(' ')[0].split('/').forEach((r, y) => { let x = 0; for (const c of r) { if (/\d/.test(c)) x += +c; else P.set('abcdefgh'[x++] + (8 - y), c); } }); }; read(fen); let turn = fen.split(' ')[1], tool = null; const err = h('p', { class: 'ab-e', role: 'status' });
  const placed = () => { const R = []; for (let y = 8; y; y--) { let r = '', e = 0; for (const x of 'abcdefgh') { const c = P.get(x + y); if (!c) { e++; continue; } if (e) r += e; e = 0; r += c; } R.push(r + (e || '')); } return R.join('/'); }, whole = () => wholeFen(`${placed()} ${turn}`);
  const draw = () => { cg.set({ fen: placed(), lastMove: undefined, check: false, turnColor: turn === 'w' ? 'white' : 'black', drawable: { autoShapes: [], shapes: [] }, movable: { free: !tool, color: tool ? undefined : 'both', dests: new Map(), events: { after: (a, b) => { const c = P.get(a); P.delete(a); if (c) P.set(b, c); draw(); } } }, events: { select: s => { if (!tool) return; if (tool === 'x' || P.get(s) === tool) P.delete(s); else P.set(s, tool); draw(); } } }); cg.el.classList.toggle('placing', !!tool); err.textContent = ''; pal.forEach(b => b.setAttribute('aria-pressed', String(b.dataset.p === tool))); };
  const set = document.documentElement.dataset.piece || 'cburnett', key = p => h('button', { type: 'button', class: 'key', 'data-p': p, 'aria-label': p === 'x' ? 'Remove' : (p < 'a' ? 'White ' : 'Black ') + { p: 'pawn', n: 'knight', b: 'bishop', r: 'rook', q: 'queen', k: 'king' }[p.toLowerCase()], onclick: () => { tool = tool === p ? null : p; draw(); } }, p === 'x' ? h('b', null, '×') : h('i', { class: 'man', style: `background-image:url(/piece/${set}/${p < 'a' ? 'w' : 'b'}${p.toUpperCase()}.svg)` }));
  const pal = [...'KQRBNPxkqrbnp'].map(key), seg = h('div', { class: 'seg' }, ...[['w', 'White moves'], ['b', 'Black moves']].map(([k, t]) => h('button', { type: 'button', 'aria-pressed': String(k === turn), onclick: e => { turn = k; seg.querySelectorAll('button').forEach(b => b.setAttribute('aria-pressed', String(b === e.currentTarget))); draw(); } }, t)));
  el.replaceChildren(h('section', { class: 'ab-l' }, h('h1', null, 'Set up a position'), h('div', { class: 'ab-p' }, ...pal), h('p', { class: 'ab-hp' }, 'Drag the pieces, or choose one here and press the squares where it goes. Press again to take it off.'), seg, h('div', { class: 'ab-q' }, h('button', { type: 'button', class: 'linkish', onclick: () => { P.clear(); draw(); } }, 'Empty board'), h('button', { type: 'button', class: 'linkish', onclick: () => { read(START); turn = 'w'; seg.firstChild.click(); draw(); } }, 'All pieces')), err,
    h('div', { class: 'row' }, h('button', { type: 'button', class: 'button big', onclick: () => { const f = whole(), w = fault(f); if (w) { err.textContent = w; err.classList.add('bad'); return; } cg.el.classList.remove('placing'); done(new Chess(f).fen()); } }, 'Analyse it'), h('button', { type: 'button', class: 'button button-empty big', onclick: () => { cg.el.classList.remove('placing'); done(null); } }, 'Cancel')))); draw();
}
