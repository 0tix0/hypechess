// Hypechess — play the moments that cost you points again, live, with the clocks you really had (AGPL-3.0-or-later)
import { h, prefs, toast, liveGames } from '../util.js';
import { makeBoard, col, Clock, Live, clockText } from '../board.js';
import { Chess, START } from '../chesslib.js';
import { Eng } from '../engine.js';
import { play, moveSound } from '../sound.js';
import { Maia, historyFens, softmax, sample, uciOf } from '../brain/maia.js';
import { myId, loadGames } from '../blunders.js';
import { picture } from './blunders.js';
import { ME, loadMe } from '../account.js';
import { nameOf, isLi } from '../data.js';
import { loadPoints, facing, price, typical, drawTime } from '../points.js';
import { loadLeaks, saveLeaks, readInBackground, rank, planBlock, effect, nextMoment, markMoment, worstMoment, leakName, NODES, BLOCK, score, is30 } from '../leaks.js';
import { markActivity } from '../streak.js';
import { info } from '../info.js';

const none = { color: undefined, dests: new Map() }, per = x => (x * 100).toFixed(1).replace('-', '−'), pct = v => Math.round(v * 100) + '%', full = i => { const n = leakName(i); return `${n.what}: ${n.how}`; };

// ---------- the box on the Bullet page ----------
export async function leakBox(el, cx) {
  await (ME.ready || loadMe()); const id = myId(); if (cx.dead) return;
  if (!id) return el.replaceChildren(h('h2', null, 'Your weaknesses'), h('p', { class: 'lk-p' }, 'Add your chess.com or Lichess name on ', h('a', { href: '/blunders' }, 'Blunders'), ' to see what costs you points in 30-second games.'));
  el.replaceChildren(h('h2', null, 'Your weaknesses'), h('p', { class: 'lk-p' }, 'Getting your games…'));
  let M, B, games; try { [M, B, games] = await Promise.all([loadPoints(), loadLeaks(id), loadGames(id)]); } catch (e) { if (!cx.dead) el.replaceChildren(h('h2', null, 'Your weaknesses'), h('p', { class: 'lk-p' }, e.message)); return; }
  if (cx.dead) return; const n30 = games.filter(is30).length; if (n30 < 20) return el.replaceChildren(h('h2', null, 'Your weaknesses'), h('p', { class: 'lk-p' }, `This needs 20 games of 30 seconds. You have ${n30}.`));
  const wait = (i, n) => { if (!cx.dead && !B.ready) el.replaceChildren(h('h2', null, 'Your weaknesses'), h('div', { class: 'lk-w' }, h('i', { style: `width:${n ? 100 * i / n : 0}%` })), h('p', { class: 'lk-p' }, `Reading your games${n ? `: ${i} of ${n}` : ''}. You can use the rest of the site meanwhile.`)); };
  // a big one shows the dearest moment of its kind from your own games, with the move you played
  const byId = new Map(games.map(g => [String(g.id), g]));
  const card = x => {
    const nm = leakName(x.i), m = worstMoment(B, x.i, k => byId.has(String(k))); let pic = null, cap = null;
    if (m) {
      const g = byId.get(String(m.gid)), c = new Chess(); let last = null; for (const q of g.san.slice(0, m.ply)) last = c.move(q);
      const f = c.fen(), mv = c.move(g.san[m.ply]), left = g.clk[m.ply - 2], b = h('div', { class: 'cg-board-el' }); pic = h('div', { class: 'wk-bd' }, b);
      requestAnimationFrame(() => { if (b.isConnected) makeBoard(b, { fen: f, orientation: col(g.c), lastMove: last ? [last.from, last.to] : undefined, viewOnly: true, coordinates: false }).setAutoShapes([{ orig: mv.from, dest: mv.to, brush: 'red', modifiers: { lineWidth: 13 } }]); });
      cap = h('p', null, h('b', null, `${mv.san} against ${g.opp}`), h('span', null, `Winning chances ${pct(m.v0)} → ${pct(m.v1)}`), left != null ? h('span', null, `${clockText(left)} on your clock`) : null);
    }
    return h(x.moments ? 'a' : 'div', { class: 'wk-c', href: x.moments ? '/bullet/weaknesses/' + x.i : null }, pic, h('div', { class: 'wk-t' }, h('h3', null, nm.what), h('span', { class: 'wk-how' }, nm.how), h('strong', null, per(x.cost)), h('small', null, 'points per 100 games'), cap));
  };
  const draw = () => {
    if (cx.dead) return; const R = rank(M, B); if (!R.L.length) return el.replaceChildren(h('h2', null, 'Your weaknesses'), h('p', { class: 'lk-p' }, 'Not enough of your games could be read.'));
    const block = planBlock(M, B), E = effect(B), bad = R.L.filter(x => x.cost < -.004).slice(0, 7), mx = Math.max(...bad.map(x => -x.cost), .01); saveLeaks(id, B);
    el.replaceChildren(h('div', { class: 'lk-h' }, h('h2', null, 'Your weaknesses', info('What counts as a weakness', 'Every move you make changes your chance of winning, through the board and through the clock. A weakness is where you lose more than players 300 points above you do in the same spot.', 'Points per 100 games. One win is one point. Estimated from real 30-second games.')), h('span', null, `last ${R.n} games of 30 seconds`)),
      h('div', { class: 'wk-top' }, ...bad.slice(0, 2).map(card)),
      bad.length > 2 ? h('div', { class: 'wk-rest' }, ...bad.slice(2).map(x => { const nm = leakName(x.i); return h(x.moments ? 'a' : 'div', { class: 'wk-r', href: x.moments ? '/bullet/weaknesses/' + x.i : null }, h('b', null, nm.what), h('small', null, nm.how), h('span', null, per(x.cost)), h('i', { style: `width:${(100 * -x.cost / mx).toFixed(0)}%` })); })) : '',
      block ? h('div', { class: 'lk-f' }, h('a', { class: 'button big', href: '/bullet/weaknesses' }, 'Train the top two'), h('div', { class: 'wk-st' }, block.early ? null : h('div', { class: 'lk-w' }, h('i', { style: `width:${Math.min(100, 100 * (E ? E.n : 0) / BLOCK)}%` })), h('p', { class: 'lk-p' }, block.early ? 'With 100 games read, it also checks whether training worked.' : working(E)))) : '');
  };
  if (B.ready) draw(); else wait(0, 0); // new games since last time: the last result stays up until they are read
  await readInBackground(M, id, B, games, wait); draw();
}
function working(E) {
  if (!E || !E.on || E.n < 10) return `Training these for ${BLOCK} games, then checking your real games to see if it worked. ${E ? E.n : 0} played.`;
  const t = `Trained weaknesses ${per(E.on.was)} → ${per(E.on.now)}, the rest ${per(E.off.was)} → ${per(E.off.now)}, after ${E.n} games.`;
  return t + (E.works === true ? ' It is working.' : E.works === false ? ' No gain, so something else comes next.' : ' Too early to say.');
}

