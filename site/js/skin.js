// Hypechess — draws a board from a recipe: colours, fade and texture, baked once into one plain picture so playing costs nothing (AGPL-3.0-or-later)
import { prefs } from './util.js';
import { SKINS, fixBoard, fixPiece } from './themes.js';
export const TEXTURES = [['none', 'Flat'], ['stone', 'Stone'], ['marble', 'Marble'], ['wood', 'Wood'], ['linen', 'Linen'], ['leather', 'Leather'], ['paper', 'Paper'], ['metal', 'Metal'], ['glass', 'Glass'], ['ice', 'Ice']];
const HEX = /^#[0-9a-f]{6}$/i, num = (v, a, b, d) => (Number.isFinite(+v) ? Math.max(a, Math.min(b, +v)) : d);
// saved recipes are read back carefully: anything odd falls back to Slate's value
export function clean(s) {
  const b = SKINS.slate, o = { ...b, ...(s || {}) };
  for (const k of ['l', 'd', 'l2', 'd2']) if (!HEX.test(o[k])) o[k] = b[k];
  if (!TEXTURES.some(t => t[0] === o.t)) o.t = b.t; if (!['off', 'line', 'round', 'square'].includes(o.g)) o.g = 'off';
  return { t: o.t, k: num(o.k, 0, 200, 100), l: o.l, d: o.d, g: o.g, l2: o.l2, d2: o.d2, a: num(o.a, 0, 360, 135), h: HEX.test(o.h) ? o.h : '' };
}
const cache = {};
const texture = t => (t === 'none' ? Promise.resolve(null) : cache[t] ||= fetch(new URL(`../texture/${t}.webp`, import.meta.url)).then(r => { if (!r.ok) throw new Error('texture'); return r.blob(); }).then(b => createImageBitmap(b)).catch(e => { delete cache[t]; throw e; }));
function tone(c, n, a, b, s) {
  if (s.g === 'off' || s.g === 'square') return a;
  let f; const m = n / 2;
  if (s.g === 'round') f = c.createRadialGradient(m, m, 0, m, m, m * 1.3);
  else { const r = s.a * Math.PI / 180, x = Math.sin(r), y = -Math.cos(r), q = m * (Math.abs(x) + Math.abs(y)); f = c.createLinearGradient(m - x * q, m - y * q, m + x * q, m + y * q); }
  f.addColorStop(0, a); f.addColorStop(1, b); return f;
}
export async function paint(cv, skin, n = 1280) {
  const s = clean(skin), img = await texture(s.t).catch(() => null), q = n / 8; cv.width = cv.height = n; const c = cv.getContext('2d');
  c.fillStyle = tone(c, n, s.l, s.l2, s); c.fillRect(0, 0, n, n); c.fillStyle = tone(c, n, s.d, s.d2, s);
  for (let y = 0; y < 8; y++) for (let x = 0; x < 8; x++) {
    const dark = (x + y) % 2;
    if (s.g === 'square') { const f = c.createLinearGradient(x * q, y * q, x * q + q, y * q + q); f.addColorStop(0, dark ? s.d : s.l); f.addColorStop(1, dark ? s.d2 : s.l2); c.fillStyle = f; } else if (!dark) continue;
    c.fillRect(x * q, y * q, q, q);
  }
  // the texture is a grey sheet: middle grey leaves the colour alone, lighter lifts it, darker shades it, so it works on any colour
  if (img) { c.globalCompositeOperation = 'hard-light'; for (let k = s.k / 100; k > 0.001; k -= 1) { c.globalAlpha = Math.min(1, k); c.drawImage(img, 0, 0, n, n); } c.globalAlpha = 1; c.globalCompositeOperation = 'source-over'; }
  return cv;
}
const rgb = h => [1, 3, 5].map(i => parseInt(h.slice(i, i + 2), 16)), lum = h => { const [r, g, b] = rgb(h); return (r * .299 + g * .587 + b * .114) / 255; };
const mix = (a, b, t) => { const x = rgb(a), y = rgb(b); return '#' + x.map((v, i) => Math.round(v + (y[i] - v) * t).toString(16).padStart(2, '0')).join(''); };
// letters and numbers take the other square's colour, pushed away until they can be read
const readable = (on, from) => { const to = lum(on) > .5 ? '#000000' : '#ffffff'; let c = from; for (let t = 0; t < 1 && Math.abs(lum(c) - lum(on)) < .36; t += .1) c = mix(from, to, t); return c; };
export const plain = s => `conic-gradient(${s.d} 0 25%, ${s.l} 0 50%, ${s.d} 0 75%, ${s.l} 0) 0 0 / 25% 25%`;
const SOUNDS = { none: 'club', linen: 'felt' }, material = m => { document.documentElement.dataset.mat = m; dispatchEvent(new Event('hc:mat')); }; // what the board sounds like (sound.js)
let turn = 0;
export async function useSkin(skin) {
  const D = document.documentElement, st = D.style, s = clean(skin), my = ++turn;
  st.setProperty('--on-light', readable(s.l, s.d)); st.setProperty('--on-dark', readable(s.d, s.l));
  st.setProperty('--sq-l', s.l); st.setProperty('--sq-d', s.d); // the same two colours are used for your results around the site
  if (s.h) st.setProperty('--last', s.h + '73'); else st.removeProperty('--last');
  if (D.dataset.board !== 'skin') st.setProperty('--board-img', plain(s).split(' 0 0 /')[0]); // plain squares until the picture is ready
  D.dataset.board = 'skin'; material(SOUNDS[s.t] || s.t);
  const cv = await paint(document.createElement('canvas'), s); if (my !== turn) return;
  st.setProperty('--board-img', `url(${cv.toDataURL('image/jpeg', .93)})`); st.setProperty('--board-size', 'cover');
}
// the board and pieces to show: your own pick, else the site's default as this browser last saw it (so a page never opens
// with one look and changes to another a moment later)
export const boardName = () => fixBoard(prefs.get('board', null) ?? prefs.get('siteLook', {}).board ?? 'slate');
export const pieceName = () => fixPiece(prefs.get('piece', null) ?? prefs.get('siteLook', {}).piece ?? 'hype');
export function applyLook() { document.documentElement.dataset.piece = pieceName(); useLook(); return useBoard(boardName()); }
// one time: a classic board or piece set picked before this board existed makes way for it. Picked again, it stays
export function newLookOnce() { if (prefs.get('lookMig', 0) >= 1) return; if (!SKINS[prefs.get('board', null)] && prefs.get('board', null) !== 'custom') prefs.set('board', null); if (prefs.get('piece', null) !== 'hype') prefs.set('piece', null); prefs.set('lookMig', 1); }
// any board by name: one of ours, the player's own, or a classic picture
export function useBoard(name, own = prefs.get('skin', null)) {
  name = fixBoard(name); const D = document.documentElement, s = name === 'custom' ? own || SKINS.slate : SKINS[name];
  if (s) return useSkin(s);
  turn++; for (const p of ['--sq-l', '--sq-d', '--on-light', '--on-dark', '--last', '--board-img', '--board-size']) D.style.removeProperty(p); D.dataset.board = name; material(/^wal|^wood/.test(name) ? 'wood' : 'club'); return Promise.resolve();
}

// how the board behaves around the squares: corners, frame, piece size, hints and colours
export const LOOK = { r: 4, frame: 0, frameC: '#3a3632', men: 100, dots: 'dot', shadow: false, pre: '#e24a3a', arrow: '#f59a23' };
export function useLook(p) {
  const L = { ...LOOK, ...prefs.get('look', {}), ...p }, D = document.documentElement, st = D.style; if (p) prefs.set('look', L);
  st.setProperty('--hb-r', num(L.r, 0, 30, 4) + 'px'); st.setProperty('--hb-f', num(L.frame, 0, 16, 0) + 'px'); st.setProperty('--men', num(L.men, 70, 110, 100) + '%');
  for (const [k, v] of [['--hb-fc', 'frameC'], ['--pre', 'pre'], ['--arrow', 'arrow']]) st.setProperty(k, HEX.test(L[v]) ? L[v] : LOOK[v]); D.dataset.dots = L.dots; D.dataset.menshadow = L.shadow ? '1' : ''; return L;
}
