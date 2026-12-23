// Hypechess — play the moments that cost you points again, live, with the clocks you really had (AGPL-3.0-or-later)
import { h, go } from '../util.js';
import { makeBoard, col, clockText } from '../board.js';
import { Chess, START, dests } from '../chesslib.js';
import { Eng } from '../engine.js';
import { play, moveSound, blip } from '../sound.js';
import { Maia, historyFens, softmax, sample, uciOf } from '../brain/maia.js';
import { myId, loadGames } from '../blunders.js';
import { ME, loadMe } from '../account.js';
import { name as sqName } from '../tactics.js';
import { loadPoints, facing, typical, drawTime, kindOf, drop } from '../points.js';
import { loadLeaks, saveLeaks, readInBackground, rank, planBlock, effect, nextMoment, markMoment, worstMoment, leakName, BLOCK, score, is30 } from '../leaks.js';
import { markActivity } from '../streak.js';
import { info } from '../info.js';

const none = { color: undefined, dests: new Map() }, pts = x => Math.max(.1, x * -100).toFixed(1), pct = v => Math.round(v * 100) + '%', near = r => Math.round(r / 100) * 100;

// ---------- the box on the Bullet page ----------
export async function leakBox(el, cx) {
  await (ME.ready || loadMe()); const id = myId(); if (cx.dead) return;
  if (!id) return el.replaceChildren(h('h2', null, 'Your weaknesses'), h('p', { class: 'lk-p' }, 'Add your chess.com or Lichess name on ', h('a', { href: '/blunders' }, 'Blunders'), ' to see what costs you points in 30-second games.'));
  el.replaceChildren(h('h2', null, 'Your weaknesses'), h('p', { class: 'lk-p' }, 'Getting your games…'));
  let M, B, games; try { [M, B, games] = await Promise.all([loadPoints(), loadLeaks(id), loadGames(id)]); } catch (e) { if (!cx.dead) el.replaceChildren(h('h2', null, 'Your weaknesses'), h('p', { class: 'lk-p' }, e.message)); return; }
  if (cx.dead) return; const n30 = games.filter(is30).length; if (n30 < 20) return el.replaceChildren(h('h2', null, 'Your weaknesses'), h('p', { class: 'lk-p' }, `This needs 20 games of 30 seconds. You have ${n30}.`));
  const wait = (i, n) => { if (!cx.dead && !B.ready) el.replaceChildren(h('h2', null, 'Your weaknesses'), h('div', { class: 'lk-w' }, h('i', { style: `width:${n ? 100 * i / n : 0}%` })), h('p', { class: 'lk-p' }, `Reading your games${n ? `: ${i} of ${n}` : ''}. You can use the rest of the site meanwhile.`)); };
  const byId = new Map(games.map(g => [String(g.id), g]));
  // the one to fix first: its dearest moment from your own games, with the move you played
  const hero = (x, R, block, E) => {
    const m = worstMoment(B, x.i, k => byId.has(String(k))); let pic = null, cap = null;
    if (m) {
      const g = byId.get(String(m.gid)), c = new Chess(); let last = null; for (const q of g.san.slice(0, m.ply)) last = c.move(q);
      const f = c.fen(), mv = c.move(g.san[m.ply]), b = h('div', { class: 'cg-board-el' }); pic = h('div', { class: 'wk-bd' }, b);
      requestAnimationFrame(() => { if (b.isConnected) makeBoard(b, { fen: f, orientation: col(g.c), lastMove: last ? [last.from, last.to] : undefined, viewOnly: true, coordinates: false }).setAutoShapes([{ orig: mv.from, dest: mv.to, brush: 'red', modifiers: { lineWidth: 12 } }]); });
      cap = `${mv.san} against ${g.opp}: winning chances ${pct(m.v0)} → ${pct(m.v1)}`;
    }
    return h('div', { class: 'wk-1' }, pic, h('div', { class: 'wk-t' }, h('span', { class: 'wk-how' }, 'Fix this first'), h('h3', null, leakName(x.i)),
      x.rate != null ? h('div', { class: 'wk-vs' }, h('div', null, h('strong', null, x.rate.toFixed(1)), h('small', null, 'times a game, you')), h('div', null, h('strong', { class: 'ok' }, x.norm.toFixed(1)), h('small', null, `players at ${near(R + 300)}`))) : h('div', { class: 'wk-vs' }, h('div', null, h('strong', null, pts(x.cost)), h('small', null, 'points lost per 100 games'))),
      cap ? h('p', null, cap) : null, h('a', { class: 'button big', href: '/bullet/weaknesses/' + x.i }, 'Train it'), h('p', { class: 'lk-p' }, block && !block.early ? working(E) : '')));
  };
  const draw = () => {
    if (cx.dead) return; const R = rank(M, B); if (!R.L.length) return el.replaceChildren(h('h2', null, 'Your weaknesses'), h('p', { class: 'lk-p' }, 'Not enough of your games could be read.'));
    const block = planBlock(M, B), E = effect(B), top = (block && R.L.find(x => x.i === block.on[0])) || R.L[0], bad = R.L.filter(x => x !== top && x.cost < -.004).slice(0, 4), mx = Math.max(-top.cost, ...bad.map(x => -x.cost), .01); saveLeaks(id, B);
    el.replaceChildren(h('div', { class: 'lk-h' }, h('h2', null, 'Your weaknesses', info('How this is worked out', 'Every move in your games is checked against what players 300 points above you do in the same spot, on the board and on the clock. The biggest gap comes first.', 'Points: one win is one point. Estimated from real 30-second games.')), h('span', null, `last ${R.n} games of 30 seconds`)),
      hero(top, R.R, block, E),
      bad.length ? h('div', { class: 'wk-rest' }, ...bad.map(x => h(x.moments ? 'a' : 'div', { class: 'wk-r', href: x.moments ? '/bullet/weaknesses/' + x.i : null }, h('b', null, leakName(x.i)), h('small', null, x.rate != null ? `${x.rate.toFixed(1)} a game, players above you ${x.norm.toFixed(1)}` : `${pts(x.cost)} points per 100 games`), h('i', { style: `width:${(100 * -x.cost / mx).toFixed(0)}%` })))) : '');
  };
  if (B.ready) draw(); else wait(0, 0); // new games since last time: the last result stays up until they are read
  await readInBackground(M, id, B, games, wait); draw();
}
function working(E) {
  if (!E || !E.on || E.n < 10) return `Your next ${BLOCK} real games show whether it worked. ${E ? E.n : 0} played.`;
  const f = x => pts(Math.min(x, 0)); return `Cost per 100 games: ${f(E.on.was)} before, ${f(E.on.now)} now, after ${E.n} real games. ` + (E.works === true ? 'It is working.' : E.works === false ? 'No gain, so something else comes next.' : 'Too early to say.');
}

