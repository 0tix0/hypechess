// Hypechess — sound settings. Simple by default: pick a feel and a win sound. Everything else is under "Advanced" (AGPL-3.0-or-later)
import { h, prefs, toast } from './util.js';
import { MATERIALS, LICHESS, WINS, EVENTS, isMaterial, soundPrefs, setSound, setEvent, resetSound, setVolume, setFile, play, chord } from './sound.js';
const FEEL = [['Normal', { pitch: 0, bass: 0, bright: 100, room: 0 }], ['Deep', { pitch: -4, bass: 6, bright: 70, room: 0 }], ['Crisp', { pitch: 3, bass: -6, bright: 100, room: 0 }], ['Soft', { pitch: -1, bass: 2, bright: 35, room: 5 }], ['Hall', { pitch: -1, bass: 2, bright: 85, room: 55 }]];
export function soundPanel(lichess = true) {
  const root = h('div', { class: 'sp' });
  const F = (t, help, ...c) => h('div', { class: 'bd-f' }, t ? h('span', { class: 'set-label' }, t) : null, ...c, help ? h('p', { class: 'set-help' }, help) : null);
  const seg = (L, cur, f) => h('div', { class: 'sp-ch' }, ...L.map(([k, t]) => h('button', { type: 'button', class: 'chip', 'aria-pressed': String(k === cur), onclick: () => { f(k); draw(); } }, t)));
  const range = (label, v, a, b, unit, f, k = 'move') => { const o = h('b', null, v + unit), i = h('input', { type: 'range', min: a, max: b, value: v, 'aria-label': label, oninput: () => { o.textContent = i.value + unit; f(+i.value); }, onchange: () => play(k) }); return h('label', { class: 'sp-r' }, h('span', null, label), i, o); };
  const later = k => setTimeout(() => play(k), 240);
  function row([k, name]) {
    const e = soundPrefs().ev[k] || {}, mat = isMaterial(k), file = h('input', { type: 'file', accept: 'audio/*', hidden: true, onchange: async () => { try { await setFile(k, file.files[0]); play(k); } catch (x) { toast(x.message, 'bad'); } draw(); } });
    const s = h('select', { class: 'select', 'aria-label': name + ' sound', onchange: () => { if (s.value === 'new') { file.click(); s.value = e.s || ''; return; } setEvent(k, { s: s.value }); later(k); } }, h('option', { value: '' }, mat ? 'Match the board' : 'Hypechess'), ...(mat ? MATERIALS : []).map(([v, t]) => h('option', { value: v }, t)), e.s === 'file' ? h('option', { value: 'file' }, 'Your file') : null, h('option', { value: 'new' }, 'Use my own file…'), h('option', { value: 'off' }, 'Off')); s.value = e.s || '';
    return h('div', { class: 'sp-row' }, h('button', { type: 'button', class: 'sp-play', 'aria-label': 'Play ' + name, onclick: () => play(k) }, '▶'), h('span', { class: 'sp-n' }, name), s, range('Volume', e.v ?? 100, 0, 150, '%', v => setEvent(k, { v }), k));
  }
  function draw() {
    const C = soundPrefs(), feel = FEEL.find(([, f]) => Object.entries(f).every(([k, v]) => C[k] === v)), mat = MATERIALS.find(m => m[0] === document.documentElement.dataset.mat) || MATERIALS[5];
    const open = root.querySelector('details')?.open; // stays as you left it when a choice redraws the page
    root.replaceChildren(
      F('Volume', null, range('All sounds', prefs.get('volume', 70), 0, 100, '%', setVolume)),
      F('Sound', C.set === 'auto' ? `Each board sounds like what it is made of. Yours is ${mat[1].toLowerCase()}.` : null, seg([['auto', 'Match my board'], ...MATERIALS, ...(lichess ? LICHESS.slice(0, 1) : [])], C.set, k => { setSound({ set: k }); later('move'); })),
      F('When you win', null, seg(WINS, C.win, k => { setSound({ win: k }); later('win'); })),
      F('Buttons and progress', 'The quiet knocks and notes when you press, choose and finish things.', seg([[true, 'On'], [false, 'Off']], prefs.get('uiSound', true), v => { prefs.set('uiSound', v); if (v) setTimeout(chord, 60); })),
      h('details', { class: 'more', open: !!open }, h('summary', null, 'Advanced'),
        F('Tone', null, seg(FEEL.map(([t]) => [t, t]), feel && feel[0], t => { setSound(FEEL.find(f => f[0] === t)[1]); play('move'); })),
        F('Warn me when I have', null, seg([[3, '3 seconds'], [5, '5 seconds'], [10, '10 seconds'], [20, '20 seconds']], prefs.get('lowAt', 5), v => { prefs.set('lowAt', v); play('low'); })),
        F('Each sound', null, ...EVENTS.slice(0, 13).map(row)),
        h('button', { type: 'button', class: 'button button-empty', onclick: () => { resetSound(); prefs.set('lowAt', 5); draw(); later('move'); } }, 'Reset sounds')));
  }
  draw(); return root;
}
