// Hypechess — the stage of the modes: draws a position of variant.js on our board and shows what its rule does (AGPL-3.0-or-later)
// Used by the games themselves and by the small boards that explain a mode, so what you are shown is what you will play.
import { h } from './util.js';
import { calm, jolt } from './feel.js';
import { play as sound, moveSound, note, bang, chord, crumble, stamp, whoosh } from './sound.js';
import { Pos, P, N, B, R, K, W, F, C, D, PD, PS, PW, J, MOVES, ROYAL, KINDS, look, side, at, sq, RAY, HOP, FALLS, RINGS, EP, SHORT, LONG } from './shared/variant.js';
import { name } from './shared/table.js';

// ---------- small signs: what a piece has learned, and the same signs on the cards ----------
const S = { [K]: 'M5 9l3.500 3L12 6l3.500 6L19 9l-1.500 9h-11z', [W]: 'M12 3l3 4h-2v4h4V9l4 3-4 3v-2h-4v4h2l-3 4-3-4h2v-4H7v2l-4-3 4-3v2h4V7H9z', [F]: 'M4 4h6L8 6l4 4 4-4-2-2h6v6l-2-2-4 4 4 4 2-2v6h-6l2-2-4-4-4 4 2 2H4v-6l2 2 4-4-4-4-2 2z', [C]: 'M5 21V8h8V4l7 6-7 6v-4H9v9z', [PD]: 'M12 2l7 7h-4v3l4 4h-4v5H9v-5H5l4-4V9H5z', [PS]: 'M12 2l6 7h-4v8h-4V9H6zM8 19h8v3H8z', [PW]: 'M2 12l6-6v4h8V6l6 6-6 6v-4H8v4z', [J]: 'M12 3c-4 0-6 3-6 7v11l2.500-2 1.750 2 1.750-2 1.750 2 1.750-2 2.500 2V10c0-4-2-7-6-7zM9.500 9.500a1.500 1.500 0 1 1 0 3 1.500 1.500 0 0 1 0-3zm5 0a1.500 1.500 0 1 1 0 3 1.500 1.500 0 0 1 0-3z',
  heart: 'M12 20.500C5 15.500 3 12 3 8.800 3 6 5.100 4 7.600 4c1.800 0 3.400 1 4.400 2.600C13 5 14.600 4 16.400 4 18.900 4 21 6 21 8.800c0 3.200-2 6.700-9 11.700z', skull: 'M12 3c-5 0-8 3.300-8 7.600 0 2.800 1.300 4.600 3 5.700V20h10v-3.700c1.700-1.100 3-2.900 3-5.700C20 6.300 17 3 12 3zM8.700 9.500a1.800 1.800 0 1 1 0 3.600 1.800 1.800 0 0 1 0-3.600zm6.600 0a1.800 1.800 0 1 1 0 3.600 1.800 1.800 0 0 1 0-3.600zM11 15h2l-1-2z', plus: 'M9.500 3h5v6.500H21v5h-6.500V21h-5v-6.500H3v-5h6.500z', time: 'M12 3a9 9 0 1 1 0 18 9 9 0 0 1 0-18zm-1.300 4v6l4.800 2.800 1.200-2-3.500-2V7z', spy: 'M3 7c3-1.500 6-1.500 9 0 3-1.500 6-1.500 9 0 .5 5-1.500 9-5 9-2 0-3-1.500-4-3-1 1.500-2 3-4 3-3.500 0-5.500-4-5-9zm3.200 2.700c1.300-.6 2.900-.2 3.800 1.100-1.400.9-3 .8-3.800-1.100zm11.600 0c-.8 1.900-2.400 2-3.800 1.100.9-1.300 2.500-1.700 3.800-1.100z', turn: 'M12 4a8 8 0 0 1 7.700 5.800l2-.6-2.400 5-4.600-3 2-.6A5.200 5.200 0 0 0 7.400 9.500L5.200 7.800A8 8 0 0 1 12 4zm0 16a8 8 0 0 1-7.700-5.800l-2 .6 2.400-5 4.600 3-2 .6a5.200 5.200 0 0 0 9.300 1.100l2.200 1.700A8 8 0 0 1 12 20z' };
