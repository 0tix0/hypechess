// hypechess — signing in, making an account, and the two ways back in: a link by email or the recovery code (AGPL-3.0-or-later)
import { CFG, ready as settings } from '../config.js';
import { h, toast, go, bus } from '../util.js';
import { ME, api, login, signup as create, recover, recoveryCode, reset } from '../account.js';

export const stays = true; // signing in does not draw this page again: what comes next is decided here
const nextOf = () => { const q = new URLSearchParams(location.search).get('next') || ''; return /^\/[^/\\]/.test(q) ? q : '/'; };
// what the server says when Lichess sends somebody back without an account (worker/src/auth.js)
const WHY = { cancelled: 'You cancelled on Lichess.', oauth: 'Lichess did not confirm that. Try again.', lichess: 'Lichess does not answer right now. Try again in a minute.', closed: 'This account is closed.', closedsignups: 'New accounts are closed right now.', limit: 'Too many accounts were made from your connection today. Try again tomorrow.', lichessoff: 'Signing in with Lichess is switched off.' };
const field = (label, ...x) => h('label', { class: 'field' }, h('span', null, label), ...x), input = o => h('input', { class: 'in', spellcheck: 'false', autocapitalize: 'off', required: true, ...o }), code = () => input({ autocomplete: 'off', placeholder: 'xxxxx-xxxxx-xxxxx-xxxxx', maxlength: 40 });
const nameRule = n => (/^[A-Za-z][A-Za-z0-9_-]{2,19}$/.test(n) ? '' : 'A name has 3 to 20 letters, numbers, _ or -, and starts with a letter.'), pwRule = p => (p.length < CFG.v.accounts.minPassword ? `Use at least ${CFG.v.accounts.minPassword} characters.` : '');
// act() returns a sentence when something is wrong. The button waits while the server works
function form(fields, word, act) {
  const err = h('p', { class: 'err', role: 'alert' }), b = h('button', { class: 'btn', type: 'submit' }, word);
  return h('form', { onsubmit: async e => { e.preventDefault(); if (b.disabled) return; err.textContent = ''; b.disabled = true; let bad = ''; try { bad = await act(); } catch (x) { bad = x.message; } b.disabled = false; if (bad) err.textContent = bad; } }, ...fields, err, b);
}
const box = (root, title, ...kids) => root.replaceChildren(h('section', { class: 'box narrow' }, h('h1', null, title), ...kids));

