// hypechess — sign in, create account, and the way back in without an email (AGPL-3.0-or-later)
import { CFG, ready as cfgReady } from '../config.js';
import { h, toast, go, bus } from '../util.js';
import { ME, login, signup, recover, recoveryCode } from '../account.js';
import { F } from '../features.js';
import { chord } from '../sound.js';

const nextOf = () => { const q = new URLSearchParams(location.search).get('next') || ''; return /^\/[^/\\]/.test(q) ? q : '/'; };
const field = (label, inp) => h('label', { class: 'af' }, h('span', null, label), inp), input = o => h('input', { class: 'who-i', spellcheck: 'false', autocapitalize: 'off', required: true, ...o });
// a form that says what is wrong next to its button and never leaves you waiting without a sign
function authForm(fields, word, work, act) {
  const msg = h('p', { class: 'fb bad', 'aria-live': 'polite' }), btn = h('button', { class: 'button big', type: 'submit' }, word), f = h('form', { class: 'auth-form' }, ...fields, msg, btn);
  f.onsubmit = async e => { e.preventDefault(); if (btn.disabled) return; msg.textContent = ''; btn.disabled = true; btn.textContent = work; try { const bad = await act(); if (bad) throw new Error(bad); } catch (x) { msg.textContent = x.message; btn.disabled = false; btn.textContent = word; } }; return f;
}
let fresh = null; // just signed up or recovered: { password, next }: the code is shown before anything else

export async function render(root, mode = 'in') {
  if (fresh) return codePage(root);
  const next = nextOf(); if (ME.user && !ME.user.guest) { go(next, true); return; }
  const C = (await cfgReady, CFG.v), MIN = C.accounts.minPassword, up = mode === 'up' && C.accounts.signups; if (fresh) return codePage(root);
  const name = input({ autocomplete: 'username', maxlength: 20 }), pw = input({ type: 'password', autocomplete: up ? 'new-password' : 'current-password', minlength: up ? MIN : 1 });
  const see = h('button', { type: 'button', class: 'af-see', onclick: () => { const t = pw.type === 'password'; pw.type = t ? 'text' : 'password'; see.textContent = t ? 'Hide' : 'Show'; } }, 'Show'), pwf = field(up ? `Password, at least ${MIN} characters` : 'Password', h('span', { class: 'af-w' }, pw, see));
  const form = authForm([field(up ? 'Pick a name' : 'Name', name), pwf], up ? 'Create account' : 'Log in', up ? 'Creating…' : 'Logging in…', async () => {
    const n = name.value.trim(), p = pw.value;
    if (up && !/^[A-Za-z][A-Za-z0-9_-]{2,19}$/.test(n)) return 'A name has 3 to 20 letters, numbers, _ or -, and starts with a letter.'; if (up && p.length < MIN) return `Use at least ${MIN} characters.`;
    if (up) { fresh = { password: p, next }; try { await signup(n, p, ''); } catch (e) { fresh = null; throw e; } bus.emit('did', 'signup'); codePage(root); } else { await login(n, p); bus.emit('did', 'login'); toast('Welcome back', 'ok'); go(next, true); }
  });
  root.replaceChildren(h('div', { class: 'panel auth' }, h('h1', null, up ? 'Create account' : 'Log in'), h('p', { class: 'cl-p' }, up ? 'Free. Your games, streak and training follow you to every device.' : ''),
    mode === 'up' && !C.accounts.signups ? h('p', { class: 'alert' }, 'New sign-ups are closed right now.') : null, form,
    h('div', { class: 'auth-l' }, up ? h('a', { href: '/login' + location.search }, 'I have an account') : C.accounts.signups ? h('a', { href: '/signup' + location.search }, 'Create a free account') : '', up ? '' : h('a', { href: '/recover' }, 'Forgot my password'))));
  if (!matchMedia('(pointer: coarse)').matches) name.focus();
}
// the code, shown once
async function codePage(root) {
  const { password, next } = fresh, box = h('div', { class: 'panel auth' }, h('div', { class: 'bl-prep' }, h('i', { class: 'wait-spin' }))); root.replaceChildren(box); const done = () => { fresh = null; go(next, true); };
  let code = fresh.code; try { code ||= fresh.code = await recoveryCode(password); } catch (e) { fresh = null; toast(e.message, 'bad'); return go(next, true); }
  chord(); showCode(box, code, h('button', { class: 'button big', onclick: done }, 'I saved it'), `Welcome, ${ME.user ? ME.user.name : ''}`);
}
export function showCode(box, code, btn = null, title = 'Your recovery code') {
  const copy = h('button', { class: 'button button-empty', type: 'button', onclick: async () => { try { await navigator.clipboard.writeText(code); copy.textContent = 'Copied'; } catch (e) { getSelection().selectAllChildren(el); } } }, 'Copy'), el = h('div', { class: 'rec-c' }, ...code.split('-').map(x => h('b', null, x)));
  box.replaceChildren(h('h1', null, title), h('p', { class: 'cl-p' }, 'This code is the only way back in if you forget your password. Keep it somewhere safe. It is shown once.'), el, h('div', { class: 'rec-b' }, copy, btn));
}
export function recoverPage(root) {
  if (fresh) return codePage(root);
  const name = input({ autocomplete: 'username', maxlength: 40 }), code = input({ autocomplete: 'off', placeholder: 'xxxxx-xxxxx-xxxxx-xxxxx', maxlength: 40 }), pw = input({ type: 'password', autocomplete: 'new-password' });
  const form = authForm([field('Name', name), field('Recovery code', code), field('New password', pw)], 'Set new password', 'Checking…', async () => {
    const MIN = CFG.v.accounts.minPassword; if (pw.value.length < MIN) return `Use at least ${MIN} characters.`; if (code.value.replace(/[^a-z0-9]/gi, '').length !== 20) return 'The code has 20 letters and numbers.';
    fresh = { password: pw.value, next: '/' }; try { await recover(name.value.trim(), code.value, pw.value); } catch (e) { fresh = null; throw e; } codePage(root); });
  root.replaceChildren(h('div', { class: 'panel auth' }, h('h1', null, 'Forgot your password'), h('p', { class: 'cl-p' }, 'Use the recovery code you got when you made your account.'), form, h('div', { class: 'auth-l' }, h('a', { href: '/login' }, 'Back to log in'), h('span', null, 'No code? Write to contact@hypechess.pro'))));
}
