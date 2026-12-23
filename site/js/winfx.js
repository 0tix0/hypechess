// Hypechess — the end of a game. A win is loud: the losing king falls, the board jumps, and everything lands on a note of the win sound (AGPL-3.0-or-later)
import { h, prefs } from './util.js';
import { play, ownSounds } from './sound.js';
const INK = ['#4fd0a0', '#ffd54a', '#ffffff', '#ff7a59', '#5cc4ff'], calm = () => matchMedia('(prefers-reduced-motion: reduce)').matches;
let stop = null;
// res: win, loss, draw. o: { title, note, loser: 'white'|'black', delta (rating), big }
export function endGame(cg, res, o = {}) {
  const run = res === 'win' ? prefs.get('winRun', 0) + (o.big === false ? 0 : 1) : res === 'loss' && o.big !== false ? 0 : prefs.get('winRun', 0); prefs.set('winRun', run);
  if (res === 'loss') { cg && cg.topple && o.loser && cg.topple(o.loser); return play('loss'); } if (res === 'draw') return play('draw'); if (res !== 'win') return;
  if (o.big === false) { play(ownSounds() ? 'promote' : 'win'); return show(cg, { ...o, small: true, rate: 1 }); }
  const rate = 2 ** (Math.min(run - 1, 5) / 12); play('win', rate); // every win in a row starts one step higher
  show(cg, { ...o, rate, note: run > 1 ? `${run} wins in a row` : o.note });
}
export function show(cg, { title = 'You win', note = '', loser = null, delta = null, rate = 1, small = false } = {}) {
  if (stop) stop(); const el = cg.el, box = el.getBoundingClientRect(), ms = t => t / rate, T = [], at = (t, f) => T.push(setTimeout(f, ms(t)));
  const on = prefs.get('winfx', true) && !calm(), HIT = small ? 0 : 285; let raf = 0, gone = false; let mid = [box.left + box.width / 2, box.top + box.height / 2];
  const cv = on ? h('canvas', { class: 'fx-cv', 'aria-hidden': 'true' }) : null, num = delta ? h('b', null, (delta > 0 ? '+' : '') + (on ? 0 : delta)) : null;
  const card = small ? null : h('div', { class: 'fx-card', role: 'status' }, h('strong', null, title), note || num ? h('span', null, num, note) : null);
  stop = () => { if (gone) return; gone = true; T.forEach(clearTimeout); cancelAnimationFrame(raf); cv && cv.remove(); if (card) { card.classList.add('out'); setTimeout(() => card.remove(), 220); } removeEventListener('pointerdown', skip, true); stop = null; };
  const skip = () => stop && stop(); setTimeout(() => !gone && addEventListener('pointerdown', skip, true), 350); // any click moves on
  if (card) at(on ? HIT : 0, () => { el.append(card); if (num && on) { const n = Math.abs(delta), s = delta > 0 ? '+' : '-'; for (let i = 1; i <= Math.min(n, 24); i++) at(520 + i * Math.min(60, 900 / n), () => { num.textContent = s + Math.round(n * i / Math.min(n, 24)); }); } });
  if (!on) { if (loser) cg.topple(loser); at(2600, () => stop && stop()); return; }
  // ---------- particles: one canvas over the page, nothing in the layout moves ----------
  const D = Math.min(2, devicePixelRatio || 1), W = innerWidth, H = innerHeight, c = cv.getContext('2d'), P = [], R = [], u = box.width / 8, r = (a, b) => a + Math.random() * (b - a); cv.width = W * D; cv.height = H * D; document.body.append(cv); c.scale(D, D);
  const set = document.documentElement.dataset.piece || 'hype', men = ['wQ', 'wN', 'wP', 'bP', 'bN'].map(p => { const i = new Image(); i.src = new URL(`../piece/${set}/${p}.svg`, import.meta.url).href; return i; });
  const burst = (x, y, n, pow, a0 = 0, a1 = Math.PI * 2, kinds = 1) => { for (let i = 0; i < n; i++) { const a = r(a0, a1), v = pow * r(.35, 1), k = Math.random(); P.push({ x, y, vx: Math.cos(a) * v, vy: Math.sin(a) * v, g: r(900, 1500), d: r(1.6, 2.8), s: r(.09, .19) * u, a: r(0, 6), w: r(-13, 13), f: r(0, 6), c: INK[Math.random() * INK.length | 0], t: 0, l: r(1.1, 2.2), k: kinds && k < .07 ? 'man' : k < .24 ? 'coin' : k < .34 ? 'spark' : 'chip', m: men[Math.random() * men.length | 0] }); } };
  const ring = (x, y, c, max, w, d) => R.push({ x, y, c, max, w, d, t: 0 });
  if (!small) el.parentElement.classList.add('fx-wait');
  at(HIT, () => {
    el.parentElement.classList.remove('fx-wait'); if (loser) mid = cg.topple(loser); const [x, y] = mid;
    el.animate(small ? [{ transform: 'scale(1)' }, { transform: 'scale(1.015)' }, { transform: 'scale(1)' }] : [{ transform: 'scale(.985)' }, { transform: 'scale(1.045) rotate(.5deg)', offset: .16 }, { transform: 'scale(.994) translate(-5px, 3px) rotate(-.35deg)', offset: .36 }, { transform: 'scale(1.008) translate(4px, -2px)', offset: .56 }, { transform: 'scale(1) translate(-2px, 1px)', offset: .78 }, { transform: 'none' }], { duration: small ? 200 : 470, easing: 'ease-out' });
    ring(x, y, '#fff', u * (small ? 2.4 : 6.5), u * .5, .5); if (!small) { ring(x, y, INK[1], u * 9, u * .22, .75); ring(x, y, INK[0], u * 11, u * .1, 1); }
    burst(x, y, small ? 26 : 120, small ? 620 : 1250, 0, Math.PI * 2);
  });
  if (!small) {
    at(HIT + 130, () => burst(box.left, box.bottom, 46, 1500, -1.35, -.75)); at(HIT + 260, () => burst(box.right, box.bottom, 46, 1500, -2.4, -1.8)); // the next two notes: from the corners
    at(HIT + 390, () => { const [x, y] = [box.left + box.width / 2, box.top + box.height * .42]; ring(x, y, INK[1], u * 5, u * .3, .55); burst(x, y, 60, 1000); });
    for (let i = 0, t = HIT + 470; i < 30; i++) { at(t, () => { const x = r(box.left, box.right); P.push({ x, y: box.top - 14, vx: r(-30, 30), vy: r(60, 260), g: 700, d: .5, s: u * r(.13, .2), a: 0, w: 0, f: r(0, 6), c: INK[1], t: 0, l: 1.6, k: 'coin' }); }); t += 34 + i * 2.1; } // the coins you hear
  }
  let last = performance.now(); const END = small ? 1300 : 3300, t0 = last;
  const frame = t => {
    const dt = Math.min(.034, (t - last) / 1000); last = t; c.clearRect(0, 0, W, H);
    for (const o of R) { o.t += dt / o.d; if (o.t >= 1) continue; const e = 1 - (1 - o.t) ** 3; c.globalAlpha = (1 - o.t) * .85; c.strokeStyle = o.c; c.lineWidth = Math.max(.5, o.w * (1 - o.t)); c.beginPath(); c.arc(o.x, o.y, o.max * e, 0, 7); c.stroke(); }
    for (const o of P) {
      o.t += dt; if (o.t > o.l || o.y > H + 40) continue; const k = Math.exp(-o.d * dt); o.vx *= k; o.vy = o.vy * k + o.g * dt; o.x += o.vx * dt; o.y += o.vy * dt; o.a += o.w * dt; o.f += dt * 11; c.globalAlpha = Math.min(1, (o.l - o.t) * 3); c.fillStyle = o.c;
      if (o.k === 'spark') { const z = o.s * .8 * (.6 + .4 * Math.sin(o.f * 2)); c.beginPath(); for (let i = 0; i < 8; i++) { const q = i % 2 ? z * .28 : z, a = i * Math.PI / 4; c.lineTo(o.x + Math.cos(a) * q, o.y + Math.sin(a) * q); } c.fill(); continue; }
      c.save(); c.translate(o.x, o.y);
      if (o.k === 'man') { c.rotate(o.a * .5); const z = o.s * 5; if (o.m.complete && o.m.naturalWidth) c.drawImage(o.m, -z / 2, -z / 2, z, z); }
      else if (o.k === 'coin') { const w = Math.cos(o.f); c.scale(Math.max(.12, Math.abs(w)), 1); c.fillStyle = '#c98a12'; c.beginPath(); c.arc(0, 0, o.s, 0, 7); c.fill(); c.fillStyle = w > 0 ? '#ffd54a' : '#ffc02e'; c.beginPath(); c.arc(0, 0, o.s * .78, 0, 7); c.fill(); c.fillStyle = 'rgba(255,255,255,.75)'; c.fillRect(-o.s * .42, -o.s * .5, o.s * .2, o.s); }
      else { c.rotate(o.a); c.scale(1, Math.cos(o.f) || .1); c.fillRect(-o.s * .6, -o.s * .36, o.s * 1.2, o.s * .72); }
      c.restore();
    }
    c.globalAlpha = 1; if (t - t0 > ms(END)) return stop && stop(); raf = requestAnimationFrame(frame);
  };
  raf = requestAnimationFrame(frame);
}