export async function render(root) {
  const next = nextOf(); await settings; const u = ME.user ? await (ME.ready || ME.user) : null; if (!root.isConnected) return; if (u && !u.guest) return go(next, true); // asked anew: the browser may remember a sign-in that has ended
  const e = new URLSearchParams(location.search).get('e'), name = input({ autocomplete: 'username', maxlength: 40 }), pw = input({ type: 'password', autocomplete: 'current-password' });
  box(root, 'Sign in', e && Object.hasOwn(WHY, e) ? h('p', { class: 'bad' }, WHY[e]) : null, form([field('Name', name), field('Password', pw)], 'Sign in', async () => { await login(name.value.trim(), pw.value); bus.emit('did', 'login'); go(next, true); }),
    h('p', { class: 'row', style: 'gap:18px;margin-top:18px' }, CFG.v.accounts.signups ? h('a', { href: '/signup' + location.search }, 'Create an account') : null, h('a', { href: '/recover' }, 'Forgot your password?'), CFG.v.accounts.lichessLogin ? h('a', { href: '/api/auth/lichess', 'data-out': '' }, 'Sign in with Lichess') : null), h('p', { class: 'dim small' }, 'You do not need an account. With one, your training follows you to your other devices.'));
  if (!matchMedia('(pointer: coarse)').matches) name.focus();
}
export async function signup(root) {
  const next = nextOf(); await settings; const u = ME.user ? await (ME.ready || ME.user) : null; if (!root.isConnected) return; if (u && !u.guest) return go(next, true); // asked anew: the browser may remember a sign-in that has ended
  if (!CFG.v.accounts.signups) return box(root, 'Create an account', h('p', null, 'New accounts are closed right now.'), h('p', null, h('a', { href: '/login' }, 'Sign in')));
  const name = input({ autocomplete: 'username', maxlength: 20 }), pw = input({ type: 'password', autocomplete: 'new-password' }), mail = input({ type: 'email', autocomplete: 'email', maxlength: 120, required: false });
  box(root, 'Create an account', form([field('Name', name), field(`Password, at least ${CFG.v.accounts.minPassword} characters`, pw), field('Email, only for a forgotten password (optional)', mail)], 'Create account', async () => {
    const n = name.value.trim(), p = pw.value, bad = nameRule(n) || pwRule(p); if (bad) return bad; await create(n, p, mail.value.trim()); bus.emit('did', 'signup');
    let c = null; try { c = await recoveryCode(p); } catch (x) { /* there is one in Settings as well */ } if (c) showCode(root, c, next); else go(next, true);
  }), h('p', { style: 'margin-top:18px' }, h('a', { href: '/login' + location.search }, 'I have an account')));
  if (!matchMedia('(pointer: coarse)').matches) name.focus();
}
// shown once, right after it is made
export function showCode(root, c, next) {
  const b = h('button', { class: 'btn plain', onclick: () => navigator.clipboard.writeText(c).then(() => { b.textContent = 'Copied'; }, () => getSelection().selectAllChildren(el)) }, 'Copy'), el = h('p', { class: 'n', style: 'font-size:20px;color:var(--clear);user-select:all' }, c);
  box(root, 'Your recovery code', h('p', null, 'If you forget your password, this code lets you set a new one. It is shown only now, so write it down.'), el, h('div', { class: 'row' }, b, h('button', { class: 'btn', onclick: () => go(next, true) }, 'I saved it')));
}
export async function recoverPage(root) {
  await settings; if (!root.isConnected) return; const who = input({ autocomplete: 'username', maxlength: 120 }), name = input({ autocomplete: 'username', maxlength: 40 }), c = code(), pw = input({ type: 'password', autocomplete: 'new-password' }), said = h('p', { class: 'good', role: 'status' });
  root.replaceChildren(h('div', { class: 'stack narrow' },
    h('section', { class: 'box' }, h('h1', null, 'Forgot your password'), h('p', null, 'If your account has an email, you get a link that works for 30 minutes.'), form([field('Name or email', who)], 'Send the link', async () => { said.textContent = ''; said.textContent = (await api('/auth/forgot', { who: who.value.trim() })).msg; }), said),
    h('section', { class: 'box' }, h('h2', null, 'Or use your recovery code'), form([field('Name', name), field('Recovery code', c), field('New password', pw)], 'Set new password', async () => {
      const bad = pwRule(pw.value) || (c.value.replace(/[^a-z0-9]/gi, '').length === 20 ? '' : 'The code has 20 letters and numbers.'); if (bad) return bad; await recover(name.value.trim(), c.value, pw.value); let fresh = null; try { fresh = await recoveryCode(pw.value); } catch (x) { /* Settings */ } if (fresh) showCode(root, fresh, '/'); else go('/', true); })),
    h('p', { class: 'dim' }, 'Neither works? Write to ', h('a', { href: 'mailto:contact@hypechess.pro' }, 'contact@hypechess.pro'), '. ', h('a', { href: '/login' }, 'Back to sign in'))));
}
// the link in the email: /reset/<token>
export async function resetPage(root, token = '') {
  await settings; if (!root.isConnected) return; if (!/^[A-Za-z0-9_-]{40,50}$/.test(token)) return box(root, 'New password', h('p', null, 'This link is not complete. Open it from the email again, or ask for a new one.'), h('p', null, h('a', { class: 'btn', href: '/recover' }, 'Send a new link')));
  const pw = input({ type: 'password', autocomplete: 'new-password' }), again = input({ type: 'password', autocomplete: 'new-password' });
  box(root, 'New password', form([field(`New password, at least ${CFG.v.accounts.minPassword} characters`, pw), field('The same again', again)], 'Set new password', async () => { const bad = pwRule(pw.value) || (pw.value === again.value ? '' : 'The two are not the same.'); if (bad) return bad; await reset(token, pw.value); toast('Your password is changed. You are signed in.'); go('/', true); })); pw.focus();
}
