// Hypechess — the stage of the modes: draws a position of variant.js on our board and shows what its rule does (AGPL-3.0-or-later)
// Used by the games themselves and by the small boards that explain a mode, so what you are shown is what you will play.
import { h } from './util.js';
import { calm, jolt } from './feel.js';
import { play as sound, moveSound, note, bang, boom, chord, stamp, whoosh, sting, heart, gong, thunder } from './sound.js';
import { P, N, B, R, K, W, F, C, D, PD, PS, PW, J, MOVES, ROYAL, KINDS, look, side, at, sq, RAY, HOP, EP, OPEN, BLIND, DAY, CLEAN, night, late, calm as peace, suspects } from './shared/variant.js';
import { name } from './shared/table.js';

// ---------- small signs: what a piece has learned, and the same signs on the cards ----------
const S = { [K]: 'M5 9l3.500 3L12 6l3.500 6L19 9l-1.500 9h-11z', [W]: 'M12 3l3 4h-2v4h4V9l4 3-4 3v-2h-4v4h2l-3 4-3-4h2v-4H7v2l-4-3 4-3v2h4V7H9z', [F]: 'M4 4h6L8 6l4 4 4-4-2-2h6v6l-2-2-4 4 4 4 2-2v6h-6l2-2-4-4-4 4 2 2H4v-6l2 2 4-4-4-4-2 2z', [C]: 'M5 21V8h8V4l7 6-7 6v-4H9v9z', [PD]: 'M12 2l7 7h-4v3l4 4h-4v5H9v-5H5l4-4V9H5z', [PS]: 'M12 2l6 7h-4v8h-4V9H6zM8 19h8v3H8z', [PW]: 'M2 12l6-6v4h8V6l6 6-6 6v-4H8v4z', [J]: 'M12 3c-4 0-6 3-6 7v11l2.500-2 1.750 2 1.750-2 1.750 2 1.750-2 2.500 2V10c0-4-2-7-6-7zM9.500 9.500a1.500 1.500 0 1 1 0 3 1.500 1.500 0 0 1 0-3zm5 0a1.500 1.500 0 1 1 0 3 1.500 1.500 0 0 1 0-3z',
  heart: 'M12 20.500C5 15.500 3 12 3 8.800 3 6 5.100 4 7.600 4c1.800 0 3.400 1 4.400 2.600C13 5 14.600 4 16.400 4 18.900 4 21 6 21 8.800c0 3.200-2 6.700-9 11.700z', skull: 'M12 3c-5 0-8 3.300-8 7.600 0 2.800 1.300 4.600 3 5.700V20h10v-3.700c1.700-1.100 3-2.900 3-5.700C20 6.300 17 3 12 3zM8.700 9.500a1.800 1.800 0 1 1 0 3.600 1.800 1.800 0 0 1 0-3.600zm6.600 0a1.800 1.800 0 1 1 0 3.600 1.800 1.800 0 0 1 0-3.600zM11 15h2l-1-2z', plus: 'M9.500 3h5v6.500H21v5h-6.500V21h-5v-6.500H3v-5h6.500z', time: 'M12 3a9 9 0 1 1 0 18 9 9 0 0 1 0-18zm-1.300 4v6l4.800 2.800 1.200-2-3.500-2V7z', spy: 'M3 7c3-1.500 6-1.500 9 0 3-1.500 6-1.500 9 0 .5 5-1.500 9-5 9-2 0-3-1.500-4-3-1 1.500-2 3-4 3-3.500 0-5.500-4-5-9zm3.200 2.700c1.300-.6 2.900-.2 3.800 1.100-1.400.9-3 .8-3.800-1.100zm11.600 0c-.8 1.900-2.400 2-3.800 1.100.9-1.300 2.500-1.700 3.800-1.100z', turn: 'M12 4a8 8 0 0 1 7.700 5.800l2-.6-2.400 5-4.600-3 2-.6A5.200 5.200 0 0 0 7.400 9.500L5.200 7.800A8 8 0 0 1 12 4zm0 16a8 8 0 0 1-7.700-5.800l-2 .6 2.400-5 4.600 3-2 .6a5.200 5.200 0 0 0 9.300 1.100l2.200 1.700A8 8 0 0 1 12 20z',
  bomb: 'M10.500 8a7 7 0 1 1 0 14 7 7 0 0 1 0-14zm3.200-.9 1.900-1.900c.9-.9 2.300-1 3.200-.3l1.500-1.700 1.300 1.100-2 2.300c-.5.6-1.300.6-1.900.2-.3-.2-.6-.2-.8 0l-1.800 1.800zM7.300 11.800c-1.200.8-1.900 2-1.900 3.400h1.700c0-.9.400-1.600 1.200-2.100z', ghost: 'M12 3c-4 0-6.500 3-6.500 7v11l2.700-2 1.900 2 1.900-2 1.900 2 1.900-2 2.700 2V10c0-4-2.500-7-6.500-7zM9.400 9a1.600 1.600 0 1 1 0 3.200 1.600 1.600 0 0 1 0-3.200zm5.200 0a1.600 1.600 0 1 1 0 3.200 1.600 1.600 0 0 1 0-3.200z', steps: 'M8.500 3.500c1.700 0 2.700 1.700 2.700 3.900 0 2-.9 3.300-1.300 4.800H7.100C6.700 10.700 5.800 9.400 5.800 7.400c0-2.200 1-3.900 2.700-3.900zM7.200 13.700h2.600c.2 1.600-.3 2.800-1.300 2.800s-1.500-1.200-1.300-2.800zM15.500 7.500c1.700 0 2.700 1.700 2.700 3.900 0 2-.9 3.300-1.300 4.800h-2.800c-.4-1.500-1.300-2.800-1.300-4.800 0-2.200 1-3.900 2.700-3.900zm-1.300 10.200h2.600c.2 1.600-.3 2.800-1.300 2.800s-1.500-1.200-1.300-2.800z' };