export const sign = (k, cls = '') => `<svg class="sg ${cls}" viewBox="0 0 24 24" aria-hidden="true"><path d="${S[k]}"/></svg>`;
const mini = (c, k) => `<i class="hbp ${c}${k}"></i>`, NATURAL = [P, N, B, R, B | R, K];
// what a piece can do beyond its own kind, as little signs in its corner
function marks(p, c) {
  const w = p.can(c), k = look(c), x = w & ~NATURAL[k] & MOVES, me = side(c) ? 'b' : 'w', L = []; if (!x) return ''; let rest = x; const has = b => (rest & b) === b && (rest &= ~b, true);
  if (has(B | R)) L.push(mini(me, 'Q')); if (has(R)) L.push(mini(me, 'R')); if (has(B)) L.push(mini(me, 'B')); if (has(N)) L.push(mini(me, 'N')); if (has(K)) L.push(mini(me, 'K')); for (const b of [W, F, C, PD, PS, PW]) if (has(b)) L.push(sign(b)); return L.length ? `<span class="wr n${Math.min(3, L.length)}">${L.slice(0, 3).join('')}</span>` : '';
}
export const fen = p => { let s = ''; for (let y = 7; y >= 0; y--) { let e = 0; for (let x = 0; x < 8; x++) { const c = p.b[y * 8 + x]; if (c <= 0) { e++; continue; } if (e) s += e; e = 0; const k = KINDS[look(c)]; s += side(c) ? k : k.toUpperCase(); } s += (e || '') + (y ? '/' : ''); } return s + (p.t ? ' b' : ' w') + ' - - 0 1'; };
// everywhere a piece could go one day, whatever stands in the way now: for premoves
export function anywhere(p, i, t) { const c = p.b[i]; if (!(c > 0)) return []; const w = p.can(c), out = new Set(), y = i >> 3, x = i & 7; for (const k of [N, K, W, F, C, D]) if (w & k) for (const z of HOP[k][i]) out.add(z); if (w & (B | R)) for (let d = w & R ? 0 : 4; d < (w & B ? 8 : 4); d++) for (const z of RAY[d][i]) out.add(z);
  if (w & P) { const up = side(c) ? -8 : 8, a = i + up; if (a >= 0 && a < 64) { out.add(a); if (x) out.add(a - 1); if (x < 7) out.add(a + 1); if ((y === (side(c) ? 6 : 1) || w & PD) && a + up >= 0 && a + up < 64) out.add(a + up); } } if (w & PW) { if (x) out.add(i - 1); if (x < 7) out.add(i + 1); } if (c & ROYAL && (i === 4 || i === 60)) { out.add(i + 2); out.add(i - 2); } return [...out].filter(z => p.b[z] >= 0).map(at); }