// ---------- a session ----------
export async function session(root, cx, only) {
  await (ME.ready || loadMe()); const id = myId(); if (cx.dead) return; if (!id) return void (location.href = '/blunders');
  const boardEl = h('div', { class: 'cg-board-el' }), wrap = h('div', { class: 'board-wrap' }, boardEl), cover = h('div', { class: 'bl-cover' }, h('b', null, 'Getting your games…')), bar = () => { const pic = h('span', { class: 'gc-pic' }), nm = h('b'), r = h('small'), c = h('span', { class: 'clock r-clock', role: 'timer' }); return { el: h('div', { class: 'lk-bar' }, pic, h('span', { class: 'gc-n' }, nm, r), c), c, set(n, rt, pid) { nm.textContent = n; r.textContent = rt || ''; pic.replaceChildren(n[0].toUpperCase()); if (pid) picture(pid).then(u => { if (u && nm.textContent === n) pic.replaceChildren(h('img', { src: u, alt: '' })); }); } }; };
  const top = bar(), bot = bar(), title = h('h1', null, ''), line = h('p', { class: 'dl-line' }), say = h('div', { class: 'bl-say', 'aria-live': 'polite' }), cmp = h('div', { class: 'lk-cmp' }), dots = h('div', { class: 'spd-day' });
  root.replaceChildren(h('div', { class: 'play-grid bl lk' }, h('div', { class: 'board-col' }, top.el, wrap, bot.el), h('div', { class: 'bl-side' }, h('div', { class: 'box lk-side' }, h('a', { href: '/bullet' }, 'Your weaknesses'), title, line, dots, cmp, say)))); wrap.append(cover);
  const cg = makeBoard(boardEl, { drawable: { enabled: false }, movable: { free: false } }), clock = new Clock(bot.c, top.c); cg.set({ fen: START, movable: none });
  let M, B, games; try { [M, B, games] = await Promise.all([loadPoints(), loadLeaks(id), loadGames(id)]); } catch (e) { return cover.replaceChildren(h('b', null, e.message)); } if (cx.dead) return;
  const byId = new Map(games.map(g => [String(g.id), g])); if (!B.ready) { await readInBackground(M, id, B, games, (i, n) => { if (!cx.dead) cover.replaceChildren(h('b', null, 'Reading your games'), h('span', null, `${i} of ${n}`)); }); if (cx.dead) return; }
  Eng.init(); Maia.load().catch(() => {}); const block = planBlock(M, B); await saveLeaks(id, B); const leaks = only != null ? [+only] : block ? block.on : [], N = 10, done = [], used = new Set(); let live = null, seg = null, tries = 0;
  cx.stop = () => { if (live) live.kill(); }; const later = (f, ms) => cx.ts.push(setTimeout(() => { if (!cx.dead) f(); }, ms));
  const pips = () => dots.replaceChildren(...Array.from({ length: N }, (_, i) => h('i', { class: done[i] == null ? '' : done[i] ? 'on' : 'no' })));

  function deal() {
    let m; for (;;) { m = nextMoment(B, leaks, used); if (!m) break; used.add(m.k); if (byId.has(String(m.gid))) break; }
    if (!m || done.length >= N) return end(!m && !done.length); const g = byId.get(String(m.gid)), ch = new Chess(), F = [ch.fen()], mv = []; for (const s of g.san.slice(0, m.ply)) { mv.push(ch.move(s)); F.push(ch.fen()); }
    const clk = i => (i < 0 ? 30 : g.clk[i]); tries = 0; seg = { m, g, me: g.c, ply: m.ply, before: F[m.ply - 1], move: mv.at(-1), fen: F[m.ply], T: clk(m.ply - 2), O: clk(m.ply - 1), v0: m.v0, first: true };
    title.textContent = leakName(m.leak).what; line.textContent = leakName(m.leak).how === 'too slow' ? 'You were too slow here. Same position, same clocks.' : 'You went wrong here. Same position, same clocks.'; top.set(g.opp, g.or, isLi(id) ? null : g.opp); bot.set(nameOf(id), g.r, isLi(id) ? null : id);
    cmp.replaceChildren(row('In the game', m.v0, m.v1)); say.replaceChildren(); pips(); run();
  }
  const row = (t, a, b, cls = '') => h('div', { class: cls }, h('span', null, t), h('b', null, `${pct(a)} → ${pct(b)}`));
  // eight moves from here against a human-like player as strong as the one you had
  function run() {
    cover.hidden = true; const s = seg, moves = []; let T = s.T, over = null; cg.cancelPremove(); clock.setup(s.T, s.O);
    cg.set({ fen: s.before || s.fen, orientation: col(s.me), turnColor: col(s.me === 'w' ? 'b' : 'w'), lastMove: undefined, check: false, movable: none, drawable: { autoShapes: [] } });
    later(() => {
      if (s.move) { moveSound(s.move); cg.set({ fen: s.fen, lastMove: [s.move.from, s.move.to] }); }
      const R = s.g.or || 1500; let capTo = s.move && s.move.captured ? s.move.to : null, opT = 200;
      live = new Live({ cg, clock, fen: s.fen, me: s.me, myTime: s.T, opTime: s.O,
        async pick(c) {
          const V = c.moves({ verbose: true }), f = facing(c.fen(), s.ply + moves.length * 2, c.inCheck(), moves.at(-1).m.captured ? moves.at(-1).m.to : null, 0), left = clock.left('op'); opT = Math.max(100, Math.min(left * 700, drawTime(M, f.k, left, R) * 1000 * B.pace));
          let mv = V[0]; if (V.length > 1) { try { const [r] = await Maia.run([{ hist: historyFens(c), self: R, oppo: R, moves: V.map(uciOf) }]); mv = V[sample(softmax(r.logits, left < 6 ? 1.25 : 1), Math.random, .97)]; } catch (e) { const r = await Eng.go(c.fen(), { nodes: 2000 }, 3), L = Object.values(r.pvs); mv = V.find(x => uciOf(x) === (L[Math.floor(Math.random() * L.length)] || {}).move) || V[0]; } }
          capTo = mv.captured ? mv.to : null; return mv; },
        delay: () => opT,
        afterMine(m, pre, gm) { moves.push({ m, T, O: clock.t.op, left: clock.t.me, cap: capTo, ply: s.ply + moves.length * 2 }); T = clock.t.me; if (moves.length >= 8 && !gm.ch.isGameOver()) { gm.kill(); cg.cancelPremove(); cg.set({ movable: none }); judge(null); } },
        onEnd: res => judge(res === 'win' ? 1 : res === 'draw' ? .5 : 0) });
      live.begin(); if (s.move) cg.set({ lastMove: [s.move.from, s.move.to] });
    }, s.first ? 650 : 350);
    async function judge(z) {
      if (over) return; over = true; const R = (s.g.r || 1500) + 300; let worst = null, v = z;
      for (const x of moves) {
        const a = await Eng.go(x.m.before, { nodes: NODES }), b = await Eng.go(x.m.after, { nodes: NODES }); if (cx.dead) return; const c0 = score(a), c1 = score(b); if (c0 == null) continue;
        const f = facing(x.m.before, x.ply, new Chess(x.m.before).inCheck(), x.cap, c0), p = price(M, f, c0, c1 == null ? 0 : -c1, x.T, x.O, Math.max(0, x.T - x.left), R, c1 == null ? (z ?? .5) : null), c = Math.min(p.clock, p.board);
        if (z == null) v = p.v2; if (!worst || c < worst.c) worst = { c, x, f, p, best: a.best, slow: p.clock < p.board };
      }
      if (v == null) v = 0; const ok = v >= s.v0 - .08; if (s.first) cmp.replaceChildren(row('In the game', s.m.v0, s.m.v1), row('Now', s.v0, v, ok ? 'good' : 'bad')); else cmp.append(row('Again', s.v0, v, ok ? 'good' : 'bad'));
      play(ok ? 'win' : 'error'); if (s.first) { markMoment(B, s.m.k, ok); saveLeaks(id, B); }
      if (ok || !worst || worst.c > -.02 || ++tries >= 3) { say.className = 'bl-say ' + (ok ? 'good' : ''); say.replaceChildren(h('b', null, ok ? 'Held it' : 'This one comes back')); done.push(ok); pips(); return later(deal, ok ? 1100 : 1500); }
      // go straight back to the move that cost the most, and play on from there
      const x = worst.x, sec = Math.max(0, x.T - x.left), u = worst.best; cg.set({ fen: x.m.before, turnColor: col(s.me), lastMove: undefined, check: false, movable: none, drawable: { autoShapes: [{ orig: x.m.from, dest: x.m.to, brush: 'red' }, ...(!worst.slow && u ? [{ orig: u.slice(0, 2), dest: u.slice(2, 4), brush: 'green' }] : [])] } });
      say.className = 'bl-say'; say.replaceChildren(h('b', null, worst.slow ? `${sec.toFixed(1)}s on ${x.m.san}` : `${x.m.san} cost ${pct(-worst.c)}`), h('span', null, (worst.slow ? `Players at ${Math.round(R / 100) * 100} take about ${typical(M, worst.f.k, x.T, R).toFixed(1)}s. ` : '') + 'Again from here.'));
      seg = { ...s, first: false, before: null, move: null, fen: x.m.before, T: Math.max(1.5, x.T), O: Math.max(1, x.O), ply: x.ply, v0: worst.p.v0 }; later(run, 2000);
    }
  }
  function end(empty) {
    if (done.length) markActivity('bullet').catch(() => {}); cover.hidden = false; cg.set({ movable: none }); const k = done.filter(Boolean).length;
    cover.replaceChildren(h('b', null, empty ? 'Nothing left to replay here today' : `Held ${k} of ${done.length}`), h('span', null, empty ? 'New moments come from your next games.' : 'Go play. Your next real games show if it carried over.'), h('div', { class: 'row' }, empty ? null : h('button', { class: 'button big button-empty', onclick: () => { done.length = 0; deal(); } }, 'More'), h('a', { class: 'button big', href: '/bullet' }, 'Your weaknesses')));
  }
  if (!leaks.length) return end(true); title.textContent = leaks.length > 1 ? 'Top two weaknesses' : leakName(leaks[0]).what; pips();
  cover.replaceChildren(h('b', null, leaks.map(full).join(' and ')), h('span', null, 'Ten moments from your own games. Play eight moves from each and keep the chances you had.'), h('button', { class: 'button big', onclick: deal }, 'Start'));
}
