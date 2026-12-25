// Hypechess — Train: moments from your own games, one after another, until the third mistake (AGPL-3.0-or-later)
// It is a game like any other on this site: the same board in the same place, your clock below it, one colour for the whole run. A move is right when it
// loses nothing and allows no mate; where a piece is free it has to be taken. That is seen at once. The engine is only asked when a move looks
// like it loses something, in case it is a good sacrifice.
import { h, kv, bus, wp, prefs } from '../util.js';
import { col, makeBoard } from '../board.js';
import { Round } from '../round.js';
import { Chess, dests, START } from '../chesslib.js';
import { Eng } from '../engine.js';
import { risk, bestGrab, mateIn1 } from '../tactics.js';
import { moveSound, play, blip, note } from '../sound.js';
import { ring, roll, calm, land } from '../feel.js';
import { ONE, FAST, readAll, speedFor } from '../habits.js';
import { loadTrain, saveTrain, learn, queue, bestOf, midnight } from '../positions.js';
import { loadGames } from '../blunders.js';
import { myId, setMyId, myName, whoBox, photo } from '../who.js';
import { isLi } from '../data.js';
import { reviewLink } from '../data.js';
import { markActivity } from '../streak.js';
import { men } from './lobby.js';
import { when } from './back.js';

const LIVES = 3, ROOM = { 30: 1, 60: 1.15, 180: 1.7, 300: 2.1, 600: 2.6 }, WORD = { p: 'pawn', n: 'knight', b: 'bishop', r: 'rook', q: 'queen', k: 'king' }, none = { color: undefined, dests: new Map() };
const timeFor = (n, sp) => Math.max(1.6, 5.5 * .955 ** n) * ROOM[sp]; // seconds for a move: a little less after every right one
let cur = null; export function cleanup() { if (!cur) return; const c = cur; cur = null; c.dead = true; clearTimeout(c.t); cancelAnimationFrame(c.raf); removeEventListener('keydown', c.key); }

