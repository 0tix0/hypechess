// hypechess — Analysis before we know whose games: one name, or one game (AGPL-3.0-or-later)
import { h, toast, bus, prefs } from '../util.js';
import { setUser, loadUser, isLi, nameOf } from '../data.js';
import { whoBox, setMyId, myId } from '../who.js';

export async function render(root) {
  const msg = h('p', { class: 'cl-p', 'aria-live': 'polite' }), pgn = h('div'), mine = !myId(); // the same box as /analysis/import
  const box = whoBox({ big: true, focus: true, pick: async (id, p) => {
    box.replaceWith(h('div', { class: 'st-w' }, h('i', { class: 'wait-spin' }), h('b', null, p ? p.name : nameOf(id)))); if (mine) setMyId(id); setUser(isLi(id) ? 'lc' : 'cc', nameOf(id));
    try { await loadUser({ sync: true, onProgress: t => { msg.textContent = t; } }); bus.emit('user'); bus.emit('rerender'); } catch (e) { toast(e.message, 'bad'); prefs.set('user', ''); render(root); }
  } });
  root.replaceChildren(h('div', { class: 'st3' }, h('section', { class: 'panel' }, h('h1', null, 'Analysis'), h('p', { class: 'cl-p' }, 'What costs you points, and every game one click from a review.'), box, msg,
      h('p', { class: 'st-e' }, 'Or see how it looks for ', ...[['imrosen', 'Eric Rosen'], ['gothamchess', 'Levy Rozman'], ['annacramling', 'Anna Cramling']].flatMap(([u, n], i) => [i ? (i === 2 ? ' or ' : ', ') : '', h('a', { href: '/u/' + u }, n)]), '.')),
    h('details', { class: 'panel st-p' }, h('summary', null, 'Paste one game instead'), pgn)));
  const { importPage } = await import('./review.js'); await importPage(pgn, false);
}
