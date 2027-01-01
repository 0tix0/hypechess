// hypechess — mouse speed: make the marked move, as many as you can in thirty seconds (AGPL-3.0-or-later)
// The first move starts the clock, so there is nothing to press. Which moves come is decided in js/train/speed.js.
import { h, now, prefs, bus, liveGames } from '../util.js';
import { myId } from '../who.js';
import { S, loadUser } from '../data.js';
import { makeBoard, col } from '../board.js';
import { play, moveSound } from '../sound.js';
import { SECONDS, source, next, load, save, best, learn, par, way } from '../train/speed.js';

let life = 0, undo = [];
export function cleanup() { life++; undo.splice(0).forEach(f => f()); }

export async function render(root) {
  const mine = ++life, gone = () => mine !== life, id = myId(), boardEl = h('div', { class: 'board' }), fill = h('i'), under = h('div', { class: 'under' }), arena = h('div', { class: 'arena' }, h('div', { class: 'time' }, fill), boardEl, under); root.append(arena);
  const cg = makeBoard(boardEl, { viewOnly: true, premovable: { enabled: false } }); let counted = false; const busy = on => { if (on !== counted) { counted = on; liveGames.n = Math.max(0, liveGames.n + (on ? 1 : -1)); } arena.classList.toggle('on', on); };
  let L, T; try { [L, T] = await Promise.all([source(id), load()]); } catch (e) { if (!gone()) under.replaceChildren(h('span', { class: 'err' }, e.message)); return; } if (gone()) return cg.destroy();
  let timer = 0; undo.push(() => { cancelAnimationFrame(timer); busy(false); cg.destroy(); });
  const esc = e => { if (e.key === 'Escape' && counted) { cancelAnimationFrame(timer); busy(false); ready(); } }; addEventListener('keydown', esc); undo.push(() => removeEventListener('keydown', esc));
  const num = (n, ...rest) => h('div', { class: 'score' }, h('strong', null, n), ...rest);

  function ready() {
    const sides = ['w', 'b'].filter(c => L.some(g => g[0] === c)), side = sides[Math.floor(Math.random() * sides.length)], spent = [], top = best(T); let run = next(L, T, side), i = 0, n = 0, t0 = 0, since = 0, last = null, over = false; if (!run) return under.replaceChildren(h('span', { class: 'err' }, 'There are no games to take moves from.'));
    let after = null; const left = h('strong', null, SECONDS), count = h('strong', null, '0'); fill.style.width = '100%';
    under.replaceChildren(h('span', { class: 'ask-line' }, 'Make the marked move. The clock starts with it.'), top ? h('span', { class: 'dim' }, `Best ${top}`) : '');
    const show = () => { const m = run[i]; cg.set({ fen: m.fen, orientation: col(side), turnColor: col(side), lastMove: undefined, check: false, viewOnly: false, highlight: { custom: new Map([[m.from, 'from'], [m.to, 'goal']]) }, drawable: { enabled: false, autoShapes: [{ orig: m.from, dest: m.to, brush: 'green' }] }, movable: { free: false, color: col(side), dests: new Map([[m.from, [m.to]]]), showDests: false, events: { after: made } } }); };
    function made() {
      if (over) return; const m = run[i], t = now(); moveSound(m.san);
      if (!t0) { t0 = t; busy(true); under.replaceChildren(h('div', { class: 'score' }, count, h('span', { class: 'dim' }, 'moves')), h('div', { class: 'score' }, left)); tick(); }
      else { const ms = t - since; n++; count.textContent = n; spent.push(ms); learn(T, way(m.from, m.to, side), ms / par(last, m.from, m.to)); }
      since = t; last = m.to; if (++i >= run.length) { run = after || next(L, T, side) || run; after = null; i = 0; } else if (i === 2) setTimeout(() => { if (!over) after = next(L, T, side); }, 0); show();
    }
    function tick() { const s = SECONDS - (now() - t0) / 1000; if (s <= 0) return end(); left.textContent = Math.ceil(s); fill.style.width = 100 * s / SECONDS + '%'; timer = requestAnimationFrame(tick); }
    async function end() {
      over = true; busy(false); fill.style.width = 0; cg.cancelMove(); cg.set({ viewOnly: true, movable: { color: undefined, dests: new Map() }, highlight: { custom: new Map() }, drawable: { autoShapes: [] } });
      const ms = spent.slice().sort((a, b) => a - b)[spent.length >> 1] || 0, again = h('button', { class: 'btn big', onclick: () => ready() }, 'Again'), record = n > top && top > 0; play(record ? 'win' : 'draw');
      if (n) T.rounds.push({ at: Date.now(), n, ms: Math.round(ms) });
      under.replaceChildren(num(n, h('span', null, n === 1 ? 'move' : 'moves', ms ? h('span', { class: 'dim' }, `, ${(ms / 1000).toFixed(2)} seconds each`) : ''), record ? h('span', { class: 'good' }, 'New best') : top ? h('span', { class: 'dim' }, `Best ${top}`) : ''), again);
      if (n) { await save(T); bus.emit('did', 'train'); } setTimeout(() => { if (!gone() && again.isConnected) again.focus({ preventScroll: true }); }, 500);
    }
    show();
  }
  ready();
  // a new browser has none of your games yet: get them now, for the next visit to this page
  if (id && !S.games.length) loadUser({ sync: true, months: 3 }).catch(() => {});
}
