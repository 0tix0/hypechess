// Hypechess — sound settings. Simple first: how loud, what the pieces are made of, how a win sounds. Every single sound is one click further (AGPL-3.0-or-later)
import { h, prefs, toast } from './util.js';
import { MATERIALS, LICHESS, WINS, EVENTS, isMaterial, soundPrefs, setSound, setEvent, resetSound, setVolume, setFile, play, chord, babble } from './sound.js';
import { row, group, range, toggle, seg } from './rows.js';
const FEEL = [['Normal', { pitch: 0, bass: 0, bright: 100, room: 0 }], ['Deep', { pitch: -4, bass: 6, bright: 70, room: 0 }], ['Crisp', { pitch: 3, bass: -6, bright: 100, room: 0 }], ['Soft', { pitch: -1, bass: 2, bright: 35, room: 5 }], ['Hall', { pitch: -1, bass: 2, bright: 85, room: 55 }]];
export function soundPanel() {
  const root = h('div', { class: 'st-o' }), later = k => setTimeout(() => play(k), 240);
  const chips = (L, cur, f, label) => h('div', { class: 'chips', role: 'group', 'aria-label': label }, ...L.map(([k, t]) => h('button', { type: 'button', class: 'chip', 'aria-pressed': String(k === cur), onclick: () => { f(k); draw(); } }, t)));
  function one([k, name]) {
    const e = soundPrefs().ev[k] || {}, mat = isMaterial(k), file = h('input', { type: 'file', accept: 'audio/*', hidden: true, onchange: async () => { try { await setFile(k, file.files[0]); play(k); } catch (x) { toast(x.message, 'bad'); } draw(); } });
    const s = h('select', { class: 'select', 'aria-label': name + ' sound', onchange: () => { if (s.value === 'new') { file.click(); s.value = e.s || ''; return; } setEvent(k, { s: s.value }); later(k); } }, h('option', { value: '' }, mat ? 'Match the board' : 'Hypechess'), ...(mat ? MATERIALS : []).map(([v, t]) => h('option', { value: v }, t)), e.s === 'file' ? h('option', { value: 'file' }, 'Your file') : null, h('option', { value: 'new' }, 'Use my own file…'), h('option', { value: 'off' }, 'Off')); s.value = e.s || '';
    return h('div', { class: 'sp-row' }, h('button', { type: 'button', class: 'sp-play', 'aria-label': 'Play ' + name, onclick: () => play(k) }, '▶'), h('span', { class: 'sp-n' }, name), s, range(name + ' volume', e.v ?? 100, 0, 150, 5, '%', v => setEvent(k, { v }), () => play(k)), file);
  }
  function draw() {
    const C = soundPrefs(), feel = FEEL.find(([, f]) => Object.entries(f).every(([k, v]) => C[k] === v)), mat = MATERIALS.find(m => m[0] === document.documentElement.dataset.mat) || MATERIALS[1], open = root.querySelector('details')?.open; // stays as you left it when a choice redraws the page
    root.replaceChildren(
      group('Volume', row('All sounds', 'On this device', range('Volume', prefs.get('volume', 70), 0, 100, 5, '%', setVolume, () => play('move'))), row('Buttons and progress', 'Quiet knocks and notes when you press and finish things', toggle('Buttons and progress', prefs.get('uiSound', true), v => { prefs.set('uiSound', v); if (v) setTimeout(chord, 60); })), row('Voices', 'The Pawn, the Rook and the others mumble when they talk', toggle('Voices', prefs.get('voices', true), v => { prefs.set('voices', v); if (v) setTimeout(() => babble(5, { hz: 330 }), 60); }))),
      group('The pieces', h('p', { class: 'st-h' }, C.set === 'auto' ? `Each board sounds like what it is made of. Yours is ${mat[1].toLowerCase()}.` : 'The same sound on every board.'), chips([['auto', 'Match my board'], ...MATERIALS, ...LICHESS.slice(0, 1)], C.set, k => { setSound({ set: k }); later('move'); }, 'Sound of the pieces'),
        row('Tone', null, seg(FEEL.map(([t]) => [t, t]), feel && feel[0], t => { setSound(FEEL.find(f => f[0] === t)[1]); play('move'); }, 'Tone'))),
      group('When you win', chips(WINS, C.win, k => { setSound({ win: k }); later('win'); }, 'When you win')),
      group(null, h('details', { class: 'st-d', open: !!open }, h('summary', null, 'Every sound on its own'), ...EVENTS.slice(0, 13).map(one)), h('button', { type: 'button', class: 'linkish st-x', onclick: () => { resetSound(); draw(); later('move'); } }, 'Reset the sounds')));
  }
  draw(); return root;
}
