// Hypechess — the analysis board: any game, any position, with the engine beside it (AGPL-3.0-or-later)
// One page for a game you just finished here, one of your games from chess.com or Lichess, a pasted game and an empty board. A game is checked by
// itself: every move gets its mark. Whatever you try on the board becomes a side line, and the engine follows you there.
import { h, s, kv, fx, toast, prefs, bus, go } from '../util.js';
import { info } from '../info.js';
import { makeBoard, col, clockText, needsPromo, pickPromotion } from '../board.js';
import { Chess, dests, START } from '../chesslib.js';
import { Eng } from '../engine.js';
import { Scout } from '../scout.js';
import { root as newTree, add, line, path, isMain, fork, drop, number, size, toPgn, pack, unpack, code } from '../tree.js';
import { moveSound } from '../sound.js';
import { photo } from '../who.js';
import { face } from '../cast.js';
import { TCS, tcOf } from '../shared/config.js';
import { review, KINDS, ORDER, coach, scoreText, whiteEp, ep, perfFromAcc, evalPos } from '../review/core.js';
import { openingName, bookPlies } from '../openingbook.js';
import { icon } from '../round.js';
import { loadPanel, setupPanel } from './board-load.js';

let cur = null;
export function cleanup() { if (!cur) return; cur.on = false; if (cur.scout) cur.scout.end(); for (const f of cur.off) f(); cur = null; Eng.stop(); }

const phone = () => matchMedia('(pointer: coarse)').matches, BADK = ['inaccuracy', 'mistake', 'miss', 'blunder'], isBad = m => BADK.includes(m.kind);
const badge = (kind, size1 = 18) => { const K = KINDS[kind]; return h('span', { class: 'rv-badge k-' + kind, style: `--k:${K.c};--sz:${size1}px`, title: K.name }, K.sym); };
const boardBadge = kind => { const K = KINDS[kind]; // drawn on the square the piece went to (0..100)
  return { html: `<g transform="translate(74 4)"><circle cx="13" cy="13" r="13" fill="${K.c}" stroke="rgba(0,0,0,.35)" stroke-width="1.5"/><text x="13" y="${K.sym.length > 1 ? 18 : 18.5}" text-anchor="middle" font-family="Instrument Sans, Arial, sans-serif" font-weight="800" font-size="${K.sym.length > 1 ? 14 : 16}" fill="#fff">${K.sym.replace('<', '&lt;')}</text></g>` }; };
const HOW = { timeout: 'on time', checkmated: 'by checkmate', resigned: 'by resignation', abandoned: 'by abandonment', mate: 'by checkmate', resign: 'by resignation', flag: 'on time', time: 'on time', 'timevsinsufficient': 'insufficient material', 'insufficient': 'insufficient material', 'agreed': 'draw agreed', 'repetition': 'threefold repetition', 'stalemate': 'stalemate', '50move': '50-move rule' };

