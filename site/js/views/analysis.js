// hypechess — analysis: the board, the moves and Stockfish. Beside them a panel: openings, preparing for an opponent, the review, your files, your games (AGPL-3.0-or-later)
import { h, s as svg, go, prefs, toast } from '../util.js';
import { myId, nameBox, setMyId, open, isMe } from '../who.js';
import { S, loadUser, oneGame, recordOf, nameOf, baseOf } from '../data.js';
import { makeBoard, playerBar, clockText, pickPromotion, isPromotion, col } from '../board.js';
import { Chess, START, dests } from '../chesslib.js';
import * as Tree from '../tree.js';
import { Stream, Eng, threads, canFull, hasFull, getFull } from '../engine.js';
import { openingName } from '../openingbook.js';
import { openings, ask as askSite } from './an/openings.js';
import { opponent } from './an/opponent.js';
import { files } from './an/files.js';
import * as DB from '../otb/db.js';
import { review, say, scoreText, whiteEp, accuracies, KINDS, BAD } from '../review/core.js';
import { passed } from '../tactics.js';
import { judge, loss } from '../review/verdict.js';
import { moveSound, play } from '../sound.js';
import { gameTable, resultOf } from '../gamelist.js';

let undo = [], life = 0, given = null;
export const give = rec => { given = rec; }; // a game that is on neither site, such as one against a clone
export const stays = true; // signing in or out must not take away what is on the board
export function cleanup() { life++; undo.splice(0).forEach(f => f()); }
const IC = { first: 'M6 5h3v14H6zM20 5v14l-10-7z', prev: 'M16 5v14L6 12z', next: 'M8 5v14l10-7z', last: 'M15 5h3v14h-3zM4 5v14l10-7z', flip: 'M7 4 3 8l4 4V9h10V7H7zm10 8v3H7v2h10v3l4-4z', bad: 'M10.500 3h3l-.5 11h-2zM10.500 17h3v3h-3z' };
const icon = k => svg('svg', { viewBox: '0 0 24 24', 'aria-hidden': 'true' }, svg('path', { d: IC[k] }));

