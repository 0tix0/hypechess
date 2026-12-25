// Hypechess — a player as a sculpture: a board whose squares rise where their pieces go more often than other players' do (AGPL-3.0-or-later)
// Seen from their side of the board, over a year of games. Drawn on a canvas, so a page of them costs nothing.
import { calm } from './feel.js';
const WARM = [44, 24, 12], shade = (c, k) => `rgb(${c.map((v, i) => Math.round(v * k + WARM[i] * (1 - k))).join(',')})`;
const rgb = h => [1, 3, 5].map(i => parseInt(h.slice(i, i + 2), 16)), css = (c, k = 1) => `rgb(${c.map(v => Math.max(0, Math.min(255, Math.round(v * k)))).join(',')})`;
const IMG = {}, piece = p => (IMG[p] ||= new Promise(r => { const i = new Image(); i.onload = () => r(i); i.onerror = () => r(null); i.src = `/piece/${document.documentElement.dataset.piece || 'cburnett'}/${p}.svg`; }));
// down: the piece has been knocked over
// el: a canvas. sky: 64 numbers 0…99, a1 first. o: { light, dark, men: 'wN' (stands on `spot`), spot, tall (0…1 of the width), grow (ms, 0: at once) }
export function skyline(el, sky, { light = '#f0d9b5', dark = '#b58863', man = null, spot = null, tall = .4, grow = 900, pad = .02, down = false } = {}) {
  const L = rgb(light), D = rgb(dark), top = Math.max(1, ...sky), v = sky.map(x => x / top), at = spot ?? v.indexOf(1), c = el.getContext('2d'); let img = null, raf = 0, t0 = 0, dead = false;
  const size = () => { const k = Math.min(2, window.devicePixelRatio || 1), W = el.clientWidth || 260, H = el.clientHeight || 220; if (el.width !== Math.round(W * k)) { el.width = Math.round(W * k); el.height = Math.round(H * k); } return [el.width, el.height]; };
  // f(i): how far tower i has risen, 0…1
  function draw(f) {
    const [W, H] = size(), w = Math.min(W * (1 - 2 * pad) / 16, H / 11.6), h = w * .5, x0 = W / 2, y0 = H - 16 * h - w * 1.1, S = w * 5.4, sa = at & 7, sb = 7 - (at >> 3), up = Math.min(w * 16 * tall, man ? (y0 + (sa + sb + 1) * h - S * .885 - 3) / Math.max(.2, v[at]) : 1e9); c.clearRect(0, 0, W, H);
    const P = (a, b, z) => [x0 + (a - b) * w, y0 + (a + b) * h - z];
    // the plinth it stands on
    { const e = w * .55, A = P(0, 8, 0), B = P(8, 8, 0), C = P(8, 0, 0); c.fillStyle = 'rgba(0,0,0,.2)'; { const k = e * 1.7; c.beginPath(); c.moveTo(A[0] - w * .5, A[1] + k * .55); c.lineTo(B[0], B[1] + k); c.lineTo(C[0] + w * .5, C[1] + k * .55); c.lineTo(B[0], B[1]); c.fill(); } c.fillStyle = shade(D, .34); c.beginPath(); c.moveTo(...A); c.lineTo(...B); c.lineTo(B[0], B[1] + e); c.lineTo(A[0], A[1] + e); c.fill(); c.fillStyle = shade(D, .55); c.beginPath(); c.moveTo(...B); c.lineTo(...C); c.lineTo(C[0], C[1] + e); c.lineTo(B[0], B[1] + e); c.fill(); }
    let stand = null; for (let s = 0; s < 15; s++) for (let a = Math.max(0, s - 7); a <= Math.min(7, s); a++) { // far corner first
      const b = s - a, i = (7 - b) * 8 + a, q = v[i] * f(i), z = q * up, dk = (a + (7 - b)) % 2 === 0, C0 = dk ? D : L, lit = .84 + .2 * q, p = [P(a, b, z), P(a + 1, b, z), P(a + 1, b + 1, z), P(a, b + 1, z)];
      if (z > .5) { const [, r, m, l] = p; c.fillStyle = shade(C0, .5); c.beginPath(); c.moveTo(...l); c.lineTo(...m); c.lineTo(m[0], m[1] + z); c.lineTo(l[0], l[1] + z); c.fill(); c.fillStyle = shade(C0, .76); c.beginPath(); c.moveTo(...m); c.lineTo(...r); c.lineTo(r[0], r[1] + z); c.lineTo(m[0], m[1] + z); c.fill(); }
      c.fillStyle = css(C0, lit); c.beginPath(); p.forEach((q2, k) => (k ? c.lineTo(...q2) : c.moveTo(...q2))); c.closePath(); c.fill(); c.strokeStyle = css(C0, lit); c.lineWidth = .6; c.stroke();
      if (img && i === at) { stand = [a, b, z]; }
    }
    // their piece, on the square they go to more than anyone
    if (stand) { const [a, b, z] = stand, q = P(a + .5, b + .5, z), cx = Math.max(S * .36, Math.min(W - S * .36, q[0])), cy = q[1]; c.fillStyle = 'rgba(30,14,4,.4)'; c.beginPath(); c.ellipse(cx, cy, w * .8, h * .8, 0, 0, 7); c.fill(); if (!down) c.drawImage(img, cx - S / 2, cy - S * .885, S, S); else { c.save(); c.translate(cx, cy - S * .2); c.rotate(-1.38); c.drawImage(img, -S / 2, -S * .5, S, S); c.restore(); } }
  }
  const ease = x => 1 - (1 - x) ** 3, still = () => 1;
  function rise(ms) { cancelAnimationFrame(raf); if (!ms || calm()) return draw(still); t0 = performance.now(); const go = t => { if (dead || !el.isConnected) return; const x = Math.max(0, (t - t0) / ms); draw(i => ease(Math.max(0, Math.min(1, x * 1.9 - ((i % 8) + (i >> 3)) / 14 * .9)))); if (x < 1) raf = requestAnimationFrame(go); else draw(still); }; raf = requestAnimationFrame(go); }
  // a wave through the towers, when you point at it
  function wave(ms = 620) { if (calm()) return; cancelAnimationFrame(raf); t0 = performance.now(); const go = t => { if (dead || !el.isConnected) return; const x = Math.max(0, (t - t0) / ms); draw(i => 1 + .2 * Math.sin(Math.PI * Math.max(0, Math.min(1, x * 1.8 - ((i % 8) + (i >> 3)) / 14 * .8)))); if (x < 1) raf = requestAnimationFrame(go); else draw(still); }; raf = requestAnimationFrame(go); }
  (man ? piece(man) : Promise.resolve(null)).then(i => { img = i; requestAnimationFrame(() => el.isConnected ? rise(grow) : draw(still)); });
  return { wave, draw: () => draw(still), rise: () => rise(grow), end: () => { dead = true; cancelAnimationFrame(raf); } };
}