// ---------- training: get it right, or do it again ----------
const PN = { p: 'pawn', n: 'knight', b: 'bishop', r: 'rook', q: 'queen', k: 'king' }, SET = 8, U = m => m.from + m.to + (m.promotion || '');
const RULE = ['Before you let go: can anything take it there?', 'They attacked something. Save it, or win more.', 'Your move leaves something unguarded. Look at what it was protecting.', 'Look at your king first.', 'Something of theirs is free. Take it.'];
export async function session(root, cx, only) {
  await (ME.ready || loadMe()); const id = myId(); if (cx.dead) return; if (!id) return void go('/blunders', true);
  const boardEl = h('div', { class: 'cg-board-el' }), wrap = h('div', { class: 'board-wrap' }, boardEl), fuse = h('div', { class: 'fuse' }, h('i')), cover = h('div', { class: 'bl-cover' }, h('b', null, 'Getting your games…'));
  const title = h('h1'), rule = h('p', { class: 'dl-line' }), dots = h('div', { class: 'tr-dots' }), say = h('div', { class: 'tr-say', 'aria-live': 'polite' }), from = h('div', { class: 'tr-from' });
  root.replaceChildren(h('div', { class: 'play-grid bl' }, h('div', { class: 'board-col' }, fuse, wrap), h('div', { class: 'bl-side' }, h('div', { class: 'box lk-side' }, h('a', { href: '/bullet' }, 'Bullet'), title, rule, dots, say, from)))); wrap.append(cover);
  const cg = makeBoard(boardEl, { animation: { enabled: true, duration: 90 }, movable: { free: false, showDests: true, events: { after: (o, d, x) => moved(o, d, !!(x && x.premove)) } }, premovable: { enabled: true, showDests: true, castle: true }, drawable: { enabled: false, visible: true } }); cg.set({ fen: START, movable: none });
  const fail = t => cover.replaceChildren(h('b', null, t), h('a', { class: 'button', href: '/bullet' }, 'Back'));
  let M, B, games; try { [M, B, games] = await Promise.all([loadPoints(), loadLeaks(id), loadGames(id)]); } catch (e) { return fail(e.message); } if (cx.dead) return;
  if (!games.some(is30)) return fail('This needs games of 30 seconds.');
  if (!B.ready) { await readInBackground(M, id, B, games, (i, n) => { if (!cx.dead && n) cover.replaceChildren(h('b', null, 'Reading your games'), h('span', null, `${i} of ${n}`)); }); if (cx.dead) return; }
  const byId = new Map(games.map(g => [String(g.id), g])), block = planBlock(M, B); await saveLeaks(id, B); const what = only != null && leakName(+only) ? +only : block ? block.on[0] : null; if (what == null) return fail('Nothing to train yet. Play more games.');
  title.textContent = leakName(what); rule.textContent = RULE[what] || 'Play it at the speed of a stronger player.';
  cover.replaceChildren(h('b', null, 'Loading…')); Eng.init(); let human = false; await Promise.race([Maia.load().then(() => { human = true; }, () => {}), new Promise(r => setTimeout(r, 12000))]); if (cx.dead) return; // the opponent must be ready before any clock runs

  // what to play: moments from your games. One you miss comes back after two others, and has to be right first time
  const used = new Set(), Q = []; let total = 0, cleared = 0, first = 0, seen = 0;
  function fill() { Q.length = 0; total = cleared = first = seen = 0; while (Q.length < SET) { const m = nextMoment(B, [what], used); if (!m) break; used.add(m.k); const g = byId.get(String(m.gid)); if (g) Q.push({ m, g, back: 0 }); } total = Q.length; }
  let it = null, ch = null, last = null, phase = 'idle', step = 0, tries = 0, clean = true, ev = null, evFor = '', t0 = 0, lim = 3, turnNo = 0; const STEPS = 3;
  const later = (f, ms) => { const n = turnNo; cx.ts.push(setTimeout(() => { if (!cx.dead && n === turnNo) f(); }, ms)); }; // anything scheduled for an older position is dropped
  const flash = c => { wrap.classList.remove('ok', 'bad'); void wrap.offsetWidth; wrap.classList.add(c); };
  const show = (extra = {}) => cg.set({ fen: ch.fen(), orientation: col(it.g.c), turnColor: col(ch.turn()), lastMove: last ? [last.from, last.to] : undefined, check: ch.inCheck() ? col(ch.turn()) : false, movable: none, drawable: { autoShapes: [] }, ...extra });
  const tell = (cls, a, b = '') => { say.className = 'tr-say ' + cls; say.replaceChildren(h('b', null, a), b ? h('span', null, b) : ''); };
  const pips = () => dots.replaceChildren(...Array.from({ length: total }, (_, i) => h('i', { class: i < cleared ? 'on' : i === cleared ? 'now' : '' })), h('span', null, `${cleared} of ${total}`));
  const ask = f => { if (evFor !== f) { evFor = f; ev = Eng.go(f, { nodes: 12000 }); } return ev; };

  function deal() {
    turnNo++; it = Q.shift(); if (!it) return end(); const g = it.g, c = new Chess(); let mv = null; for (const s of g.san.slice(0, it.m.ply - 1)) mv = c.move(s);
    ch = c; last = mv; step = 0; tries = 0; clean = true; phase = 'lead'; cg.cancelPremove(); cg.cancelMove(); fuse.className = 'fuse'; fuse.firstChild.style.transform = 'scaleX(1)'; cover.hidden = true; pips(); show();
    tell('', it.back ? 'This one again' : `${g.c === 'w' ? 'White' : 'Black'} to move`, it.back ? 'You missed it before. Right first time now.' : ''); const left = g.clk[it.m.ply - 2];
    from.replaceChildren(h('span', null, `Your game against ${g.opp}, move ${(it.m.ply >> 1) + 1}`), left != null ? h('span', null, `You had ${clockText(left)}`) : '');
    later(() => { last = ch.move(g.san[it.m.ply - 1]); moveSound(last); show(); think(); }, 450);
  }
  // your move. The bar is how long a stronger player would allow himself
  function think() {
    phase = 'think'; const f = ch.fen(), T = it.g.clk[it.m.ply - 2] ?? 15; ask(f); const s = facing(f, it.m.ply + step * 2, ch.inCheck(), last && last.captured ? last.to : null, 0), n = typical(M, s.k, T, (it.g.r || 1500) + 300);
    lim = what >= 5 ? Math.max(.8, n * 1.6) : Math.max(2, Math.min(4, n * 3)); if (tries >= 2) lim = Infinity; t0 = performance.now(); cg.set({ movable: { free: false, color: col(it.g.c), dests: dests(ch), showDests: true } });
    const n0 = turnNo, tick = () => { if (cx.dead || phase !== 'think' || n0 !== turnNo) return; if (lim === Infinity) { fuse.firstChild.style.transform = 'scaleX(0)'; return; } const x = 1 - (performance.now() - t0) / (lim * 1000); fuse.firstChild.style.transform = `scaleX(${Math.max(0, x)})`; fuse.classList.toggle('low', x < .35); if (x <= 0) return wrong(null, { k: 'slow' }); cx.raf = requestAnimationFrame(tick); }; tick();
    cg.playPremove();
  }
  async function moved(o, d) {
    if (phase !== 'think') return; phase = 'check'; const n0 = turnNo, before = ch.fen(), sec = (performance.now() - t0) / 1000, c = new Chess(before); let m = null; try { m = c.move({ from: o, to: d, promotion: 'q' }); } catch (e) {} if (!m) { phase = 'think'; return show({ movable: { free: false, color: col(it.g.c), dests: dests(ch), showDests: true } }); }
    moveSound(m); cg.set({ fen: m.after, lastMove: [m.from, m.to], turnColor: col(c.turn()), check: c.inCheck() ? col(c.turn()) : false, movable: { color: col(it.g.c), dests: new Map() } });
    if (c.isCheckmate()) return right(m, c, true); const [a, b] = [await ask(before), c.isGameOver() ? null : await Eng.go(m.after, { nodes: 12000 })]; if (cx.dead || n0 !== turnNo) return;
    const e0 = score(a), e1 = b ? -score(b) : 0; if (e0 == null) return right(m, c, true); const k = kindOf(m, e0, e1); if (k.k >= 0) return wrong(m, { ...k, best: a.best, reply: b && b.best, c, lost: drop(e0, e1) }); right(m, c, c.isGameOver(), sec);
  }
  function right(m, c, over, sec) {
    ch = c; last = m; tries = 0; step++; fuse.className = 'fuse'; blip(step); tell('good', m.san, sec ? `${sec.toFixed(1)}s` : '');
    if (over || step >= (it.back ? 1 : STEPS)) return cleared1(); phase = 'reply'; reply();
  }
  async function reply() {
    const n0 = turnNo, V = ch.moves({ verbose: true }), R = it.g.or || 1500, wait = Math.max(180, Math.min(900, drawTime(M, 7, it.g.clk[it.m.ply - 1] ?? 15, R) * 1000 * B.pace)), at = performance.now(); let mv = V[0];
    if (V.length > 1) { try { if (!human) throw 0; const [r] = await Maia.run([{ hist: historyFens(ch), self: R, oppo: R, moves: V.map(uciOf) }]); mv = V[sample(softmax(r.logits), Math.random, .95)]; } catch (e) { const r = await Eng.go(ch.fen(), { nodes: 4000 }); mv = V.find(x => uciOf(x) === r.best) || V[0]; } }
    if (cx.dead || n0 !== turnNo) return; later(() => { last = ch.move({ from: mv.from, to: mv.to, promotion: mv.promotion }); moveSound(last); if (ch.isGameOver()) { show(); return cleared1(); } cg.set({ fen: ch.fen(), turnColor: col(ch.turn()), lastMove: [last.from, last.to], check: ch.inCheck() ? col(ch.turn()) : false }); think(); }, Math.max(0, wait - (performance.now() - at)));
  }
  // wrong: see what it runs into, then the same position again until it is right
  function wrong(m, w) {
    turnNo++; phase = 'show'; tries++; if (!step) clean = false; cg.cancelPremove(); cg.cancelMove(); cg.set({ movable: none }); play('error'); flash('bad'); fuse.className = 'fuse'; const at = ch.fen(), pc = q => { const p = w.c.get(q); return p ? PN[p.type] : 'piece'; }; let hit = null, a, b;
    if (w.k === 'slow') { a = 'Too slow'; b = 'Same position again.'; }
    else {
      const V = w.c.moves({ verbose: true }); if (w.k === 3) hit = V.find(x => x.san.endsWith('#')); else if (w.at != null) hit = V.filter(x => x.captured && x.to === sqName(w.at)).sort((x, y) => 'pnbrqk'.indexOf(x.piece) - 'pnbrqk'.indexOf(y.piece))[0]; hit ||= V.find(x => U(x) === w.reply);
      a = w.k === 0 && hit ? `The ${PN[hit.piece]} on ${hit.from} takes it` : (w.k === 1 || w.k === 2) && hit ? `Your ${pc(hit.to)} on ${hit.to} is lost` : w.k === 3 ? 'That allows mate' : w.k === 4 ? 'You missed a free piece' : hit ? `${m.san} runs into ${hit.san}` : `${m.san} loses too much`;
      b = tries >= 2 ? 'The green arrow is the move.' : w.k === 4 ? 'Find it.' : 'Find a safe move.';
    }
    tell('bad', a, b); const n0 = turnNo, again = () => { if (n0 !== turnNo) return; show(); tell('', 'Your move', tries >= 2 ? 'Play the green arrow.' : a); const u = tries >= 2 ? w.best : null; const put = x => { if (x && phase !== 'idle') cg.set({ drawable: { autoShapes: [{ orig: x.slice(0, 2), dest: x.slice(2, 4), brush: 'green' }] } }); }; if (tries >= 2) u ? put(u) : ask(at).then(r => { if (n0 === turnNo) put(r.best); }); think(); };
    if (hit && w.k !== 4) { later(() => { moveSound(hit); cg.set({ fen: hit.after, lastMove: [hit.from, hit.to], drawable: { autoShapes: [{ orig: hit.from, dest: hit.to, brush: 'red' }] } }); }, 380); later(again, 1650); } else later(again, 1100);
  }
  function cleared1() {
    turnNo++; phase = 'idle'; cg.cancelPremove(); cg.set({ movable: none }); seen++; if (clean && !it.back) first++;
    if (!it.back) { markMoment(B, it.m.k, clean); saveLeaks(id, B); }
    if (clean) { cleared++; flash('ok'); play('notify'); tell('good', 'Right'); } else { it.back++; Q.splice(Math.min(2, Q.length), 0, it); tell('', 'Fixed', 'It comes back in a moment.'); }
    pips(); later(deal, 650);
  }
  function end() {
    phase = 'idle'; markActivity('bullet').catch(() => {}); play('win'); cover.hidden = false; cg.set({ movable: none });
    cover.replaceChildren(h('b', null, `All ${total} right`), h('span', null, `${first} on the first try. In your next games: ${(RULE[what] || 'keep that speed.').replace(/^./, c => c.toLowerCase())}`), h('div', { class: 'row' }, h('button', { class: 'button big button-empty', onclick: begin }, `${SET} more`), h('a', { class: 'button big', href: '/bullet' }, 'Done')));
  }
  function begin() { fill(); if (!Q.length) return cover.replaceChildren(h('b', null, 'All done for today'), h('span', null, 'They come back on other days, and new ones come from your next games.'), h('a', { class: 'button big', href: '/bullet' }, 'Done')); deal(); }
  pips(); dots.replaceChildren();
  cover.replaceChildren(h('b', null, leakName(what)), h('span', null, 'Positions from your own games, where it happened. Get it wrong and you do it again until it is right.'), h('button', { class: 'button big', onclick: begin }, 'Start'));
  cx.stop = () => { turnNo++; phase = 'idle'; };
}
