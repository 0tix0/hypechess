// Hypechess — Game Review page (AGPL-3.0-or-later)
// /review/<source>/<id>: bot (server games), live (games vs people), cc (loaded chess.com games),
// pgn and tmp (pasted or just-played games kept in this browser).
import { h, s, kv, go, fx, toast, prefs, bus } from '../util.js';
import { info } from '../info.js';
import { makeBoard, col, clockText } from '../board.js';
import { Chess, dests } from '../chesslib.js';
import { Eng } from '../engine.js';
import { moveSound } from '../sound.js';
import { api } from '../account.js';
import { botName } from '../config.js';
import { S, oneGame, nameOf, isLi } from '../data.js';
import { myId, photo } from '../who.js';
import { TCS, tcOf } from '../shared/config.js';
import { review, KINDS, ORDER, coach, scoreText, whiteEp, ep, perfFromAcc, evalPos } from '../review/core.js';
import { icon } from '../round.js';
import { SLOPE } from '../accuracy.js';

let cur = null, onKey = null;
export function cleanup() { if (cur) cur.on = false; cur = null; if (onKey) removeEventListener('keydown', onKey); onKey = null; Eng.stop(); }

// a finished game from any source → one shape
async function loadGame(src, id, player, onText) {
  if (src === 'bot') {
    const j = await api('/game/' + encodeURIComponent(id)); const g = j.game; if (!g) throw new Error('Game not found');
    const me = { name: g.name, href: '/member/' + encodeURIComponent(g.name) }, bot = { name: botName(g.bot_r) };
    return { key: 'bot:' + id, white: g.colour === 'w' ? me : bot, black: g.colour === 'w' ? bot : me, moves: (g.moves || '').split(' ').filter(Boolean).filter(u => !u.endsWith('!')),
      clocks: (g.clocks || '').split(' ').filter(Boolean).map(c => +c / 100), tc: g.tc, result: g.result === 'draw' ? '½-½' : (g.result === 'win') === (g.colour === 'w') ? '1-0' : '0-1', reason: g.reason, orient: g.colour, back: '/game/' + id };
  }
  if (src === 'live') {
    const r = await fetch('/api/live/' + encodeURIComponent(id)); if (!r.ok) throw new Error('Game not found'); const j = await r.json();
    const a = j.archived ? { w: j.archived.w, b: j.archived.b, moves: (j.archived.moves || '').split(' ').filter(Boolean), tc: j.archived.tc, winner: j.archived.result, reason: j.archived.reason, clocks: (j.archived.clocks || '').split(' ').filter(Boolean).map(c => +c / 100) } : { ...j, clocks: [] };
    const p = n => ({ name: n, href: '/member/' + encodeURIComponent(n) });
    return { key: 'live:' + id, white: p(a.w), black: p(a.b), moves: a.moves, clocks: a.clocks, tc: a.tc, result: a.winner === 'w' ? '1-0' : a.winner === 'b' ? '0-1' : a.winner === 'd' ? '½-½' : '*', reason: a.reason, back: '/play/live/' + id };
  }
  if (src === 'cc') {
    // whose game it is stands in the link; older links have only the game, so ask the players used in this browser
    const last = prefs.get('user', ''), ids = player ? [player] : [...new Set([last ? (prefs.get('site', 'cc') === 'lc' ? 'li:' : '') + last : '', myId()].filter(Boolean))]; let g = null, who = '', pre = '', why = null;
    for (const p of ids) { try { g = await oneGame(p, id, onText); } catch (e) { why = e; } if (g) { who = nameOf(p); pre = isLi(p) ? 'li:' : ''; break; } }
    if (!g) throw why || new Error(player ? `This game is not among ${nameOf(player)}'s games of the last year.` : 'Open it again from Analysis.');
    const me = { name: who, rating: g.r, id: pre + who }, op = { name: g.opp, rating: g.or, id: pre + g.opp };
    return { key: 'cc:' + id, white: g.c === 'w' ? me : op, black: g.c === 'w' ? op : me, moves: g.san, clocks: g.clk, tc: g.tc, result: g.s === 0.5 ? '½-½' : (g.s === 1) === (g.c === 'w') ? '1-0' : '0-1', reason: g.how, orient: g.c, back: '/analysis', url: g.url };
  }
  if (src === 'pgn' || src === 'tmp') {
    const g = await kv.get(src + ':' + id, null); if (!g) throw new Error('That game is no longer saved in this browser.');
    return { ...g, key: src + ':' + id };
  }
  throw new Error('Unknown game');
}
// keep a game in this browser and open its review (used by bot, clone and pasted games)
export async function openReview(game, src = 'tmp') {
  const id = Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
  await kv.set(src + ':' + id, game); go(`/review/${src}/${id}`);
}

