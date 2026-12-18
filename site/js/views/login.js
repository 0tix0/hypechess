// hypechess — sign in / create account (AGPL-3.0-or-later)
import { h, toast } from '../util.js';
import { ME, login, signup, breached } from '../account.js';

export function render(root, mode = 'in') {
  if (ME.user) { location.hash = '#/profile'; return; }
  const up = mode === 'up';
  const name = h('input', { class: 'input', autocomplete: 'username', placeholder: 'Username', required: true, maxlength: 20, spellcheck: 'false' });
  const pw = h('input', { class: 'input', type: 'password', autocomplete: up ? 'new-password' : 'current-password', placeholder: 'Password', required: true, minlength: 8 });
  const pw2 = h('input', { class: 'input', type: 'password', autocomplete: 'new-password', placeholder: 'Repeat password', minlength: 8 });
  const email = h('input', { class: 'input', type: 'email', autocomplete: 'email', placeholder: 'Email (optional, for password reset)' });
  const owner = h('input', { class: 'input', type: 'password', autocomplete: 'off', placeholder: 'Owner code (only for the reserved owner name)' });
  const msg = h('p', { class: 'fb bad', 'aria-live': 'polite' });
  const go = h('button', { class: 'button big', type: 'submit' }, up ? 'Create account' : 'Sign in');
  const form = h('form', { class: 'auth-form' }, name, pw, up ? pw2 : null, up ? email : null, up ? h('details', { class: 'muted small' }, h('summary', null, 'Owner'), owner) : null, msg, go);
  form.onsubmit = async e => {
    e.preventDefault(); msg.textContent = '';
    const n = name.value.trim(), p = pw.value;
    if (up) {
      if (!/^[A-Za-z][A-Za-z0-9_-]{2,19}$/.test(n)) { msg.textContent = 'Username: 3–20 letters, numbers, _ or -, starting with a letter.'; return; }
      if (p.length < 8) { msg.textContent = 'Use at least 8 characters.'; return; }
      if (p !== pw2.value) { msg.textContent = 'Passwords do not match.'; return; }
      go.disabled = true; go.textContent = 'Checking…';
      if (await breached(p)) { msg.textContent = 'That password appears in known data leaks. Pick another one.'; go.disabled = false; go.textContent = 'Create account'; return; }
    }
    go.disabled = true; go.textContent = up ? 'Creating…' : 'Signing in…';
    try {
      if (up) await signup(n, p, email.value.trim(), owner.value.trim()); else await login(n, p);
      toast(up ? 'Welcome to hypechess' : 'Signed in', 'ok'); location.hash = '#/';
    } catch (err) { msg.textContent = err.message; go.disabled = false; go.textContent = up ? 'Create account' : 'Sign in'; }
  };
  root.replaceChildren(h('div', { class: 'box auth' },
    h('h1', null, up ? 'Create account' : 'Sign in'),
    h('a', { class: 'button big lichess-btn', href: '/api/auth/lichess' }, 'Continue with Lichess'),
    h('p', { class: 'muted small or' }, 'or'),
    form,
    h('p', { class: 'small' }, up ? h('a', { href: '#/login' }, 'Already have an account? Sign in') : h('a', { href: '#/login/up' }, 'New here? Create an account')),
    up ? h('p', { class: 'muted small' }, 'Free. Your password is hashed in your browser before it is sent. Ratings, streaks and leaderboards need an account.') : null));
  name.focus();
}
