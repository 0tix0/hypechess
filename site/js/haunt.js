// Hypechess — the other Pawn. It is kind, it only wants to play, and now and then its face slips for a fifth of a second (AGPL-3.0-or-later)
// Only the picture: the game itself is never touched. One flash at a time, never two within three seconds, and nothing at all for anybody who has asked for less motion.
import { h } from './util.js';
import { calm } from './feel.js';
import { trueFace } from './cast.js';
import { creak, slam, drone } from './sound.js';

const WORDS = ['it is still here', 'behind you', 'I AM NOT THE PAWN', 'DON’T LEAVE', 'do you hear it too', 'WHICH ONE OF US IS REAL', 'let me out', 'we have been playing for years', 'LOOK AT ME', 'pawn pawn pawn pawn pawn', 'it wears my face'], NAMES = ['The Pawn?', 'the pAWn', 'Pawn Pawn Pawn', 'It'], CLOCK = ['6:66', '0:00', '-1:13'];
// what it says right after, as if nothing had happened
const SORRY = ['Sorry. What was I saying?', 'My face slipped. It does that.', 'Did you see something? I didn’t.', 'Oh, that. That’s only me.', 'Please don’t tell the others.', 'I blinked. That’s all.', 'It’s your move. It’s always your move.'];
const one = L => L[Math.floor(Math.random() * L.length)];
// ui: the game on the page · seat: the face and the words beside it
export function haunt(ui, seat) {
  let timer = 0, dead = false, night = false, n = 0, last = 0, big = 0, told = 0; const board = ui.boardEl.parentNode, names = () => [ui.root.querySelector('.r-top .r-name'), ui.root.querySelector('.mo-ph h1')], clocks = () => [...ui.root.querySelectorAll('.r-clock')];
  const swap = (e, t, ms) => { if (!e) return; const was = e.textContent; e.textContent = t; setTimeout(() => { if (e.textContent === t) e.textContent = was; }, ms); }, flash = (e, ms) => { board.append(e); setTimeout(() => e.remove(), ms); };
  // k: 1 a slip · 2 something more
  function strike(k = 1) {
    const now = Date.now(); if (dead || calm() || document.hidden || now - last < 3000) return; last = now;
    const ms = 110 + Math.random() * 80 * k, what = new Set([one(['words', 'name', 'words']), one(['clock', 'name', 'tear']), ...(night || k > 1 ? [one(['eyes', 'tear'])] : [])]); seat.glitch(ms); creak(k);
    if (what.has('words')) { const e = seat.words; e.classList.add('gl-w'); swap(e, one(WORDS), ms + 60); setTimeout(() => e.classList.remove('gl-w'), ms + 60); }
    if (what.has('name')) { const t = one(NAMES); for (const e of names()) swap(e, t, ms + 40); }
    if (what.has('clock')) { const t = one(CLOCK); for (const c of clocks()) { const m = h('b', { class: 'gl-c' }, t); c.append(m); setTimeout(() => m.remove(), ms + 30); } }
    if (what.has('eyes')) { ui.boardEl.classList.add('stare'); setTimeout(() => ui.boardEl.classList.remove('stare'), ms + 90); }
    if (what.has('tear')) flash(h('i', { class: 'gl-t1' }), ms + 40);
    if (Math.random() < .5 && now - told > 14e3) { told = now; setTimeout(() => { if (!dead) seat.say(one(SORRY)); }, 900); }
  }
  // the big one, twice in a game at most: the lights go out, it is right there, and everything is as it was
  function scare() {
    const now = Date.now(); if (dead || calm() || document.hidden || big >= 2 || now - last < 3000) return; big++; last = now; clearTimeout(timer); const f = trueFace(), room = h('i', { class: 'gl-room' }, f); board.append(room); ui.boardEl.classList.add('stare'); slam();
    setTimeout(() => seat.glitch(230), 330); setTimeout(() => { room.remove(); ui.boardEl.classList.remove('stare'); }, 640); setTimeout(() => { if (!dead) { told = Date.now(); seat.say(one(SORRY)); } }, 1700); plan();
  }
  const plan = () => { clearTimeout(timer); if (dead) return; const wait = n++ ? (night ? 7000 : 12000) + Math.random() * (night ? 9000 : 16000) : 5200 + Math.random() * 3500; timer = setTimeout(() => { strike(); plan(); }, wait); }, eyes = e => seat.look(e.clientX, e.clientY); addEventListener('pointermove', eyes, { passive: true }); plan();
  return { night(on) { if (on === night) return; night = on; drone(on); if (on) setTimeout(() => strike(1.6), 900); plan(); }, strike, scare, end() { dead = true; drone(false); clearTimeout(timer); removeEventListener('pointermove', eyes); ui.boardEl.classList.remove('stare'); for (const e of board.querySelectorAll('.gl-room, .gl-t1')) e.remove(); } };
}
