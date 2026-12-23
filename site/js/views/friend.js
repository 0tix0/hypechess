// Hypechess — play a friend: a link that starts a game with whoever opens it (AGPL-3.0-or-later)
import { h, bus, toast } from '../util.js';
import { LOBBY, invite, uninvite, peek, join, tcText, challengeDialog } from '../lobbysock.js';
let off = [];
export function cleanup() { off.forEach(f => f()); off = []; }
const box = (...k) => h('div', { class: 'box friend-box' }, ...k);
export async function render(root, id) {
  cleanup();
  if (id) { // a friend's link
    root.replaceChildren(box(h('p', { class: 'muted' }, 'Opening the invitation…'))); let done = false;
    off.push(bus.on('invited', m => { if (m.id !== id) return; done = true;
      if (m.gone) return root.replaceChildren(box(h('h2', null, 'This link is not open any more'), h('p', { class: 'muted' }, 'The player who made it has left, or the game already started.'), h('a', { class: 'button', href: '/' }, 'Play something else')));
      if (m.mine) return share(root, id, m.tc);
      root.replaceChildren(box(h('h2', null, `${m.from} wants to play`), h('p', { class: 'fr-tc' }, tcText(m.tc)), h('p', { class: 'muted small' }, m.colour === 'r' ? 'Random colours' : `You play ${m.colour === 'w' ? 'black' : 'white'}`),
        h('button', { class: 'button big', onclick: e => { e.currentTarget.disabled = true; join(id); } }, 'Play')));
    }));
    const ask = () => { if (!done && LOBBY.up) peek(id); }; off.push(bus.on('lobby', ask)); ask(); return;
  }
  off.push(bus.on('invite', m => share(root, m.id, m.tc)));
  root.replaceChildren(box(h('h2', null, 'Play a friend'), h('p', { class: 'muted' }, 'You get a link. Whoever opens it plays you. No account needed.'), h('button', { class: 'button big', onclick: () => challengeDialog('', (tc, c) => invite(tc, c), 'Play a friend') }, 'Choose the time')));
}
function share(root, id, tc) {
  const url = `${location.origin}/friend/${id}`, inp = h('input', { class: 'input', readonly: true, value: url, onclick: e => e.target.select(), 'aria-label': 'Link' });
  const copy = h('button', { class: 'button', onclick: async () => { try { await navigator.clipboard.writeText(url); toast('Link copied', 'ok'); } catch (e) { inp.select(); } } }, 'Copy');
  root.replaceChildren(box(h('h2', null, 'Send this link'), h('p', { class: 'muted small' }, tcText(tc)), h('div', { class: 'row fr-link' }, inp, copy, navigator.share ? h('button', { class: 'button button-empty', onclick: () => navigator.share({ title: 'Play me on Hypechess', url }).catch(() => {}) }, 'Share') : null),
    h('p', { class: 'fr-wait' }, h('i', { class: 'wait-spin sm' }), 'Waiting for your friend. The game starts by itself; stay on the site.'), h('button', { class: 'button button-empty', onclick: () => { uninvite(); render(root); } }, 'Cancel')));
}
