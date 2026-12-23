// Hypechess — pick a board or make your own: texture, colours, fade, strength (AGPL-3.0-or-later)
import { h, prefs } from './util.js';
import { BOARDS, SKINS, fixBoard } from './themes.js';
import { TEXTURES, clean, paint, useBoard, useLook, LOOK } from './skin.js';
const thumb = skin => { const cv = h('canvas', { class: 'bd-th' }); paint(document.createElement('canvas'), skin, 512).then(f => { cv.width = 128; cv.height = 64; const c = cv.getContext('2d'); c.drawImage(f, 0, 0, 64, 64, 0, 0, 64, 64); c.drawImage(f, 384, 448, 64, 64, 64, 0, 64, 64); }); // a light square from one corner, a dark one from the other: a fade shows both its ends
  return cv; };
export function boardEditor() {
  let name = fixBoard(prefs.get('board', 'slate')), skin = clean(name === 'custom' ? prefs.get('skin', null) : SKINS[name] || SKINS.slate), raf = 0;
  const press = (box, v) => box.querySelectorAll('button').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.v === String(v))));
  const mine = h('button', { type: 'button', class: 'swatch', dataset: { v: 'custom' }, onclick: () => choose('custom') });
  const drawMine = () => mine.replaceChildren(thumb(prefs.get('skin', null) || skin), h('span', null, 'Your board'));
  const list = h('div', { class: 'swatches' }, ...BOARDS.map(([v, t]) => h('button', { type: 'button', class: 'swatch', dataset: { v }, onclick: () => choose(v) }, SKINS[v] ? thumb(SKINS[v]) : h('i', { class: 'sw-board', 'data-b': v }), h('span', null, t))), mine);
  function choose(v) { if (v === 'custom' && !prefs.get('skin', null)) prefs.set('skin', skin); name = v; prefs.set('board', v); if (v === 'custom') skin = clean(prefs.get('skin')); else if (SKINS[v]) skin = clean(SKINS[v]); useBoard(v); fill(); }
  // the first change turns the chosen board into "Your board"; the ready-made ones never change
  function change(p) { Object.assign(skin, p); skin = clean(skin); name = 'custom'; prefs.set('skin', skin); prefs.set('board', 'custom'); if (!raf) raf = requestAnimationFrame(() => { raf = 0; useBoard('custom', skin); }); fill(); }
  const tex = h('div', { class: 'bd-tex' }, ...TEXTURES.map(([v, t]) => h('button', { type: 'button', class: 'swatch', dataset: { v }, onclick: () => change({ t: v }) }, h('canvas', { class: 'bd-th', width: 128, height: 64 }), h('span', null, t))));
  const colour = (k, t) => { const i = h('input', { type: 'color', 'aria-label': t, oninput: () => change({ [k]: i.value }) }); i.k = k; return h('label', { class: 'bd-col' }, i, h('span', null, t)); };
  const cols = h('div', { class: 'bd-cols' }, colour('l', 'Light squares'), colour('d', 'Dark squares')), cols2 = h('div', { class: 'bd-cols' }, colour('l2', 'Light fades to'), colour('d2', 'Dark fades to'));
  const hl = colour('h', 'Last move');
  const fade = h('div', { class: 'seg seg-sm' }, ...[['off', 'Off'], ['line', 'Across'], ['round', 'From centre'], ['square', 'Each square']].map(([v, t]) => h('button', { type: 'button', dataset: { v }, onclick: () => {
    const p = { g: v }; if (v !== 'off' && skin.l2 === skin.l && skin.d2 === skin.d) Object.assign(p, { l2: shade(skin.l, -.10), d2: shade(skin.d, -.28) }); change(p); } }, t)));
  const shade = (c, t) => '#' + [1, 3, 5].map(i => Math.round(parseInt(c.slice(i, i + 2), 16) * (1 + t)).toString(16).padStart(2, '0')).join('');
  const range = (k, a, b, unit) => { const i = h('input', { type: 'range', min: a, max: b, step: 5, oninput: () => change({ [k]: +i.value }) }), o = h('b', null); i.show = () => { i.value = skin[k]; o.textContent = skin[k] + unit; }; return [i, h('div', { class: 'row' }, i, o)]; };
  const [kI, kRow] = range('k', 0, 200, '%'), [aI, aRow] = range('a', 0, 360, '°');
  const F = (t, ...c) => h('div', { class: 'bd-f' }, h('span', { class: 'set-label' }, t), ...c), fStrength = F('Texture strength', kRow), fAngle = F('Fade direction', aRow);
  let texKey = '';
  function fill() {
    press(list, name); press(tex, skin.t); press(fade, skin.g); drawMine();
    for (const i of el.querySelectorAll('input[type=color]')) if (i.k) i.value = skin[i.k] || '#ffd633'; kI.show(); aI.show();
    cols2.hidden = skin.g === 'off'; fAngle.hidden = skin.g !== 'line'; fStrength.hidden = skin.t === 'none';
    const key = [skin.l, skin.d, skin.l2, skin.d2, skin.g, skin.a].join(); if (key !== texKey) { texKey = key; clearTimeout(fill.t); fill.t = setTimeout(() => tex.querySelectorAll('button').forEach(b => { const t = thumb({ ...skin, t: b.dataset.v, k: 100 }); b.firstChild.replaceWith(t); }), 60); }
  }
  const el = h('div', { class: 'bd-ed' }, list, h('h3', null, 'Make your own'), F('Texture', tex), fStrength, F('Colours', cols), F('Fade', fade, cols2), fAngle, F('Highlight', h('div', { class: 'bd-cols' }, hl)));
  // everything around the squares
  const more = h('details', { class: 'bd-more' }); const draw = () => { const L = useLook(), sl = (t, k, a, b, u) => { const o = h('b', null, L[k] + u), i = h('input', { type: 'range', min: a, max: b, value: L[k], oninput: () => { o.textContent = i.value + u; useLook({ [k]: +i.value }); } }); return h('label', { class: 'sp-r' }, h('span', null, t), i, o); }, co = (t, k) => { const i = h('input', { type: 'color', value: L[k], 'aria-label': t, oninput: () => useLook({ [k]: i.value }) }); return h('label', { class: 'bd-col' }, i, h('span', null, t)); };
    const wasOpen = more.open; more.replaceChildren(h('summary', null, 'More: piece size, colours, move hints'), F('Shape', sl('Piece size', 'men', 70, 110, '%'), sl('Corners', 'r', 0, 30, ''), sl('Frame', 'frame', 0, 16, '')), F('Colours', h('div', { class: 'bd-cols' }, co('Premoves', 'pre'), co('Arrows', 'arrow'), co('Frame', 'frameC'))),
      F('Where a piece can go', h('div', { class: 'seg seg-sm' }, ...[['dot', 'Dots'], ['ring', 'Rings'], ['fill', 'Squares'], ['off', 'Nothing']].map(([v, t]) => h('button', { type: 'button', 'aria-pressed': String(L.dots === v), onclick: () => { useLook({ dots: v }); draw(); } }, t)))),
      h('label', { class: 'sp-c' }, h('input', { type: 'checkbox', checked: L.shadow, onchange: e => useLook({ shadow: e.target.checked }) }), 'Shadow under the pieces'), h('button', { type: 'button', class: 'button button-empty', onclick: () => { useLook({ ...LOOK }); draw(); } }, 'Back to normal')); more.open = wasOpen; }; draw(); el.append(more);
  fill(); return el;
}