S.ok = 'M9.500 18.500 3 12l2.300-2.300 4.200 4.200 9.200-9.200L21 7z'; S.sun = 'M12 7a5 5 0 1 1 0 10 5 5 0 0 1 0-10zM11 1h2v4h-2zM11 19h2v4h-2zM1 11h4v2H1zM19 11h4v2h-4zM4.200 2.800 7 5.600 5.600 7 2.800 4.200zM18.400 17l2.800 2.800-1.400 1.400L17 18.400zM21.200 4.200 18.400 7 17 5.600l2.800-2.800zM7 18.400l-2.800 2.800-1.400-1.400L5.600 17z'; S.moon = 'M14.500 2.500A9.700 9.700 0 1 0 21.500 15 8 8 0 0 1 14.500 2.500z';
export const sign = (k, cls = '') => `<svg class="sg ${cls}" viewBox="0 0 24 24" aria-hidden="true"><path d="${S[k]}"/></svg>`;
export const mini = (c, k) => `<i class="hbp ${c}${k}"></i>`; const NATURAL = [P, N, B, R, B | R, K];
// what a piece can do beyond its own kind, as little signs in its corner
function marks(p, c) {
  const w = p.can(c), k = look(c), x = w & ~NATURAL[k] & MOVES, me = side(c) ? 'b' : 'w', L = []; if (!x) return ''; let rest = x; const has = b => (rest & b) === b && (rest &= ~b, true);
  if (has(B | R)) L.push(mini(me, 'Q')); if (has(R)) L.push(mini(me, 'R')); if (has(B)) L.push(mini(me, 'B')); if (has(N)) L.push(mini(me, 'N')); if (has(K)) L.push(mini(me, 'K')); for (const b of [W, F, C, PD, PS, PW]) if (has(b)) L.push(sign(b)); return L.length ? `<span class="wr n${Math.min(3, L.length)}">${L.slice(0, 3).join('')}</span>` : '';
}
// Level up: how far a piece has come, 1 to 5
export const level = (p, c) => 1 + [N, B, R, K].filter(b => p.can(c) & b && !(NATURAL[look(c)] & b)).length;
// the sign of a secret: what the piece really is, or what it carries
export const badge = (m, s) => { const c = s ? 'b' : 'w'; return m === 'undercover-queen' ? mini(c, 'Q') : m === 'secret-king' ? mini(c, 'K') : sign({ traitor: 'spy', ghost: 'ghost', bomb: 'bomb' }[m]); };
export const fen = p => { let s = ''; for (let y = 7; y >= 0; y--) { let e = 0; for (let x = 0; x < 8; x++) { const c = p.b[y * 8 + x]; if (c <= 0) { e++; continue; } if (e) s += e; e = 0; const k = KINDS[look(c)]; s += side(c) ? k : k.toUpperCase(); } s += (e || '') + (y ? '/' : ''); } return s + (p.t ? ' b' : ' w') + ' - - 0 1'; };
// everywhere a piece could go one day, whatever stands in the way now: for premoves
export function anywhere(p, i, t) { const c = p.b[i]; if (!(c > 0)) return []; const w = p.can(c), out = new Set(), y = i >> 3, x = i & 7; for (const k of [N, K, W, F, C, D]) if (w & k) for (const z of HOP[k][i]) out.add(z); if (w & (B | R)) for (let d = w & R ? 0 : 4; d < (w & B ? 8 : 4); d++) for (const z of RAY[d][i]) out.add(z);
  if (w & P) { const up = side(c) ? -8 : 8, a = i + up; if (a >= 0 && a < 64) { out.add(a); if (x) out.add(a - 1); if (x < 7) out.add(a + 1); if ((y === (side(c) ? 6 : 1) || w & PD) && a + up >= 0 && a + up < 64) out.add(a + up); } } if (w & PW) { if (x) out.add(i - 1); if (x < 7) out.add(i + 1); } if (c & ROYAL && (i === 4 || i === 60)) { out.add(i + 2); out.add(i - 2); } return [...out].filter(z => p.b[z] >= 0).map(at); }

