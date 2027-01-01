// hypechess — settings: the board beside what you change, and your account below (AGPL-3.0-or-later)
import { h, prefs, toast, go } from '../util.js';
import { ME, loadMe, api, logout, changePassword, setEmail, recoveryCode } from '../account.js';
import { CFG } from '../config.js';
import { makeBoard } from '../board.js';
import { play } from '../sound.js';
import { myId, nameBox, setMyId } from '../who.js';
import { nameOf, isLi } from '../data.js';
import { showCode } from './login.js';

let undo = []; export const cleanup = () => undo.splice(0).forEach(f => f());
const row = (label, x, note) => h('div', { class: 'set' }, h('span', null, label, note ? h('span', { class: 'dim small', style: 'display:block' }, note) : null), x);
// one of a few; the first is what it is when nobody chose
function pick(k, list, label, then = () => {}) { const el = h('div', { class: 'pick', role: 'group', 'aria-label': label }), paint = () => { const now = prefs.get(k, list[0][0]); el.replaceChildren(...list.map(([v, t]) => h('button', { type: 'button', 'aria-pressed': String(v === now), onclick: () => { prefs.set(k, v); paint(); then(v); } }, t))); }; paint(); return el; }
const tick = (k, label, then = () => {}, on = prefs.get(k, true)) => h('input', { type: 'checkbox', checked: !!on && on !== 'off', 'aria-label': label, onchange: e => { prefs.set(k, e.target.checked); then(e.target.checked); } });

export async function render(root, part = '') {
  cleanup(); const boardEl = h('div', { class: 'board' }), D = document.documentElement.dataset; let cg = null;
  const build = () => { if (cg) cg.destroy(); boardEl.replaceChildren(); cg = makeBoard(boardEl, { fen: 'r1bqkbnr/pppp1ppp/2n5/4p3/4P3/5N2/PPPP1PPP/RNBQKB1R w KQkq - 2 3', viewOnly: true, lastMove: ['b8', 'c6'] }); }; build(); undo.push(() => cg.destroy());
  const show = (k, v) => { D[k] = v; }, volume = h('input', { type: 'range', min: 0, max: 100, step: 10, value: prefs.get('volume', 70), 'aria-label': 'Sound', onchange: () => { prefs.set('volume', +volume.value); play('move'); } }), account = h('section', { class: 'box', id: 'account' });
  const name = h('div'), drawName = () => name.replaceChildren(myId() ? row(nameOf(myId()), h('button', { class: 'btn plain', onclick: () => name.replaceChildren(nameBox({ button: 'Save', focus: true, pick: id => { setMyId(id); drawName(); } })) }, 'Change'), isLi(myId()) ? 'Lichess' : 'chess.com') : nameBox({ button: 'Save', pick: id => { setMyId(id); drawName(); } })); drawName();
  root.replaceChildren(h('div', { class: 'play' }, boardEl, h('div', { class: 'side' },
    h('section', { class: 'box' }, h('h1', null, 'Settings'), row('Theme', pick('theme', [['dark', 'Dark'], ['light', 'Light']], 'Theme', v => show('theme', v))), row('Board', pick('board', [['brown', 'Brown'], ['blue', 'Blue'], ['green', 'Green']], 'Board', v => show('board', v))), row('Pieces', pick('piece', [['cburnett', 'Standard'], ['merida', 'Merida']], 'Pieces', v => show('piece', v))),
      row('Coordinates', tick('coords', 'Coordinates', build)), row('Piece movement', pick('anim', [[80, 'Fast'], [0, 'None'], [200, 'Slow']], 'Piece movement', build)), row('Premoves', tick('premoves', 'Premoves')), row('Always promote to a queen', tick('autoQueen', 'Always promote to a queen')), row('Sound', volume)),
    h('section', { class: 'box' }, h('h2', null, 'Training'), name, row('Your bullet', pick('trainAt', [[null, 'Automatic'], [30, '30 sec'], [60, '1 min']], 'Your bullet')))), h('div', { style: 'grid-column:1/-1' }, account)));
  await (ME.user === undefined ? loadMe() : null); if (!root.isConnected) return; drawAccount(account); const e = new URLSearchParams(location.search); if (e.get('linked')) toast('Your Lichess account is linked.'); if (e.get('e') === 'taken') toast('This Lichess account belongs to somebody else here.', 'bad'); if (part === 'account') account.scrollIntoView();
}

