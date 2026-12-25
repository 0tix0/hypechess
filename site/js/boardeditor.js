// Hypechess — every board there is, the ones you made, and the bench to make one on (AGPL-3.0-or-later)
import { h, prefs, toast } from './util.js';
import { SHELVES, SKINS, boardTitle } from './themes.js';
import { TEXTURES, boardName, clean, paint, useBoard, useLook } from './skin.js';
import { applySite } from './look.js';

const CLASSIC = { brown: ['#f0d9b5', '#b58863'], green: ['#ffffdd', '#86a666'] }, PHOTO = { wood4: 1, walnut: 1 };
// a quarter of the board, with two of your pieces on it
export function boardTile(name, skin, title, on, pick) {
  const cv = h('canvas', { width: 160, height: 160 }), pic = PHOTO[name] ? h('i', { class: 'sw-photo', 'data-b': name }) : cv; if (!PHOTO[name]) paint(cv, skin || { t: 'none', k: 0, l: CLASSIC[name][0], d: CLASSIC[name][1], g: 'off', l2: '#ffffff', d2: '#000000' }, 160, 4);
  return h('button', { type: 'button', class: 'bt swatch', 'aria-pressed': String(on), dataset: { v: name }, onclick: pick }, h('span', { class: 'bt-p' }, pic, h('i', { class: 'hbp wN', style: 'left:50%;top:75%' }), h('i', { class: 'hbp bP', style: 'left:25%;top:25%' })), h('span', { class: 'bt-n' }, title));
}
// a board as a short line of text, for a link
export const code = s => { s = clean(s); return [s.t, s.k, s.l.slice(1), s.d.slice(1), s.g, s.l2.slice(1), s.d2.slice(1), s.a, s.h ? s.h.slice(1) : ''].join('-'); };
export const decode = t => { const p = String(t || '').split('-'); if (p.length < 8 || !TEXTURES.some(x => x[0] === p[0]) || ![2, 3, 5, 6].every(i => /^[0-9a-f]{6}$/i.test(p[i]))) return null; return clean({ t: p[0], k: +p[1], l: '#' + p[2], d: '#' + p[3], g: p[4], l2: '#' + p[5], d2: '#' + p[6], a: +p[7], h: p[8] ? '#' + p[8] : '' }); };
const hsl = (H, S, L) => { const f = n => { const k = (n + H / 30) % 12, a = S * Math.min(L, 1 - L); return Math.round(255 * (L - a * Math.max(-1, Math.min(k - 3, 9 - k, 1)))).toString(16).padStart(2, '0'); }; return '#' + f(0) + f(8) + f(4); };
const R = (a, b) => a + Math.random() * (b - a);
// colours that belong together: one hue for the dark squares, a pale neighbour for the light ones
function surprise() { const H = R(0, 360), two = Math.random() < .4, t = Math.random() < .35 ? 'none' : TEXTURES[1 + Math.floor(Math.random() * (TEXTURES.length - 1))][0], d = hsl(H, R(.22, .5), R(.42, .56)), l = hsl(H + R(-35, 45), R(.3, .7), R(.89, .94)), H2 = H + R(40, 90) * (Math.random() < .5 ? -1 : 1); return clean({ t, k: Math.round(R(70, 120) / 5) * 5, l, d, g: two ? 'line' : 'off', l2: two ? hsl(H2, R(.3, .6), .9) : l, d2: two ? hsl(H2, R(.25, .45), R(.38, .5)) : d, a: 45 * Math.floor(R(2, 5)) }); }

