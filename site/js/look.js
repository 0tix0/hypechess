// Hypechess — how the site looks and behaves for you, apart from the board itself: theme, colour, clocks, and what follows your account (AGPL-3.0-or-later)
import { prefs, bus } from './util.js';
import { mix, light } from './men.js';
import { SKINS } from './themes.js';
import { applyLook, boardName, plain, clean } from './skin.js';

export const THEMES = [['dark', 'Dark'], ['black', 'Black'], ['light', 'Light']];
// [key, name, buttons, lines and marks]. No colours: the site's own green
export const ACCENTS = [['', 'Green', '#35966d', '#66cfa1'], ['blue', 'Blue', '#3f7fbf', '#7dbaf0'], ['violet', 'Violet', '#7a62c4', '#b5a2f0'], ['pink', 'Pink', '#bd5689', '#ef9cc3'], ['red', 'Red', '#c4503f', '#f08e7e'], ['orange', 'Orange', '#bf702d', '#f0a965'], ['gold', 'Gold', '#a37d25', '#e6c15e'], ['grey', 'Grey', '#76716a', '#d6d1c8'], ['board', 'Your board']];
const boardColour = () => { const n = boardName(), s = n === 'custom' ? prefs.get('skin', null) : SKINS[n]; return s ? s.d : { brown: '#b58863', green: '#86a666', walnut: '#7a4a2a', wood4: '#a88865' }[n] || '#b58863'; };
export const accentOf = k => { const a = ACCENTS.find(x => x[0] === k) || ACCENTS[0]; if (a[0] !== 'board') return [a[2], a[3]]; let c = boardColour(); for (let i = 0; i < 20 && light(c) > .47; i++) c = mix(c, '#000000', .06); for (let i = 0; i < 20 && light(c) < .3; i++) c = mix(c, '#ffffff', .06); return [c, mix(c, '#ffffff', .42)]; };
export function applySite() {
  const D = document.documentElement, st = D.style, theme = prefs.get('theme', 'dark'), k = prefs.get('accent', ''), day = theme === 'light'; D.dataset.theme = THEMES.some(t => t[0] === theme) ? theme : 'dark';
  for (const v of ['--primary', '--primary-d', '--primary-h', '--edge', '--accent', '--bar']) st.removeProperty(v);
  if (k) { const [p, a] = accentOf(k); for (const [v, c] of [['--primary', p], ['--primary-d', mix(p, '#000000', .1)], ['--primary-h', mix(p, '#ffffff', .09)], ['--edge', mix(p, '#000000', .42)], ['--accent', day ? mix(p, '#000000', .14) : a], ['--bar', p]]) st.setProperty(v, c); }
  D.dataset.clock = prefs.get('clockSize', 'n'); D.dataset.calm = prefs.get('calm', false) ? '1' : ''; st.setProperty('--board-scale', prefs.get('boardSize', 100) / 100);
}

// ---------- how it all looks right now, for the first frame of the next page (read by host.js) ----------
let soon = 0; const remember = () => {
  const D = document.documentElement, st = D.style, d = {}; for (const k of ['theme', 'clock', 'calm', 'board', 'mat', 'piece', 'dots', 'menshadow', 'men', 'sheet']) if (D.dataset[k] != null) d[k] = D.dataset[k];
  let css = ''; for (const k of st) { let v = st.getPropertyValue(k); if (v.length > 1500) { if (k !== '--board-img') continue; v = plain(clean({ l: st.getPropertyValue('--sq-l').trim(), d: st.getPropertyValue('--sq-d').trim() })).split(' 0 0 /')[0]; } else if (k === '--board-size' && /data:/.test(st.getPropertyValue('--board-img'))) continue; css += `${k}:${v};`; }
  try { localStorage.setItem('hc_first', JSON.stringify({ d, s: css })); } catch (e) { /* full: the next page starts plain */ }
};
export const rememberLook = (ms = 700) => { clearTimeout(soon); soon = setTimeout(remember, ms); };
bus.on('pref', () => rememberLook()); bus.on('look', () => rememberLook()); addEventListener('pagehide', remember); setTimeout(remember, 2500);

// ---------- your settings go where your account goes ----------
// The size of the board and the volume stay with the device: they depend on the screen and the room.
export const MINE = ['board', 'skin', 'boards', 'piece', 'men', 'look', 'anim', 'coords', 'autoQueen', 'moveBy', 'premoves', 'showLast', 'askResign', 'clockSize', 'clockAt', 'tenths', 'lowAt', 'snd', 'uiSound', 'theme', 'accent', 'winfx', 'zenAuto', 'calm', 'goal'];
let quiet = false; const read = k => { try { return JSON.parse(localStorage.getItem('hc_' + k)); } catch (e) { return null; } };
bus.on('pref', k => { if (quiet || !MINE.includes(k)) return; quiet = true; prefs.set('lookAt', Date.now()); quiet = false; bus.emit('kv', 'look'); });
export const gather = () => { const at = prefs.get('lookAt', 0); if (!at) return null; const v = {}; for (const k of MINE) { const x = read(k); if (x != null) v[k] = x; } return { at, v }; };
export function wear(o) { if (!o || !o.v) return; quiet = true; try { for (const k of MINE) if (o.v[k] != null) prefs.set(k, o.v[k]); else localStorage.removeItem('hc_' + k); prefs.set('lookAt', o.at); } finally { quiet = false; } applyLook(); applySite(); bus.emit('look'); }
export function resetLook() { const v = {}; for (const k of ['boards', 'goal', 'snd']) { const x = read(k); if (x != null) v[k] = x; } wear({ at: Date.now(), v }); bus.emit('kv', 'look'); }
