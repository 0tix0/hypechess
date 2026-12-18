import { CFG } from '../config.js';
// hypechess — forgot password and set a new one (AGPL-3.0-or-later)
import { h, toast } from '../util.js';
import { forgotPassword, resetPassword } from '../account.js';

export function forgot(root) {
  const who = h('input', { class: 'input', placeholder: 'Username or email', autocomplete: 'username', required: true, spellcheck: 'false' });
  const msg = h('p', { class: 'fb', 'aria-live': 'polite' });
  const go = h('button', { class: 'button big', type: 'submit' }, 'Send reset link');
  const form = h('form', { class: 'auth-form' }, who, msg, go);
  form.onsubmit = async e => {
    e.preventDefault(); go.disabled = true; msg.className = 'fb'; msg.textContent = 'Sending…';
    try { const r = await forgotPassword(who.value.trim()); msg.className = 'fb good'; msg.textContent = r.msg; }
    catch (err) { msg.className = 'fb bad'; msg.textContent = err.message; go.disabled = false; }
  };
  root.replaceChildren(h('div', { class: 'box auth' }, h('h1', null, 'Forgot password'),
    h('p', { class: 'muted small' }, 'We email a link to the address on your account. No email on your account? Sign in with Lichess or ask on Discord @benthecreatord.'),
    form, h('p', { class: 'small' }, h('a', { href: '#/login' }, 'Back to sign in'))));
  who.focus();
}
export function render(root, token) {
  const pw = h('input', { class: 'input', type: 'password', autocomplete: 'new-password', placeholder: `New password (${CFG.v.accounts.minPassword}+ characters)`, required: true, minlength: CFG.v.accounts.minPassword });
  const pw2 = h('input', { class: 'input', type: 'password', autocomplete: 'new-password', placeholder: 'Repeat new password', required: true, minlength: CFG.v.accounts.minPassword });
  const msg = h('p', { class: 'fb bad', 'aria-live': 'polite' });
  const go = h('button', { class: 'button big', type: 'submit' }, 'Set new password');
  const form = h('form', { class: 'auth-form' }, pw, pw2, msg, go);
  form.onsubmit = async e => {
    e.preventDefault(); msg.textContent = '';
    const MIN = CFG.v.accounts.minPassword; if (pw.value.length < MIN) { msg.textContent = `Use at least ${MIN} characters.`; return; }
    if (pw.value !== pw2.value) { msg.textContent = 'Passwords do not match.'; return; }
    go.disabled = true; go.textContent = 'Saving…';
    try { await resetPassword(token || '', pw.value); toast('Password changed. You are signed in.', 'ok'); history.replaceState(null, '', '#/'); location.hash = '#/'; }
    catch (err) { msg.textContent = err.message; go.disabled = false; go.textContent = 'Set new password'; }
  };
  root.replaceChildren(h('div', { class: 'box auth' }, h('h1', null, 'New password'), form));
  pw.focus();
}