// ---------- Traitor: the sky over the board. Five moves of day, five of night, and where you are now ----------
export function Sky() {
  const seg = Array.from({ length: 10 }, (_, i) => h('i', { class: i < 5 ? 'd' : 'n' })), word = h('span'), disc = h('b', { 'aria-hidden': 'true' }), el = h('div', { class: 'sky', role: 'status' }, disc, word, h('div', { class: 'sky-s', 'aria-hidden': 'true' }, ...seg)); disc.innerHTML = sign('sun') + sign('moon'); let was = '';
  return { el, show(p, over = false) {
    const n = Math.max(0, p.n - p.d0), t = over || peace(p) ? 'over' : n >= DAY ? 'night' : n >= DAY - 2 ? 'eve' : 'day', left = Math.ceil(((t === 'night' ? 2 * DAY : DAY) - n) / 2), m = left === 1 ? 'move' : 'moves', text = t === 'over' ? (over ? 'The game is over' : 'No more traitors') : t === 'eve' ? 'Night is falling' : t === 'night' ? `Dawn in ${left} ${m}` : `Night in ${left} ${m}`;
    if (t !== was) { el.dataset.t = was = t; } if (word.textContent !== text) word.textContent = text; seg.forEach((e, i) => { e.classList.toggle('past', i < n >> 1); e.classList.toggle('now', t !== 'over' && i === Math.min(9, n >> 1)); });
  } };
}

