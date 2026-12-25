// Hypechess — a game you lost, from the move that lost it: take over with the clocks as they were (AGPL-3.0-or-later)
import { h, kv, prefs, go } from '../util.js';
import { col, Live, clockText } from '../board.js';
import { Round, confirmBtn, resultText, winnerOf, reasonWord } from '../round.js';
import { Hype } from '../brain/hype.js';
import { plainPlayer } from '../brain/plain.js';
import { myName } from '../who.js';
import { myId, loadBox } from '../blunders.js';
import { markActivity } from '../streak.js';

let live = null, seq = 0; const NAME = 'Play it again';
export function cleanup() { seq++; if (live) live.kill(); live = null; }
// lost games with a clear turning point and time left to play on, newest first
export const lossCards = B => { const by = new Map(); for (const c of B.cards) { const g = B.games[c.gid]; if (!g || g.s !== 0 || !c.loss || c.loss < .18 || (c.clk != null && c.clk < 2)) continue; const o = by.get(c.gid); if (!o || c.loss > o.loss) by.set(c.gid, c); } return [...by.values()].sort((a, b) => b.end - a.end); };

export async function render(root) {
  cleanup(); const my = seq, id = myId(), B = await loadBox(id), L = lossCards(B); if (my !== seq) return; const want = new URLSearchParams(location.search).get('c'), last = prefs.get('againLast', ''), left = L.filter(x => !x.saved);
  const c = B.cards.find(x => x.id === want && B.games[x.gid]) || left.find(x => x.id !== last) || left[0] || L.find(x => x.id !== last) || L[0]; if (!c) return go('/blunders', true); prefs.set('againLast', c.id);
  const g = B.games[c.gid], me = c.at.split(' ')[1], base = parseInt(g.tc, 10) || 60, had = [c.clk ?? base / 2, (g.clk && g.clk[c.ply - 1]) ?? base / 2], up = Math.max(0, 5 - Math.min(...had)), t = had.map(x => +(x + up).toFixed(1)), rating = g.or || 1500; // at least five seconds each
  await play({ root, my, me, bot: plainPlayer(rating, { base, off: c.ply }), foe: g.opp, rating, fen: c.at, time: t, base, intro: [h('b', null, `You played ${c.san} here and lost.`), ` ${clockText(t[0])} for you, ${clockText(t[1])} for ${g.opp}.`],
    done: async (res, el) => { if (res === 'abort') return; const B2 = await loadBox(id), x = B2.cards.find(q => q.id === c.id); if (x && res === 'win') { x.saved = 1; await kv.set('blunders2:' + id.toLowerCase(), B2); } if (my !== seq) return; const all = lossCards(B2), s = all.filter(q => q.saved).length; el.prepend(h('p', { class: 'cl-next' }, h('b', null, res === 'win' ? 'You turned it around.' : res === 'draw' ? 'Saved half a point.' : 'Lost again.'), all.length > 1 ? ` ${s} of ${all.length} lost games turned around.` : '')); }, next: res => go('/blunders/play' + (res === 'win' ? '' : '?c=' + encodeURIComponent(c.id))) });
}

// the same game from any position. back: where the page belongs, head: what stands above the title, cover: more than the intro before the start
export async function playOut({ root, me, bot, foe, foeId, rating, fen, time, base, intro, done, next, name = NAME, back = ['/blunders', 'Your blunders'], head = null, cover = null, more = null }) {
  cleanup(); return play({ root, my: seq, me, bot, foe, foeId, rating, fen, time, base, intro, done, next, name, back, head, cover, more });
}
async function play({ root, my, me, bot, foe, foeId, rating, fen, time, base, intro, done, next, name = NAME, back = ['/blunders', 'Your blunders'], head = null, cover = null, more = null }) {
  const ui = Round(root, { orientation: me, onLive: () => live && live.resync() }), { cg, clock } = ui, meP = { name: myName() }, foeP = { name: foe, rating, ...(foeId ? { id: foeId } : { bot: true }) }; ui.orient(me); ui.players(foeP, meP); ui.metaEl.hidden = true; ui.reset(fen, []);
  const side = h('section', { class: 'panel mo-p' }, head || h('a', { class: 'linkish', href: back[0] }, back[1]), h('h1', null, name), h('p', null, ...intro)); ui.side.insertBefore(side, ui.post); ui.root.classList.add('mo-round');
  cg.set({ fen, orientation: col(me), movable: { color: undefined } }); clock.setup(time[0], time[1]);
  const veil = h('div', { class: 'bl-cover' }, h('b', null, 'Loading your opponent…')); ui.boardEl.parentNode.append(veil); try { await Hype.load(); } catch (e) { veil.replaceChildren(h('b', null, 'The engine did not load.'), h('button', { class: 'button', onclick: () => next() }, 'Try again')); return; } if (my !== seq) return;
  veil.replaceChildren(...(cover || [h('b', null, name), h('span', null, ...intro.map(x => (x instanceof Node ? x.cloneNode(true) : x)))]), h('button', { class: 'button big', onclick: () => begin() }, 'Start')); const key = e => { if (e.key === 'Enter' && veil.isConnected) { e.preventDefault(); removeEventListener('keydown', key); begin(); } }; addEventListener('keydown', key);
  let made = 0, ended = false;
  function begin() {
    removeEventListener('keydown', key); if (!veil.isConnected || my !== seq) return; veil.remove();
    const leave = () => (live.log.some(l => l.by === 'me') ? confirmBtn('flag', 'Resign', () => live.finish('loss', 'You resigned.', 'resign')) : confirmBtn('x', 'Abort game', () => live.finish('abort', 'Game aborted.')));
    const mine = live = new Live({ cg, clock, fen, me, myTime: time[0], opTime: time[1], isPast: () => !ui.live,
      pick: async ch => { let r; try { r = await bot.pick(ch, { left: clock.left('op'), oppLeft: clock.left('me'), base, inc: 0, oppElo: rating }); } catch (e) { if (!ended) mine.finish('abort', 'The engine stopped. Start again.'); return new Promise(() => {}); } if (r.resign) { r = { move: ch.moves({ verbose: true })[0], secs: .4, ms: 400 }; } mine.last = r; return r.move; },
      delay: () => (mine.last ? mine.last.secs * 1000 : 300), cost: () => (mine.last ? mine.last.secs : null),
      onMove: gm => { const H = gm.ch.history({ verbose: true }), m = H.at(-1); if (m && H.length === ui.list.length + 1) ui.push(m.san, gm.ch.fen(), [m.from, m.to], { by: m.color }); made = gm.log.filter(l => l.by === 'me').length; if (!gm.over && gm.ch.turn() === me) bot.ponder(gm.ch, { left: clock.t.op, oppLeft: clock.t.me, base, inc: 0, oppElo: rating }); if (!gm.over) ui.controlsFor(made > 0, () => [leave()]); },
      onEnd: async (res, why, gm, kind) => {
        ended = true; bot.end(); const [score, line] = resultText(winnerOf(res, me), res === 'abort' ? '' : reasonWord(kind === 'resign' ? (me === 'w' ? 'White resigned' : 'Black resigned') : why)); ui.result(score, line); ui.controls();
        ui.after(...(more ? more(res) : [h('button', { class: 'button', onclick: () => next(res) }, res === 'win' ? 'Next game' : 'Again'), h('a', { class: 'button button-empty', href: back[0] }, back[1])])); await done(res, ui.post); if (res !== 'abort') markActivity('mode').catch(() => {});
      } }); ui.controls(leave()); live.begin();
  }
}
