// hypechess — Daily 5: five positions from your own games, every day (AGPL-3.0-or-later)
// Picks the cards that are due first (shared schedule with Train · Blunders), checks every move with
// Stockfish (any good move counts), and keeps the streak alive when finished.
import { h, fx, kv, now, toast, wp, go } from '../util.js';
import { S, key } from '../data.js';
import { Chess, dests } from '../chesslib.js';
import { makeBoard, col, flipBtn } from '../board.js';
import { Eng } from '../engine.js';
import { play } from '../sound.js';
import { bank } from './drills.js';
import { markActivity, getStreak, today } from '../streak.js';

const GAP = [0, 10 * 60e3, 24 * 3600e3, 3 * 24 * 3600e3, 7 * 24 * 3600e3, 21 * 24 * 3600e3];
const toWp = r => { const t = r && r.top; if (!t) return null; return t.mate != null ? (t.mate > 0 ? 1 : 0) : wp(t.cp); };
let timer = 0;
export function cleanup() { cancelAnimationFrame(timer); }

export async function render(root) {
  root.replaceChildren(h('div', { class: 'box loading' }, h('p', null, 'Picking today\'s positions…')));
  const B = await bank();
  const sk = 'fix:' + key(); const sched = await kv.get(sk, {});
  const dk = 'daily:' + today();
  let state = await kv.get(dk, null);
  if (!state) {
    const due = c => { const x = sched[c.id]; return !x || x.due <= Date.now(); };
    const pool = B.fix.filter(due).sort((a, b) => (sched[a.id]?.box ?? -1) - (sched[b.id]?.box ?? -1));
    const pick = pool.slice(0, 5);
    state = { ids: pick.map(c => c.id), cards: pick, i: 0, results: [], done: false };
    if (pick.length) await kv.set(dk, state);
  }
  if (!state.cards.length) {
    root.replaceChildren(h('div', { class: 'box empty' }, h('h2', null, 'No positions yet'),
      h('p', null, 'The Daily 5 is built from your own mistakes. Play a game vs a bot, or link your chess.com games.'),
      h('div', { class: 'row', style: 'justify-content:center' }, h('a', { class: 'button', href: '/' }, 'Play'), h('a', { class: 'button button-empty', href: '/analysis' }, 'Link games'))));
    return;
  }
  Eng.init();
  const boardEl = h('div', { class: 'cg-board-el' });
  const dots = h('div', { class: 'dots', 'aria-hidden': 'true' });
  const title = h('h2'); const ctx = h('p', { class: 'muted small' }); const fb = h('div', { class: 'fb', 'aria-live': 'polite' }); const ctl = h('div', { class: 'row' });
  const t = h('strong', { class: 'bigt' }, '0.0');
  const side = h('div', { class: 'box side' }, title, dots, h('div', { class: 'row' }, t, h('span', { class: 'muted small' }, 'seconds')), ctx, fb, ctl);
  root.replaceChildren(h('div', { class: 'play-grid' }, h('div', { class: 'board-col' }, h('div', { class: 'board-wrap' }, boardEl)), side));
  const cg = makeBoard(boardEl); boardEl.parentNode.after(flipBtn(cg));
  const drawDots = () => dots.replaceChildren(...state.cards.map((_, i) => h('i', { class: i < state.results.length ? (state.results[i] ? 'on' : '') : '', style: i < state.results.length && !state.results[i] ? 'background:var(--bad)' : '' })));
  let cur = null, t0 = 0, busy = false, bestP = null;

  const finish = async () => {
    state.done = true; await kv.set(dk, state);
    const st = await markActivity('daily');
    const ok = state.results.filter(Boolean).length;
    cg.set({ movable: { color: undefined, dests: new Map() } });
    title.textContent = 'Daily 5 done'; t.textContent = ''; ctx.textContent = '';
    fb.className = 'fb good'; fb.textContent = `${ok}/${state.cards.length} solved · streak ${st.current}`;
    if (st.milestone) toast(`${st.milestone}-day streak!`, 'ok');
    ctl.replaceChildren(h('a', { class: 'button', href: '/' }, 'Play'), h('a', { class: 'button button-empty', href: '/train/fix' }, 'More blunders'));
    drawDots();
  };
  const show = () => {
    if (state.i >= state.cards.length) return finish();
    cur = state.cards[state.i]; busy = false;
    const ch = new Chess(cur.fen), me = ch.turn();
    title.textContent = `Daily 5 · ${state.i + 1}/${state.cards.length}`;
    ctx.textContent = `${me === 'w' ? 'White' : 'Black'} to move${cur.clk != null ? ` · you had ${fx(cur.clk, 1)}s` : ''}`;
    fb.className = 'fb'; fb.textContent = 'Find the best move.'; ctl.replaceChildren(h('button', { class: 'button button-empty', onclick: () => reveal(false) }, 'Show answer'));
    bestP = Eng.go(cur.fen, { nodes: 80000 });
    cg.set({ fen: cur.fen, orientation: col(me), turnColor: col(me), lastMove: undefined, check: ch.inCheck() ? col(me) : false, drawable: { autoShapes: [] },
      movable: { color: col(me), dests: dests(ch), events: { after: (o, d) => answer(o, d) } }, premovable: { enabled: false } });
    drawDots(); t0 = now(); cancelAnimationFrame(timer);
    const loop = () => { if (busy) return; t.textContent = fx((now() - t0) / 1000, 1); timer = requestAnimationFrame(loop); }; loop();
  };
  const record = async ok => {
    const x = sched[cur.id] || { box: 0, due: 0 };
    x.box = ok ? Math.min(5, x.box + 1) : 0; x.due = Date.now() + GAP[x.box]; sched[cur.id] = x; await kv.set(sk, sched);
    state.results.push(ok); state.i++; await kv.set(dk, state); drawDots();
    ctl.replaceChildren(h('button', { class: 'button', onclick: show }, state.i >= state.cards.length ? 'Finish' : 'Next'));
  };
  const reveal = async () => {
    if (busy) return; busy = true;
    cg.set({ movable: { color: undefined, dests: new Map() }, drawable: { autoShapes: [{ orig: cur.best.slice(0, 2), dest: cur.best.slice(2, 4), brush: 'green' }] } });
    fb.className = 'fb bad'; fb.textContent = 'Green is the move.'; await record(false);
  };
  const answer = async (o, d) => {
    if (busy) return; busy = true; const secs = (now() - t0) / 1000;
    const ch = new Chess(cur.fen); let mv = null; try { mv = ch.move({ from: o, to: d, promotion: 'q' }); } catch (e) {}
    if (!mv) { busy = false; return; }
    play(mv.captured ? 'capture' : 'move'); cg.set({ movable: { color: undefined, dests: new Map() } });
    let ok = o + d === cur.best.slice(0, 4) || ch.isCheckmate();
    if (!ok) { fb.textContent = 'Checking…'; const [rb, ra] = await Promise.all([bestP, Eng.go(ch.fen(), { nodes: 80000 })]); const best = toWp(rb), after = toWp(ra);
      if (best != null && after != null) { const mine = 1 - after; ok = mine >= best - 0.07 || (best >= 0.9 && mine >= 0.85); } }
    play(ok ? 'notify' : 'error');
    cg.set({ drawable: { autoShapes: [{ orig: cur.best.slice(0, 2), dest: cur.best.slice(2, 4), brush: 'green' }, ...(ok ? [] : [{ orig: o, dest: d, brush: 'red' }])] } });
    fb.className = 'fb ' + (ok ? 'good' : 'bad'); fb.textContent = ok ? `Correct · ${fx(secs, 1)}s` : 'Not quite. Green was better.';
    await record(ok);
  };
  if (state.done) { drawDots(); await finish(); return; }
  show();
}