export async function render(root) {
  cleanup(); const cx = cur = { dead: false, t: 0, raf: 0, key: null }, id = myId();
  const ui = Round(root, { still: true, clocks: 'sides', board: { movable: { free: false, showDests: true, events: { after: (o, d) => moved(o, d) } }, premovable: { enabled: false }, drawable: { enabled: false, visible: true }, animation: { enabled: true, duration: 120 } } }), cg = ui.cg, ck = ui.clocks.me;
  const panel = h('section', { class: 'panel tn' }), fill = (...x) => panel.replaceChildren(...x.filter(Boolean)); ui.root.classList.add('home'); ui.side.remove(); ui.clocks.op.classList.add('none'); ui.root.querySelector('.r-table').replaceWith(panel);
  const later = (f, ms) => { clearTimeout(cx.t); cx.t = setTimeout(() => { if (!cx.dead) f(); }, ms); }, time = (s, f = 1, on = false) => { ck.classList.toggle('none', s == null); ck.textContent = s == null ? '0.0' : s.toFixed(1); ck.style.setProperty('--f', f.toFixed(3)); ck.classList.toggle('running', on); };
  let T = await loadTrain(), L = [], i = 0, n = 0, sp = 30, turn = 0, side = 'w', A = null, q = null, ch = null, live = false, on = false, fix = false, t0 = 0, before = null, bad = [], coming = null; if (cx.dead) return;
  const num = h('b', { class: 'n tn-s' }, '0'), pawns = h('div', { class: 'tn-v' }), say = h('p', { class: 'tn-say', 'aria-live': 'polite' }), tell = (a = '', b = '') => say.replaceChildren(a ? h('b', null, a) : '', b ? ' ' + b : '');

  // ---------- one position: their last move is played on the board, then your time runs ----------
  function lay(x, free = false) {
    q = x; before = null; live = false; fix = free; const p = new Chess(x.pf), g = x; cg.set({ fen: x.pf, orientation: col(x.side), turnColor: col(p.turn()), lastMove: undefined, check: false, viewOnly: false, movable: none, animation: { enabled: false }, drawable: { autoShapes: [] } });
    ui.players({ name: x.opp || (x.r ? 'Real game' : 'Opponent'), rating: x.opp ? [x.or, when(x.end)].filter(Boolean).join(', ') : x.r ? `rated ${x.r}` : '', pic: x.opp ? photo((isLi(id) ? 'li:' : '') + x.opp, 'bar') : null }, { name: myName(), pic: id ? photo(id, 'bar', myName()) : null }); ch = new Chess(x.fen); const lim = timeFor(n, sp); time(free ? null : lim);
    later(() => { if (q !== g) return; const m = p.move({ from: x.u.slice(0, 2), to: x.u.slice(2, 4), promotion: x.u[4] || 'q' }); cg.set({ fen: x.fen, turnColor: col(x.side), lastMove: [m.from, m.to], check: ch.inCheck() ? col(x.side) : false, animation: { enabled: true, duration: 120 }, movable: { free: false, color: col(x.side), dests: dests(ch) } }); if (on) moveSound(m); t0 = performance.now(); live = true; if (on && !free) burn(lim); Eng.go(x.fen, { nodes: 14000 }).then(r => { if (q === g) before = r.top; }).catch(() => {}); }, on && !calm() ? 140 : 60);
  }
  function burn(lim) { cancelAnimationFrame(cx.raf); const f = () => { if (cx.dead || !live || fix) return; const s = lim - (performance.now() - t0) / 1000; if (s <= 0) { time(0, 0); return wrong(null, { why: 'slow' }); } time(s, s / lim, true); cx.raf = requestAnimationFrame(f); }; f(); }
  function judge(uci) {
    const r = risk(q.fen, uci); if (r.ch.isCheckmate()) return { ok: true }; if (r.mate) return { why: 'mate', by: mateIn1(r.ch) }; if (r.lose >= 2) return { why: 'taken', by: r.by, fen: r.ch.fen() }; if (r.ch.isStalemate()) return { why: 'stale' };
    if (q.k === 'free') { const g = bestGrab(new Chess(q.fen)); if (g.gain >= 2 && -r.lose < g.gain - 1) return { why: 'free', by: g.move }; } return { ok: true };
  }
  async function moved(o, d) {
    if (!live) return; if (!on) begin(true); live = false; const x = q; let m; try { m = ch.move({ from: o, to: d, promotion: 'q' }); } catch (e) { live = true; return cg.set({ fen: x.fen, turnColor: col(x.side), movable: { color: col(x.side), dests: dests(new Chess(x.fen)) } }); }
    cancelAnimationFrame(cx.raf); ck.classList.remove('running'); cg.set({ fen: ch.fen(), lastMove: [o, d], check: ch.inCheck() ? col(ch.turn()) : false, movable: none }); moveSound(m); let J = judge(o + d + (m.promotion || ''));
    // it looks like something is lost: is it a good sacrifice? The move that was played in the game is known to be bad
    if (J.why === 'taken' && o + d !== x.played.slice(0, 4) && Eng.ready) { const a = await Promise.race([Eng.go(J.fen, { nodes: 14000 }), new Promise(r => setTimeout(r, 260))]); if (cx.dead || q !== x) return; if (a && a.top && before) { const w0 = before.mate != null ? (before.mate > 0 ? 1 : 0) : wp(before.cp), w1 = 1 - (a.top.mate != null ? (a.top.mate > 0 ? 1 : 0) : wp(a.top.cp)); if (w0 - w1 < .09) J = { ok: true, sac: true }; } }
    J.ok ? right(d, J) : wrong([o, d], J);
  }
  function right(d, J) {
    ring(cg, d); if (fix) { blip(4); tell(); return later(next, 320); } n++; num.textContent = n; learn(T, q, true); if (n === bestOf(T, sp) + 1 && n > 5) { play('confirm'); tell('New best.'); } else if (q.mine && q.gid) { note(Math.min(13, 2 + (n >> 1))); tell('', q.lost === 'mate' ? 'In the game you allowed mate here.' : q.k === 'free' ? `In the game you missed a free ${WORD[q.lost]} here.` : `In the game you lost a ${WORD[q.lost]} here.`); } else { blip(Math.min(12, 1 + (n >> 1))); tell(J.sac ? 'A sacrifice, and it works.' : ''); } later(next, 200);
  }
  // it goes on the way it would in a game: they take. Then you find something better, without a clock
  function wrong(mv, J) {
    live = false; cg.set({ movable: none }); ck.classList.remove('running'); const x = q, first = !fix; if (first) { bad.push({ x, mv }); learn(T, x, false); const p = pawns.children[LIVES - bad.length]; if (p) p.classList.add('off'); }
    if (J.why === 'slow') { play('low'); tell('Too slow.'); return later(bad.length >= LIVES ? over : next, 900); }
    if (J.by) later(() => { try { if (J.why === 'free') cg.set({ drawable: { autoShapes: [{ orig: J.by.from, dest: J.by.to, brush: 'green' }] } }); else { const m = ch.move({ from: J.by.from, to: J.by.to, promotion: 'q' }); cg.set({ fen: ch.fen(), lastMove: [m.from, m.to], check: ch.inCheck() ? col(ch.turn()) : false }); moveSound(m); } } catch (e) { /* the words are enough */ } later(after, 1250); }, 260); else later(after, 1200);
    tell(J.why === 'mate' ? 'That allows mate.' : J.why === 'stale' ? 'That is stalemate.' : J.why === 'free' ? `The ${WORD[J.by.captured]} was free.` : `The ${WORD[J.by.piece]} takes your ${WORD[J.by.captured]}.`);
    function after() { if (first && bad.length >= LIVES) return over(); tell('Find a better move.', 'Take your time.'); lay(x, true); }
  }
  async function next() { if (++i >= L.length) { const more = await queue({ A: null, T, side, n: 40, stop: () => cx.dead }).catch(() => []); if (cx.dead) return; L.push(...more); if (i >= L.length) return over(); } lay(L[i]); }

  // ---------- before, during and after ----------
  function begin(moving = false) {
    if (on || !L.length) return; on = true; n = 0; bad = []; num.textContent = '0'; pawns.replaceChildren(...Array.from({ length: LIVES }, () => men((side === 'w' ? 'w' : 'b') + 'P'))); tell(); ui.root.classList.add('running'); fill(h('div', { class: 'tn-r' }, num, pawns, say)); kv.del('trainNext'); coming = prepare(side === 'w' ? 'b' : 'w'); if (!moving) { play('start'); i = 0; lay(L[0]); }
  }
  // which games you train for: positions from your games of that length, the time per move that goes with it, and a best score of its own
  const lengths = () => h('div', { class: 'seg tn-q', role: 'group', 'aria-label': 'Which games you train for' }, ...FAST.map(k => h('button', { type: 'button', 'aria-pressed': String(k === sp), onclick: () => { if (on || k === sp) return; prefs.set('trainAt', k); prefs.set('raceBase', k); kv.del('trainNext'); coming = null; panel.querySelectorAll('.tn-q button').forEach((b, i) => b.setAttribute('aria-pressed', String(FAST[i] === k))); panel.classList.add('busy'); bring(k); } }, k < 60 ? '30 seconds' : '1 minute')));
  const links = () => h('nav', { class: 'tn-m', 'aria-label': 'More training' }, h('a', { href: '/train/points' }, 'What costs you points'), h('a', { href: '/train/back' }, 'Games to win back'), h('a', { href: '/train/more' }, 'More exercises')), stat = (v, t) => h('div', null, h('b', { class: 'n' }, v), h('span', null, t)), go1 = (t, f) => { const b = h('button', { class: 'button big go', onclick: f }, t); return b; };
  function ready(note = '') {
    const b = bestOf(T, sp), d = bestOf(T, sp, midnight()); on = false; ui.root.classList.remove('running'); panel.classList.remove('busy'); i = 0; lay(L[0]);
    fill(h('h1', null, 'Train'), h('p', { class: 'tn-l' }, A || L[0].gid ? 'Moments from your own games. ' : 'Moments from real games. ', 'Play a move that loses nothing. If a piece is free, take it.'), h('p', { class: 'tn-l' }, note || 'You get less time after every move, and the third mistake ends it.'), FAST.includes(sp) ? lengths() : '', b ? h('div', { class: 'tn-b' }, stat(b, 'best'), d ? stat(d, 'today') : '') : '',
      h('div', { class: 'pn dock' }, go1('Start', () => begin()), h('p', { class: 'hm-hint' }, 'Or play your move')), id ? links() : h('div', { class: 'tn-w' }, h('b', null, 'Train on your own games'), whoBox({ pick: x => { setMyId(x); render(root); } })));
  }
  async function over() {
    on = false; live = false; cancelAnimationFrame(cx.raf); time(null); const was = bestOf(T, sp), rec = n > was; T.runs.push({ at: Date.now(), n, sp }); saveTrain(T); bus.emit('did', 'train'); markActivity('today').catch(() => {}); ui.root.classList.remove('running');
    const big = h('b', { class: 'n tn-s' }, '0'), small = bad.map(({ x, mv }) => { const b = h('div', { class: 'cg-board-el' }), e = h(x.gid ? 'a' : 'div', { class: 'tn-x fo-bb', href: x.gid && id ? reviewLink(id, x.gid) : null, title: x.opp ? `Against ${x.opp}, ${when(x.end)}. Open the game` : '' }, b); makeBoard(b, { fen: x.fen, orientation: col(x.side), lastMove: mv || undefined, viewOnly: true, coordinates: false }); return e; });
    fill(h('div', { class: 'tn-e' }, big, h('p', null, rec && was ? h('b', { class: 'good' }, 'New best') : was ? ['Your best is ', h('b', null, Math.max(was, n))] : 'Your first score')), h('div', { class: 'tn-bad' }, h('h2', null, 'They come back tomorrow'), h('div', null, ...small)), h('div', { class: 'pn dock' }, go1('Again', again)), id ? links() : h('div', { class: 'tn-w' }, h('b', null, 'Now with your own games'), whoBox({ pick: x => { setMyId(x); render(root); } })));
    roll(big, n, { from: 0, ms: 600 }); play(rec && was ? 'win' : 'draw'); land(small, { step: 70 });
  }
  async function again() { fill(h('h1', null, 'Train'), h('p', { class: 'tn-l' }, 'Getting the next positions…')); const N = await (coming || prepare(side === 'w' ? 'b' : 'w')); if (cx.dead) return; ({ L, side } = N); begin(); }
  // the next run is put together while you play this one, and kept: tomorrow the board is ready at once
  async function prepare(s) { const X = { id, sp, side: s, at: Date.now(), L: await queue({ A, T, side: s, stop: () => cx.dead }).catch(() => []) }; if (X.L.length < 12) X.L = L.slice(0, 40); else if (!cx.dead) kv.set('trainNext', X); return X; }
  cx.key = e => { if ((e.key !== 'Enter' && e.key !== ' ') || on || e.repeat || (e.target.closest && e.target.closest('input, textarea, button, a, .modal-veil'))) return; const b = panel.querySelector('.go'); if (b) { e.preventDefault(); b.click(); } }; addEventListener('keydown', cx.key);

  // ---------- begin ----------
  Eng.init(); ui.players({ name: 'Opponent' }, { name: myName() }); cg.set({ fen: START, movable: none }); const status = h('p', { class: 'tn-l' }, 'Getting your games…'), N = await kv.get('trainNext', null); if (cx.dead) return;
  const said = FAST.find(k => k === prefs.get('trainAt', 0)); if (N && FAST.includes(N.sp) && N.id === id && N.L.length >= 12 && Date.now() - N.at < 5 * 864e5 && (!said || said === N.sp)) { ({ L, sp, side } = N); ready(); } else fill(h('h1', null, 'Train'), status); bring(0);
  // the positions for games of one length: yours if you play them, else from other players. s = 0: whatever you play most, or chose before
  async function bring(s) {
    const my = ++turn, off = () => cx.dead || my !== turn; try { if (id) { const G = await loadGames(id, t => { if (!off()) status.textContent = t; }); if (off()) return; const s1 = s || speedFor(G), a = await readAll(id, G, s1, { stop: off }); if (off()) return; A = a.list.length < 20 ? null : a; if (!s && L.length && s1 === sp) return; sp = s1; } else if (s) sp = s; else if (FAST.includes(said)) sp = said; } catch (e) { if (L.length && !s) return; A = null; if (s) sp = s; } if (off() || on || (L.length && !id && !s)) return;
    try { side = L.length ? side : Math.random() < .5 ? 'w' : 'b'; const mine = await queue({ A, T, side, n: 10, stop: off }); if (off() || on) return; if (!mine.length) throw new Error('No positions. Try again.'); L = mine; queue({ A, T, side, stop: off }).then(M => { if (off()) return; const have = new Set(mine.map(q => q.id)); mine.push(...M.filter(q => !have.has(q.id))); if (id && !on && L === mine) kv.set('trainNext', { id, sp, side, at: Date.now(), L }); }).catch(() => {}); ready(id && !A ? `You have fewer than 20 rated ${ONE[sp]} games in the last months, so these are from other players.` : ''); }
    catch (e) { if (!off()) fill(h('h1', null, 'Train'), h('p', { class: 'tn-l' }, e.message), h('button', { class: 'button', onclick: () => render(root) }, 'Try again')); }
  }
}
