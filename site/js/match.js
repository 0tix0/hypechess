// Hypechess — what every game through a link shares: the connection, the invitation, the countdown and the rematch (AGPL-3.0-or-later)
import { h, now, toast } from './util.js';
import { gameSocket } from './gamesock.js';
import { MODES, other } from './shared/room.js';
import { note } from './sound.js';
import { calm } from './feel.js';
import { ME } from './account.js';
import { myId } from './who.js';
import { nameOf } from './data.js';

// the room on the server. net.off turns this computer's clock into the referee's, taken from the quickest answers
export function online(id, on) {
  const net = { off: 0, seen: false, send: (m, sure) => sock.send(m, sure), close: () => sock.close() }; let trip = 1e9, fails = 0;
  // a visitor plays under their chess name, an account under its own
  const nick = ME.user && ME.user.guest && nameOf(myId()), sock = gameSocket(`/api/mode/${id}/ws${nick ? '?n=' + encodeURIComponent(nick) : ''}`, {
    onUp: () => on({ t: 'up' }), onDown: () => { on({ t: 'down' }); if (!net.seen && ++fails === 2) fetch(`/api/mode/${id}`).then(r => { if (r.status === 404) { sock.close(); on({ t: 'gone' }); } }).catch(() => {}); },
    onMsg: m => { if (m.t === 'pong') { const d = Date.now() - m.at; if (d < trip * 1.3 + 5) { trip = Math.min(trip, d); net.off = m.now + d / 2 - Date.now(); } return; } if (m.now && !net.seen) { net.seen = true; net.off = m.now - Date.now(); } on(m); } });
  return net;
}

// the link for the friend
export function shareBox(mode, id) {
  const url = `${location.origin}/modes/${mode}/${id}`, inp = h('input', { class: 'input', readonly: true, value: url, onclick: e => e.target.select(), 'aria-label': 'Link' }), copy = h('button', { class: 'button', type: 'button', onclick: async () => { try { await navigator.clipboard.writeText(url); toast('Link copied', 'ok'); } catch (e) { inp.select(); } } }, 'Copy');
  return h('div', { class: 'mo-share' }, h('b', null, 'Send this link to a friend'), h('div', { class: 'row fr-link' }, inp, copy, navigator.share ? h('button', { class: 'button button-empty', type: 'button', onclick: () => navigator.share({ title: `${MODES[mode].name} on Hypechess`, url }).catch(() => {}) }, 'Share') : null), h('span', null, h('i', { class: 'wait-spin sm' }), 'The game starts when they open it.'));
}
// a seat for whoever comes: anyone who presses "Play anyone" or sees you waiting in the list
export function waitBox(mode, id, away) {
  const t = h('b', { class: 'n' }, '0:00'), t0 = now(), tick = setInterval(() => { if (!t.isConnected) { if (now() - t0 > 2000) clearInterval(tick); return; } const s = Math.floor((now() - t0) / 1000); t.textContent = `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`; }, 500);
  return h('div', { class: 'mo-share' }, h('b', null, 'Looking for an opponent ', t), h('span', null, h('i', { class: 'wait-spin sm' }), 'You are in the list of people waiting. The game starts when somebody joins.'), h('div', { class: 'row' }, h('button', { class: 'button', type: 'button', onclick: async () => { const url = `${location.origin}/modes/${mode}/${id}`; try { if (navigator.share && matchMedia('(pointer: coarse)').matches) await navigator.share({ title: `${MODES[mode].name} on Hypechess`, url }); else { await navigator.clipboard.writeText(url); toast('Link copied. Anyone with it can sit down.', 'ok'); } } catch (e) { /* closed */ } } }, 'Send the link to someone'), h('button', { class: 'button button-empty', type: 'button', onclick: away }, 'Play the computer instead')));
}
export const goneBox = mode => [h('b', null, 'This room is closed'), h('span', null, 'A link works for a day after the last game.'), h('a', { class: 'button big', href: `/modes/${mode}/friend` }, 'Open a new one')];

// 3, 2, 1. Returns what stops it
export function countdown(cover, ms, ...lines) {
  const end = now() + ms, big = h('strong', { class: 'dl-r' }); let was = 0, timer = 0; cover(big, ...lines);
  const step = () => { const n = Math.ceil((end - now()) / 1000); if (n === was) return; was = n; if (n <= 0) return clearInterval(timer); big.textContent = n; note(3 - Math.min(3, n), { gain: .7 }); if (!calm()) big.animate([{ transform: 'scale(1.35)', opacity: .3 }, { transform: 'none', opacity: 1 }], { duration: 220, easing: 'ease-out' }); };
  timer = setInterval(step, 60); step(); return () => clearInterval(timer);
}

// the rematch button says what is going on: nobody asked yet, you did, they did, or they are gone
export function rematch(V, seat, net, link, cls = '') {
  const o = other(seat), them = V.names[o] || 'Computer', mine = V.again[seat], theirs = V.again[o], gone = link && !V.here[o];
  return h('button', { class: `button ${cls}${theirs && !mine ? ' pulse' : ''}`, disabled: mine || gone || null, onclick: e => { e.currentTarget.disabled = true; net.send({ t: 'again' }, true); } }, gone ? `${them} has left` : mine && link ? `Waiting for ${them}` : theirs ? `${them} wants a rematch` : 'Rematch');
}