const badge = (kind, size = 18) => { const K = KINDS[kind]; return h('span', { class: 'rv-badge k-' + kind, style: `--k:${K.c};--sz:${size}px`, title: K.name }, K.sym); };
const boardBadge = kind => { const K = KINDS[kind]; // drawn on the destination square (viewBox 0..100)
  return { html: `<g transform="translate(74 4)"><circle cx="13" cy="13" r="13" fill="${K.c}" stroke="rgba(0,0,0,.35)" stroke-width="1.5"/><text x="13" y="${K.sym.length > 1 ? 18 : 18.5}" text-anchor="middle" font-family="Instrument Sans, Arial, sans-serif" font-weight="800" font-size="${K.sym.length > 1 ? 14 : 16}" fill="#fff">${K.sym.replace('<', '&lt;')}</text></g>` }; };

// /review/cc/<player>/<game>; the other sources have only the game
export async function render(root, src, a, b) {
  bus.emit('did', 'review');
  const id = b || a, player = b ? a : ''; cleanup(); const me = cur = { on: true }; // this page only: a review left behind can't draw or run on
  const word = h('p', null, 'Loading game…'); root.replaceChildren(h('div', { class: 'box loading' }, word));
  let G; try { G = await loadGame(src, id, player, t => { word.textContent = t; }); } catch (e) { root.replaceChildren(h('div', { class: 'box' }, h('h2', null, 'Game not found'), h('p', { class: 'muted' }, e.message), h('a', { class: 'button', href: '/analysis' }, 'Analysis'))); return; }
  if (!me.on) return;
  document.title = `Game Review · ${G.white.name} vs ${G.black.name} · Hypechess`;
  const T = G.tc ? (TCS[G.tc] || tcOf(String(G.tc).split('+')[0])) : null;

  // ---------- layout ----------
  const boardEl = h('div', { class: 'cg-board-el' });
  const barFill = h('div', { class: 'rv-bar-w' }), barTxt = h('span', { class: 'rv-bar-t' }), bar = h('div', { class: 'rv-bar' }, barFill, barTxt);
  const pl = () => { const nm = h('a', { class: 'rv-pn' }), rt = h('span', { class: 'rv-pr' }), ck = h('span', { class: 'rv-ck' });
    let pic = h('span', { class: 'avatar sm letter' }); const el = h('div', { class: 'rv-pl' }, pic, nm, rt, ck); el.set = p => { if (p.id) { const n = photo(p.id, 'sm', p.name); pic.replaceWith(n); pic = n; } nm.textContent = p.name; if (p.href) nm.href = p.href; else nm.removeAttribute('href'); rt.textContent = p.rating ? `(${p.rating})` : ''; }; el.clock = t => { ck.textContent = t == null ? '' : clockText(t); }; return el; };
  const plTop = pl(), plBot = pl();
  const coachTxt = h('div', { class: 'rv-coach-t' }), coachEval = h('span', { class: 'rv-coach-e' }), coachBadge = h('span', { class: 'rv-coach-b' });
  const coachEl = h('div', { class: 'rv-coach' }, coachBadge, coachTxt, coachEval);
  const headEl = h('div', { class: 'rv-top' }), sumEl = h('div', { class: 'rv-sum' }), graphEl = h('div', { class: 'rv-graph' }), movesEl = h('div', { class: 'rv-moves' });
  const lineEl = h('div', { class: 'rv-line', hidden: true });
  const progress = h('div', { class: 'rv-prog' }, h('i'), h('span', null, 'Checking every move'));
  const btn = (n, t, f, cls = '') => h('button', { class: 'rv-nb ' + cls, title: t, 'aria-label': t, onclick: f }, icon(n));
  const step = f => () => { walk(); f(); };
  const navRow = h('div', { class: 'rv-nav' }, btn('flip', 'Flip board (f)', () => flip()), btn('first', 'Start', step(() => goto(0))), btn('prev', 'Previous (←)', step(() => goto(ply - 1))), btn('next', 'Next (→)', step(() => goto(ply + 1))), btn('last', 'End', step(() => goto(N))));
  const actRow = h('div', { class: 'rv-act' });
  const panel = h('div', { class: 'rv-panel' }, headEl, progress, graphEl, sumEl, coachEl, lineEl, movesEl, actRow, navRow);
  const walk = () => panel.classList.add('reviewing'); // from the summary into the moves
  root.replaceChildren(h('div', { class: 'rv' }, h('div', { class: 'rv-left' }, plTop, h('div', { class: 'rv-bw' }, bar, h('div', { class: 'board-wrap' }, boardEl)), plBot), panel));
  let orient = G.orient || 'w';
  const cg = makeBoard(boardEl, { orientation: col(orient), movable: { free: false, color: 'both', showDests: true, events: { after: explore } }, premovable: { enabled: false }, drawable: { enabled: true } });
  const players = () => { plTop.set(orient === 'w' ? G.black : G.white); plBot.set(orient === 'w' ? G.white : G.black); };
  players();

  // ---------- the game ----------
  const ch0 = new Chess(G.startFen || undefined), fens = [ch0.fen()], sans = [], lasts = [null];
  for (const m of G.moves) { let mv = null; try { mv = /^[a-h][1-8][a-h][1-8][qrbn]?$/.test(m) ? ch0.move({ from: m.slice(0, 2), to: m.slice(2, 4), promotion: m[4] || 'q' }) : ch0.move(m); } catch (e) {} if (!mv) break; sans.push(mv.san); fens.push(ch0.fen()); lasts.push([mv.from, mv.to]); }
  const N = sans.length; let ply = N, R = null, showBest = false, varFen = null, varLast = null;
  const base = T ? T.base : null;
  const clockAt = (side, p) => { if (!G.clocks || !G.clocks.length) return null; let v = base; for (let i = 0; i < p && i < G.clocks.length; i++) if ((i % 2 === 0 ? 'w' : 'b') === side && G.clocks[i] != null) v = G.clocks[i]; return v; };

  // seconds spent on each move, from the clocks
  const inc = +String(G.tc || '').split('+')[1] || 0, spent = sans.map((_, k) => { const c = G.clocks && G.clocks[k], p = k > 1 ? G.clocks && G.clocks[k - 2] : base; return c == null || p == null ? null : Math.max(0, p - c + (k > 1 ? inc : 0)); });
  const slowAt = base ? Math.max(2, base * 0.06) : Infinity;
  function drawMoves() {
    const out = [];
    for (let i = 0; i < N; i += 2) {
      out.push(h('i', { class: 'rv-n' }, i / 2 + 1));
      for (const k of [i, i + 1]) {
        if (k >= N) { out.push(h('span', { class: 'rv-m empty' })); continue; }
        const m = R && R.moves[k], show = m && !['best', 'excellent', 'good', 'book', 'forced'].includes(m.kind) ? m.kind : m && m.kind === 'book' ? 'book' : null;
        const sec = spent[k];
        out.push(h('span', { class: 'rv-m' + (k + 1 === ply ? ' cur' : ''), onclick: () => { walk(); goto(k + 1); } }, show ? badge(show, 15) : h('i', { class: 'rv-sp' }), sans[k], sec == null ? null : h('em', { class: sec >= slowAt ? 'slow' : '' }, sec < 10 ? sec.toFixed(1) : Math.round(sec))));
      }
    }
    movesEl.replaceChildren(...out);
    const cur = movesEl.querySelector('.cur'); if (cur) cur.scrollIntoView({ block: 'nearest' });
  }
  function evalOf(i) { return R ? R.evals[i] : null; }
  function setBar(e, fen) {
    const stm = fen.split(' ')[1];
    if (!e) { barFill.style.height = '50%'; barTxt.textContent = ''; return; }
    const top = e.final ? (e.final.lost ? { mate: 0 } : e.final) : e.lines[0] || { cp: 0 };
    const w = e.final && e.final.lost ? (stm === 'w' ? 0 : 1) : whiteEp(top, stm);
    barFill.style.height = (100 * w).toFixed(1) + '%';
    const t = e.final && e.final.lost ? (stm === 'w' ? '0-1' : '1-0') : scoreText(top, stm).replace(/^\+/, '');
    barTxt.textContent = t; bar.classList.toggle('wlead', w >= 0.5);
  }
  function goto(p, sound = true) {
    varFen = null; lineEl.hidden = true; p = Math.max(0, Math.min(N, p));
    if (p === ply && R) { /* still redraw shapes */ }
    ply = p;
    const fen = fens[ply], m = R && ply > 0 ? R.moves[ply - 1] : null;
    const shapes = [];
    if (m) shapes.push({ orig: lasts[ply][1], customSvg: boardBadge(m.kind) });
    if (m && (showBest || ['inaccuracy', 'mistake', 'miss', 'blunder', 'good'].includes(m.kind)) && m.best && m.best !== m.uci) shapes.push({ orig: m.best.slice(0, 2), dest: m.best.slice(2, 4), brush: 'green' });
    cg.set({ fen, lastMove: lasts[ply] || undefined, turnColor: col(fen.split(' ')[1]), check: new Chess(fen).inCheck() ? col(fen.split(' ')[1]) : false,
      movable: { color: 'both', dests: dests(new Chess(fen)) }, drawable: { autoShapes: shapes } });
    if (sound && ply > 0) { try { const c = new Chess(fens[ply - 1]); moveSound(c.move(sans[ply - 1])); } catch (e) {} }
    setBar(evalOf(ply), fen);
    plTop.clock(clockAt(orient === 'w' ? 'b' : 'w', ply)); plBot.clock(clockAt(orient, ply));
    drawCoach(); drawMoves(); if (graph) graph.cursor(ply); drawActs();
  }
  function drawCoach() {
    if (!R) { coachBadge.replaceChildren(); coachTxt.textContent = ''; coachEval.textContent = ''; return; }
    if (ply === 0) { coachBadge.replaceChildren(); coachTxt.textContent = R.opening ? `${R.opening.eco} ${R.opening.name}` : 'Start of the game.'; coachEval.textContent = ''; return; }
    const m = R.moves[ply - 1], e = R.evals[ply], fen = fens[ply];
    coachBadge.replaceChildren(badge(m.kind, 26)); const left = clockAt(m.stm, ply); coachTxt.replaceChildren(coach(m), left != null && base ? h('small', null, `${spent[ply - 1] != null ? spent[ply - 1].toFixed(1) + 's on this move · ' : ''}${clockText(left)} left`) : '');
    coachEl.style.setProperty('--k', KINDS[m.kind].c);
    const top = e.final ? (e.final.lost ? null : e.final) : e.lines[0];
    coachEval.textContent = e.final && e.final.lost ? 'Checkmate' : scoreText(top, fen.split(' ')[1]);
  }
  const isBad = m => ['inaccuracy', 'mistake', 'miss', 'blunder'].includes(m.kind), mine = m => !G.orient || m.stm === G.orient;
  function drawActs() {
    const m = R && ply > 0 ? R.moves[ply - 1] : null; if (!R) return actRow.replaceChildren();
    actRow.replaceChildren(h('button', { class: 'button button-empty small', onclick: () => { panel.classList.remove('reviewing'); } }, 'Summary'),
      m && isBad(m) ? h('button', { class: 'button button-empty small', onclick: () => retry(m) }, 'Try again') : '',
      h('button', { class: 'button small', onclick: nextKey }, 'Next mistake'));
  }
  // your mistakes, worst kinds only: inaccuracies are noise in fast chess
  function nextKey() {
    const i = R.moves.findIndex((m, k) => k + 1 > ply && isBad(m) && m.kind !== 'inaccuracy' && mine(m));
    if (i < 0) { toast('No more mistakes after this move.'); return; } walk(); goto(i + 1);
  }
  // Retry: back one move, find a better move yourself (chess.com's "Retry")
  function retry(m) {
    goto(m.ply, false);
    coachBadge.replaceChildren(); coachTxt.textContent = `Find a better move for ${m.stm === 'w' ? 'white' : 'black'}.`; coachEval.textContent = '';
    retryFor = m;
  }
  let retryFor = null;
  // playing a move on the board: a retry attempt, or free exploration with the engine
  async function explore(o, d) {
    const fen = varFen || fens[ply], c = new Chess(fen); let mv = null; try { mv = c.move({ from: o, to: d, promotion: 'q' }); } catch (e) {}
    if (!mv) return goto(ply, false);
    const uci = mv.from + mv.to + (mv.promotion || '');
    if (retryFor && !varFen && ply === retryFor.ply) {
      const m = retryFor; retryFor = null;
      if (uci === m.uci) { coachTxt.textContent = 'That is the move from the game. Try another.'; retryFor = m; return setTimeout(() => goto(m.ply, false), 500); }
      if (uci === m.best) { coachBadge.replaceChildren(badge('best', 26)); coachTxt.textContent = `${mv.san} is the best move!`; moveSound(mv); return; }
      coachTxt.textContent = 'Checking…'; moveSound(mv);
      const e = await evalPos(c.fen(), { nodes: 150000, movetime: 250 }); const epA = 1 - ep(e.final ? (e.final.lost ? { mate: -1 } : e.final) : e.lines[0], SLOPE);
      const lossNew = Math.max(0, m.epBest - epA);
      coachBadge.replaceChildren(badge(lossNew < 0.02 ? 'excellent' : lossNew < 0.05 ? 'good' : 'mistake', 26));
      coachTxt.textContent = lossNew < 0.05 ? `${mv.san} works too. Well found.` : `${mv.san} is not it either. ${m.bestSan} was best.`;
      return;
    }
    varFen = c.fen(); varLast = [mv.from, mv.to]; moveSound(mv);
    cg.set({ fen: varFen, lastMove: varLast, turnColor: col(c.turn()), movable: { color: 'both', dests: dests(c) }, drawable: { autoShapes: [] } });
    lineEl.hidden = false; lineEl.replaceChildren(h('span', { class: 'muted small' }, 'Your line · thinking…'), h('button', { class: 'button button-empty small', onclick: () => goto(ply, false) }, 'Back to game'));
    const my = varFen, e = await evalPos(varFen, { nodes: 400000, movetime: 600 });
    if (varFen !== my) return;
    setBar(e, varFen);
    const t = e.lines[0];
    const line = t ? (() => { const cc = new Chess(varFen), out = []; for (const u of t.pv.slice(0, 8)) { try { out.push(cc.move({ from: u.slice(0, 2), to: u.slice(2, 4), promotion: u[4] || 'q' }).san); } catch (x) { break; } } return out.join(' '); })() : '';
    lineEl.replaceChildren(h('span', { class: 'rv-line-e' }, e.final ? (e.final.lost ? 'Checkmate' : 'Draw') : scoreText(t, varFen.split(' ')[1])), h('span', { class: 'rv-line-pv' }, line),
      h('button', { class: 'button button-empty small', onclick: () => goto(ply, false) }, 'Back to game'));
    if (t) cg.set({ drawable: { autoShapes: [{ orig: t.move.slice(0, 2), dest: t.move.slice(2, 4), brush: 'blue' }] } });
  }
  const barSide = () => bar.classList.toggle('flip', orient === 'b'); barSide();
  function flip() { orient = orient === 'w' ? 'b' : 'w'; barSide(); cg.set({ orientation: col(orient) }); players(); goto(ply, false); }

  // ---------- summary: accuracy, the moments that decided it, counts ----------
  let allKinds = false;
  const HOW = { timeout: 'on time', checkmated: 'by checkmate', resigned: 'by resignation', abandoned: 'by abandonment', mate: 'by checkmate', resign: 'by resignation', flag: 'on time', time: 'on time', 'timevsinsufficient': 'insufficient material', 'insufficient': 'insufficient material', 'agreed': 'draw agreed', 'repetition': 'threefold repetition', 'stalemate': 'stalemate', '50move': '50-move rule' };
  function drawHead() {
    const side = (p, a, c) => h('div', { class: 'rv-side ' + c }, h('span', { class: 'rv-nm' }, h('i', { class: 'an-pc ' + c }), h('b', null, p.name)), h('strong', null, a == null ? '' : fx(a, 1)));
    headEl.replaceChildren(side(G.white, R && R.acc.w, 'w'), h('div', { class: 'rv-res' }, h('b', null, G.result || '–'), h('span', null, HOW[G.reason] || (G.reason && String(G.reason).length < 22 ? String(G.reason) : ''))), side(G.black, R && R.acc.b, 'b'));
  }
  function drawSummary() {
    drawHead();
    const row = k => h('div', { class: 'rv-cnt' }, h('span', { class: 'rv-cw' }, String(R.counts.w[k] || 0)), h('span', { class: 'rv-cl' }, badge(k, 18), KINDS[k].name), h('span', { class: 'rv-cb' }, String(R.counts.b[k] || 0)));
    const kinds = allKinds ? ORDER : ['brilliant', 'great', 'best', 'mistake', 'miss', 'blunder'];
    // up to three moves that decided the game: the biggest losses, plus your best find
    const keys = R.moves.filter(m => mine(m) && ['mistake', 'miss', 'blunder'].includes(m.kind)).sort((a, b) => b.loss - a.loss).slice(0, 3).concat(R.moves.filter(m => mine(m) && m.kind === 'brilliant').slice(0, 1)).sort((a, b) => a.ply - b.ply);
    const kmove = m => h('button', { class: 'rv-key', onclick: () => { walk(); goto(m.ply + 1); } }, badge(m.kind, 22), h('span', null, h('b', null, `${(m.ply >> 1) + 1}${m.stm === 'w' ? '.' : '…'} ${m.san}`), h('small', null, m.kind === 'brilliant' ? 'A sacrifice that works' : `${m.bestSan} was better`)), h('em', null, m.loss >= 0.02 ? `−${Math.round(100 * m.loss)}%` : ''));
    const plays = N >= 24 ? h('div', { class: 'rv-cnt rv-gr' }, h('span', { class: 'rv-cw' }, String(perfFromAcc(R.acc.w) || '–')), h('span', { class: 'rv-cl' }, 'Played like', info('Played like', 'A rough guess from accuracy alone. Labels use chess.com\'s published limits; Brilliant and Great follow its description, since the exact rules are private.')), h('span', { class: 'rv-cb' }, String(perfFromAcc(R.acc.b) || '–'))) : null;
    sumEl.replaceChildren(
      keys.length ? h('div', { class: 'rv-keys' }, ...keys.map(kmove)) : h('p', { class: 'muted rv-clean' }, 'No big mistakes in this game.'),
      h('div', { class: 'rv-cnts' }, ...kinds.map(row), plays),
      h('button', { class: 'linkish small rv-all', onclick: () => { allKinds = !allKinds; drawSummary(); } }, allKinds ? 'Fewer' : 'All move types'),
      h('button', { class: 'button big rv-start', onclick: () => { walk(); if (R.moves.some(m => mine(m) && ['mistake', 'miss', 'blunder'].includes(m.kind))) { ply = 0; nextKey(); } else goto(N ? 1 : 0); } }, 'Go through the game'));
  }
  // ---------- graph: who was winning, and under it how long each move took ----------
  let graph = null;
  function drawGraph() {
    const W = 360, H = 74, T = 26, n = Math.max(1, N), hasT = spent.some(x => x != null);
    const wps = R.evals.map((e, i) => { const stm = fens[i].split(' ')[1]; if (!e) return 0.5; if (e.final) return e.final.lost ? (stm === 'w' ? 0 : 1) : 0.5; return whiteEp(e.lines[0] || { cp: 0 }, stm); });
    const X = i => (i / n) * W, Y = v => (1 - v) * H;
    const sv = s('svg', { viewBox: `0 0 ${W} ${H + (hasT ? T : 0)}`, preserveAspectRatio: 'none', class: 'rv-g', role: 'img', 'aria-label': 'Who was winning, move by move, and the time spent on each move' });
    sv.append(s('rect', { x: 0, y: 0, width: W, height: H, class: 'rv-g-bg' }));
    sv.append(s('path', { d: wps.map((v, i) => (i ? 'L' : 'M') + X(i).toFixed(1) + ' ' + Y(v).toFixed(1)).join(' ') + ` L ${W} ${H} L 0 ${H} Z`, class: 'rv-g-w' }));
    sv.append(s('line', { x1: 0, x2: W, y1: H / 2, y2: H / 2, class: 'rv-g-mid' }));
    if (hasT) { const mx = Math.max(1, ...spent.filter(x => x != null)); spent.forEach((v, k) => { if (v == null) return; const hh = Math.max(1, Math.sqrt(v / mx) * (T - 5)); sv.append(s('rect', { x: X(k + .15), width: Math.max(.8, (W / n) * .7), y: H + T - hh, height: hh, class: 'rv-g-t ' + (k % 2 ? 'b' : 'w') + (v >= slowAt ? ' slow' : '') }, s('title', null, `${v.toFixed(1)}s`))); }); }
    const curL = s('line', { x1: 0, x2: 0, y1: 0, y2: H + T, class: 'rv-g-cur' }); sv.append(curL);
    sv.addEventListener('click', ev => { const r = sv.getBoundingClientRect(); walk(); goto(Math.round(((ev.clientX - r.left) / r.width) * n)); });
    // the dots are separate so they stay round whatever the width
    const dots = R.moves.map((m, i) => ['brilliant', 'great', 'miss', 'mistake', 'blunder'].includes(m.kind) ? h('i', { style: `left:${(100 * X(i + 1) / W).toFixed(2)}%;top:${(100 * Y(wps[i + 1]) / (H + (hasT ? T : 0))).toFixed(1)}%;background:${KINDS[m.kind].c}` }) : null);
    graphEl.replaceChildren(h('div', { class: 'rv-gw' }, sv, ...dots.filter(Boolean)));
    graph = { cursor: p => { curL.setAttribute('x1', X(p)); curL.setAttribute('x2', X(p)); } };
  }

  goto(N, false);
  onKey = e => { if (e.target.closest && e.target.closest('input, textarea, select')) return;
    if (/^Arrow|^Home|^End/.test(e.key) && R) walk();
    if (e.key === 'ArrowLeft') { goto(ply - 1); e.preventDefault(); } else if (e.key === 'ArrowRight') { goto(ply + 1); e.preventDefault(); }
    else if (e.key === 'ArrowUp' || e.key === 'Home') { goto(0); e.preventDefault(); } else if (e.key === 'ArrowDown' || e.key === 'End') { goto(N); e.preventDefault(); } else if (e.key === 'f') flip(); };
  addEventListener('keydown', onKey);
  // ---------- run the engine ----------
  const pf = progress.querySelector('i'), pt = progress.querySelector('span'); drawHead();
  const show = r => { const first = !R; R = r; drawSummary(); drawGraph(); goto(first ? N : ply, false); };
  const done = await review({ key: G.key, moves: G.moves, startFen: G.startFen, white: G.white.rating, black: G.black.rating }, { stop: () => !me.on,
    onProgress: f => { pf.style.width = (100 * f).toFixed(1) + '%'; }, onFirst: r => { if (me.on) { show(r); pt.textContent = 'Looking deeper at the moves that matter'; } } });
  if (!me.on || !done) return;
  progress.remove(); show(done);
}

