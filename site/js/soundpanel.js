// Hypechess — sound settings. Simple by default: pick a feel and a win sound. Everything else is under "Advanced" (AGPL-3.0-or-later)
import { h, prefs, toast } from './util.js';
import { MATERIALS, LICHESS, WINS, EVENTS, isMaterial, soundPrefs, setSound, setEvent, resetSound, setVolume, setFile, play } from './sound.js';
const FEEL = [['Normal', { pitch: 0, bass: 0, bright: 100, room: 0 }], ['Deep', { pitch: -4, bass: 6, bright: 70, room: 0 }], ['Crisp', { pitch: 3, bass: -6, bright: 100, room: 0 }], ['Soft', { pitch: -1, bass: 2, bright: 35, room: 5 }], ['Hall', { pitch: -1, bass: 2, bright: 85, room: 55 }]];
export function soundPanel(lichess = true) {
  const root = h('div', { class: 'sp' });
  const F = (t, help, ...c) => h('div', { class: 'bd-f' }, t ? h('span', { class: 'set-label' }, t) : null, ...c, help ? h('p', { class: 'set-help' }, help) : null);
  const seg = (L, cur, f) => h('div', { class: 'sp-ch' }, ...L.map(([k, t]) => h('button', { type: 'button', class: 'chip', 'aria-pressed': String(k === cur), onclick: () => { f(k); draw(); } }, t)));
  const range = (label, v, a, b, unit, f, k = 'move') => { const o = h('b', null, v + unit), i = h('input', { type: 'range', min: a, max: b, value: v, 'aria-label': label, oninput: () => { o.textContent = i.value + unit; f(+i.value); }, onchange: () => play(k) }); return h('label', { class: 'sp-r' }, h('span', null, label), i, o); };
  const check = (label, k) => h('label', { class: 'sp-c' }, h('input', { type: 'checkbox', checked: !!soundPrefs()[k], onchange: e => { setSound({ [k]: e.target.checked }); play('move'); } }), label);
  const later = k => setTimeout(() => play(k), 240);
  function row([k, name]) {
    const e = soundPrefs().ev[k] || {}, mat = isMaterial(k), file = h('input', { type: 'file', accept: 'audio/*', hidden: true, onchange: async () => { try { await setFile(k, file.files[0]); play(k); } catch (x) { toast(x.message, 'bad'); } draw(); } });
    const s = h('select', { class: 'select', 'aria-label': name + ' sound', onchange: () => { if (s.value === 'new') { file.click(); s.value = e.s || ''; return; } setEvent(k, { s: s.value }); later(k); } }, h('option', { value: '' }, mat ? 'Match the board' : 'Hypechess'), ...(mat ? MATERIALS : []).map(([v, t]) => h('option', { value: v }, t)), e.s === 'file' ? h('option', { value: 'file' }, 'Your file') : null, h('option', { value: 'new' }, 'Use my own file…'), h('option', { value: 'off' }, 'Off')); s.value = e.s || '';
    return h('div', { class: 'sp-row' }, h('button', { type: 'button', class: 'sp-play', 'aria-label': 'Play ' + name, onclick: () => play(k) }, '▶'), h('span', { class: 'sp-n' }, name), s, range('Volume', e.v ?? 100, 0, 150, '%', v => setEvent(k, { v }), k), range('Pitch', e.p || 0, -12, 12, '', p => setEvent(k, { p }), k));
  }
  function draw() {
    const C = soundPrefs(), feel = FEEL.find(([, f]) => Object.entries(f).every(([k, v]) => C[k] === v)), mat = MATERIALS.find(m => m[0] === document.documentElement.dataset.mat) || MATERIALS[5];
    const advOpen = root.querySelector('.sp-adv')?.open, eachOpen = root.querySelector('.sp-all')?.open;
    root.replaceChildren(
      range('Volume', prefs.get('volume', 70), 0, 100, '%', setVolume),
      F('Sound', C.set === 'auto' ? `Each board sounds like what it is made of — yours is ${mat[1].toLowerCase()}.` : 'The same sound on every board.', seg([['auto', 'Match my board'], ...MATERIALS, ...(lichess ? LICHESS : [])], C.set, k => { setSound({ set: k }); later('move'); })),
      F('Feel', null, seg(FEEL.map(([t]) => [t, t]), feel && feel[0], t => { setSound(FEEL.find(f => f[0] === t)[1]); play('move'); })),
      F('When you win', null, seg(WINS, C.win, k => { setSound({ win: k }); later('win'); })),
      h('details', { class: 'sp-adv', open: !!advOpen }, h('summary', null, 'Advanced'),
        F('Fine-tune the feel', null, range('Pitch', C.pitch, -12, 12, '', v => setSound({ pitch: v })), range('Weight', C.bass, -12, 12, '', v => setSound({ bass: v })), range('Brightness', C.bright, 0, 100, '%', v => setSound({ bright: v })), range('Room', C.room, 0, 100, '%', v => setSound({ room: v }))),
        F('Volume', null, range('Their moves', C.opp, 0, 100, '%', v => setSound({ opp: v }))),
        F(null, null, check('Each win in a row starts one step higher', 'climb'), check('Moves come from the side they land on', 'stereo'), check('Slightly different every time', 'vary')),
        F('Low-time warning', 'When it plays in a game.', seg([[3, '3s'], [5, '5s'], [10, '10s'], [20, '20s']], prefs.get('lowAt', 5), v => { prefs.set('lowAt', v); play('low'); })),
        h('details', { class: 'sp-all', open: !!eachOpen }, h('summary', null, 'Change each sound on its own'), ...EVENTS.map(row))),
      h('button', { type: 'button', class: 'button button-empty sp-reset', onclick: () => { resetSound(); prefs.set('lowAt', 5); draw(); later('move'); } }, 'Reset sounds'));
  }
  draw(); return root;
}