const MAX = 12; let id = 0;
const mine = () => { const L = prefs.get('boards', null); if (L) return L; const s = prefs.get('skin', null); return s ? [{ id: 'b0', s: clean(s) }] : []; }; // the one board you could have before is the first of the list
export function boardShelves({ onEdit = () => {} } = {}) {
  let name = boardName(), own = mine(), cur = name === 'custom' ? own.find(b => code(b.s) === code(prefs.get('skin', null))) || own[0] : null, raf = 0, later = 0;
  const el = h('div', { class: 'bs' }), bench = h('div', { class: 'bs-b', hidden: true }), yours = h('div', { class: 'bts' });
  const press = () => { el.querySelectorAll('.bt').forEach(b => b.setAttribute('aria-pressed', String(name === 'custom' ? cur && b.dataset.v === cur.id : b.dataset.v === name))); };
  const wear = s => { if (!raf) raf = requestAnimationFrame(() => { raf = 0; useBoard('custom', s); applySite(); }); };
  function choose(v) { name = v; cur = null; prefs.set('board', v); useBoard(v); applySite(); bench.hidden = true; press(); }
  function pickOwn(b, edit = false) { name = 'custom'; cur = b; prefs.set('skin', b.s); prefs.set('board', 'custom'); useBoard('custom', b.s); applySite(); press(); if (edit) open(); else if (!bench.hidden) fill(); }
  const keep = () => prefs.set('boards', own);
  function add(s, edit = true) { if (own.length >= MAX) { toast(`You can keep ${MAX} boards. Delete one first.`, 'bad'); return null; } const b = { id: 'b' + Date.now().toString(36) + (id++), s: clean(s) }; own = [...own, b]; keep(); drawOwn(); pickOwn(b, edit); return b; }
  function drop() { const i = own.indexOf(cur); if (i < 0) return; own = own.filter(b => b !== cur); keep(); drawOwn(); if (own.length) pickOwn(own[Math.max(0, i - 1)]); else { prefs.set('skin', null); choose('brown'); } bench.hidden = true; }
  const from = () => (cur ? cur.s : SKINS[name] || { t: 'none', k: 0, l: (CLASSIC[name] || CLASSIC.brown)[0], d: (CLASSIC[name] || CLASSIC.brown)[1], g: 'off', l2: '#ffffff', d2: '#000000' });
  function drawOwn() { yours.replaceChildren(...own.map((b, i) => boardTile(b.id, b.s, own.length > 1 ? `Yours ${i + 1}` : 'Yours', false, () => pickOwn(b, true))), h('button', { type: 'button', class: 'bt swatch bt-new', onclick: () => add(from()) }, h('span', { class: 'bt-p' }, h('b', null, '+')), h('span', { class: 'bt-n' }, 'Make one'))); press(); }

  // ---------- the bench ----------
  const change = p => { Object.assign(cur.s, p); cur.s = clean(cur.s); prefs.set('skin', cur.s); wear(cur.s); fill(); clearTimeout(later); later = setTimeout(() => { keep(); const b = yours.querySelector(`[data-v="${cur.id}"] canvas`); if (b) paint(b, cur.s, 160, 4); }, 180); };
  const colour = (k, t) => { const i = h('input', { type: 'color', 'aria-label': t, oninput: () => change({ [k]: i.value, ...(cur.s.g === 'off' && (k === 'l' || k === 'd') ? { [k + '2']: i.value } : {}) }) }); i.k = k; return h('label', { class: 'bd-col' }, i, h('span', null, t)); };
  const tex = h('div', { class: 'bd-tex' }, ...TEXTURES.map(([v, t]) => h('button', { type: 'button', class: 'swatch', dataset: { v }, onclick: () => change({ t: v, k: v === 'none' ? 0 : cur.s.k || 100 }) }, h('canvas', { width: 96, height: 96 }), h('span', null, t)))), fade = h('div', { class: 'seg' }, ...[['off', 'None'], ['line', 'Across'], ['round', 'From the middle']].map(([v, t]) => h('button', { type: 'button', dataset: { v }, onclick: () => { const s = cur.s; change({ g: v, ...(v !== 'off' && s.l2 === s.l && s.d2 === s.d ? { d2: dim(s.d, -.32), l2: dim(s.l, -.08) } : {}) }); } }, t)));
  const dim = (c, t) => '#' + [1, 3, 5].map(i => Math.round(parseInt(c.slice(i, i + 2), 16) * (1 + t)).toString(16).padStart(2, '0')).join('');
  const strong = h('input', { type: 'range', min: 0, max: 200, step: 5, 'aria-label': 'Texture strength', oninput: () => change({ k: +strong.value }) }), two = h('div', { class: 'bd-cols' }, colour('l2', 'Light turns into'), colour('d2', 'Dark turns into')), F = (t, ...c) => h('div', { class: 'bd-f' }, h('span', { class: 'set-label' }, t), ...c), fStrong = F('Texture strength', strong); let key = '';
  function fill() {
    const s = cur.s; for (const i of bench.querySelectorAll('input[type=color]')) if (i.k) i.value = s[i.k] || '#ffd633'; strong.value = s.k; fStrong.hidden = s.t === 'none'; two.hidden = s.g === 'off'; for (const [b, v] of [[tex, s.t], [fade, s.g]]) b.querySelectorAll('button').forEach(x => x.setAttribute('aria-pressed', String(x.dataset.v === v)));
    const k = [s.l, s.d, s.l2, s.d2, s.g].join(); if (k !== key) { key = k; clearTimeout(fill.t); fill.t = setTimeout(() => tex.querySelectorAll('button').forEach(b => paint(b.firstChild, { ...cur.s, t: b.dataset.v, k: 100 }, 96, 2)), 70); }
  }
  async function share() { const url = `${location.origin}/settings/board?b=${code(cur.s)}`; try { await navigator.clipboard.writeText(url); toast('Link copied. Whoever opens it can use your board.', 'ok'); } catch (e) { prompt('Your board as a link:', url); } }
  bench.append(h('div', { class: 'bs-h' }, h('h3', null, 'Your board'), h('div', { class: 'row' }, h('button', { type: 'button', class: 'button button-empty small', onclick: () => change(surprise()) }, 'Surprise me'), h('button', { type: 'button', class: 'button button-empty small', onclick: share }, 'Copy link'), h('button', { type: 'button', class: 'button button-empty small', onclick: drop }, 'Delete'))),
    F('Colours', h('div', { class: 'bd-cols' }, colour('l', 'Light squares'), colour('d', 'Dark squares'), colour('h', 'Last move'), h('button', { type: 'button', class: 'linkish', onclick: () => change({ l: cur.s.d, d: cur.s.l, l2: cur.s.d2, d2: cur.s.l2 }) }, 'Swap'))), F('Texture', tex), fStrong, F('Second colour', fade, two));
  function open() { bench.hidden = false; fill(); onEdit(bench); }

  el.append(h('h3', null, 'Your boards'), yours, bench, ...SHELVES.flatMap(([t, L]) => [h('h3', null, t), h('div', { class: 'bts' }, ...L.map(k => boardTile(k, SKINS[k], boardTitle(k), k === name, () => choose(k))))])); drawOwn();
  // a board somebody sent: shown at once, kept only if you say so
  const sent = decode(new URLSearchParams(location.search).get('b')); if (sent) { const was = [name, cur]; useBoard('custom', sent); const bar = h('div', { class: 'bs-gift' }, h('b', null, 'Somebody sent you this board'), h('div', { class: 'row' }, h('button', { type: 'button', class: 'button', onclick: () => { if (add(sent, false)) { bar.remove(); history.replaceState(null, '', '/settings/board'); } } }, 'Keep it'), h('button', { type: 'button', class: 'button button-empty', onclick: () => { bar.remove(); history.replaceState(null, '', '/settings/board'); if (was[1]) pickOwn(was[1]); else choose(was[0]); } }, 'No thanks'))); el.prepend(bar); }
  return el;
}
