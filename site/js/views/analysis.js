// hypechess — analysis: any game or position with Stockfish, side lines, and your mistakes to solve (AGPL-3.0-or-later)
import { h, s as svg, go, prefs, toast } from '../util.js';
import { myId, nameBox, setMyId, open, isMe } from '../who.js';
import { S, loadUser, oneGame, recordOf, nameOf, baseOf } from '../data.js';
import { makeBoard, playerBar, clockText, pickPromotion, isPromotion, col } from '../board.js';
import { Chess, START, dests } from '../chesslib.js';
import * as Tree from '../tree.js';
import { Stream, Eng } from '../engine.js';
import { review, say, scoreText, whiteEp, KINDS, BAD } from '../review/core.js';
import { passed } from '../tactics.js';
import { judge, loss } from '../review/verdict.js';
import { moveSound, play } from '../sound.js';
import { gameTable, resultOf } from '../gamelist.js';

let undo = [], life = 0, given = null;
export const give = rec => { given = rec; }; // a game that is on neither site, such as one against a clone
export function cleanup() { life++; undo.splice(0).forEach(f => f()); }
const IC = { first: 'M6 5h3v14H6zM20 5v14l-10-7z', prev: 'M16 5v14L6 12z', next: 'M8 5v14l10-7z', last: 'M15 5h3v14h-3zM4 5v14l10-7z', flip: 'M7 4 3 8l4 4V9h10V7H7zm10 8v3H7v2h10v3l4-4z', bad: 'M10.500 3h3l-.5 11h-2zM10.500 17h3v3h-3z' };
const icon = k => svg('svg', { viewBox: '0 0 24 24', 'aria-hidden': 'true' }, svg('path', { d: IC[k] }));

