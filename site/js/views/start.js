// hypechess — link a player for Analysis and Train (AGPL-3.0-or-later)
import { h, toast, bus, prefs } from '../util.js';
import { setUser, loadUser } from '../data.js';
import { pickFile } from './home.js';
import { F } from '../features.js';

export function render(root) {
  const inp = h('input', { class: 'input big', placeholder: 'chess.com username', autocomplete: 'off', spellcheck: 'false', 'aria-label': 'chess.com username' });
  const full = h('input', { type: 'checkbox' });
  const me = h('input', { type: 'checkbox', checked: !prefs.get('me', null) });
  const msg = h('p', { class: 'muted small', 'aria-live': 'polite' });
  const go = h('button', { class: 'button big', type: 'submit' }, 'Analyse');
  const form = h('form', { class: 'start-form' }, inp, go);
  form.onsubmit = async ev => {
    ev.preventDefault(); const u = inp.value.trim(); if (!u) return inp.focus();
    go.disabled = true; prefs.set('full:' + u.toLowerCase(), full.checked);
    if (me.checked) prefs.set('me', { site: 'cc', user: u });
    setUser('cc', u);
    try { await loadUser({ sync: true, onProgress: t => msg.textContent = t }); bus.emit('user'); bus.emit('rerender'); }
    catch (e) { toast(e.message, 'bad'); msg.textContent = e.message; go.disabled = false; }
  };
  root.replaceChildren(h('section', { class: 'box start-hero' },
    h('h1', null, 'Analyse your bullet games'),
    h('p', { class: 'lede' }, 'Accuracy, blunders, time trouble and flag rate from your chess.com games. Free, no sign-up.'),
    form,
    h('div', { class: 'row', style: 'justify-content:center;gap:18px' },
      h('label', { class: 'muted small chk' }, me, ' This is me'),
      h('label', { class: 'muted small chk' }, full, ' Full history (slower)')),
    msg,
    F.lichessImport && h('p', { class: 'muted small' }, 'Lichess? ', h('a', { href: '#', onclick: e => { e.preventDefault(); setUser('li', 'imported'); pickFile(); } }, 'Import a PGN file'))));
  inp.focus();
}