// ---------- paste a PGN ----------
export async function importPage(root, focus = true) {
  cleanup();
  const { parsePgn } = await import('../review/core.js');
  const ta = h('textarea', { class: 'input pgn-in', placeholder: '[Event "Live Chess"]\n[White "…"]\n[Black "…"]\n\n1. e4 e5 2. Nf3 Nc6 …', spellcheck: 'false', 'aria-label': 'PGN' });
  const err = h('p', { class: 'bad small' });
  const goBtn = h('button', { class: 'button', onclick: async () => {
    try {
      const p = parsePgn(ta.value), H = p.headers;
      await openReview({ white: { name: H.White || 'White', rating: +H.WhiteElo || null }, black: { name: H.Black || 'Black', rating: +H.BlackElo || null }, moves: p.moves, clocks: p.clocks, startFen: p.startFen,
        tc: H.TimeControl ? +H.TimeControl.split('+')[0] : null, result: H.Result && H.Result !== '*' ? H.Result.replace('1/2-1/2', '½-½') : '', reason: H.Termination || '', back: '/analysis/import' }, 'pgn');
    } catch (e) { err.textContent = e.message; }
  } }, 'Review game');
  const file = h('input', { type: 'file', accept: '.pgn,text/plain', hidden: true, onchange: async e => { const f = e.target.files[0]; if (f) ta.value = await f.text(); } });
  root.replaceChildren(h('div', { class: 'box pgn-box' }, h('h2', null, 'One game'),
    ta, err, h('div', { class: 'row' }, goBtn, h('button', { class: 'button button-empty', onclick: () => file.click() }, 'Open a .pgn file'), file)));
  if (focus) ta.focus();
}