export async function render(root, a = '', b = '') {
  const mine = ++life, gone = () => mine !== life, id = a && a !== 'board' && a[0] !== '~' ? a : '', who = id || myId();
  // g: the game that is open, if it is one. R: the review, RL the moves it is about. T: what is known about the game (names, event)
  let g = null, tree = Tree.root(), cur = tree, R = null, RL = [], side = 'w', names = ['White', 'Black'], T = {}, on = prefs.get('engine', true), threat = false, quiz = null, drill = null, eng = new Stream(), stopRead = false, readNo = 0;
  // ---------- the page ----------
  const top = playerBar('Black', 'b'), bottom = playerBar('White', 'w'), boardEl = h('div', { class: 'board' }), fill = h('i'), gauge = h('div', { class: 'gauge', role: 'img', 'aria-label': 'Evaluation' }, fill), value = h('strong', { class: 'n' }, '0.0'), depth = h('span', { class: 'dim' }), pvs = h('div', { class: 'pvs' }), list = h('div', { class: 'mvs' }), note = h('div', { class: 'note' });
  const sw = h('input', { type: 'checkbox', checked: on, 'aria-label': 'Stockfish', onchange: () => { on = sw.checked; prefs.set('engine', on); think(); } }), lines = h('select', { 'aria-label': 'Number of lines', onchange: () => { prefs.set('lines', +lines.value); think(); } }, ...[1, 2, 3, 5].map(n => h('option', { value: n }, n === 1 ? '1 line' : n + ' lines'))); lines.value = prefs.get('lines', 3);
  const kind = h('select', { 'aria-label': 'Engine', onchange: () => setKind(kind.value) }, h('option', { value: 'lite' }, 'Stockfish 19 light'), h('option', { value: 'full' }, 'Stockfish 19 full')), on8 = h('button', { type: 'button', class: 'tog', 'aria-pressed': 'false', title: 'Keep calculating until you stop it', onclick: () => { eng.deep = !eng.deep; on8.setAttribute('aria-pressed', eng.deep); think(); } }, 'No limit'), eng2 = h('div', { class: 'eng2' }, lines, kind, on8); if (!canFull()) kind.lastChild.remove();
  const key = (k, label, f) => h('button', { type: 'button', title: label, 'aria-label': label, onclick: f }, icon(k)), keys = h('div', { class: 'keys' }, key('flip', 'Flip the board (F)', flip), key('first', 'Start', () => to(tree)), key('prev', 'Back (←)', back), key('next', 'Forward (→)', fwd), key('last', 'End', () => to(Tree.line(cur).at(-1))), key('bad', 'Next mistake (M)', nextBad));
  const graph = h('div', { class: 'graph', hidden: true }), sum = h('div'), tools = h('div', { class: 'tl' }), tabs = h('div', { class: 'tabs', role: 'tablist' }), slot = h('div', { class: 'slot' });
  root.append(h('div', { class: 'an' }, gauge, h('div', null, top.el, boardEl, bottom.el), h('section', { class: 'side', 'aria-label': 'Moves' }, h('div', { class: 'eng' }, sw, value, depth), eng2, pvs, list, note, tools, keys), h('section', { class: 'panel', 'aria-label': 'Tools' }, tabs, slot)));
  const cg = makeBoard(boardEl, { fen: START, movable: { free: false, color: 'both', dests: new Map(), showDests: true, events: { after: (x, y) => moved(x, y) } }, premovable: { enabled: false }, drawable: { enabled: true } });
  cg.set({ events: { draw: L => { if (quiz || drill) return; cur.shapes = L.map(x => ({ ...x })); edited(); } } });
  undo.push(() => { stopRead = true; eng.end(); F.close(); cg.destroy(); });

  // ---------- moving through the game ----------
  const marks = () => (R ? R.moves : []), mark = n => { const i = R && n.up ? RL.indexOf(n) : -1; return i > 0 ? R.moves[i - 1] : null; };
  function show(quiet = false) {
    const ch = new Chess(cur.fen), turn = ch.turn(); top.side = side === 'w' ? 'b' : 'w'; bottom.side = side; top.name(names[side === 'w' ? 1 : 0]); bottom.name(names[side === 'w' ? 0 : 1]);
    cg.set({ fen: cur.fen, orientation: col(side), turnColor: col(turn), lastMove: cur.last || undefined, check: ch.inCheck() ? col(turn) : false, movable: { color: col(turn), dests: dests(ch) }, drawable: { autoShapes: [], shapes: (cur.shapes || []).map(x => ({ ...x })) } });
    for (const x of [top, bottom]) { x.material(cur.fen); const t = clockAt(x.side); x.clock.hidden = t == null; x.clock.textContent = t == null ? '' : clockText(t); x.clock.classList.toggle('run', x.side === turn); }
    gauge.classList.toggle('turn', side === 'b'); moves(); words(); if (!quiet) think(); naming(); if (!quiz && !drill) tab1[now].show();
  }
  // the name of the opening: the last position on the way here that has one
  async function naming() { const at = cur, n = await openingName([tree.fen, ...Tree.pathTo(at).map(x => x.fen)]).catch(() => null); if (gone() || at !== cur) return; const t = n ? `${n.eco} ${n.name}` : ''; if (t !== opening) { opening = t; words(); if (now === 'openings') O.show(); } }
  // the clock of one side after the move being looked at
  function clockAt(c) { if (!g || !g.clk || !g.clk.some(x => x != null)) return null; const n = Tree.fork(cur), i = n.ply - 1; for (let k = i; k >= 0; k--) if ((k % 2 === 0) === (c === 'w')) return g.clk[k] ?? null; return baseOf(g.tc) || null; }
  const spent = i => { if (!g || g.clk[i] == null) return ''; const was = i > 1 ? g.clk[i - 2] : baseOf(g.tc), inc = +String(g.tc).split('+')[1] || 0, t = was == null ? null : was - g.clk[i] + (i > 1 ? inc : 0); return t == null || t < 0 ? '' : t < 10 ? t.toFixed(1) : Math.round(t); };
  function to(n, quiet) { if (drill) return; if (!n || quiz && !quiet) { if (quiz) endQuiz(); if (!n) return; } cur = n; show(); }
  function back() { if (cur.up) to(cur.up); } function fwd() { if (cur.kids[0]) { const n = cur.kids[0]; to(n); moveSound(n.san); } }
  function flip() { side = side === 'w' ? 'b' : 'w'; show(true); }
  function nextBad() { const L = Tree.line(tree), i = L.indexOf(Tree.fork(cur)), me = g && g.c ? g.c : side, n = [...L.slice(i + 1), ...L.slice(1, i + 1)].find(x => { const m = mark(x); return m && m.stm === me && BAD.includes(m.kind); }); if (n) to(n); else toast(R ? 'No mistakes.' : 'Review the game first.'); }
  async function moved(from, to1) {
    const ch = new Chess(cur.fen); let p = ''; if (isPromotion(ch, from, to1)) { p = await pickPromotion(cg, ch.turn(), to1, gone); if (!p || gone()) return show(true); }
    if (drill) return drill.answer(from + to1 + p); if (quiz) return answer(from + to1 + p); const had = cur.kids.length, n = Tree.add(cur, from + to1 + p); if (!n) return show(true); const fresh = cur.kids.length > had; cur = n; moveSound(n.san); show(); if (fresh) edited();
  }
  const edited = () => F.edited();

  // ---------- the moves ----------
  function moves() {
    const cell = n => { const m = mark(n), k = m && KINDS[m.kind][1] ? ' k-' + m.kind : ''; return h('button', { type: 'button', class: 'mv' + k + (n === cur ? ' on' : ''), onclick: () => to(n) }, n.san + ((n.nags || []).map(x => Tree.NAG[x] || '').join(' ') || (m ? KINDS[m.kind][1] : '')), g && g.clk && Tree.isMain(n) ? h('em', null, spent(n.ply - 1)) : null); }, said = n => (n.text ? h('span', { class: 'cm' }, ' ' + n.text + ' ') : null);
    const run = (n, first) => { const out = []; for (let k = n, f = first; k; k = k.kids[0]) { const num = Tree.number(k, f); if (num) out.push(h('span', { class: 'dim' }, num + ' ')); out.push(cell(k)); f = false; if (n !== k || !first || k.text) { const c = said(k); if (c) { out.push(c); f = true; } } for (const x of k.up.kids.slice(1)) if (k.up.kids[0] === k) { out.push(' (', ...run(x, true), ') '); f = true; } } return out; };
    const out = tree.text ? [h('div', { class: 'cm top' }, tree.text)] : []; let row = null; for (const n of Tree.line(tree).slice(1)) {
      const black = n.ply % 2 === 0; if (!row || !black) { row = h('div', { class: 'ln' }, h('span', null, Math.ceil(n.ply / 2)), black ? h('span', null, '…') : null); out.push(row); } row.append(cell(n));
      const side1 = n.up.kids.slice(1); if (side1.length || n.text) { if (n.text) row.append(h('div', { class: 'cm in1' }, n.text)); for (const x of side1) { const e = h('div', { class: 'alt' }, ...run(x, true)); row.append(e); } if (!black && n.kids[0]) { row = h('div', { class: 'ln' }, h('span', null, Math.ceil(n.ply / 2)), h('span', null, '…')); out.push(row); } }
    }
    list.replaceChildren(...(out.length ? out : [h('p', { class: 'dim', style: 'padding:8px 12px' }, 'Move a piece, or open a game.')])); const e = list.querySelector('.on'); if (e) { const y = e.offsetTop - list.offsetTop; if (y < list.scrollTop + 30 || y > list.scrollTop + list.clientHeight - 60) list.scrollTop = y - list.clientHeight / 2; } else list.scrollTop = 0;
    for (const d of graph.querySelectorAll('.here')) { const q = RL.indexOf(cur), i = q < 0 ? RL.indexOf(Tree.fork(cur)) : q; d.setAttribute('x1', i); d.setAttribute('x2', i); }
  }
  let opening = '';
  function words() {
    if (quiz || drill) { tools.replaceChildren(); return; } const m = mark(cur), kids = [];
    if (m) { kids.push(h('div', null, say(m))); if (m.bestLine.length && !['best', 'book', 'forced', 'great', 'brilliant'].includes(m.kind)) kids.push(h('button', { type: 'button', class: 'link', onclick: () => { let n = cur.up; for (const u of m.bestLine.slice(0, 6)) { const k = Tree.add(n, u); if (!k) break; n = k; } to(cur.up.kids.find(k => k.uci === m.bestLine[0]) || cur); } }, 'Show the better line')); }
    else if (cur === tree && g && g.c) kids.push(h('div', null, g.mine === false ? { '1-0': 'White won.', '0-1': 'Black won.', '1/2-1/2': 'Draw.' }[g.res] || '' : resultOf(g) + '.'), g.url && /^https:/.test(g.url) ? h('a', { href: g.url, target: '_blank', rel: 'noopener' }, 'Original game') : ''); else if (opening) kids.push(h('div', { class: 'dim' }, opening)); if (cur === tree && !g && T.line) kids.push(h('div', null, T.line)); note.replaceChildren(...kids); toolbar();
  }
  // what can be done to the move on the board: a comment, a sign, and what happens to its line
  let writing = false;
  function toolbar() {
    const b = (t, f) => h('button', { type: 'button', class: 'link', onclick: f }, t), glyph = h('select', { 'aria-label': 'Sign', onchange: () => { const v = +glyph.value, set = v < 7 ? [1, 2, 3, 4, 5, 6] : [7, 10, 13, 14, 15, 16, 17, 18, 19, 146]; cur.nags = v ? [...(cur.nags || []).filter(x => !set.includes(x)), v].sort((p, q) => p - q) : []; moves(); toolbar(); edited(); } }, h('option', { value: -1 }, 'Sign'), ...[1, 2, 3, 4, 5, 6, 10, 14, 15, 16, 17, 18, 19, 13].map(x => h('option', { value: x }, Tree.NAG[x] + ' ' + SIGN[x])), h('option', { value: 0 }, 'None'));
    const t = h('textarea', { class: 'in', placeholder: 'Comment on this move', 'aria-label': 'Comment', oninput: () => { cur.text = t.value.trim() || undefined; moves(); edited(); }, onkeydown: e => { if (e.key === 'Escape') { writing = false; toolbar(); } } }); t.value = cur.text || '';
    tools.replaceChildren(h('div', { class: 'row tight' }, b(writing ? 'Close the comment' : cur.text ? 'Edit the comment' : 'Comment', () => { writing = !writing; toolbar(); if (writing) tools.querySelector('textarea').focus(); }), cur !== tree ? glyph : '', !Tree.isMain(cur) ? b('Make it the main line', () => { Tree.promote(cur); show(true); edited(); }) : '', cur !== tree ? b('Delete from here', () => { const u = Tree.drop(cur); cur = u; if (R && !RL.every(x => !x.up || x.up.kids.includes(x))) { R = null; RL = []; graph.hidden = true; draw0(); } show(); edited(); }) : '', b('Copy FEN', () => copy(cur.fen, 'FEN copied')), b('Copy PGN', () => copy(Tree.toPgn(tree, tagsNow()), 'PGN copied'))), writing ? t : '');
  }
  const SIGN = { 1: 'Good move', 2: 'Mistake', 3: 'Excellent', 4: 'Blunder', 5: 'Interesting', 6: 'Dubious', 10: 'Equal', 13: 'Unclear', 14: 'White is a little better', 15: 'Black is a little better', 16: 'White is better', 17: 'Black is better', 18: 'White is winning', 19: 'Black is winning' };
  const tagsNow = () => ({ event: T.event, date: T.date, white: names[0], black: names[1], result: T.result || (g && g.c ? (g.s === .5 ? '1/2-1/2' : (g.s === 1) === (g.c === 'w') ? '1-0' : '0-1') : '*'), tc: g && g.tc });

  // ---------- the engine ----------
  const gaugeTo = p => { fill.style.height = (100 * p).toFixed(1) + '%'; };
  function think() {
    const off = !!quiz || !!drill; eng.stop(); pvs.hidden = eng2.hidden = value.hidden = !on || off; gauge.style.visibility = (on || R) && !off ? '' : 'hidden'; depth.textContent = on ? '' : 'Stockfish is off'; if (off) { depth.textContent = ''; return; }
    const at = cur, ch = new Chess(cur.fen), ri = R ? RL.indexOf(cur) : -1, e = ri >= 0 && R.evals[ri]; if (e && !e.final && e.lines[0]) gaugeTo(whiteEp(e.lines[0], ch.turn())); if (!on) return;
    if (ch.isGameOver()) { value.textContent = ch.isCheckmate() ? (ch.turn() === 'w' ? '0-1' : '1-0') : '½-½'; gaugeTo(ch.isCheckmate() ? (ch.turn() === 'w' ? 0 : 1) : .5); pvs.replaceChildren(); return; }
    const other = threat ? passed(cur.fen) : null, fen = other ? other.fen() : cur.fen, stm = fen.split(' ')[1], k = +lines.value; depth.textContent = threat ? 'Threat' : 'Starting';
    while (pvs.children.length > k) pvs.lastChild.remove(); while (pvs.children.length < k) pvs.append(h('div'));
    eng.run(fen, k, r => { if (gone() || at !== cur) return; const l = r.lines[0]; if (!l) return; value.textContent = scoreText(l, stm); depth.textContent = (threat ? 'Threat, d' : 'D') + 'epth ' + r.depth + (r.nps > 1e5 ? `, ${(r.nps / 1e6).toFixed(1)}M a second` : ''); if (!threat) gaugeTo(whiteEp(l, stm));
      [...pvs.children].forEach((row, i) => { const x = r.lines[i]; if (!x) return row.replaceChildren(); const c = new Chess(fen), out = [h('b', { class: 'n' }, scoreText(x, stm))]; for (const u of x.pv.slice(0, 18)) { let m; try { m = c.move({ from: u.slice(0, 2), to: u.slice(2, 4), promotion: u[4] }); } catch (e1) { break; } const n = c.history().length; if (c.turn() === 'b' || n === 1) out.push(h('span', { class: 'dim n' }, `${c.turn() === 'b' ? c.moveNumber() : c.moveNumber() - 1}${c.turn() === 'b' ? '.' : '…'}`)); out.push(h('button', { type: 'button', tabindex: n > 1 ? -1 : 0, onclick: () => { if (threat) return; let q = cur; for (const v of x.pv.slice(0, n)) q = Tree.add(q, v) || q; to(q); edited(); } }, m.san)); } row.replaceChildren(...out); });
      if (prefs.get('arrows', true)) cg.set({ drawable: { autoShapes: r.lines.filter((x, i) => !i || Math.abs(whiteEp(x, stm) - whiteEp(l, stm)) < .05).slice(0, 3).map((x, i) => ({ orig: x.pv[0].slice(0, 2), dest: x.pv[0].slice(2, 4), brush: threat ? 'red' : i ? 'pale' : 'blue' })) } }); });
  }

  // ---------- the whole game: graph, accuracy, mistakes ----------
  function curve(E) {
    const P = E.map((e, i) => (!e ? null : e.final ? (e.final.lost ? (((RL[0] || tree).ply + i) % 2 === 0 ? 0 : 1) : .5) : e.lines[0] ? whiteEp(e.lines[0], ((RL[0] || tree).ply + i) % 2 === 0 ? 'w' : 'b') : null)), n = Math.max(1, P.length - 1); let last = .5; const Y = P.map(p => (last = p ?? last)), flipd = side === 'b', y = p => 100 * (flipd ? p : 1 - p);
    const dots = marks().filter(m => BAD.includes(m.kind)).map(m => svg('line', { x1: m.ply + 1, x2: m.ply + 1, y1: 0, y2: 100, stroke: m.stm === (g && g.c ? g.c : side) ? 'var(--bad)' : 'var(--dim)', 'stroke-width': 1.500, 'vector-effect': 'non-scaling-stroke', opacity: .8 }));
    graph.hidden = false; graph.replaceChildren(svg('svg', { viewBox: `0 0 ${n} 100`, preserveAspectRatio: 'none', role: 'img', 'aria-label': 'Winning chances through the game', onclick: e => { const r = graph.getBoundingClientRect(), i = Math.round((e.clientX - r.left) / r.width * n); to(RL[i] || tree); } },
      svg('path', { d: `M0 100 ${Y.map((p, i) => `L${i} ${y(p).toFixed(1)}`).join(' ')} L${n} 100 Z`, fill: 'var(--line2)' }), svg('line', { x1: 0, x2: n, y1: 50, y2: 50, stroke: 'var(--dim)', 'stroke-width': 1, 'vector-effect': 'non-scaling-stroke', opacity: .5 }), ...dots, svg('line', { class: 'here', x1: 0, x2: 0, y1: 0, y2: 100, stroke: 'var(--link)', 'stroke-width': 2, 'vector-effect': 'non-scaling-stroke' })));
  }
  // the review of a game, or of any line you made: the way to the position on the board and on to its end
  async function read(own) {
    const no = ++readNo, old = () => gone() || no !== readNo || stopRead, L = own ? [tree, ...Tree.pathTo(Tree.line(cur).at(-1))] : Tree.line(tree); if (L.length < 3) return toast('Play a few moves first.', 'bad'); stopRead = false; R = null; RL = L;
    const key = g && !own ? `${g.site}:${g.id}` : 'line:' + hashOf(L), tell = h('p', { class: 'dim' }, 'Reading the moves'), bar = h('i'); sum.replaceChildren(tell, h('div', { class: 'bar' }, bar));
    const r = await review({ key, moves: L.slice(1).map(n => n.uci), startFen: tree.fen === START ? undefined : tree.fen, white: g && g.c ? (g.c === 'w' ? g.r : g.or) : T.we, black: g && g.c ? (g.c === 'w' ? g.or : g.r) : T.be }, { onProgress: (f, E) => { if (!old()) { tell.textContent = `Reading the moves, ${Math.round(100 * f)}%`; bar.style.width = 100 * f + '%'; curve(E); } }, onFirst: x => { if (!old()) { R = x; curve(x.evals); show(true); } }, stop: old }).catch(e => { console.error(e); if (!old()) tell.textContent = 'The engine stopped. Load the page again.'; return null; });
    if (!r || old()) return; R = r; curve(r.evals); show(true); draw0();
  }
  const hashOf = L => { let a = 5381, b = 2166136261; for (const c of L[0].fen + L.slice(1).map(n => n.uci).join('')) { a = (Math.imul(a, 33) + c.charCodeAt(0)) | 0; b = Math.imul(b ^ c.charCodeAt(0), 16777619); } return (a >>> 0).toString(36) + (b >>> 0).toString(36); };
  function draw0() {
    const go1 = h('button', { class: 'btn', onclick: () => read(true) }, 'Review this line'); if (!R) { graph.hidden = true; sum.replaceChildren(h('p', { class: 'dim' }, 'Stockfish goes through every move of the line on the board, marks the mistakes and shows what was better.'), go1); return; }
    const r = R, n = (c, k) => r.counts[c][k] || 0, row = (t, f) => [h('b', { class: 'n' }, f('w')), h('span', null, t), h('b', { class: 'n' }, f('b'))], me = g && g.c ? g.c : side, wrong = r.moves.filter(m => m.stm === me && BAD.includes(m.kind)), key = r.moves.filter(m => [...BAD, 'brilliant', 'great'].includes(m.kind)), part = (a, b) => { const M = r.moves.filter(m => { const p = RL[0].ply + m.ply; return p >= a && p < b; }); return M.length ? accuracies(M) : null; };
    const pc = v => (v == null ? '–' : v.toFixed(1)), parts = [['Opening', 0, 24], ['Middlegame', 24, 70], ['Endgame', 70, 999]].map(([t, a, b]) => [t, part(a, b)]).filter(x => x[1]);
    sum.replaceChildren(h('div', { class: 'sum' }, h('b', { class: 'top' }, names[0]), h('span'), h('b', { class: 'top' }, names[1]), ...row('Accuracy', c => pc(r.acc[c])), ...(parts.length > 1 ? parts.flatMap(([t, x]) => row(t, c => pc(x[c]))) : []), ...['brilliant', 'great', 'best', 'inaccuracy', 'mistake', 'miss', 'blunder'].filter(k => n('w', k) + n('b', k)).flatMap(k => row(KINDS[k][0], c => n(c, k)))),
      h('div', { class: 'row tight', style: 'justify-content:center;margin:14px 0' }, wrong.length ? h('button', { class: 'btn', onclick: () => startQuiz(wrong) }, wrong.length === 1 ? 'Solve the mistake' : `Solve ${wrong.length} mistakes`) : null, RL.includes(cur) && RL.at(-1) === Tree.line(cur).at(-1) ? null : h('button', { class: 'btn plain', onclick: () => read(true) }, 'Review this line')),
      key.length ? h('h3', { class: 'sub' }, 'Turning points') : '', ...key.map(m => h('button', { type: 'button', class: 'l1', onclick: () => to(RL[m.ply + 1]) }, h('span', null, h('b', { class: 'k-' + m.kind }, Tree.number(RL[m.ply + 1], true) + ' ' + m.san + KINDS[m.kind][1]), h('span', { class: 'dim' }, m.bestSan && m.bestSan !== m.san ? ` better ${m.bestSan}` : ' ' + KINDS[m.kind][0])), h('span', { class: 'n dim' }, scoreAt(m.ply + 1)))));
  }
  const scoreAt = i => { const e = R.evals[i]; return e && e.lines[0] ? scoreText(e.lines[0], RL[i].fen.split(' ')[1]) : e && e.final ? (e.final.lost ? '#' : '0.0') : ''; };
  const copy = (t, done) => navigator.clipboard.writeText(t).then(() => toast(done), () => toast('Your browser did not allow copying.', 'bad'));

  // ---------- your mistakes, one by one: find something better ----------
  function startQuiz(L) { quiz = { L, i: -1 }; list.style.visibility = 'hidden'; boardEl.scrollIntoView({ block: 'center' }); ask(); }
  function endQuiz() { quiz = null; list.style.visibility = ''; }
  function ask() {
    const m = quiz.L[++quiz.i]; if (!m) { const n = quiz.L.length; endQuiz(); show(); note.replaceChildren(h('div', null, n === 1 ? 'Solved.' : `All ${n} solved.`)); return; }
    quiz.m = m; cur = RL[m.ply]; side = m.stm; show(); judge(Eng, cur.fen); note.replaceChildren(h('div', null, `${g && g.c ? 'You played' : 'Played was'} ${m.san}. Find a better move.`), h('div', { class: 'row' }, h('button', { type: 'button', class: 'link', onclick: () => { cg.set({ drawable: { autoShapes: [{ orig: m.best.slice(0, 2), dest: m.best.slice(2, 4), brush: 'green' }] } }); setTimeout(() => { if (quiz && quiz.m === m) ask(); }, 1600); } }, 'Show it'), h('button', { type: 'button', class: 'link', onclick: () => { endQuiz(); show(); } }, 'Stop')));
  }
  async function answer(u) {
    const m = quiz.m, V = await judge(Eng, cur.fen); if (!quiz || quiz.m !== m || gone()) return; const good = u === m.best || (loss(V, u) ?? 1) < .05, n = Tree.play(cur, u), to1 = u.slice(2, 4); play(good ? 'yes' : 'no');
    if (n) cg.set({ fen: n.fen, lastMove: [u.slice(0, 2), to1], highlight: { custom: new Map([[to1, good ? 'yes' : 'no']]) }, movable: { dests: new Map() } }); setTimeout(() => { if (!quiz || quiz.m !== m || gone()) return; cg.set({ highlight: { custom: new Map() } }); if (good) ask(); else show(); }, good ? 600 : 500);
  }

  // ---------- opening something ----------
  function start(rec, quiet) {
    fresh(); g = rec; T = { we: null }; tree = Tree.root(g.init || START); let n = tree; for (const m of g.san) { const k = Tree.add(n, m); if (!k) break; n = k; } cur = tree; side = g.c; const me = g.me || nameOf(g.who || who); const full = (x, r) => (r ? `${x} (${r})` : x); names = g.c === 'w' ? [full(me, g.r), full(g.opp, g.or)] : [full(g.opp, g.or), full(me, g.r)]; if (!quiet) tab('review'); show(); read();
  }
  function fresh() { if (drill) drill.end(); eng.stop(); stopRead = true; readNo++; if (quiz) endQuiz(); F.leave(); g = R = null; RL = []; T = {}; writing = false; graph.hidden = true; draw0(); }
  // a game or lines as a tree. way: the moves to the position that should be on the board
  function load(root, { tags = {}, line = '', side: s1, way = [], chapter = false } = {}) {
    if (!chapter) F.leave();
    const keepPanel = now; if (drill) drill.end(); eng.stop(); stopRead = true; readNo++; if (quiz) endQuiz(); g = R = null; RL = []; writing = false; graph.hidden = true; const full = (x, r) => (x && x !== '?' ? (r && !String(x).includes(`(${r})`) ? `${x} (${r})` : x) : null);
    names = [full(tags.White, tags.WhiteElo) || 'White', full(tags.Black, tags.BlackElo) || 'Black']; T = { event: tags.Event, date: tags.Date, result: tags.Result, we: +tags.WhiteElo || null, be: +tags.BlackElo || null, line }; tree = cur = root; for (const u of way) { const k = cur.kids.find(x => x.uci === u); if (!k) break; cur = k; } if (s1) side = s1; draw0(); show(); now = keepPanel; history.replaceState(null, '', '/analysis/board'); scrollTo(0, 0);
  }
  // ---------- what the panels can do with the board ----------
  const cx = {
    fen: () => cur.fen, side: () => side, gone, opening: () => opening, root: () => tree, tags: tagsNow, bin: f => undo.push(f), opponent: () => P.now(), load,
    path: () => (tree.fen === START ? Tree.pathTo(cur).map(n => n.uci) : null), san: u => { const r = Tree.play(cur, u); return r ? r.m.san : u; },
    play(L) { let n = cur; const had = Tree.size(tree); for (const u of L) { const k = Tree.add(n, u); if (!k) break; n = k; } if (n === cur) return; to(n); moveSound(n.san); if (Tree.size(tree) > had) edited(); },
    go(L) { if (tree.fen !== START || g || (T.line && !F.open())) { // another person's game is not the place for your lines
       fresh(); tree = cur = Tree.root(); names = ['White', 'Black']; } let n = tree; for (const u of L) { const k = Tree.add(n, u); if (!k) break; n = k; } to(n); },
    hint(u, brush = 'green') { cg.set({ drawable: { autoShapes: u ? [{ orig: u.slice(0, 2), dest: u.slice(2, 4), brush }] : [] } }); },
    turn(s) { if (side !== s) { side = s; show(true); } },
    changed(src, go2) { if (src) O.use(src); if (go2) tab('openings'); else if (now === 'openings') O.show(); }, tab: k => tab(k),
    async openMaster(x) { const way = cx.path() || []; try { const t = await askSite('https://explorer.lichess.org/masters/pgn/' + x, true), q = Tree.fromPgn(t)[0]; if (gone() || !q) return; await F.leave(); load(q.root, { tags: q.tags, line: [q.tags.Event, q.tags.Site, (q.tags.Date || '').slice(0, 4), q.tags.Result].filter(x1 => x1 && x1 !== '?').join(', '), way, side }); } catch (e) { toast('This game could not be loaded. Try again in a moment.', 'bad'); } },
    async openOtb(x) { const way = cx.path() || [], q = await DB.game(x).catch(() => null); if (gone()) return; if (!q) return toast('This game could not be loaded. Try again in a moment.', 'bad'); const r = Tree.root(); let n = r; for (const m of DB.sanOf(q.code)) { const k = Tree.add(n, m); if (!k) break; n = k; } const d = String(q.d), nm = p => (p.title ? p.title + ' ' : '') + p.name; await F.leave(); load(r, { tags: { Event: q.ev, Date: `${d.slice(0, 4)}.${d.slice(4, 6)}.${d.slice(6, 8)}`, White: nm(q.white), Black: nm(q.black), WhiteElo: q.white.elo || '', BlackElo: q.black.elo || '', Result: DB.RESULT[q.r].replace('½-½', '1/2-1/2') }, line: [q.ev, q.rd && q.rd !== '?' ? 'round ' + q.rd : '', `${+d.slice(6, 8)}.${+d.slice(4, 6)}.${d.slice(0, 4)}`, DB.RESULT[q.r], DB.SPEED[q.k]].filter(Boolean).join(', '), way, side }); },
    openRec(rec, pid) { start({ ...rec, who: pid }, true); },
    keepLines: (...a) => F.addLines(...a),
    drill(d) { const was = drill; drill = d; list.style.visibility = d ? 'hidden' : ''; if (!d && was) { tree = cur = Tree.root(); names = ['White', 'Black']; T = {}; show(); } else if (d) { stopRead = true; readNo++; g = R = null; RL = []; graph.hidden = true; } },
    place(n, s1, still) { let t = n; while (t.up) t = t.up; tree = t; cur = n; side = s1; show(); if (still) cg.set({ movable: { dests: new Map() } }); note.replaceChildren(n.text && still ? h('div', null, n.text) : ''); },
  };
  const O = openings(cx), P = opponent(cx), F = files(cx), V = { el: h('div', { class: 'tab' }, graph, sum), show() { if (!R && !sum.querySelector('.bar')) draw0(); } }, Y = { el: h('div', { class: 'tab' }), show() {} }, tab1 = { openings: O, opponent: P, review: V, files: F, games: Y }; let now = Object.hasOwn(tab1, prefs.get('anTab', '')) ? prefs.get('anTab') : 'openings';
  function tab(k) { if (drill && k !== 'files') drill.end(); now = k; prefs.set('anTab', k); tabs.replaceChildren(...[['openings', 'Openings'], ['opponent', 'Opponent'], ['review', 'Review'], ['files', 'Files'], ['games', 'Games']].map(([x, t]) => h('button', { type: 'button', role: 'tab', 'aria-selected': x === k, onclick: () => tab(x) }, t))); slot.replaceChildren(tab1[k].el); slot.scrollTop = 0; tab1[k].show(); }
  // the full engine: downloaded once, then it is there
  eng.fail = () => { if (gone()) return; kind.value = 'lite'; prefs.set('sf', 'lite'); toast('This browser cannot run the full engine. The light one goes on.', 'bad'); };
  async function setKind(k) {
    if (k === 'lite') { prefs.set('sf', 'lite'); eng.use('lite'); return think(); } kind.disabled = true;
    try { const url = await getFull(f => { if (!gone()) depth.textContent = `Getting the full engine, ${Math.round(100 * f)}%`; }); if (gone()) return; prefs.set('sf', 'full'); eng.use('full', url); } catch (e) { if (gone()) return; kind.value = 'lite'; toast(e.message, 'bad'); } kind.disabled = false; think();
  }
  const paste = h('textarea', { class: 'in', placeholder: 'Paste a PGN or a FEN', 'aria-label': 'PGN or FEN', style: 'min-height:84px' }), err = h('p', { class: 'err', role: 'alert' });
  const openText = () => {
    const t = paste.value.trim(), here = () => { history.replaceState(null, '', '/analysis/board'); scrollTo(0, 0); }; err.textContent = ''; F.leave(); if (!t) return paste.focus();
    if (/^[1-8pnbrqk]+(\/[1-8pnbrqk]+){7}/i.test(t)) { try { const c = new Chess(t.split(/\s+/).length < 4 ? t.split(/\s+/)[0] + ' w - - 0 1' : t); load(Tree.root(c.fen()), { side: c.turn() }); } catch (e) { err.textContent = 'This position is not possible.'; } return; }
    const G = Tree.fromPgn(t); if (G.length > 1) { pickGame(G); return; } if (G.length && (Tree.size(G[0].root) > Tree.line(G[0].root).length - 1 || /[{$]/.test(t.replace(/\{\s*\[%(clk|eval|emt)[^}]*\}/g, '')))) { load(G[0].root, { tags: G[0].tags }); paste.value = ''; return; }
    const r = recordOf(t, nameOf(myId())); if (!r) { err.textContent = 'There are no moves in this text.'; return; } const ok = new Chess(r.init || START); let n = 0; for (const m of r.san) { try { ok.move(m); n++; } catch (e) { break; } } if (!n) { err.textContent = 'There are no legal moves in this text.'; return; } if (n < r.san.length) { r.san = r.san.slice(0, n); toast(`Move ${Math.floor(n / 2) + 1} is not legal. The game is shown up to there.`, 'bad'); } start(r); here();
  };
  const choice = h('div', { class: 'gl' }), pickGame = G => choice.replaceChildren(h('h3', { class: 'sub' }, `${G.length} games`), ...G.slice(0, 300).map(x => h('button', { type: 'button', class: 'g1', onclick: async () => { await F.leave(); load(x.root, { tags: x.tags }); } }, h('span', { class: 'nm' }, h('span', null, x.tags.White || 'White'), h('span', null, x.tags.Black || 'Black')), h('b', { class: 'n' }, (x.tags.Result || '').replace('1/2-1/2', '½-½')), h('span', { class: 'dim n' }, (x.tags.Date || '').slice(0, 4).replace('????', '')))));
  const upload = h('input', { type: 'file', accept: '.pgn,text/plain', hidden: true, onchange: async () => { paste.value = (await upload.files[0].text()).slice(0, 4e6); upload.value = ''; openText(); } });
  Y.el.append(h('h3', { class: 'sub' }, 'Open a game or a position'), paste, err, h('div', { class: 'row tight' }, h('button', { class: 'btn', onclick: openText }, 'Open'), h('button', { class: 'btn plain', onclick: () => upload.click() }, 'PGN file'), h('button', { class: 'btn plain', onclick: () => { F.leave(); load(Tree.root(), { side: 'w' }); } }, 'Empty board'), upload), choice);
  const keysOn = e => { if (/^(INPUT|TEXTAREA|SELECT)$/.test(e.target.tagName) || e.ctrlKey || e.metaKey || e.altKey) return; const f = { ArrowLeft: back, ArrowRight: fwd, ArrowUp: () => to(tree), ArrowDown: () => to(Tree.line(cur).at(-1)), f: flip, m: nextBad, l: () => sw.click(), x: () => { threat = !threat; think(); } }[e.key]; if (f) { e.preventDefault(); f(); } }; addEventListener('keydown', keysOn); undo.push(() => removeEventListener('keydown', keysOn));
  let wheel = 0; boardEl.addEventListener('wheel', e => { e.preventDefault(); if (Date.now() - wheel < 60) return; wheel = Date.now(); e.deltaY > 0 ? fwd() : back(); }, { passive: false });
  draw0(); tab(now); if (prefs.get('sf', 'lite') === 'full' && canFull()) hasFull().then(y => { if (y && !gone()) { kind.value = 'full'; setKind('full'); } }); show();

  // ---------- the games ----------
  const box = h('div'), wait = h('span', { class: 'dim' }, 'Getting the games'); Y.el.append(box);
  if (a === '~lesson') { const t = location.hash.slice(1); history.replaceState(null, '', '/analysis/board'); if (t) { tab('files'); F.lesson(t).catch(e => { console.error('lesson', e); toast('This link is not complete. Ask for it again.', 'bad'); }); } }
  if (given && !b) { const rec = given; given = null; start(rec); }
  if (b) { const rec = await oneGame(who, b, t => { note.textContent = t; }).catch(() => null); if (gone()) return; if (rec) start(rec); else note.replaceChildren(h('div', { class: 'bad' }, `This game is not among the games of ${nameOf(who)}.`)); }
  if (!who) { box.append(h('h3', { class: 'sub' }, 'Your games'), nameBox({ button: 'Show games', pick: x => { setMyId(x); go('/analysis', true); } })); return; }
  box.append(h('h3', { class: 'sub' }, isMe(who) ? 'Your games' : `Games of ${nameOf(who)}`), wait); open(who); try { await loadUser({ months: isMe(who) ? 0 : 3, onProgress: t => { wait.textContent = t; } }); } catch (e) { if (gone()) return; if (!S.games.length) { wait.className = 'err'; wait.textContent = e.message; return; } } if (gone()) return;
  let many = 25; const speed = h('select', { 'aria-label': 'Speed', onchange: draw }, ...[['', 'All speeds'], ['bullet', 'Bullet'], ['blitz', 'Blitz'], ['rapid', 'Rapid']].map(([v, t]) => h('option', { value: v }, t))), res = h('select', { 'aria-label': 'Result', onchange: draw }, ...[['', 'All results'], ['0', 'Lost'], ['1', 'Won'], ['0.5', 'Draw']].map(([v, t]) => h('option', { value: v }, t))), find = h('input', { class: 'in', style: 'width:170px', placeholder: 'Opponent', 'aria-label': 'Opponent', oninput: draw }), table = h('div'), more = h('button', { class: 'btn plain', style: 'margin-top:28px', onclick: () => { many += 50; draw(); } }, 'Show more');
  function draw() { const q = find.value.trim().toLowerCase(), L = S.games.filter(x => (!speed.value || x.cls === speed.value) && (!res.value || String(x.s) === res.value) && (!q || x.opp.toLowerCase().includes(q))).reverse(); table.replaceChildren(L.length ? gameTable(who, L.slice(0, many)) : h('p', { class: 'dim' }, 'No such games.')); more.hidden = L.length <= many; }
  wait.replaceWith(h('div', { class: 'row', style: 'margin-bottom:12px' }, speed, res, find), table, more); draw();
}
