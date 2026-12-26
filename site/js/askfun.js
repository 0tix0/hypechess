// Hypechess — one question, asked once: is this fun? The answer goes to the person who makes the site (AGPL-3.0-or-later)
// After a few games, when nothing is being played. Whoever closes it is never asked again.
import { h, bus, prefs, toast, liveGames } from './util.js';
import { api, ME } from './account.js';
const COUNT = /^(bot|game|clone|league|battle|train|review|puzzle|mode:)/, AFTER = 4;
export function startAsk() {
  if (prefs.get('askedFun', false)) return; let quiet = 0, timer = 0; const off = bus.on('did', w => { if (COUNT.test(w)) prefs.set('acts', prefs.get('acts', 0) + 1); });
  timer = setInterval(() => { if (ME.user && ME.user.role === 'admin') return; quiet = liveGames.n || document.hidden || document.querySelector('.modal-veil, .r-confirm') ? 0 : quiet + 1; if (quiet < 3 || prefs.get('acts', 0) < AFTER) return; clearInterval(timer); if (typeof off === 'function') off(); ask(); }, 4000);
}
function ask() {
  prefs.set('askedFun', true); let said = ''; const send = t => api('/message', { text: `[Fun: ${said}] ${t}`.trim(), page: location.pathname }).catch(() => {}), end = () => { box.remove(); }, body = h('div'), box = h('aside', { class: 'af', role: 'dialog', 'aria-label': 'A question' }, h('button', { type: 'button', class: 'af-x', 'aria-label': 'Close', onclick: () => { if (said) send(''); end(); } }, '×'), body);
  const more = yes => { said = yes ? 'yes' : 'no'; const t = h('textarea', { class: 'input', rows: 3, maxlength: 900, placeholder: yes ? 'What did you like most?' : 'What was boring, or confusing?', 'aria-label': 'Your answer' }); body.replaceChildren(h('b', null, yes ? 'Good! What did you like?' : 'Thank you for being honest. What was missing?'), t, h('button', { type: 'button', class: 'button', onclick: () => { send(t.value.trim()); end(); toast('Thank you. A real person reads this.', 'ok'); } }, 'Send')); if (!matchMedia('(pointer: coarse)').matches) t.focus(); };
  body.replaceChildren(h('b', null, 'Is this fun so far?'), h('p', null, 'One question, only once. It helps the one person who makes this.'), h('div', { class: 'af-b' }, h('button', { type: 'button', class: 'button', onclick: () => more(true) }, 'Yes'), h('button', { type: 'button', class: 'button button-empty', onclick: () => more(false) }, 'Not really'))); document.body.append(box);
}
