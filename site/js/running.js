// Hypechess — a game you left is still running: the bar that brings you back, and the choice when you start another one (AGPL-3.0-or-later)
import { h, bus, go, toast, sleep } from './util.js';
import { myGame, sideName, gameOf } from './lobbysock.js';
import { gameSocket } from './gamesock.js';
import { ME } from './account.js';

// ---------- a clone game lives in this tab: kept here, so a refresh or a visit to another page does not lose it ----------
const KEY = 'hc_cloneGame', HOUR = 3600e3;
export const saveClone = o => { try { sessionStorage.setItem(KEY, JSON.stringify({ ...o, at: Date.now() })); } catch (e) {} };
export const dropClone = () => { try { sessionStorage.removeItem(KEY); } catch (e) {} };
// the kept game with your clock as it is now, or null; gone: your time ran out while you were away
export function keptClone() {
  let s; try { s = JSON.parse(sessionStorage.getItem(KEY)); } catch (e) {} if (!s || !s.sans || !s.sans.length || !s.t) return null;
  const away = (Date.now() - s.at) / 1000, mine = s.sans.length % 2 === (s.me === 'w' ? 0 : 1);
  if (away * 1000 > HOUR) { dropClone(); return null; }
  const left = mine ? s.t.me - away : s.t.me; return { ...s, t: { me: left, op: s.t.op }, gone: left <= 0 };
}

// ---------- the bar ----------
let bar = null, timer = 0;
function draw() {
  clearTimeout(timer); if (bar) { bar.remove(); bar = null; }
  const path = location.pathname.replace(/\/+$/, ''), g = ME.user ? myGame() : null, c = keptClone();
  const it = g && path !== g.href ? { href: g.href, vs: sideName((g.w && g.w.name === ME.user.name) ? g.b : g.w) } : c && !c.gone && !/^\/clone(\/|$)/.test(path) ? { href: '/clone', vs: c.vs || 'the clone' } : null;
  if (!it || /^\/play\/(live|rated|game)\//.test(path)) return;
  timer = setTimeout(() => { bar = h('div', { class: 'run-bar', role: 'status' }, h('span', null, 'Your game against ', h('b', null, it.vs), ' is still running.'), h('a', { class: 'button small', href: it.href }, 'Back to it')); document.body.append(bar); }, 500);
}
export function startBar() { bus.on('lobby', draw); bus.on('page', draw); }

// ---------- starting a game while another one runs ----------
// resign the bot game that was left, and wait until the server has closed it
function closeBot(id) {
  return new Promise((res, rej) => {
    let s = null; const end = (f, x) => { clearTimeout(t); if (s) s.close(); f(x); }, t = setTimeout(() => end(rej, new Error('Could not reach the old game. Try again.')), 7000);
    s = gameSocket(`/api/game/${encodeURIComponent(id)}/ws`, { onMsg: m => { if (m.t === 'end' || (m.t === 'state' && m.status === 'over')) end(res); } });
    s.send({ t: 'resign' }, true);
  });
}
let veil = null;
// p: the running game { id, kind }; again: starts the new game
export function alreadyPlaying(p, again) {
  const href = { bot: '/play/rated/', pvp: '/play/live/' }[p.kind]; if (veil) veil.remove();
  if (!href) { toast('One moment, your last game is still closing. Try again.', 'bad'); return; }
  const g = gameOf(p.id), close = () => { if (veil) veil.remove(); veil = null; removeEventListener('keydown', esc); bus.off('page', close); }, esc = e => { if (e.key === 'Escape') close(); };
  const other = p.kind === 'bot' && again ? h('button', { class: 'button button-empty', onclick: async e => {
    const b = e.currentTarget; b.disabled = true; b.textContent = 'Closing it…';
    try { await closeBot(p.id); await sleep(250); close(); await again(); } catch (x) { close(); toast(x.message, 'bad'); } } }, 'Resign it and start a new one') : null;
  veil = h('div', { class: 'modal-veil', onclick: e => { if (e.target === veil) close(); } }, h('div', { class: 'modal wait-box', role: 'dialog', 'aria-label': 'Game still running' },
    h('p', null, h('b', null, 'You still have a game running')), g ? h('p', { class: 'muted' }, 'Against ' + sideName(g.w.name === ME.user?.name ? g.b : g.w)) : null,
    h('button', { class: 'button', onclick: () => { close(); go(href + p.id); } }, 'Back to that game'), other));
  document.body.append(veil); addEventListener('keydown', esc); bus.on('page', close);
}
