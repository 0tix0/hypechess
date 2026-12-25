// Hypechess — how the site answers your hand: presses, numbers that roll, squares that fill, the board's reactions (AGPL-3.0-or-later)
// Everything here answers something you did. Nothing moves on its own, and all of it is off for people who ask for less motion.
import { h } from './util.js';
import { tap, note, chord } from './sound.js';
export const calm = () => document.documentElement.dataset.calm === '1' || matchMedia('(prefers-reduced-motion: reduce)').matches;
const wait = ms => new Promise(r => setTimeout(r, ms));

// pressing anything that looks like a key gives a light knock of your board's material
export function startFeel() {
  addEventListener('pointerdown', e => {
    const k = !e.button && e.target.closest && e.target.closest('.button, .key, .chip, .seg button, .r-nav-b, .rv-nb, #nav a, .tile, .r-btn, .swatch'); if (!k || k.disabled || k.closest('.hb')) return;
    tap(k.matches('.big, .key') ? 1.25 : k.matches('#nav a, .tile') ? 1.4 : 1.7, k.matches('.big') ? .26 : .15);
  }, { passive: true, capture: true });
}

// a number runs up (or down) to its new value
export function roll(el, to, { from = null, ms = 650, text = v => String(Math.round(v)) } = {}) {
  const a = from ?? (parseFloat(String(el.textContent).replace(/[^\d.-]/g, '')) || 0); if (calm() || a === to) { el.textContent = text(to); return Promise.resolve(); }
  return new Promise(res => { const t0 = performance.now(), my = el._roll = {}; const f = t => { if (el._roll !== my) return res(); const x = Math.max(0, Math.min(1, (t - t0) / ms)), e = 1 - (1 - x) ** 4; el.textContent = text(a + (to - a) * e); if (x < 1 && el.isConnected) requestAnimationFrame(f); else { el.textContent = text(to); res(); } }; requestAnimationFrame(f); });
}

// a rank of squares: progress on this site is always squares filling up, left to right
export function Rank(n, { done = 0, cls = '', icons = null } = {}) {
  const el = h('div', { class: 'rank ' + cls, role: 'progressbar', 'aria-valuemin': 0, 'aria-valuemax': n }), cells = Array.from({ length: n }, () => el.appendChild(h('i')));
  const draw = () => { cells.forEach((c, i) => { c.classList.toggle('on', i < el.n); c.classList.toggle('now', i === el.n); }); el.setAttribute('aria-valuenow', el.n); };
  if (icons) cells.forEach((c, i) => icons[i] && c.append(icons[i]));
  el.n = done; draw(); el.cells = cells;
  el.set = v => { el.n = Math.max(0, Math.min(n, v)); draw(); };
  // fill the next square, with the next note of the scale; the last one runs a wave through the whole rank
  el.fill = async (quiet = false) => {
    if (el.n >= n) return; const c = cells[el.n]; el.n++; draw(); c.classList.remove('miss'); if (!quiet) note(el.n - 1);
    if (!calm()) c.animate([{ transform: 'scale(1.55)', filter: 'brightness(1.9)' }, { transform: 'scale(.9)' }, { transform: 'scale(1)' }], { duration: 260, easing: 'cubic-bezier(.2,.9,.3,1)' });
    if (el.n === n) { await wait(200); el.wave(); }
  };
  el.miss = () => { const c = cells[el.n]; if (!c) return; c.classList.add('miss'); if (!calm()) c.animate([{ transform: 'translateX(0)' }, { transform: 'translateX(-3px)' }, { transform: 'translateX(3px)' }, { transform: 'translateX(0)' }], { duration: 190 }); };
  el.wave = () => { chord(); if (!calm()) cells.forEach((c, i) => c.animate([{ transform: 'translateY(0)' }, { transform: 'translateY(-8px)', filter: 'brightness(1.6)' }, { transform: 'translateY(0)' }], { duration: 380, delay: i * 42, easing: 'cubic-bezier(.3,1.5,.5,1)' })); };
  return el;
}

// the board answers: a ring of light where a right move lands, a short jolt for a wrong one
const at = (cg, sq) => { const b = cg.orientation === 'black', x = sq.charCodeAt(0) - 97, y = +sq[1] - 1; return [(b ? 7 - x : x) * 12.5, (b ? y : 7 - y) * 12.5]; };
export function ring(cg, sq, kind = 'ok') {
  if (calm() || !cg || !sq) return; const [x, y] = at(cg, sq), e = h('div', { class: 'fx-ring ' + kind, style: `left:${x}%;top:${y}%` }, h('i'), h('b')); cg.el.append(e); setTimeout(() => e.remove(), 620);
}
export function jolt(el, k = 1) { if (!calm() && el) el.animate([{ transform: 'translate(0)' }, { transform: `translate(${-5 * k}px, 1px)` }, { transform: `translate(${4 * k}px, -1px)` }, { transform: `translate(${-2 * k}px, 0)` }, { transform: 'translate(0)' }], { duration: 210, easing: 'ease-out' }); }

// things that arrive together land one after another, quickly
export function land(els, { step = 34, from = 10, sound = false } = {}) {
  if (calm()) return; [...els].forEach((e, i) => { e.animate([{ opacity: 0, transform: `translateY(${from}px) scale(.96)` }, { opacity: 1, transform: 'none' }], { duration: 240, delay: i * step, fill: 'backwards', easing: 'cubic-bezier(.2,.9,.25,1.15)' }); if (sound) setTimeout(() => tap(1.2 + i * .08, .16), i * step); });
}

// change the page in one motion: the board keeps its place, the rest swaps in 130 ms
export function swap(change) {
  if (!document.startViewTransition || calm() || document.hidden) return Promise.resolve(change());
  try { const t = document.startViewTransition(change); t.finished.catch(() => {}); t.ready.catch(() => {}); return t.updateCallbackDone; } catch (e) { return Promise.resolve(change()); }
}