export function Stage(cg, { quiet = false } = {}) {
  const el = cg.el, holes = h('div', { class: 'vg-h', 'aria-hidden': 'true' }), top = h('div', { class: 'vg-o', 'aria-hidden': 'true' }), cells = Array.from({ length: 64 }, () => holes.appendChild(h('i'))); el.querySelector('.hb-men').before(holes); el.append(top); el.classList.add('vg'); let turned = null, dead = 0;
  const ok = () => el.isConnected && !dead, slow = () => calm(), later = (f, ms) => setTimeout(() => ok() && f(), ms), put = (e, s) => { const q = cg.orientation === 'black', x = s & 7, y = s >> 3; e.style.left = (q ? 7 - x : x) * 12.5 + '%'; e.style.top = (q ? y : 7 - y) * 12.5 + '%'; return e; };
  const place = () => { if (turned === cg.orientation) return; turned = cg.orientation; cells.forEach((c, i) => put(c, i)); };
  // after every drawing: what pieces wear, which squares are gone, which are about to go
  function dress(p, { me = -1 } = {}) {
    place(); const next = p.falling ? FALLS.find(f => f[0] > p.n) : null, left = next ? Math.ceil((next[0] - p.n) / 2) : 99;
    cells.forEach((c, i) => { const k = p.b[i] < 0 ? 'gone' : next && left <= 3 && RINGS[next[1]].includes(i) ? 'crack c' + left : ''; if (c.className !== k) c.className = k; });
    cg.wear(s => { const i = sq(s), c = p.b[i]; if (!(c > 0)) return ''; const spy = me >= 0 && p.spy[me] === i ? `<b class="spy">${sign('spy')}</b>` : '', life = c & ROYAL && p.life[side(c)] ? `<b class="life">${sign('heart')}</b>` : '', pz = look(c) === 0 && p.poison[side(c)] ? `<b class="pz">${sign('skull')}</b>` : ''; return spy + life + pz + marks(p, c); });
    for (let i = 0; i < 64; i++) { const c = p.b[i]; if (c > 0) { const e = cg.man(at(i)); if (e) e.classList.toggle('ghost', !!(p.can(c) & J)); } }
  }
  const pop = (s, html, cls, ms = 900) => { const e = put(h('div', { class: 'vg-p ' + cls }), s); e.innerHTML = html; top.append(e); setTimeout(() => e.remove(), ms); return e; };
  // pieces of board and wood fly off a square
  function burst(s, { n = 14, colours = ['#ffd54a', '#ff7a45', '#f0d9b5', '#b58863', '#3a3530'], far = 2.2 } = {}) {
    if (slow()) return; const box = put(h('div', { class: 'vg-b' }), s), u = el.clientWidth / 8; top.append(box);
    for (let i = 0; i < n; i++) { const e = h('i'), a = Math.random() * 6.283, r = u * (.6 + Math.random() * far), z = u * (.08 + Math.random() * .16); e.style.cssText = `width:${z}px;height:${z}px;background:${colours[i % colours.length]}`; box.append(e); e.animate([{ transform: 'translate(-50%,-50%)', opacity: 1 }, { transform: `translate(calc(-50% + ${Math.cos(a) * r}px), calc(-50% + ${Math.sin(a) * r + u * .4}px)) rotate(${Math.random() * 720 - 360}deg)`, opacity: 0 }], { duration: 420 + Math.random() * 380, easing: 'cubic-bezier(.15,.7,.4,1)', fill: 'forwards' }); } setTimeout(() => box.remove(), 900);
  }
  // a ring goes: every square drops out of the board with what stood on it, one after the other around the edge
  function fall(squares, was) {
    if (!quiet) crumble(); if (slow()) return; jolt(el.parentNode, 1.6); const ring = [...squares].sort((a, b) => Math.atan2((a >> 3) - 3.5, (a & 7) - 3.5) - Math.atan2((b >> 3) - 3.5, (b & 7) - 3.5));
    ring.forEach((s, i) => { const c = was[s], t = put(h('div', { class: 'vg-t ' + (((s & 7) + (s >> 3)) % 2 ? 'l' : 'd') }, c > 0 ? h('i', { class: `hbp ${side(c) ? 'b' : 'w'}${KINDS[look(c)].toUpperCase()}` }) : ''), s); top.append(t); const dx = ((s & 7) - 3.5) * 5 * (cg.orientation === 'black' ? -1 : 1);
      t.animate([{ transform: 'none', opacity: 1 }, { transform: `translate(${dx * .3}%, 6%) rotate(${dx * .4}deg) scale(.97)`, opacity: 1, offset: .22 }, { transform: `translate(${dx * 2}%, 60%) rotate(${dx * 3 + (Math.random() * 40 - 20)}deg) scale(.25)`, opacity: 0 }], { duration: 620, delay: i * 17, easing: 'cubic-bezier(.5,0,.9,.6)', fill: 'both' }).finished.catch(() => {}).then(() => t.remove()); });
  }
  const flip = (s, wait, hard) => { const e = cg.man(at(s)); if (!e || slow()) return; const o = wait; e.classList.add('turning'); cg.fx(at(s), [{ transform: 'rotateY(0) scale(1)', filter: 'brightness(1)' }, { transform: 'rotateY(90deg) scale(1.22)', filter: 'brightness(1.8)', offset: .5 }, { transform: 'rotateY(0) scale(1)', filter: 'brightness(1)' }], { duration: hard ? 520 : 340, delay: o, easing: 'ease-in-out' }); setTimeout(() => e.classList.remove('turning'), o + 540); };

  const api = {
    el, dress, burst, pop, fall, get cells() { return cells; },
    // plays m on p, shows it, and says what happened. draw(last): the page draws p (it may have clocks and dots to add)
    play(p, m, draw, { mine = true, taken = null } = {}) {
      const t = p.t, was = Int32Array.from(p.b), life = [...p.life], from = m & 63, to = m >> 6 & 63, spy = p.spy[t] === from && side(was[from]) !== t, san = name(p, m); p.make(m); const now = p.b, last = [at(from), at(to)]; draw(last);
      const hit = m >> 12 === EP ? to + (t ? 8 : -8) : to, took = was[hit] > 0 && hit !== from && side(was[hit]) !== (spy ? t : side(was[from])) ? was[hit] : 0, out = { san, took, spy, last }; if (!quiet) moveSound({ san, to: at(to), captured: took ? 1 : 0, color: t ? 'b' : 'w' });
      const gone = [], turned = []; for (let i = 0; i < 64; i++) { if (was[i] !== -1 && now[i] === -1) gone.push(i); if (i !== to && i !== from && was[i] > 0 && now[i] > 0 && side(was[i]) !== side(now[i]) && look(was[i]) === look(now[i])) turned.push(i); }
      if (spy) { out.what = 'spy'; flip(to, 60, true); if (!quiet) stamp(1.5); pop(to, sign('spy'), 'big spy', 1100); burst(to, { n: 10, colours: ['#e25a42', '#f6f3ed', '#24211e'], far: 1.4 }); }
      if (took && !p.turncoat) { const lost = p.life[1 - t] < life[1 - t]; if (took & ROYAL) { if (!quiet) bang(); burst(hit, { n: 26, far: 3.2 }); jolt(el.parentNode, 2); if (lost) { later(() => { pop(p.kings[1 - t], sign('heart'), 'big heart', 1200); if (!quiet) chord(3); }, 260); } } else if (p.learn) { const x = (now[to] & MOVES) & ~(was[from] & MOVES); if (x) { later(() => { const e = cg.man(at(to)); const b = e && e.querySelector('.wr'); if (b && !slow()) b.animate([{ transform: 'translate(-60%,-60%) scale(2.6)', opacity: 0 }, { transform: 'translate(-20%,-20%) scale(1.8)', opacity: 1, offset: .45 }, { transform: 'none', opacity: 1 }], { duration: 460, easing: 'cubic-bezier(.2,.9,.3,1.2)' }); if (!quiet) { note(4, { gain: .8 }); note(7, { at: .07, gain: .9 }); } }, 70); out.what = 'learn'; } } }
      if (took && now[to] === 0 && look(took) === 0) { later(() => { if (!quiet) bang(); burst(to, { n: 18, colours: ['#8bd450', '#5a9e2f', '#24211e'] }); pop(to, sign('skull'), 'big pzn', 900); }, 90); out.what = 'poison'; }
      if (turned.length) { turned.sort((a, b) => Math.hypot((a & 7) - (to & 7), (a >> 3) - (to >> 3)) - Math.hypot((b & 7) - (to & 7), (b >> 3) - (to >> 3))); turned.forEach((s, i) => { flip(s, 50 + i * 75); if (!quiet) note(2 + i, { at: .05 + i * .075, gain: .8, long: .2 }); }); out.what = 'turn'; }
      if (p.turncoat && p.life[1 - t] < life[1 - t]) { const q = p.kings[1 - t]; later(() => { pop(q, sign('heart'), 'big broke', 1100); const e = cg.man(at(q)); if (e && !slow()) cg.fx(at(q), [{ transform: 'rotate(0)' }, { transform: 'rotate(-14deg)' }, { transform: 'rotate(12deg)' }, { transform: 'rotate(-7deg)' }, { transform: 'rotate(0)' }], { duration: 420 }); if (!quiet) play1(); }, 60); out.what = 'shaken'; }
      if (gone.length) { fall(gone, was.map((c, i) => (i === from ? 0 : i === to ? (now[to] === -1 ? was[from] : c) : c))); out.what = 'fall'; out.fell = gone.filter(i => was[i] > 0).length; }
      if (p.win >= 0 && p.win !== 2 && p.turncoat) { later(() => { if (!quiet) bang(); jolt(el.parentNode, 2); }, 120); } return out;
    },
    // Say no: the piece goes back where it came from, and the board says why
    no(p, m, draw) { const a = m & 63, b = m >> 6 & 63; draw([at(a), at(b)]); if (!quiet) stamp(1); jolt(el.parentNode, 1.4); const e = pop(b, '<b>NO</b>', 'no', 1000); if (!slow()) e.animate([{ transform: 'scale(3.2) rotate(-18deg)', opacity: 0 }, { transform: 'scale(1) rotate(-9deg)', opacity: 1, offset: .16 }, { transform: 'scale(1) rotate(-9deg)', opacity: 1, offset: .75 }, { transform: 'scale(.9) rotate(-9deg)', opacity: 0 }], { duration: 1000, easing: 'cubic-bezier(.2,.9,.3,1)' }); },
    // something lands on these squares (new pieces of a power)
    land(L) { L.forEach((s, i) => { const e = cg.man(at(s)); if (!e || slow()) return; cg.fx(at(s), [{ transform: 'translateY(-90%) scale(1.5)', opacity: 0 }, { transform: 'translateY(0) scale(1)', opacity: 1, offset: .6 }, { transform: 'translateY(-9%) scale(1.04)', offset: .78 }, { transform: 'none' }], { duration: 420, delay: i * 70, fill: 'backwards', easing: 'cubic-bezier(.5,0,.6,1)' }); }); if (L.length && !quiet) setTimeout(() => sound('move'), 240); },
    shine(L) { if (slow()) return; L.forEach((s, i) => { cg.fx(at(s), [{ transform: 'scale(1)', filter: 'brightness(1)' }, { transform: 'scale(1.24)', filter: 'brightness(1.7)' }, { transform: 'scale(1)', filter: 'brightness(1)' }], { duration: 380, delay: i * 45, easing: 'cubic-bezier(.3,1.4,.5,1)' }); }); if (!quiet && L.length) whoosh(); },
    kill() { dead = 1; top.replaceChildren(); },
  };
  const play1 = () => sound('check'); return api;
}