// G: a game { key, white, black, moves, clocks, tc, result, reason, orient, startFen, url }, or null for an empty board
// tree: moves somebody brought along instead · load: begin with the panel that opens games
export async function openBoard(rootEl, G = null, { tree = null, load = false, orient = null } = {}) {
  cleanup(); const me = cur = { on: true, off: [], scout: null }, alive = () => cur === me && me.on; let R = null, busy = false, mode = load ? 'load' : 'moves', K = Math.max(1, Math.min(5, prefs.get('lines', phone() ? 2 : 3))), engine = prefs.get('engine', true), arrows = prefs.get('engineArrow', true), noEngine = false, live = null, extra = 0;
  const T = G && G.tc ? (TCS[G.tc] || tcOf(String(G.tc).split('+')[0])) : null, base = T ? T.base : null; let side = orient || (G && G.orient) || 'w';

  // ---------- the moves ----------
  let tr = tree || newTree((G && G.startFen) || START), node = tr, game = [tr]; tr.g = 0;
  if (G) { let n = tr; for (const m of G.moves) { const k = add(n, m); if (!k) break; n = k; n.g = game.length; game.push(n); } node = game.at(-1); }
  const N = () => game.length - 1, moveOf = n => (R && n.g ? R.moves[n.g - 1] : null);
  const clockAt = (c, p) => { if (!G || !G.clocks || !G.clocks.length) return null; let v = base; for (let i = 0; i < p && i < G.clocks.length; i++) if ((i % 2 === 0 ? 'w' : 'b') === c && G.clocks[i] != null) v = G.clocks[i]; return v; };
  const inc = G ? +String(G.tc || '').split('+')[1] || 0 : 0, spent = G ? G.moves.map((_, k) => { const c = G.clocks && G.clocks[k], p = k > 1 ? G.clocks && G.clocks[k - 2] : base; return c == null || p == null ? null : Math.max(0, p - c + (k > 1 ? inc : 0)); }) : [], slowAt = base ? Math.max(2, base * .06) : Infinity;
  const overAt = fen => { const c = new Chess(fen); return c.isCheckmate() ? { lines: [], final: { mate: 0, cp: null, lost: true } } : c.isStalemate() || c.isInsufficientMaterial() ? { lines: [], final: { cp: 0, mate: null } } : null; };
  // what is known about a position: what the engine sees now, else what the check of the game saw
  const evalOf = n => { n.end ??= overAt(n.fen) || 0; if (n.end) return n.end; const a = me.scout && me.scout.seen.get(n.fen), b = R && n.g != null && R.evals[n.g]; return a && (a.depth >= 16 || !b) ? a : b || a || null; };
  // a mark for a move that was not in the game, once both positions have been looked at
  function judge(n) {
    if (!n.up) return null; if (n.book) return { kind: 'book', san: n.san, stm: n.up.fen.split(' ')[1], loss: 0, uci: n.uci }; const a = evalOf(n.up), b = evalOf(n), at = x => (x ? x.final ? 99 : x.depth || 14 : 0), d = Math.min(at(a), at(b)); if (d < 11 || !a || !a.lines[0]) return n.q || null; if (n.q && n.q.d >= Math.min(d, 18)) return n.q;
    const best = a.lines[0], E = ep(best), A = b.final ? (b.final.lost ? 1 : .5) : 1 - ep(b.lines[0]), loss = best.move === n.uci ? 0 : Math.max(0, E - A), stm = n.up.fen.split(' ')[1], x = add2(n.up, best.move); if (new Chess(n.up.fen).moves().length === 1) return n.q = { d, kind: 'forced', san: n.san, stm, loss: 0, uci: n.uci };
    return n.q = { d, kind: best.move === n.uci || loss < .002 ? 'best' : loss < .02 ? 'excellent' : loss < .05 ? 'good' : loss < .1 ? 'inaccuracy' : loss < .2 ? 'mistake' : 'blunder', san: n.san, bestSan: x || best.move, best: best.move, uci: n.uci, loss, stm };
  }
  const add2 = (n, u) => { try { return new Chess(n.fen).move({ from: u.slice(0, 2), to: u.slice(2, 4), promotion: u[4] || 'q' }).san; } catch (e) { return ''; } };

  // ---------- the page ----------
  const boardEl = h('div', { class: 'cg-board-el' }), barTxt = h('span', { class: 'rv-bar-t' }), bar = h('div', { class: 'rv-bar', role: 'img', 'aria-label': 'Who is winning' }, h('div', { class: 'rv-bar-w' }), barTxt);
  const pl = () => { const nm = h('a', { class: 'rv-pn' }), rt = h('span', { class: 'rv-pr' }), ck = h('span', { class: 'rv-ck' }); let pic = h('span', { class: 'avatar sm letter' }); const el = h('div', { class: 'rv-pl' }, pic, nm, rt, ck); el.set = p => { if (p.who || p.id) { const n = p.who ? face(p.who, { cls: 'sm', still: true }).el : photo(p.id, 'sm', p.name); pic.replaceWith(n); pic = n; } nm.textContent = p.name; if (p.href) nm.href = p.href; else nm.removeAttribute('href'); rt.textContent = p.rating ? `(${p.rating})` : ''; }; el.clock = t => { ck.textContent = t == null ? '' : clockText(t); }; return el; };
  const plTop = pl(), plBot = pl(), headEl = h('div', { class: 'rv-top' }), progI = h('i'), progT = h('span', null, 'Checking every move'), prog = h('div', { class: 'rv-prog', hidden: true }, progI, progT), graphEl = h('div', { class: 'rv-graph' }), sumEl = h('div', { class: 'rv-sum' });
  const coachB = h('span', { class: 'rv-coach-b' }), coachT = h('div', { class: 'rv-coach-t' }), coachE = h('span', { class: 'rv-coach-e' }), coachEl = h('div', { class: 'rv-coach' }, coachB, coachT, coachE), eg = h('div', { class: 'eg' }), movesEl = h('div', { class: 'rv-moves', tabindex: '-1' }), actRow = h('div', { class: 'rv-act' }), side2 = h('div', { class: 'ab-x' });
  const btn = (n, t, f) => h('button', { type: 'button', class: 'rv-nb', title: t, 'aria-label': t, onclick: f }, icon(n)), menuB = h('button', { type: 'button', class: 'rv-nb ab-m', title: 'More', 'aria-label': 'More', 'aria-expanded': 'false', onclick: e => { e.stopPropagation(); menu.hidden ? openMenu() : closeMenu(); } }, h('b', null, '⋯')), menu = h('div', { class: 'ab-menu', hidden: true });
  const nav = h('div', { class: 'rv-nav' }, btn('flip', 'Flip the board (f)', () => flip()), btn('first', 'Start', () => step(tr)), btn('prev', 'Back (←)', () => back()), btn('next', 'Next (→)', () => next()), btn('last', 'End', () => step(line(node).at(-1))), menuB, menu);
  const panel = h('div', { class: 'rv-panel' }, headEl, prog, graphEl, sumEl, coachEl, eg, movesEl, side2, actRow, nav); rootEl.replaceChildren(h('div', { class: 'rv ab' }, h('div', { class: 'rv-left' }, plTop, h('div', { class: 'rv-bw' }, bar, h('div', { class: 'board-wrap' }, boardEl)), plBot), panel));
  const cg = makeBoard(boardEl, { orientation: col(side), movable: { free: false, color: 'both', showDests: true, events: { after: tried } }, premovable: { enabled: false }, drawable: { enabled: true } });
  const players = () => { const L = G ? [G.white, G.black] : [{ name: 'White' }, { name: 'Black' }]; plTop.set(side === 'w' ? L[1] : L[0]); plBot.set(side === 'w' ? L[0] : L[1]); };
  const setMode = m => { mode = m; panel.classList.toggle('reviewing', m === 'moves'); panel.classList.toggle('panelx', m === 'load' || m === 'setup'); headEl.hidden = !G || m === 'load' || m === 'setup'; graphEl.hidden = !R || m === 'load' || m === 'setup'; plTop.parentNode.classList.toggle('noname', !G || m === 'load' || m === 'setup'); };

  // ---------- drawing ----------
  function setBar(n) {
    const e = evalOf(n), stm = n.fen.split(' ')[1]; if (!e) { bar.classList.add('none'); barTxt.textContent = ''; return; } const lost = e.final && e.final.lost, t = e.final || e.lines[0] || { cp: 0 }, w = lost ? (stm === 'w' ? 0 : 1) : whiteEp(t, stm);
    bar.classList.remove('none'); bar.style.setProperty('--w', w.toFixed(4)); barTxt.textContent = lost ? (stm === 'w' ? '0-1' : '1-0') : e.final ? '½' : scoreText(t, stm).replace(/^[+-]/, ''); bar.classList.toggle('wlead', w >= .5);
  }
  function shapes() {
    const L = [], m = moveOf(node) || (node.up && judge(node)), bad = m && (isBad(m) || m.kind === 'good'); if (m && (moveOf(node) || isBad(m) || m.kind === 'best' || m.kind === 'book')) L.push({ orig: node.last[1], customSvg: boardBadge(m.kind) });
    if (moveOf(node) && bad && m.best && m.best !== m.uci) L.push({ orig: m.best.slice(0, 2), dest: m.best.slice(2, 4), brush: 'green' });
    else if (engine && arrows && mode === 'moves' && !retryFor) { const e = evalOf(node), b = e && e.lines && e.lines[0]; if (b) L.push({ orig: b.move.slice(0, 2), dest: b.move.slice(2, 4), brush: 'blue', modifiers: { lineWidth: 8.5 } }); } return L;
  }
  let graph = null, op = null, retryFor = null, opAt = 0;
  function show(n, { sound = true } = {}) {
    if (!alive()) return; const was = node; node = n; retryFor = null; extra = 0; const c = new Chess(n.fen), t = col(c.turn());
    cg.set({ fen: n.fen, lastMove: n.last || undefined, turnColor: t, check: c.inCheck() ? t : false, movable: { free: false, color: 'both', dests: dests(c), events: { after: tried } }, drawable: { shapes: [] }, events: { select: null } }); if (sound && n.mv && n !== was) moveSound(n.mv);
    if (G) { const p = n.g ?? fork(n).g ?? N(); plTop.clock(clockAt(side === 'w' ? 'b' : 'w', p)); plBot.clock(clockAt(side, p)); } live = null; look(); draw(); drawMoves(); if (graph) graph.cursor(n.g ?? fork(n).g ?? 0);
    const my = ++opAt; if (!R) { const L = path(n), F = L.map(x => x.fen); Promise.all([openingName(F), tr.fen === START ? bookPlies(F, L.slice(1).map(x => x.uci)) : 0]).then(([o, b]) => { L.slice(1, b + 1).forEach(x => { x.book = true; }); if (my === opAt && alive()) { op = o; draw(); } }).catch(() => {}); } if (!G) keep();
  }
  // everything that changes while the engine thinks
  function draw() { setBar(node); cg.set({ drawable: { autoShapes: shapes() } }); drawCoach(); drawLines(); drawActs(); }
  function drawCoach() {
    const m = moveOf(node) || (node.up && judge(node)), e = evalOf(node), stm = node.fen.split(' ')[1], name = R ? R.opening : op; coachEl.style.setProperty('--k', m ? KINDS[m.kind].c : 'var(--line2)'); if (retryFor) return;
    coachE.textContent = !e ? '' : e.final && e.final.lost ? 'Checkmate' : e.final ? 'Draw' : scoreText(e.lines[0], stm); if (!node.up) { coachB.replaceChildren(); coachT.replaceChildren(tr.fen === START ? 'Start of the game' : 'The position you set up'); return; }
    coachB.replaceChildren(m ? badge(m.kind, 26) : ''); const left = node.g ? clockAt(node.g % 2 ? 'w' : 'b', node.g) : null, sub = [node.g && spent[node.g - 1] != null ? `${spent[node.g - 1].toFixed(1)}s on this move` : '', left != null && base ? `${clockText(left)} left` : '', !G && name ? name.name : ''].filter(Boolean).join(' · ');
    coachT.replaceChildren(m ? coach(m) : node.end && node.end.final ? (node.end.final.lost ? `${node.san} is checkmate.` : 'A draw.') : name && !G ? name.name : `${number(node, true)} ${node.san}`, m && sub ? h('small', null, sub) : '');
  }

  // ---------- the engine ----------
  const sans = new Map(), sanLine = (fen, pv) => { const key = fen + pv.slice(0, 9).join(); let L = sans.get(key); if (L) return L; const c = new Chess(fen); L = []; for (const u of pv.slice(0, 9)) { let m = null; try { m = c.move({ from: u.slice(0, 2), to: u.slice(2, 4), promotion: u[4] || 'q' }); } catch (e) {} if (!m) break; L.push([u, m.san, m.color]); } sans.set(key, L); if (sans.size > 500) sans.delete(sans.keys().next().value); return L; };
  me.scout = new Scout(o => { if (!alive()) return; if (!o) { noEngine = true; return draw(); } if (o.fen !== node.fen) return; live = o; if (o.done || !me.t) { me.t = 0; } draw(); });
  function look() { const c = new Chess(node.fen), n = c.moves().length, want = engine && !noEngine && mode === 'moves' && !document.hidden && n && !c.isInsufficientMaterial() && !(busy && node.g != null); if (want) me.scout.look(node.fen, n, K, extra); else me.scout.stop(); }
  const onHide = () => { if (alive()) look(); }; document.addEventListener('visibilitychange', onHide); me.off.push(() => document.removeEventListener('visibilitychange', onHide));
  const sw = h('button', { type: 'button', class: 'eg-s', role: 'switch', onclick: () => { engine = !engine; prefs.set('engine', engine); look(); draw(); } }, h('i')), egT = h('b', null, 'Stockfish'), egD = h('span'), more = h('button', { type: 'button', class: 'linkish', onclick: () => { extra += 8; look(); drawLines(); } }, 'Go deeper'), egL = h('div', { class: 'eg-l' }); eg.append(h('div', { class: 'eg-h' }, sw, egT, egD, more), egL);
  let lineKey = '';
  function drawLines() {
    sw.setAttribute('aria-checked', String(engine)); sw.setAttribute('aria-label', 'Engine'); eg.classList.toggle('off', !engine || noEngine); if (noEngine) { egD.textContent = 'cannot run in this browser'; more.hidden = true; egL.replaceChildren(); return; } const e = evalOf(node), stm = node.fen.split(' ')[1], o = live || (e && e.depth ? e : null);
    more.hidden = !(engine && live && live.done && live.lines[0] && live.lines[0].mate == null && extra < 24); egD.textContent = !engine ? 'off' : e && e.final ? '' : live ? `depth ${live.depth}` : busy && node.g != null ? 'checking the game first' : 'thinking'; const L = !engine || !e || e.final ? [] : (o || e).lines.slice(0, K), key = node.fen + JSON.stringify(L.map(x => [x.cp, x.mate, x.pv.slice(0, 9)])) + K + engine; if (key === lineKey) return; lineKey = key;
    if (!engine) return egL.replaceChildren(); if (e && e.final) return egL.replaceChildren(h('p', null, e.final.lost ? 'Checkmate' : 'Draw'));
    egL.replaceChildren(...Array.from({ length: K }, (_, i) => { const x = L[i]; if (!x) return h('div', { class: 'eg-r none' }, h('b', null, ' ')); const w = whiteEp(x, stm) >= .5, M = sanLine(node.fen, x.pv); let p = node.ply; return h('div', { class: 'eg-r' }, h('b', { class: w ? 'w' : 'b' }, scoreText(x, stm)), h('span', null, ...M.map(([u, t], j) => { const no = p % 2 ? (j ? '' : (p >> 1) + 1 + '…') : (p >> 1) + 1 + '.'; p++; return h('button', { type: 'button', onclick: () => { let n = node; for (const [v] of M.slice(0, j + 1)) n = add(n, v) || n; show(n); } }, no ? h('i', null, no) : '', t); }))); }));
  }

  // ---------- the list of moves, with the side lines under the row they belong to ----------
  function drawMoves() {
    const out = [], on = n => n === node, cell = n => { const m = moveOf(n), k = m ? (!['best', 'excellent', 'good', 'forced'].includes(m.kind) ? m.kind : null) : null, sec = n.g ? spent[n.g - 1] : null; return h('button', { type: 'button', class: 'rv-m' + (on(n) ? ' cur' : ''), onclick: () => show(n) }, R && n.g ? (k ? badge(k, 15) : h('i', { class: 'rv-sp' })) : '', n.san, sec == null ? null : h('em', { class: sec >= slowAt ? 'slow' : '' }, sec < 10 ? sec.toFixed(1) : Math.round(sec))); };
    const vl = (n, first) => { const L = []; for (let k = n, f = first; k; k = k.kids[0]) { const no = number(k, f); f = false; if (no) L.push(h('i', null, no)); const q = k.q; L.push(h('button', { type: 'button', class: 'tv-m' + (on(k) ? ' cur' : ''), onclick: () => show(k) }, k.san, q && isBad(q) ? h('small', { style: `color:${KINDS[q.kind].c}` }, KINDS[q.kind].sym) : '')); if (k !== n) for (const z of k.up.kids.slice(1)) { L.push(h('span', { class: 'tv-s' }, '(', ...vl(z, true), ')')); f = true; } } return L; };
    const sideOf = n => n.up.kids.slice(1).map(k => h('div', { class: 'tv' + (path(node).includes(k) ? ' on' : '') }, h('span', null, ...vl(k, true)), h('button', { type: 'button', class: 'tv-x', title: 'Remove this line', 'aria-label': 'Remove this line', onclick: () => { const here = path(node).includes(k); drop(k); if (here) show(k.up, { sound: false }); else { drawMoves(); if (!G) keep(); } } }, '×')));
    const L = line(tr).slice(1); for (let i = 0; i < L.length;) { const a = L[i], white = a.ply % 2 === 1, b = white ? L[i + 1] : a; out.push(h('i', { class: 'rv-n' }, (a.ply - 1 >> 1) + 1), white ? cell(a) : h('span', { class: 'rv-m empty' }, '…'), b ? cell(b) : h('span', { class: 'rv-m empty' })); if (white) out.push(...sideOf(a)); if (b) out.push(...sideOf(b)); i += white && b ? 2 : 1; }
    if (!L.length) out.push(h('p', { class: 'ab-0' }, 'Move a piece. Everything you try is kept here.')); movesEl.replaceChildren(...out); const c = movesEl.querySelector('.cur'); if (c) { const a = c.offsetTop, H = movesEl.clientHeight; if (a < movesEl.scrollTop + 24) movesEl.scrollTop = Math.max(0, a - H / 3); else if (a + c.offsetHeight > movesEl.scrollTop + H - 24) movesEl.scrollTop = a - H * .6; } else movesEl.scrollTop = 0;
  }

  // ---------- going through ----------
  // on a phone the board has to be on the screen again
  const up = () => { const t = boardEl.getBoundingClientRect().top; if (t < 40) window.scrollTo({ top: Math.max(0, scrollY + t - 112) }); };
  const step = n => { if (mode !== 'moves') { setMode('moves'); up(); } if (n && n !== node) show(n); else { look(); draw(); } }, back = () => step(node.up || node), next = () => step(node.kids[0] || node);
  function flip() { side = side === 'w' ? 'b' : 'w'; bar.classList.toggle('flip', side === 'b'); cg.set({ orientation: col(side) }); players(); show(node, { sound: false }); }
  async function tried(o, d) {
    let u = o + d; const c = new Chess(node.fen); if (needsPromo(c, o, d)) { u += await pickPromotion(cg.el, col(c.turn()), d, cg.orientation === 'black', () => !alive()); if (!alive()) return; } const m = retryFor, n = add(node, u); if (!n) return show(node, { sound: false }); if (mode !== 'moves') setMode('moves'); if (!m) return show(n);
    // "Try again": is it a better one than the one from the game?
    if (u === m.uci || u.slice(0, 4) === m.uci.slice(0, 4)) { say(null, 'That is the move from the game. Try another.'); return setTimeout(() => { if (alive()) retry(m); }, 700); } if (!n.g && !n.kids.length && n.up.kids.length > 1 && !n.q) drop(n); moveSound(n.mv); cg.set({ fen: n.fen, lastMove: n.last, movable: { dests: new Map() }, drawable: { autoShapes: [] } }); if (u === m.best) { say('best', `${n.san} is the best move!`); return setTimeout(() => alive() && offer(m), 100); }
    say(null, 'Checking…'); const e = await evalPos(n.fen, { nodes: 150000, movetime: 250 }); if (!alive()) return; const A = 1 - ep(e.final ? (e.final.lost ? { mate: -1 } : e.final) : e.lines[0]), loss = Math.max(0, m.epBest - A); say(loss < .02 ? 'excellent' : loss < .05 ? 'good' : 'mistake', loss < .05 ? `${n.san} works too. Well found.` : `${n.san} is not it either.`); offer(m);
  }
  const say = (kind, text) => { coachB.replaceChildren(kind ? badge(kind, 26) : ''); coachT.textContent = text; coachE.textContent = ''; coachEl.style.setProperty('--k', kind ? KINDS[kind].c : 'var(--line2)'); }, offer = m => actRow.replaceChildren(h('button', { type: 'button', class: 'button button-empty small', onclick: () => retry(m) }, 'Try again'), h('button', { type: 'button', class: 'button button-empty small', onclick: () => show(game[m.ply + 1]) }, 'Show me'), h('button', { type: 'button', class: 'button small', onclick: () => { node = game[m.ply + 1]; nextBad(); } }, 'Next mistake'));
  function retry(m) { show(game[m.ply], { sound: false }); retryFor = m; me.scout.stop(); cg.set({ drawable: { autoShapes: [] } }); say(null, `Find a better move for ${m.stm === 'w' ? 'White' : 'Black'} than ${m.san}.`); eg.classList.add('off'); egL.replaceChildren(); lineKey = ''; actRow.replaceChildren(h('button', { type: 'button', class: 'button button-empty small', onclick: () => show(game[m.ply + 1]) }, 'Show me')); }
  const mine = m => !G || !G.orient || m.stm === G.orient;
  // your own mistakes, without the small ones: those are noise in fast chess
  function nextBad() { const from = node.g ?? fork(node).g ?? 0, i = R.moves.findIndex((m, k) => k + 1 > from && isBad(m) && m.kind !== 'inaccuracy' && mine(m)); if (i < 0) { toast('No more mistakes after this move.'); return; } step(game[i + 1]); }
  function drawActs() {
    if (retryFor) return; const m = moveOf(node), b = (t, f, cls = 'button-empty ') => h('button', { type: 'button', class: `button ${cls}small`, onclick: f }, t), out = []; if (R) { if (node.g == null) out.push(b(G && !G.free ? 'Back to the game' : 'Back', () => show(fork(node).up || node, { sound: false }), '')); else { out.push(b('Report', () => { setMode('report'); look(); })); if (m && isBad(m) && mine(m)) out.push(b('Try again', () => retry(m))); if (R.moves.some(x => isBad(x) && x.kind !== 'inaccuracy' && mine(x))) out.push(b('Next mistake', nextBad, '')); } }
    else if (!G) { if (!isMain(node)) out.push(b('Back', () => show(fork(node).up, { sound: false }))); out.push(b('New', () => fresh())); if (line(tr).length > 6) out.push(b('Check these moves', checkThese, '')); }
    const key = out.map(x => x.textContent).join('|') + node.id; if (key === actKey) return; actKey = key; actRow.replaceChildren(...out);
  }
  let actKey = '';
  // an empty board turns into a game: the moves of its first line are checked like any other
  function checkThese() { const L = line(tr); G = { key: null, free: true, white: { name: 'White' }, black: { name: 'Black' }, moves: L.slice(1).map(n => n.uci), result: '', orient: null, startFen: tr.fen === START ? null : tr.fen }; game = L; L.forEach((n, i) => { n.g = i; }); check(); }
  function fresh() { G = null; R = null; graph = null; game = []; tr = newTree(); node = tr; actKey = ''; me.scout.stop(); graphEl.replaceChildren(); sumEl.replaceChildren(); kv.set('board', null); players(); openLoad(); }

  // ---------- the report ----------
  let allKinds = false;
  function drawHead() { if (!G) return; const one = (p, a, c) => h('div', { class: 'rv-side ' + c }, h('span', { class: 'rv-nm' }, h('b', null, p.name)), h('strong', null, a == null ? '' : fx(a, 1))); headEl.replaceChildren(one(G.white, R && R.acc.w, 'w'), h('div', { class: 'rv-res' }, h('b', null, G.result || '–'), h('span', null, HOW[G.reason] || (G.reason && String(G.reason).length < 22 ? String(G.reason) : ''))), one(G.black, R && R.acc.b, 'b')); }
  function drawSummary() {
    drawHead(); const row = k => h('div', { class: 'rv-cnt' }, h('span', { class: 'rv-cw' }, String(R.counts.w[k] || 0)), h('span', { class: 'rv-cl' }, badge(k, 18), KINDS[k].name), h('span', { class: 'rv-cb' }, String(R.counts.b[k] || 0))), kinds = allKinds ? ORDER : ['brilliant', 'great', 'best', 'mistake', 'miss', 'blunder'];
    // up to three moves that decided the game: the biggest losses, plus your best find
    const keys = R.moves.filter(m => mine(m) && ['mistake', 'miss', 'blunder'].includes(m.kind)).sort((a, b) => b.loss - a.loss).slice(0, 3).concat(R.moves.filter(m => mine(m) && m.kind === 'brilliant').slice(0, 1)).sort((a, b) => a.ply - b.ply);
    const kmove = m => h('button', { type: 'button', class: 'rv-key', onclick: () => { step(game[m.ply + 1]); up(); } }, badge(m.kind, 22), h('span', null, h('b', null, `${number(game[m.ply + 1], true)} ${m.san}`), h('small', null, m.kind === 'brilliant' ? 'A sacrifice that works' : `${m.bestSan} was better`)), h('em', null, m.loss >= .02 ? `−${Math.round(100 * m.loss)}%` : ''));
    const plays = N() >= 24 ? h('div', { class: 'rv-cnt rv-gr' }, h('span', { class: 'rv-cw' }, String(perfFromAcc(R.acc.w) || '–')), h('span', { class: 'rv-cl' }, 'Played like', info('Played like', 'A rough guess from accuracy alone. Labels use chess.com\'s published limits; Brilliant and Great follow its description, since the exact rules are private.')), h('span', { class: 'rv-cb' }, String(perfFromAcc(R.acc.b) || '–'))) : null;
    sumEl.replaceChildren(keys.length ? h('div', { class: 'rv-keys' }, ...keys.map(kmove)) : h('p', { class: 'muted rv-clean' }, 'No big mistakes in this game.'), h('div', { class: 'rv-cnts' }, ...kinds.map(row), plays), h('button', { type: 'button', class: 'linkish small rv-all', onclick: () => { allKinds = !allKinds; drawSummary(); } }, allKinds ? 'Fewer' : 'All move types'),
      h('button', { type: 'button', class: 'button big rv-start', onclick: () => { if (R.moves.some(m => mine(m) && ['mistake', 'miss', 'blunder'].includes(m.kind))) { node = tr; nextBad(); } else step(game[N() ? 1 : 0]); } }, 'Go through the game'), h('div', { class: 'ab-r2' }, h('button', { type: 'button', class: 'linkish', onclick: share }, 'Copy a link to it'), h('button', { type: 'button', class: 'linkish', onclick: () => (location.pathname === '/analysis' ? fresh() : go('/analysis')) }, 'Another game')));
  }
  // who was winning, and under it how long each move took
  function drawGraph() {
    const W = 360, H = 74, TT = 26, n = Math.max(1, N()), hasT = spent.some(x => x != null) && G.clocks, wps = R.evals.map((e, i) => { const stm = game[i].fen.split(' ')[1]; if (!e) return .5; if (e.final) return e.final.lost ? (stm === 'w' ? 0 : 1) : .5; return whiteEp(e.lines[0] || { cp: 0 }, stm); }), X = i => i / n * W, Y = v => (1 - v) * H;
    const sv = s('svg', { viewBox: `0 0 ${W} ${H + (hasT ? TT : 0)}`, preserveAspectRatio: 'none', class: 'rv-g', role: 'img', 'aria-label': 'Who was winning, move by move, and the time spent on each move' }); sv.append(s('rect', { x: 0, y: 0, width: W, height: H, class: 'rv-g-bg' }), s('path', { d: wps.map((v, i) => (i ? 'L' : 'M') + X(i).toFixed(1) + ' ' + Y(v).toFixed(1)).join(' ') + ` L ${W} ${H} L 0 ${H} Z`, class: 'rv-g-w' }), s('line', { x1: 0, x2: W, y1: H / 2, y2: H / 2, class: 'rv-g-mid' }));
    if (hasT) { const mx = Math.max(1, ...spent.filter(x => x != null)); spent.forEach((v, k) => { if (v == null) return; const hh = Math.max(1, Math.sqrt(v / mx) * (TT - 5)); sv.append(s('rect', { x: X(k + .15), width: Math.max(.8, W / n * .7), y: H + TT - hh, height: hh, class: 'rv-g-t ' + (k % 2 ? 'b' : 'w') + (v >= slowAt ? ' slow' : '') }, s('title', null, `${v.toFixed(1)}s`))); }); }
    const curL = s('line', { x1: 0, x2: 0, y1: 0, y2: H + TT, class: 'rv-g-cur' }); sv.append(curL); sv.addEventListener('click', ev => { const r = sv.getBoundingClientRect(); step(game[Math.max(0, Math.min(N(), Math.round((ev.clientX - r.left) / r.width * n)))]); });
    // the dots are separate so they stay round whatever the width
    const dots = R.moves.map((m, i) => (['brilliant', 'great', 'miss', 'mistake', 'blunder'].includes(m.kind) ? h('i', { style: `left:${(100 * X(i + 1) / W).toFixed(2)}%;top:${(100 * Y(wps[i + 1]) / (H + (hasT ? TT : 0))).toFixed(1)}%;background:${KINDS[m.kind].c}` }) : null)); graphEl.hidden = mode === 'load' || mode === 'setup'; graphEl.replaceChildren(h('div', { class: 'rv-gw' }, sv, ...dots.filter(Boolean))); graph = { cursor: p => { curL.setAttribute('x1', X(p)); curL.setAttribute('x2', X(p)); } }; graph.cursor(node.g ?? 0);
  }
  async function check() {
    busy = true; R = null; prog.hidden = false; progI.style.width = 0; progT.textContent = 'Checking every move'; setMode('report'); players(); drawHead(); sumEl.replaceChildren(); show(node, { sound: false }); const g0 = G;
    const got = r => { const first = !R; R = r; drawSummary(); drawGraph(); if (first) show(node, { sound: false }); else { draw(); drawMoves(); } }, done = await review({ key: G.key, moves: G.moves, startFen: G.startFen, white: G.white.rating, black: G.black.rating }, { stop: () => !alive() || G !== g0, onProgress: f => { progI.style.width = (100 * f).toFixed(1) + '%'; }, onFirst: r => { if (alive() && G === g0) { got(r); progT.textContent = 'Looking deeper at the moves that matter'; } } });
    if (!alive() || G !== g0) return; busy = false; prog.hidden = true; if (done) got(done); look();
  }

  // ---------- more ----------
  const copy = async (text, word) => { try { await navigator.clipboard.writeText(text); toast(word, 'ok'); } catch (e) { prompt('Copy this', text); } }, H = () => (G ? { white: G.white.name, black: G.black.name, result: (G.result || '').replace('½-½', '1/2-1/2'), tc: G.tc } : {});
  function share() { const url = `${location.origin}/analysis/g/` + code(tr, { white: G && !G.free ? G.white.name : '', black: G && !G.free ? G.black.name : '', result: G && G.result, orient: side }); if (navigator.share && phone()) return navigator.share({ title: 'A game on Hypechess', url }).catch(() => {}); return copy(url, 'Link copied. Whoever opens it sees the game and the engine.'); }
  const closeMenu = () => { menu.hidden = true; menuB.setAttribute('aria-expanded', 'false'); }, shut = e => { if (!menu.hidden && !menu.contains(e.target)) closeMenu(); }; document.addEventListener('click', shut); me.off.push(() => document.removeEventListener('click', shut));
  function openMenu() {
    const it = (t, f) => h('button', { type: 'button', onclick: () => { closeMenu(); f(); } }, t); menu.hidden = false; menuB.setAttribute('aria-expanded', 'true');
    menu.replaceChildren(h('div', { class: 'ab-ml' }, h('span', null, 'Lines'), h('div', { class: 'seg seg-sm' }, ...[1, 2, 3, 4, 5].map(k => h('button', { type: 'button', 'aria-pressed': String(k === K), onclick: e => { K = k; prefs.set('lines', k); e.currentTarget.parentNode.querySelectorAll('button').forEach(b => b.setAttribute('aria-pressed', String(b === e.currentTarget))); lineKey = ''; look(); draw(); } }, String(k))))), it(arrows ? 'Hide the arrow of the best move' : 'Show the arrow of the best move', () => { arrows = !arrows; prefs.set('engineArrow', arrows); draw(); }),
      it('Copy a link', share), it('Copy the moves (PGN)', () => copy(toPgn(tr, H()), 'Moves copied')), it('Copy the position (FEN)', () => copy(node.fen, 'Position copied')), it('Set up a position', openSetup), G && G.url ? h('a', { href: G.url, target: '_blank', rel: 'noopener' }, 'Open the original') : '');
  }
  const keep = () => { if (tr.kids.length || tr.fen !== START) kv.set('board', { ...pack(tr), at: Date.now() }).catch(() => {}); };
  // ---------- opening something else, setting up a position ----------
  function openLoad() { setMode('load'); me.scout.stop(); bar.classList.add('none'); show(node, { sound: false }); loadPanel(side2, { alive: () => alive() && mode === 'load', last: async () => { const o = await kv.get('board', null); return o && o.t && (o.t.length || o.fen !== START) ? { n: size(unpack(o)), open: () => { tr = unpack(o); game = []; node = line(tr).at(-1); setMode('moves'); show(node, { sound: false }); } } : null; }, open: r => { tr = r.root; game = []; node = r.at || tr; if (r.orient && r.orient !== side) { side = r.orient; bar.classList.toggle('flip', side === 'b'); cg.set({ orientation: col(side) }); players(); } setMode('moves'); show(node, { sound: false }); }, setup: openSetup }); }
  function openSetup() { const was = node, wasG = G; setMode('setup'); me.scout.stop(); setupPanel(side2, cg, { fen: node.fen, done: fen => { if (fen == null) { G = wasG; if (!tr.kids.length && tr.fen === START && load) return openLoad(); setMode('moves'); return show(was, { sound: false }); } G = null; R = null; graph = null; graphEl.replaceChildren(); sumEl.replaceChildren(); actKey = ''; if (location.pathname !== '/analysis') history.replaceState(null, '', '/analysis'); tr = newTree(fen); game = []; node = tr; players(); setMode('moves'); show(tr, { sound: false }); } }); }

  const onKey = e => {
    if (!alive() || mode === 'setup' || (e.target.closest && e.target.closest('input, textarea, select')) || e.ctrlKey || e.metaKey || e.altKey) return; const K1 = { ArrowLeft: back, ArrowRight: next, ArrowUp: () => step(tr), Home: () => step(tr), ArrowDown: () => step(line(node).at(-1)), End: () => step(line(node).at(-1)), f: flip, e: () => sw.click(), ' ': () => { const x = evalOf(node), b = x && x.lines && x.lines[0]; if (engine && b && !(e.target.closest && e.target.closest('button, a'))) step(add(node, b.move)); } }[e.key]; if (!K1) return; if (e.key === ' ' && e.target.closest && e.target.closest('button, a')) return; e.preventDefault(); K1();
  }; addEventListener('keydown', onKey); me.off.push(() => removeEventListener('keydown', onKey));
  let wheel = 0; boardEl.addEventListener('wheel', e => { if (mode !== 'moves' || e.ctrlKey || Math.abs(e.deltaY) < 4) return; e.preventDefault(); const t = performance.now(); if (t - wheel < 45) return; wheel = t; if (e.deltaY > 0) next(); else back(); }, { passive: false });

  bar.classList.toggle('flip', side === 'b'); players(); if (load) openLoad(); else { setMode('moves'); if (G) check(); else show(node, { sound: false }); }
}