const device = ua => { const os = /iPhone|iPad/.test(ua) ? 'iPhone or iPad' : /Android/.test(ua) ? 'Android' : /Windows/.test(ua) ? 'Windows' : /Mac OS/.test(ua) ? 'Mac' : /CrOS/.test(ua) ? 'Chromebook' : /Linux/.test(ua) ? 'Linux' : '', br = /Edg\//.test(ua) ? 'Edge' : /OPR\//.test(ua) ? 'Opera' : /Firefox\//.test(ua) ? 'Firefox' : /Chrome\//.test(ua) ? 'Chrome' : /Safari\//.test(ua) ? 'Safari' : 'A browser'; return br + (os ? ` on ${os}` : ''); };
function drawAccount(el) {
  const u = ME.user; if (!u || u.guest) return el.replaceChildren(h('h2', null, 'Account'), h('p', null, 'You are not signed in. Your training is kept in this browser; with an account it follows you to your other devices.'), h('div', { class: 'row' }, h('a', { class: 'btn', href: '/login?next=/settings' }, 'Sign in'), h('a', { class: 'btn plain', href: '/signup?next=/settings' }, 'Create an account')));
  const pw = (auto, label) => { const i = h('input', { class: 'in', type: 'password', autocomplete: auto, required: true }); return [i, h('label', { class: 'field' }, h('span', null, label), i)]; }, list = h('div', null, h('p', { class: 'dim' }, 'Getting your devices'));
  const form = (fields, word, act) => { const err = h('p', { class: 'err', role: 'alert' }), b = h('button', { class: 'btn', type: 'submit' }, word); return h('form', { style: 'max-width:380px', onsubmit: async e => { e.preventDefault(); err.textContent = ''; b.disabled = true; try { const bad = await act(e.target); if (bad) err.textContent = bad; } catch (x) { err.textContent = x.message; } b.disabled = false; } }, ...fields, err, b); }, fold = (t, x) => h('details', { class: 'fold' }, h('summary', null, t), x);
  const draw = async () => { try { const { rows } = await api('/account/devices'); list.replaceChildren(...rows.map(d => row(device(d.ua), d.here ? h('span', { class: 'dim' }, 'This one') : h('button', { class: 'btn plain', onclick: async () => { try { await api('/account/devices', { id: d.id }); draw(); } catch (e) { toast(e.message, 'bad'); } } }, 'Sign out'), 'Since ' + new Date(d.at).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric' })))); } catch (e) { list.replaceChildren(h('p', { class: 'err' }, e.message)); } }; draw();
  const [p0, f0] = pw('current-password', 'Current password'), [p1, f1] = pw('new-password', 'New password'), [p2, f2] = pw('new-password', 'The same again'), [m0, fm] = pw('current-password', 'Password'), mail = h('input', { class: 'in', type: 'email', autocomplete: 'email', maxlength: 120 }), [r0, fr] = pw('current-password', 'Password'), sure = h('input', { class: 'in', autocomplete: 'off', required: true });
  const out = all => async () => { try { await logout(all); go('/'); } catch (e) { toast(e.message, 'bad'); } };
  el.replaceChildren(...[h('div', { class: 'head' }, h('h2', null, u.name), h('div', { class: 'row end' }, h('button', { class: 'btn plain', onclick: out(false) }, 'Sign out'))),
    fold('Password', form([f0, f1, f2], 'Change password', async f => { const min = CFG.v.accounts.minPassword; if (p1.value.length < min) return `Use at least ${min} characters.`; if (p1.value !== p2.value) return 'The two are not the same.'; await changePassword(p0.value, p1.value); f.reset(); toast('Password changed. Your other devices are signed out.'); draw(); })),
    fold(u.email ? 'Email' : 'Email: none yet', form([h('p', { class: 'dim' }, 'Only used to send you a link when you forgot your password. Leave it empty to remove it.'), h('label', { class: 'field' }, h('span', null, 'Email'), mail), fm], 'Save email', async f => { await setEmail(mail.value.trim(), m0.value); u.email = !!mail.value.trim(); f.reset(); toast('Saved.'); })),
    fold('Recovery code', form([h('p', { class: 'dim' }, 'Lets you set a new password without an email. A new code replaces the old one.'), fr], 'Make a new code', async () => { const c = await recoveryCode(r0.value); showCode(el.closest('.play').parentNode, c, '/settings/account'); })),
    fold('Devices', h('div', null, list, h('button', { class: 'btn plain', style: 'margin-top:12px', onclick: out(true) }, 'Sign out everywhere'))),
    CFG.v.accounts.lichessLogin && !u.lichess ? fold('Lichess', h('a', { class: 'btn plain', href: '/api/auth/lichess', 'data-out': '' }, 'Link your Lichess account')) : null,
    fold('Your data', h('div', null, h('p', null, 'One file with everything the site keeps about you.'), h('a', { class: 'btn plain', href: '/api/account/export', 'data-out': '', download: 'hypechess-export.json' }, 'Download'))),
    fold('Delete the account', form([h('p', null, 'Your name, email, training and everything else kept about you is deleted at once. It cannot be brought back.'), h('label', { class: 'field' }, h('span', null, `Type ${u.name} to confirm`), sure)], 'Delete for good', async () => { if (sure.value.trim().toLowerCase() !== u.name.toLowerCase()) return 'That is not your name here.'; await api('/account/delete', { confirm: sure.value.trim() }); await loadMe(); go('/'); toast('Your account is deleted.'); }))].filter(Boolean));
  el.querySelector('details:last-child .btn').classList.add('red');
}
