// hypechess — link a player for Analysis and Train (AGPL-3.0-or-later)
import { h, toast, bus, prefs } from '../util.js';
import { setUser, loadUser, playerId, isLi, nameOf } from '../data.js';

export async function render(root) {
  const inp = h('input', { class: 'input', placeholder: 'username', autocomplete: 'off', spellcheck: 'false', 'aria-label': 'Username' });
  const site = h('select', { class: 'select', 'aria-label': 'Site' }, h('option', { value: 'cc' }, 'Chess.com'), h('option', { value: 'lc' }, 'Lichess')); site.value = prefs.get('site', 'cc') === 'lc' ? 'lc' : 'cc';
  const me = h('input', { type: 'checkbox', checked: !prefs.get('me', null) });
  const msg = h('p', { class: 'muted small', 'aria-live': 'polite' });
  const go = h('button', { class: 'button', type: 'submit' }, 'Get games');
  const form = h('form', { class: 'start-form' }, site, inp, go);
  form.onsubmit = async ev => {
    ev.preventDefault(); const id = playerId(inp.value, site.value), u = nameOf(id), st = isLi(id) ? 'lc' : 'cc'; if (!u) return inp.focus();
    go.disabled = true;
    if (me.checked) prefs.set('me', { site: st, user: u });
    setUser(st, u);
    try { await loadUser({ sync: true, onProgress: t => msg.textContent = t }); bus.emit('user'); bus.emit('rerender'); }
    catch (e) { toast(e.message, 'bad'); msg.textContent = e.message; go.disabled = false; }
  };
  const pgn = h('div'); // the same box as /analysis/import
  root.replaceChildren(h('div', { class: 'st2' },
    h('section', { class: 'box' }, h('h2', null, 'Your games'), form, h('label', { class: 'muted small chk' }, me, ' This is me'), msg),
    pgn));
  const { importPage } = await import('./review.js'); await importPage(pgn, false);
  inp.focus({ preventScroll: true });
}
