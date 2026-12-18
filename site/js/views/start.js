// hypechess — start page: enter a username (AGPL-3.0-or-later)
import { h, toast, bus, prefs } from '../util.js';
import { setUser, loadUser } from '../data.js';
import { pickFile } from './home.js';

export function render(root) {
  const inp = h('input', { class: 'input big', placeholder: 'chess.com username', autocomplete: 'off', 'aria-label': 'chess.com username' });
  const full = h('input', { type: 'checkbox' });
  const msg = h('p', { class: 'muted small' });
  const go = h('button', { class: 'button big', type: 'submit' }, 'Analyse my hyperbullet');
  const form = h('form', { class: 'start-form' }, inp, go);
  form.onsubmit = async ev => {
    ev.preventDefault(); const u = inp.value.trim(); if (!u) return inp.focus();
    go.disabled = true; prefs.set('full:' + u.toLowerCase(), full.checked);
    setUser('cc', u);
    try { await loadUser({ sync: true, onProgress: t => msg.textContent = t }); bus.emit('user'); location.hash = '#/'; bus.emit('rerender'); }
    catch (e) { toast(e.message, 'bad'); msg.textContent = e.message; go.disabled = false; }
  };
  const pillar = (t, d, k) => h('div', { class: 'pillar' }, h('span', { class: 'pk' }, k), h('h3', null, t), h('p', null, d));
  root.replaceChildren(h('div', { class: 'page start' },
    h('section', { class: 'box start-hero' },
      h('h1', null, 'Your hyperbullet, X-rayed.'),
      h('p', { class: 'lede' }, 'hypechess reads your chess.com bullet games, finds the exact habits that cost you rating, and turns your own mistakes into training. Free, no sign-up.'),
      form, h('label', { class: 'muted small chk' }, full, ' Load my full history (slower; default is the last 3 months)'), msg,
      h('p', { class: 'muted small' }, 'Lichess or another site? ', h('a', { href: '#', onclick: e => { e.preventDefault(); setUser('li', 'imported'); pickFile(); } }, 'Import a PGN file'))),
    h('section', { class: 'pillars' },
      pillar('Your DNA', 'A playstyle card: speed, clock control, conversion, swindles, nerves. See what kind of bullet player you are.', '1'),
      pillar('Your leaks', 'Plain-English insights: where the rating actually goes — flagged wins, slow openings, blind premoves.', '2'),
      pillar('Your training', 'Replay your own blunders until they are automatic, replay lost games from the turning point, or play a clone of any player built from their real games.', '3'))));
  inp.focus();
}
