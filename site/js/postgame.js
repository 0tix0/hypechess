// Hypechess — right after a game: what it was worth, and the moves that cost it, to play again on the same board (AGPL-3.0-or-later)
// Used by bot, clone and local games. Nothing here opens another page: the board you just lost on is the board you fix it on.
import { h, fx, wp } from './util.js';
import { col } from './board.js';
import { Chess, dests, analyse } from './chesslib.js';
import { Eng, analyseGame } from './engine.js';
import { gameAccuracy, fixes, label } from './accuracy.js';
import { openingName } from './openingbook.js';
import { moveSound, play } from './sound.js';
import { Rank, roll, ring, jolt, land } from './feel.js';

const win = t => (t ? (t.mate != null ? (t.mate > 0 ? 1 : 0) : wp(t.cp)) : null);
const mv = (ch, u) => ch.move({ from: u.slice(0, 2), to: u.slice(2, 4), promotion: u[4] || 'q' });

// your new rating, rolling from the old one. While it is still settling the jumps are big and mean little, so they aren't shown
export function ratingLine(r) {
  const n = h('b', { class: 'n' }, String(r.before)), big = r.provisional && Math.abs(r.delta) > 40;
  setTimeout(() => roll(n, r.after, { from: r.before, ms: 900 }), 420);
  return h('div', { class: 'pg-r' }, n, big ? h('span', null, 'your rating, still settling') : h('em', { class: r.delta >= 0 ? 'good' : 'bad' }, (r.delta >= 0 ? '+' : '−') + Math.abs(r.delta)));
}

// ui: the game screen. g: the finished game. dead(): the page moved on
export async function postGame(ui, g, { dead = () => false, them = 'the bot' } = {}) {
  const box = h('div', { class: 'pg' }, h('div', { class: 'pg-w' }, h('i', { class: 'wait-spin sm' }), 'Finding the moves that mattered')); ui.post.append(box);
  const e = await analyseGame(g, 30000); if (dead() || !box.isConnected) return null;
  const a = analyse(g, e), acc = gameAccuracy(e.ev, true), op = await openingName(a.fens), F = fixes(a, 3), n = { blunder: 0, mistake: 0 }; for (const m of a.moves) { const [k] = label(m); if (k in n) n[k]++; } if (dead()) return null;
  const mine = g.c === 'w' ? acc.w : acc.b, his = g.c === 'w' ? acc.b : acc.w, num = (v, t) => { const b = h('b', { class: 'n' }, '0'); requestAnimationFrame(() => roll(b, v, { from: 0, ms: 620 })); return h('span', null, b, t); };
  box.replaceChildren(h('div', { class: 'pg-n' }, num(mine, 'accuracy'), num(his, them), num(n.blunder + n.mistake, n.blunder + n.mistake === 1 ? 'mistake' : 'mistakes')), op ? h('p', { class: 'pg-o' }, op.name) : null,
    F.length ? fixPanel(ui, g, F) : h('p', { class: 'pg-clean' }, 'Not one move to fix.')); land(box.children);
  return { acc: mine, a };
}

// up to three moves from the game, one square each. Find the better one and the square fills
function fixPanel(ui, g, F) {
  const cg = ui.cg, rank = Rank(F.length, { cls: 'pg-k' }), say = h('p', { class: 'pg-s', 'aria-live': 'polite' }), btn = h('button', { class: 'button', onclick: () => start() }, F.length === 1 ? 'Fix the move that cost you' : `Fix ${F.length} moves`), el = h('div', { class: 'pg-f' }, rank, say, btn);
  let i = 0, tries = 0, t = 0; const none = { color: undefined, dests: new Map() }, say2 = (b, s, c = '') => { say.className = 'pg-s ' + c; say.replaceChildren(h('b', null, b), s ? ' ' + s : ''); };
  function start() {
    import('./saves.js').then(m => m.used('fix'));
    clearTimeout(t); btn.hidden = true; tries = 0; const m = F[i], ch = new Chess(m.fen);
    ui.view((m.n - 1) * 2 + (g.c === 'b' ? 1 : 0)); say2(`Move ${m.n}.`, `You played ${m.san}. What was better?`); look(m, ch);
    ui.root.classList.add('fixing'); if (innerWidth < 761) scrollTo({ top: 0, behavior: 'smooth' });
  }
  const look = (m, ch) => cg.set({ fen: m.fen, turnColor: col(g.c), check: ch.inCheck() ? col(g.c) : false, lastMove: undefined, movable: { free: false, color: col(g.c), dests: dests(ch), events: { after: (o, d) => tryMove(m, o, d) } }, drawable: { autoShapes: tries > 1 ? [{ orig: m.best.slice(0, 2), dest: m.best.slice(2, 4), brush: 'green' }] : [] } });
  async function tryMove(m, o, d) {
    const ch = new Chess(m.fen), hit = m.best.slice(0, 4) === o + d; let x; try { x = mv(ch, o + d + (hit ? m.best[4] || '' : '')); } catch (e) { return look(m, new Chess(m.fen)); }
    let ok = hit || ch.isCheckmate(); cg.set({ fen: ch.fen(), lastMove: [x.from, x.to], movable: none, drawable: { autoShapes: [] } }); moveSound(x);
    if (!ok && o + d !== m.uci.slice(0, 4)) { const e = await Eng.go(ch.fen(), { nodes: 60000 }), w = e.top ? 1 - win(e.top) : .5; ok = m.before - w <= .07; }
    if (!el.isConnected) return;
    if (ok) {
      ring(cg, x.to); i++; await rank.fill(); say2(`${x.san}.`, i < F.length ? '' : 'All fixed. They are in your blunders for tomorrow.', 'good'); if (i >= F.length) setTimeout(() => ui.root.classList.remove('fixing'), 1400);
      if (i < F.length) t = setTimeout(() => el.isConnected && start(), 650); return;
    }
    play('error'); jolt(ui.boardEl); ring(cg, x.to, 'bad'); rank.miss(); tries++; say2(o + d === m.uci.slice(0, 4) ? 'That is what you played.' : `Not ${x.san}.`, tries > 1 ? 'Play the arrow.' : 'Look again.', 'bad'); t = setTimeout(() => el.isConnected && look(m, new Chess(m.fen)), 620);
  }
  return el;
}