// ---------- /analysis, and a game or a position somebody sent you: /analysis/g/<code> ----------
export async function render(root, what, code1) {
  if (what === 'famous') { const { CLASSICS } = await import('../classics.js'), g = Object.hasOwn(CLASSICS, code1 || '') ? CLASSICS[code1] : null; if (g) { document.title = `${g.name} · Hypechess`; return openBoard(root, { key: 'famous:' + code1, white: { name: g.white }, black: { name: g.black }, moves: g.moves.split(' '), result: g.result, reason: '', orient: null, both: true }, { orient: g.orient }); } }
  if (what === 'g' && code1) { const d = (await import('../tree.js')).decode(code1); if (!d) return root.replaceChildren(h('div', { class: 'box friend-box' }, h('h2', null, 'This link is not complete'), h('p', { class: 'muted' }, 'Ask for it again, or open a game yourself.'), h('a', { class: 'button big', href: '/analysis' }, 'Analysis'))); const L = line(d.root).slice(1); if (L.length > 9) { document.title = `${d.white || 'White'} vs ${d.black || 'Black'} · Hypechess`; return openBoard(root, { key: null, white: { name: d.white || 'White' }, black: { name: d.black || 'Black' }, moves: L.map(n => n.uci), result: d.result, orient: d.white || d.black ? d.orient : null, startFen: d.root.fen === START ? null : d.root.fen }, { orient: d.orient }); } return openBoard(root, null, { tree: d.root, orient: d.orient }); }
  return openBoard(root, null, { load: true });
}
