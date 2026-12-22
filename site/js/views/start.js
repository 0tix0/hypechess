// hypechess — link a player for Analysis and Train (AGPL-3.0-or-later)
import { h, toast, bus, prefs } from '../util.js';
import { setUser, loadUser, playerId, isLi, nameOf } from '../data.js';
import { pickFile } from './home.js';
import { F } from '../features.js';

export function render(root) {
  const inp = h('input', { class: 'input big', placeholder: 'username', autocomplete: 'off', spellcheck: 'false', 'aria-label': 'Username' });
  const site = h('select', { class: 'select', 'aria-label': 'Site' }, h('option', { value: 'cc' }, 'Chess.com'), h('option', { value: 'lc' }, 'Lichess')); site.value = prefs.get('site', 'cc') === 'lc' ? 'lc' : 'cc';
  const full = h('input', { type: 'checkbox' });
  const me = h('input', { type: 'checkbox', checked: !prefs.get('me', null) });
  const msg = h('p', { class: 'muted small', 'aria-live': 'polite' });
  const go = h('button', { class: 'button big', type: 'submit' }, 'Analyse');
  const form = h('form', { class: 'start-form' }, site, inp, go);
  form.onsubmit = async ev => {
    ev.preventDefault(); const id = playerId(inp.value, site.value), u = nameOf(id), st = isLi(id) ? 'lc' : 'cc'; if (!u) return inp.focus();
    go.disabled = true; prefs.set('full:' + u.toLowerCase(), full.checked);
    if (me.checked) prefs.set('me', { site: st, user: u });
    setUser(st, u);
    try { await loadUser({ sync: true, onProgress: t => msg.textContent = t }); bus.emit('user'); bus.emit('rerender'); }
    catch (e) { toast(e.message, 'bad'); msg.textContent = e.message; go.disabled = false; }
  };
  root.replaceChildren(h('section', { class: 'box start-hero' },
    h('h1', null, 'Analyse your games'),
    h('p', { class: 'lede' }, 'Your chess.com or Lichess games: bullet, blitz and rapid. Accuracy, blunders, time trouble and flag rate.'),
    form,
    h('div', { class: 'row', style: 'justify-content:center;gap:18px' },
      h('label', { class: 'muted small chk' }, me, ' This is me'),
      ),
    msg,
    F.lichessImport && h('p', { class: 'muted small' }, 'Lichess? ', h('a', { href: '#', onclick: e => { e.preventDefault(); setUser('li', 'imported'); pickFile(); } }, 'Import a PGN file'))));
  inp.focus();
}