export async function render(root, a = '', b = '') {
  const mine = ++life, gone = () => mine !== life, id = a && a !== 'board' ? a : '', who = id || myId();
  let g = null, tree = Tree.root(), cur = tree, R = null, side = 'w', names = ['White', 'Black'], on = prefs.get('engine', true), threat = false, quiz = null, eng = new Stream(), stopRead = false;
  // ---------- the page ----------
  const top = playerBar('Black', 'b'), bottom = playerBar('White', 'w'), boardEl = h('div', { class: 'board' }), fill = h('i'), gauge = h('div', { class: 'gauge', role: 'img', 'aria-label': 'Evaluation' }, fill), value = h('strong', { class: 'n' }, '0.0'), depth = h('span', { class: 'dim' }), pvs = h('div', { class: 'pvs' }), list = h('div', { class: 'mvs' }), note = h('div', { class: 'note' });
  const sw = h('input', { type: 'checkbox', checked: on, 'aria-label': 'Stockfish', onchange: () => { on = sw.checked; prefs.set('engine', on); think(); } }), lines = h('select', { 'aria-label': 'Number of lines', onchange: () => { prefs.set('lines', +lines.value); think(); } }, ...[1, 2, 3, 5].map(n => h('option', { value: n }, n === 1 ? '1 line' : n + ' lines'))); lines.value = prefs.get('lines', 2);
  const key = (k, label, f) => h('button', { type: 'button', title: label, 'aria-label': label, onclick: f }, icon(k)), keys = h('div', { class: 'keys' }, key('flip', 'Flip the board (F)', flip), key('first', 'Start', () => to(tree)), key('prev', 'Back (←)', back), key('next', 'Forward (→)', fwd), key('last', 'End', () => to(Tree.line(cur).at(-1))), key('bad', 'Next mistake (M)', nextBad));
  const graph = h('div', { class: 'graph', hidden: true }), sum = h('section', { class: 'box', hidden: true }), below = h('div', { class: 'stack', style: 'margin-top:14px' }, graph, sum);
  root.append(h('div', { class: 'an' }, gauge, h('div', null, top.el, boardEl, bottom.el), h('section', { class: 'side', 'aria-label': 'Moves' }, h('div', { class: 'eng' }, sw, value, depth, lines), pvs, list, note, keys)), below);
  const cg = makeBoard(boardEl, { fen: START, movable: { free: false, color: 'both', dests: new Map(), showDests: true, events: { after: (x, y) => moved(x, y) } }, premovable: { enabled: false }, drawable: { enabled: true } });
  undo.push(() => { stopRead = true; eng.end(); cg.destroy(); });

  // ---------- moving through the game ----------
  const marks = () => (R && g ? R.moves : []), mark = n => (n.up && Tree.isMain(n) && R ? R.moves[n.ply - 1 - tree.ply] : null);
  function show(quiet = false) {
    const ch = new Chess(cur.fen), turn = ch.turn(); top.side = side === 'w' ? 'b' : 'w'; bottom.side = side; top.name(names[side === 'w' ? 1 : 0]); bottom.name(names[side === 'w' ? 0 : 1]);
    cg.set({ fen: cur.fen, orientation: col(side), turnColor: col(turn), lastMove: cur.last || undefined, check: ch.inCheck() ? col(turn) : false, movable: { color: col(turn), dests: dests(ch) }, drawable: { autoShapes: [], shapes: [] } });
    for (const x of [top, bottom]) { x.material(cur.fen); const t = clockAt(x.side); x.clock.hidden = t == null; x.clock.textContent = t == null ? '' : clockText(t); x.clock.classList.toggle('run', x.side === turn); }
    gauge.classList.toggle('turn', side === 'b'); moves(); words(); if (!quiet) think();
  }
  // the clock of one side after the move being looked at
  function clockAt(c) { if (!g || !g.clk || !g.clk.some(x => x != null)) return null; const n = Tree.fork(cur), i = n.ply - 1; for (let k = i; k >= 0; k--) if ((k % 2 === 0) === (c === 'w')) return g.clk[k] ?? null; return baseOf(g.tc) || null; }
  const spent = i => { if (!g || g.clk[i] == null) return ''; const was = i > 1 ? g.clk[i - 2] : baseOf(g.tc), inc = +String(g.tc).split('+')[1] || 0, t = was == null ? null : was - g.clk[i] + (i > 1 ? inc : 0); return t == null || t < 0 ? '' : t < 10 ? t.toFixed(1) : Math.round(t); };
  function to(n, quiet) { if (!n || quiz && !quiet) { if (quiz) endQuiz(); if (!n) return; } cur = n; show(); }
  function back() { if (cur.up) to(cur.up); } function fwd() { if (cur.kids[0]) { const n = cur.kids[0]; to(n); moveSound(n.san); } }
  function flip() { side = side === 'w' ? 'b' : 'w'; show(true); }
  function nextBad() { const L = Tree.line(tree), i = L.indexOf(Tree.fork(cur)), me = g ? g.c : side, n = [...L.slice(i + 1), ...L.slice(1, i + 1)].find(x => { const m = mark(x); return m && m.stm === me && BAD.includes(m.kind); }); if (n) to(n); else toast(R ? 'No mistakes.' : 'The game is still being read.'); }
  async function moved(from, to1) {
    const ch = new Chess(cur.fen); let p = ''; if (isPromotion(ch, from, to1)) { p = await pickPromotion(cg, ch.turn(), to1, gone); if (!p || gone()) return show(true); }
    if (quiz) return answer(from + to1 + p); const n = Tree.add(cur, from + to1 + p); if (!n) return show(true); cur = n; moveSound(n.san); show();
  }

  // ---------- the moves ----------
  function moves() {
    const cell = n => { const m = mark(n), k = m && KINDS[m.kind][1] ? ' k-' + m.kind : ''; return h('button', { type: 'button', class: 'mv' + k + (n === cur ? ' on' : ''), onclick: () => to(n) }, n.san + (m ? KINDS[m.kind][1] : ''), g && Tree.isMain(n) ? h('em', null, spent(n.ply - 1)) : null); };
    const run = (n, first) => { const out = []; for (let k = n, f = first; k; k = k.kids[0]) { const num = Tree.number(k, f); if (num) out.push(h('span', { class: 'dim' }, num + ' ')); out.push(cell(k)); f = false; for (const x of k.up.kids.slice(1)) if (k.up.kids[0] === k) { out.push(' (', ...run(x, true), ') '); f = true; } } return out; };
    const out = []; let row = null; for (const n of Tree.line(tree).slice(1)) {
      const black = n.ply % 2 === 0; if (!row || !black) { row = h('div', { class: 'ln' }, h('span', null, Math.ceil(n.ply / 2)), black ? h('span', null, '…') : null); out.push(row); } row.append(cell(n));
      const side1 = n.up.kids.slice(1); if (side1.length) { for (const x of side1) { const e = h('div', { class: 'alt' }, ...run(x, true)); row.append(e); } if (!black && n.kids[0]) { row = h('div', { class: 'ln' }, h('span', null, Math.ceil(n.ply / 2)), h('span', null, '…')); out.push(row); } }
    }
    list.replaceChildren(...(out.length ? out : [h('p', { class: 'dim', style: 'padding:8px 12px' }, 'Move a piece, or open a game below.')])); const e = list.querySelector('.on'); if (e) { const y = e.offsetTop - list.offsetTop; if (y < list.scrollTop + 30 || y > list.scrollTop + list.clientHeight - 60) list.scrollTop = y - list.clientHeight / 2; } else list.scrollTop = 0;
    for (const d of graph.querySelectorAll('.here')) { const i = Math.min(Tree.fork(cur).ply, N()); d.setAttribute('x1', i); d.setAttribute('x2', i); }
  }
  let opening = ''; const N = () => Math.max(1, Tree.line(tree).length - 1);
  function words() {
    if (quiz) return; const m = mark(cur), kids = [];
    if (m) { kids.push(h('div', null, say(m))); if (m.bestLine.length && !['best', 'book', 'forced', 'great', 'brilliant'].includes(m.kind)) kids.push(h('button', { type: 'button', class: 'link', onclick: () => { let n = cur.up; for (const u of m.bestLine.slice(0, 6)) { const k = Tree.add(n, u); if (!k) break; n = k; } to(cur.up.kids.find(k => k.uci === m.bestLine[0]) || cur); } }, 'Show the better line')); }
    else if (cur === tree && g) kids.push(h('div', null, g.mine === false ? { '1-0': 'White won.', '0-1': 'Black won.', '1/2-1/2': 'Draw.' }[g.res] || '' : resultOf(g) + '.'), g.url && /^https:/.test(g.url) ? h('a', { href: g.url, target: '_blank', rel: 'noopener' }, 'Original game') : ''); else if (opening) kids.push(h('div', { class: 'dim' }, opening)); if (!Tree.isMain(cur)) kids.push(h('button', { type: 'button', class: 'link', onclick: () => { const f = Tree.fork(cur); let x = cur; while (x.up !== f) x = x.up; Tree.drop(x); cur = f; show(); } }, 'Delete this line')); note.replaceChildren(...kids);
  }

  // ---------- the engine ----------
  const gaugeTo = p => { fill.style.height = (100 * p).toFixed(1) + '%'; };
  function think() {
    eng.stop(); pvs.hidden = !on || !!quiz; value.hidden = !on || !!quiz; lines.hidden = !on || !!quiz; gauge.style.visibility = (on || R) && !quiz ? '' : 'hidden'; depth.textContent = on ? '' : 'Stockfish is off'; if (quiz) { depth.textContent = ''; return; }
    const at = cur, ch = new Chess(cur.fen), e = R && Tree.isMain(cur) && R.evals[cur.ply - tree.ply]; if (e && !e.final && e.lines[0]) gaugeTo(whiteEp(e.lines[0], ch.turn())); if (!on) return;
    if (ch.isGameOver()) { value.textContent = ch.isCheckmate() ? (ch.turn() === 'w' ? '0-1' : '1-0') : '½-½'; gaugeTo(ch.isCheckmate() ? (ch.turn() === 'w' ? 0 : 1) : .5); pvs.replaceChildren(); return; }
    const other = threat ? passed(cur.fen) : null, fen = other ? other.fen() : cur.fen, stm = fen.split(' ')[1], k = +lines.value; depth.textContent = threat ? 'Threat' : 'Starting';
    while (pvs.children.length > k) pvs.lastChild.remove(); while (pvs.children.length < k) pvs.append(h('div'));
    eng.run(fen, k, r => { if (gone() || at !== cur) return; const l = r.lines[0]; if (!l) return; value.textContent = scoreText(l, stm); depth.textContent = (threat ? 'Threat, d' : 'D') + 'epth ' + r.depth; if (!threat) gaugeTo(whiteEp(l, stm));
      [...pvs.children].forEach((row, i) => { const x = r.lines[i]; if (!x) return row.replaceChildren(); const c = new Chess(fen), out = [h('b', { class: 'n' }, scoreText(x, stm))]; for (const u of x.pv.slice(0, 14)) { let m; try { m = c.move({ from: u.slice(0, 2), to: u.slice(2, 4), promotion: u[4] }); } catch (e1) { break; } const n = c.history().length; out.push(h('button', { type: 'button', tabindex: n > 1 ? -1 : 0, onclick: () => { if (threat) return; let q = cur; for (const v of x.pv.slice(0, n)) q = Tree.add(q, v) || q; to(q); } }, m.san)); } row.replaceChildren(...out); });
      if (prefs.get('arrows', true)) cg.set({ drawable: { autoShapes: r.lines.filter((x, i) => !i || Math.abs(whiteEp(x, stm) - whiteEp(l, stm)) < .05).slice(0, 3).map((x, i) => ({ orig: x.pv[0].slice(0, 2), dest: x.pv[0].slice(2, 4), brush: threat ? 'red' : i ? 'pale' : 'blue' })) } }); });
  }

  // ---------- the whole game: graph, accuracy, mistakes ----------
  function curve(E) {
    const P = E.map((e, i) => (!e ? null : e.final ? (e.final.lost ? ((tree.ply + i) % 2 === 0 ? 0 : 1) : .5) : e.lines[0] ? whiteEp(e.lines[0], (tree.ply + i) % 2 === 0 ? 'w' : 'b') : null)), n = Math.max(1, P.length - 1); let last = .5; const Y = P.map(p => (last = p ?? last)), flipd = side === 'b', y = p => 100 * (flipd ? p : 1 - p);
    const dots = marks().filter(m => BAD.includes(m.kind)).map(m => svg('line', { x1: m.ply + 1, x2: m.ply + 1, y1: 0, y2: 100, stroke: m.stm === (g ? g.c : 'w') ? 'var(--bad)' : 'var(--dim)', 'stroke-width': 1.500, 'vector-effect': 'non-scaling-stroke', opacity: .8 }));
    graph.hidden = false; graph.replaceChildren(svg('svg', { viewBox: `0 0 ${n} 100`, preserveAspectRatio: 'none', role: 'img', 'aria-label': 'Winning chances through the game', onclick: e => { const r = graph.getBoundingClientRect(), i = Math.round((e.clientX - r.left) / r.width * n); to(Tree.line(tree)[i] || tree); } },
      svg('path', { d: `M0 100 ${Y.map((p, i) => `L${i} ${y(p).toFixed(1)}`).join(' ')} L${n} 100 Z`, fill: 'var(--line2)' }), svg('line', { x1: 0, x2: n, y1: 50, y2: 50, stroke: 'var(--dim)', 'stroke-width': 1, 'vector-effect': 'non-scaling-stroke', opacity: .5 }), ...dots, svg('line', { class: 'here', x1: 0, x2: 0, y1: 0, y2: 100, stroke: 'var(--link)', 'stroke-width': 2, 'vector-effect': 'non-scaling-stroke' })));
  }
  async function read() {
    const tell = h('span', { class: 'dim' }, 'Reading the game'); sum.hidden = false; sum.replaceChildren(tell); stopRead = false;
    const r = await review({ key: `${g.site}:${g.id}`, moves: g.san, startFen: g.init, white: g.c === 'w' ? g.r : g.or, black: g.c === 'w' ? g.or : g.r }, { onProgress: (f, E) => { if (!gone()) { tell.textContent = `Reading the game, ${Math.round(100 * f)}%`; curve(E); } }, onFirst: x => { if (!gone()) { R = x; curve(x.evals); show(true); } }, stop: () => gone() || stopRead }).catch(e => { console.error(e); tell.textContent = 'The engine stopped. Load the page again.'; return null; });
    if (!r || gone()) return; R = r; opening = r.opening ? r.opening.name : ''; curve(r.evals); show(true);
    const n = (c, k) => r.counts[c][k] || 0, row = (t, f) => [h('b', { class: 'n' }, f('w')), h('span', null, t), h('b', { class: 'n' }, f('b'))], wrong = r.moves.filter(m => m.stm === g.c && BAD.includes(m.kind));
    sum.replaceChildren(h('div', { class: 'sum' }, h('b', { class: 'top' }, names[0]), h('span', null, opening), h('b', { class: 'top' }, names[1]), ...row('Accuracy', c => (r.acc[c] == null ? '–' : r.acc[c].toFixed(1))), ...row('Blunders', c => n(c, 'blunder')), ...row('Mistakes', c => n(c, 'mistake') + n(c, 'miss')), ...row('Inaccuracies', c => n(c, 'inaccuracy'))),
      h('div', { class: 'row', style: 'justify-content:center;margin-top:14px' }, wrong.length ? h('button', { class: 'btn', onclick: () => startQuiz(wrong) }, wrong.length === 1 ? 'Solve your mistake' : `Solve your ${wrong.length} mistakes`) : null, h('button', { class: 'btn plain', onclick: () => copy(Tree.toPgn(tree, { event: 'Analysis', white: names[0], black: names[1], result: g.s === .5 ? '1/2-1/2' : (g.s === 1) === (g.c === 'w') ? '1-0' : '0-1', tc: g.tc }), 'PGN copied') }, 'Copy PGN'), h('button', { class: 'btn plain', onclick: () => copy(location.href, 'Link copied') }, 'Copy link')));
  }
  const copy = (t, done) => navigator.clipboard.writeText(t).then(() => toast(done), () => toast('Your browser did not allow copying.', 'bad'));

  // ---------- your mistakes, one by one: find something better ----------
  function startQuiz(L) { quiz = { L, i: -1 }; list.style.visibility = 'hidden'; boardEl.scrollIntoView({ block: 'center' }); ask(); }
  function endQuiz() { quiz = null; list.style.visibility = ''; }
  function ask() {
    const m = quiz.L[++quiz.i]; if (!m) { const n = quiz.L.length; endQuiz(); show(); note.replaceChildren(h('div', null, n === 1 ? 'Solved.' : `All ${n} solved.`)); return; }
    quiz.m = m; cur = Tree.line(tree)[m.ply]; side = g.c; show(); judge(Eng, cur.fen); note.replaceChildren(h('div', null, `You played ${m.san}. Find a better move.`), h('div', { class: 'row' }, h('button', { type: 'button', class: 'link', onclick: () => { cg.set({ drawable: { autoShapes: [{ orig: m.best.slice(0, 2), dest: m.best.slice(2, 4), brush: 'green' }] } }); setTimeout(() => { if (quiz && quiz.m === m) ask(); }, 1600); } }, 'Show it'), h('button', { type: 'button', class: 'link', onclick: () => { endQuiz(); show(); } }, 'Stop')));
  }
  async function answer(u) {
    const m = quiz.m, V = await judge(Eng, cur.fen); if (!quiz || quiz.m !== m || gone()) return; const good = u === m.best || (loss(V, u) ?? 1) < .05, n = Tree.play(cur, u), to1 = u.slice(2, 4); play(good ? 'yes' : 'no');
    if (n) cg.set({ fen: n.fen, lastMove: [u.slice(0, 2), to1], highlight: { custom: new Map([[to1, good ? 'yes' : 'no']]) }, movable: { dests: new Map() } }); setTimeout(() => { if (!quiz || quiz.m !== m || gone()) return; cg.set({ highlight: { custom: new Map() } }); if (good) ask(); else show(); }, good ? 600 : 500);
  }

  // ---------- opening something ----------
  function start(rec) {
    eng.stop(); stopRead = true; if (quiz) endQuiz(); g = rec; R = null; opening = ''; tree = Tree.root(g.init || START); let n = tree; for (const m of g.san) { const k = Tree.add(n, m); if (!k) break; n = k; } cur = tree; side = g.c; const me = g.me || nameOf(who); const full = (x, r) => (r ? `${x} (${r})` : x); names = g.c === 'w' ? [full(me, g.r), full(g.opp, g.or)] : [full(g.opp, g.or), full(me, g.r)]; graph.hidden = true; show(); read();
  }
  const paste = h('textarea', { class: 'in', placeholder: 'Paste a PGN or a FEN', 'aria-label': 'PGN or FEN', style: 'min-height:84px' }), err = h('p', { class: 'err', role: 'alert' });
  const openText = () => {
    const t = paste.value.trim(), here = () => { history.replaceState(null, '', '/analysis/board'); scrollTo(0, 0); }; err.textContent = ''; if (!t) return paste.focus();
    if (/^[1-8pnbrqk]+(\/[1-8pnbrqk]+){7}/i.test(t)) { try { const c = new Chess(t.split(/\s+/).length < 4 ? t.split(/\s+/)[0] + ' w - - 0 1' : t); g = null; R = null; names = ['White', 'Black']; tree = cur = Tree.root(c.fen()); side = c.turn(); graph.hidden = sum.hidden = true; show(); here(); } catch (e) { err.textContent = 'This position is not possible.'; } return; }
    const r = recordOf(t, nameOf(myId())); if (!r) { err.textContent = 'There are no moves in this text.'; return; } const ok = new Chess(r.init || START); let n = 0; for (const m of r.san) { try { ok.move(m); n++; } catch (e) { break; } } if (!n) { err.textContent = 'There are no legal moves in this text.'; return; } if (n < r.san.length) { r.san = r.san.slice(0, n); toast(`Move ${Math.floor(n / 2) + 1} is not legal. The game is shown up to there.`, 'bad'); } start(r); here();
  };
  below.append(h('section', { class: 'box' }, h('h2', null, 'Open a game or a position'), paste, err, h('button', { class: 'btn plain', onclick: openText }, 'Open')));
  const keysOn = e => { if (/^(INPUT|TEXTAREA|SELECT)$/.test(e.target.tagName) || e.ctrlKey || e.metaKey || e.altKey) return; const f = { ArrowLeft: back, ArrowRight: fwd, ArrowUp: () => to(tree), ArrowDown: () => to(Tree.line(cur).at(-1)), f: flip, m: nextBad, l: () => sw.click(), x: () => { threat = !threat; think(); } }[e.key]; if (f) { e.preventDefault(); f(); } }; addEventListener('keydown', keysOn); undo.push(() => removeEventListener('keydown', keysOn));
  let wheel = 0; boardEl.addEventListener('wheel', e => { e.preventDefault(); if (Date.now() - wheel < 60) return; wheel = Date.now(); e.deltaY > 0 ? fwd() : back(); }, { passive: false });
  show();

  // ---------- the games ----------
  const box = h('section', { class: 'box' }), wait = h('span', { class: 'dim' }, 'Getting the games'); below.prepend(box); below.prepend(sum); below.prepend(graph);
  if (given && !b) { const rec = given; given = null; start(rec); }
  if (b) { const rec = await oneGame(who, b, t => { note.textContent = t; }).catch(() => null); if (gone()) return; if (rec) start(rec); else note.replaceChildren(h('div', { class: 'bad' }, `This game is not among the games of ${nameOf(who)}.`)); }
  if (!who) { box.append(h('h2', null, 'Your games'), nameBox({ button: 'Show games', pick: x => { setMyId(x); go('/analysis', true); } })); return; }
  box.append(h('h2', null, isMe(who) ? 'Your games' : `Games of ${nameOf(who)}`), wait); open(who); try { await loadUser({ months: isMe(who) ? 0 : 3, onProgress: t => { wait.textContent = t; } }); } catch (e) { if (gone()) return; if (!S.games.length) { wait.className = 'err'; wait.textContent = e.message; return; } } if (gone()) return;
  let many = 25; const speed = h('select', { 'aria-label': 'Speed', onchange: draw }, ...[['', 'All speeds'], ['bullet', 'Bullet'], ['blitz', 'Blitz'], ['rapid', 'Rapid']].map(([v, t]) => h('option', { value: v }, t))), res = h('select', { 'aria-label': 'Result', onchange: draw }, ...[['', 'All results'], ['0', 'Lost'], ['1', 'Won'], ['0.5', 'Draw']].map(([v, t]) => h('option', { value: v }, t))), find = h('input', { class: 'in', style: 'width:170px', placeholder: 'Opponent', 'aria-label': 'Opponent', oninput: draw }), table = h('div'), more = h('button', { class: 'btn plain', style: 'margin-top:28px', onclick: () => { many += 50; draw(); } }, 'Show more');
  function draw() { const q = find.value.trim().toLowerCase(), L = S.games.filter(x => (!speed.value || x.cls === speed.value) && (!res.value || String(x.s) === res.value) && (!q || x.opp.toLowerCase().includes(q))).reverse(); table.replaceChildren(L.length ? gameTable(who, L.slice(0, many)) : h('p', { class: 'dim' }, 'No such games.')); more.hidden = L.length <= many; }
  wait.replaceWith(h('div', { class: 'row', style: 'margin-bottom:12px' }, speed, res, find), table, more); draw();
}