export function Stage(cg, { quiet = false } = {}) {
  const el = cg.el, under = h('div', { class: 'vg-h', 'aria-hidden': 'true' }), top = h('div', { class: 'vg-o', 'aria-hidden': 'true' }); el.querySelector('.hb-men').before(under); el.querySelectorAll('.vg-n').forEach(e => e.remove()); el.querySelector('.hb-bg').after(h('div', { class: 'vg-n', 'aria-hidden': 'true' }), h('div', { class: 'vg-n two', 'aria-hidden': 'true' })); el.append(top); el.classList.add('vg'); let dead = 0, trace = '';
  const ok = () => el.isConnected && !dead, slow = () => calm(), later = (f, ms) => setTimeout(() => ok() && f(), ms), put = (e, s) => { const q = cg.orientation === 'black', x = s & 7, y = s >> 3; e.style.left = (q ? 7 - x : x) * 12.5 + '%'; e.style.top = (q ? y : 7 - y) * 12.5 + '%'; return e; };
  // after every drawing: what pieces wear. me: whose secret may be shown · all: the game is over, everybody may see everything
  // eyes: whose pieces look back at them when it gets dark
  function dress(p, { me = -1, all = false, eyes = -1 } = {}) {
    const mark = [-1, -1]; for (const s of [0, 1]) if (p.spy[s] >= 0 && (all || s === me)) mark[s] = p.spy[s]; const T = p.traitor && !p.old, dark = T && !all && night(p), look1 = T && !all && eyes >= 0 && late(p) ? new Set(suspects(p, eyes)) : null; el.classList.toggle('night', dark);
    const loyal = c => T && !all && c & CLEAN && !p.fin[1 - side(c)] ? `<b class="ok">${sign('ok')}</b>` : '';
    cg.wear(s => { const i = sq(s), c = p.b[i]; if (!(c > 0)) return ''; const w = mark.indexOf(i), sec = w < 0 ? '' : `<b class="sec ${p.m}${dark ? ' awake' : ''}">${badge(p.m, w)}</b>`, life = c & ROYAL && p.life[side(c)] ? `<b class="life">${sign('heart')}</b>` : '', pz = look(c) === 0 && p.poison[side(c)] ? `<b class="pz">${sign('skull')}</b>` : ''; return sec + life + pz + loyal(c) + (look1 && look1.has(i) ? '<b class="ey"><i></i><i></i></b>' : '') + marks(p, c); });
    for (let i = 0; i < 64; i++) { const c = p.b[i]; if (c > 0) { const e = cg.man(at(i)); if (!e) continue; const lv = p.learn ? level(p, c) : 1; e.classList.toggle('ghost', !!(p.can(c) & J) || (p.ghost && mark[side(c)] === i)); if (e.dataset.lv !== String(lv)) { if (lv > 1) e.dataset.lv = lv; else delete e.dataset.lv; } } }
    // Ghost: where theirs was last seen. Still at home, or gone from there
    const L = [0, 1].filter(s => p.ghost && !all && s !== me && p.spy[s] < 0 && p.un[s] >= 0).map(s => [p.un[s] & 63, p.un[s] > 63, s]), key = L.join() + cg.orientation; if (key !== trace) { trace = key; under.replaceChildren(...L.map(([i, left]) => { const e = put(h('i', { class: left ? 'was' : 'home' }), i); e.innerHTML = sign(left ? 'steps' : 'ghost'); return e; })); }
  }
  const pop = (s, html, cls, ms = 900) => { const e = put(h('div', { class: 'vg-p ' + cls }), s); e.innerHTML = html; top.append(e); setTimeout(() => e.remove(), ms); return e; };
  // pieces of board and wood fly off a square
  function burst(s, { n = 14, colours = ['#ffd54a', '#ff7a45', '#f0d9b5', '#b58863', '#3a3530'], far = 2.2 } = {}) {
    if (slow()) return; const box = put(h('div', { class: 'vg-b' }), s), u = el.clientWidth / 8; top.append(box);
    for (let i = 0; i < n; i++) { const e = h('i'), a = Math.random() * 6.283, r = u * (.6 + Math.random() * far), z = u * (.08 + Math.random() * .16); e.style.cssText = `width:${z}px;height:${z}px;background:${colours[i % colours.length]}`; box.append(e); e.animate([{ transform: 'translate(-50%,-50%)', opacity: 1 }, { transform: `translate(calc(-50% + ${Math.cos(a) * r}px), calc(-50% + ${Math.sin(a) * r + u * .4}px)) rotate(${Math.random() * 720 - 360}deg)`, opacity: 0 }], { duration: 420 + Math.random() * 380, easing: 'cubic-bezier(.15,.7,.4,1)', fill: 'forwards' }); } setTimeout(() => box.remove(), 900);
  }
  // a few words across the board, for the moments the mode is about
  let line = null; function say(text, good = true) { if (line) line.remove(); const e = line = h('div', { class: 'vg-say' + (good ? '' : ' bad') }, h('b', null, text)); top.append(e); setTimeout(() => e.remove(), 1900); }
  // time stands still: the board comes close to one square, the rest goes dark, and a band across it says what happened
  function cinema(s, text, { good = true, sub = '', ms = 1450, storm = false } = {}) {
    const box = el.parentNode, q = cg.orientation === 'black', x = ((q ? 7 - (s & 7) : s & 7) + .5) * 12.5, y = ((q ? s >> 3 : 7 - (s >> 3)) + .5) * 12.5; box.querySelectorAll('.vg-cut').forEach(e => e.remove());
    const e = h('div', { class: `vg-cut ${good ? 'good' : 'bad'} ${y < 45 ? 'low' : ''}`, role: 'status' }, h('b', null, text), sub ? h('span', null, sub) : null); box.append(e); setTimeout(() => e.remove(), ms + 250); if (!quiet) { sting(good); if (storm && el.classList.contains('night')) thunder(); } if (slow()) return; if (storm && el.classList.contains('night')) { const f = h('i', { class: 'vg-fl' }); el.append(f); setTimeout(() => f.remove(), 620); }
    const dark = h('i', { class: 'vg-dark', style: `--x:${x}%;--y:${y}%` }); el.append(dark); box.classList.add('cut'); el.style.transformOrigin = '0 0'; setTimeout(() => { dark.remove(); box.classList.remove('cut'); el.style.transformOrigin = ''; }, ms);
    const near = k => { const c = v => Math.max(50 / k, Math.min(100 - 50 / k, v)); return `translate(${50 - c(x) * k}%, ${50 - c(y) * k}%) scale(${k})`; }; // the square in the middle, as far as the board goes
    el.animate([{ transform: 'translate(0%, 0%) scale(1)', easing: 'cubic-bezier(.1,.9,.2,1)' }, { transform: near(1.5), offset: .13, easing: 'linear' }, { transform: near(1.62), offset: .82, easing: 'cubic-bezier(.6,0,.2,1)' }, { transform: 'translate(0%, 0%) scale(1)' }], { duration: ms });
  }
  // somebody is accused: only they stand in the light, three heartbeats long. Then the stamp comes down
  function trial(s, right, { good = true, title = '', sub = '' } = {}) {
    const box = el.parentNode, q = cg.orientation === 'black', x = ((q ? 7 - (s & 7) : s & 7) + .5) * 12.5, y = ((q ? s >> 3 : 7 - (s >> 3)) + .5) * 12.5, verdict = () => { if (!ok()) return; if (!quiet) { stamp(right ? 1.5 : 1.1); sting(good); } const e = h('div', { class: `vg-v ${right ? 'guilty' : 'free'} ${y < 45 ? 'low' : ''}`, role: 'status' }, h('b', null, title), sub ? h('span', null, sub) : null); box.append(e); setTimeout(() => e.remove(), 1500); if (slow()) return; jolt(box, 1.1); if (right) { pop(s, sign('spy'), 'big spy', 1100); burst(s, { n: 12, colours: ['#e25a42', '#f6f3ed', '#24211e'], far: 1.3 }); }
      else cg.fx(at(s), [{ transform: 'none', filter: 'grayscale(0)', opacity: 1 }, { transform: 'translateY(-14%) rotate(-7deg)', filter: 'grayscale(1)', opacity: 1, offset: .22 }, { transform: 'translateY(60%) rotate(38deg) scale(.7)', filter: 'grayscale(1)', opacity: 0 }], { duration: 640, delay: 190, easing: 'cubic-bezier(.4,0,.8,.5)', fill: 'forwards' }); };
    box.querySelectorAll('.vg-cut, .vg-v').forEach(e => e.remove()); if (slow()) return verdict(); const lamp = h('i', { class: 'vg-lamp', style: `--x:${x}%;--y:${y}%` }); el.append(lamp); setTimeout(() => lamp.remove(), 2350);
    for (const t of [40, 420, 800]) later(() => { if (!quiet) heart(); cg.fx(at(s), [{ transform: 'none' }, { transform: 'scale(1.09) rotate(-2deg)' }, { transform: 'scale(1.03) rotate(2deg)' }, { transform: 'none' }], { duration: 300, easing: 'ease-out' }); }, t); later(verdict, 1150);
  }
  const free = (L, d = 70) => { L.forEach((s, i) => later(() => { pop(s, sign('ok'), 'tk', 1100); if (!quiet) note(4 + Math.min(i, 5), { gain: .7 }); }, i * d)); };
  const band = (text, cls, ms = 1300) => { const box = el.parentNode; box.querySelectorAll('.vg-cut').forEach(e => e.remove()); const e = h('div', { class: 'vg-cut sky-b ' + cls, role: 'status' }, h('b', null, text)); box.append(e); setTimeout(() => e.remove(), ms); };
  function blast(s) { if (!quiet) boom(); jolt(el.parentNode, 2.4); if (slow()) return; const e = put(h('div', { class: 'vg-x' }, h('i'), h('i')), s); top.append(e); setTimeout(() => e.remove(), 700); burst(s, { n: 34, far: 3.4, colours: ['#fff2b0', '#ffd54a', '#ff8a3c', '#d8412b', '#2a2521'] }); }
  const flip = (s, wait) => { const e = cg.man(at(s)); if (!e || slow()) return; e.classList.add('turning'); cg.fx(at(s), [{ transform: 'rotateY(0) scale(1)', filter: 'brightness(1)' }, { transform: 'rotateY(90deg) scale(1.22)', filter: 'brightness(1.8)', offset: .5 }, { transform: 'rotateY(0) scale(1)', filter: 'brightness(1)' }], { duration: 520, delay: wait, easing: 'ease-in-out' }); setTimeout(() => e.classList.remove('turning'), wait + 540); };

  const api = {
    el, dress, burst, blast, pop, say, cinema, trial, level, loud(v) { quiet = !v; },
    // a prisoner talks: from the square where it was taken a word goes to the one it clears
    talks(from, to, mine) { free([to], 0); if (slow()) return; const a = put(h('div', { class: 'vg-w' }, h('i'), h('i'), h('i')), from); top.append(a); setTimeout(() => a.remove(), 950); },
    evening(L) { if (!quiet) gong(.6); free(L); }, nightfall() { if (!quiet) gong(1); band('Night falls', 'n'); }, sunrise() { if (!quiet) chord(2); },
    // plays m on p, shows it, and says what happened. draw(last): the page draws p (it may have clocks and dots to add)
    // hit: what was taken was their secret · bump: the mover ran into a ghost · show: a ghost steps out of nowhere
    play(p, m, draw, { hit = false, bump = false, show = false } = {}) {
      const t = p.t, was = Int32Array.from(p.b), life = [...p.life], from = m & 63, to = m >> 6 & 63, what = m >> 12, c = t ? 'b' : 'w', o = t ? 'w' : 'b';
      if (what === BLIND) { p.make(m); draw([at(from), at(from)]); if (!quiet) whoosh(); return { san: '?', took: 0, last: [at(from), at(from)], what: 'blind' }; }
      const spy = p.traitor && p.spy[t] === from && side(was[from]) !== t, san = name(p, m); p.make(m); const now = p.b, last = [at(from), at(to)]; draw(last);
      const gone = what === EP ? to + (t ? 8 : -8) : to, took = was[gone] > 0 && gone !== from ? was[gone] : 0, out = { san, took, spy, last, piece: look(was[from]) }; if (!quiet) moveSound({ san, to: at(to), captured: took ? 1 : 0, color: c });
      if (spy) { out.what = 'spy'; flip(to, 60); if (!quiet) stamp(1.5); pop(to, sign('spy'), 'big spy', 1100); burst(to, { n: 10, colours: ['#e25a42', '#f6f3ed', '#24211e'], far: 1.4 }); }
      if (what === OPEN) { out.what = 'open'; flip(to, 40); if (!quiet) { stamp(1.5); chord(4); } pop(to, mini(c, 'Q'), 'big man', 1100); burst(to, { n: 14, colours: ['#ffd54a', '#fff2b0', '#e0a92e'], far: 1.7 }); }
      if (show) { out.what = 'show'; if (!quiet) { whoosh(); stamp(1.2); } if (!slow()) cg.fx(at(to), [{ opacity: 0, filter: 'blur(5px) brightness(2)' }, { opacity: 1, filter: 'blur(0) brightness(1)' }], { duration: 420, easing: 'ease-out' }); pop(to, sign('ghost'), 'big gh', 1000); }
      if (bump || (hit && p.ghost)) { out.what = 'caught'; if (!quiet) stamp(1.2); pop(to, sign('ghost'), 'big gh', 1100); burst(to, { n: 12, colours: ['#ffffff', '#cfd6e6', '#8f98b0'], far: 1.6 }); }
      if (took) { const lost = p.life[1 - t] < life[1 - t]; if (took & ROYAL) { if (!quiet) bang(); burst(gone, { n: 26, far: 3.2 }); jolt(el.parentNode, 2); if (lost) later(() => { pop(p.kings[1 - t], sign('heart'), 'big heart', 1200); if (!quiet) chord(3); }, 260); else if (look(took) !== 5) { out.what = 'king'; pop(gone, mini(o, 'K'), 'big man', 1200); } }
        else if (hit && p.queen) { out.what = 'queen'; if (!quiet) { stamp(1.3); chord(3); } pop(gone, mini(o, 'Q'), 'big man', 1200); burst(gone, { n: 16, colours: ['#ffd54a', '#fff2b0', '#e0a92e'], far: 1.8 }); }
        else if (p.learn) { const a = level(p, was[from]), b = level(p, now[to]); if (b > a) { later(() => { const e = cg.man(at(to)), k = e && e.querySelector('.wr'); if (k && !slow()) k.animate([{ transform: 'translate(-60%,-60%) scale(2.6)', opacity: 0 }, { transform: 'translate(-20%,-20%) scale(1.8)', opacity: 1, offset: .45 }, { transform: 'none', opacity: 1 }], { duration: 460, easing: 'cubic-bezier(.2,.9,.3,1.2)' }); pop(to, `<b>Level ${b}</b>`, 'lv', 1000); if (!quiet) for (let i = 0; i < b; i++) note(3 + i * 2, { at: i * .07, gain: .85 }); }, 70); out.what = 'learn'; out.level = b; } } }
      if (took && now[to] === 0) { if (p.bomb) { later(() => blast(to), 110); out.what = 'boom'; } else { later(() => { if (!quiet) bang(); burst(to, { n: 18, colours: ['#8bd450', '#5a9e2f', '#24211e'] }); pop(to, sign('skull'), 'big pzn', 900); }, 90); out.what = 'poison'; } }
      return out;
    },
    // something lands on these squares (new pieces of a power)
    land(L) { L.forEach((s, i) => { const e = cg.man(at(s)); if (!e || slow()) return; cg.fx(at(s), [{ transform: 'translateY(-90%) scale(1.5)', opacity: 0 }, { transform: 'translateY(0) scale(1)', opacity: 1, offset: .6 }, { transform: 'translateY(-9%) scale(1.04)', offset: .78 }, { transform: 'none' }], { duration: 420, delay: i * 70, fill: 'backwards', easing: 'cubic-bezier(.5,0,.6,1)' }); }); if (L.length && !quiet) setTimeout(() => sound('move'), 240); },
    shine(L) { if (slow()) return; L.forEach((s, i) => { cg.fx(at(s), [{ transform: 'scale(1)', filter: 'brightness(1)' }, { transform: 'scale(1.24)', filter: 'brightness(1.7)' }, { transform: 'scale(1)', filter: 'brightness(1)' }], { duration: 380, delay: i * 45, easing: 'cubic-bezier(.3,1.4,.5,1)' }); }); if (!quiet && L.length) whoosh(); },
    kill() { dead = 1; top.replaceChildren(); under.replaceChildren(); },
  };
  return api;
}
