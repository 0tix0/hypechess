import { CFG, ready as cfgReady } from '../config.js';
// hypechess — sign in / create account (AGPL-3.0-or-later)
import { h, toast, go } from '../util.js';
import { ME, login, signup } from '../account.js';
import { F } from '../features.js';

export async function render(root, mode = 'in') {
  const q = new URLSearchParams(location.search), next = /^\/[^/]/.test(q.get('next') || '') ? q.get('next') : '/';
  if (ME.user) { go(next, true); return; }
  if (q.get('e')) toast({ oauth: 'Lichess sign-in expired. Try again.', cancelled: 'Lichess sign-in cancelled.', lichess: 'Lichess did not answer. Try again.', closed: 'That account is closed.', lichessoff: 'Lichess sign-in is switched off.' }[q.get('e')] || 'Sign-in failed', 'bad');
  const C = (await cfgReady, CFG.v), MIN = C.accounts.minPassword;
  const up = mode === 'up' && C.accounts.signups;
  const name = h('input', { class: 'input', autocomplete: 'username', placeholder: 'Username', required: true, maxlength: 20, spellcheck: 'false' });
  const pw = h('input', { class: 'input', type: 'password', autocomplete: up ? 'new-password' : 'current-password', placeholder: 'Password', required: true, minlength: MIN });
  const pw2 = h('input', { class: 'input', type: 'password', autocomplete: 'new-password', placeholder: 'Repeat password', minlength: MIN });
  const email = h('input', { class: 'input', type: 'email', autocomplete: 'email', placeholder: 'Email (optional, for password reset)' });
  const msg = h('p', { class: 'fb bad', 'aria-live': 'polite' });
  const btn = h('button', { class: 'button big', type: 'submit' }, up ? 'Create account' : 'Sign in');
  const form = h('form', { class: 'auth-form' }, name, pw, up ? pw2 : null, up && F.email ? email : null, msg, btn);
  form.onsubmit = async e => {
    e.preventDefault(); msg.textContent = '';
    const n = name.value.trim(), p = pw.value;
    if (up) {
      if (!/^[A-Za-z][A-Za-z0-9_-]{2,19}$/.test(n)) { msg.textContent = 'Username: 3–20 letters, numbers, _ or -, starting with a letter.'; return; }
      if (p.length < MIN) { msg.textContent = `Use at least ${MIN} characters.`; return; }
      if (p !== pw2.value) { msg.textContent = 'Passwords do not match.'; return; }
    }
    btn.disabled = true; btn.textContent = up ? 'Creating…' : 'Signing in…';
    try {
      if (up) await signup(n, p, F.email ? email.value.trim() : ''); else await login(n, p);
      toast(up ? 'Welcome to Hypechess' : 'Signed in', 'ok'); go(next, true);
    } catch (err) { msg.textContent = err.message; btn.disabled = false; btn.textContent = up ? 'Create account' : 'Sign in'; }
  };
  root.replaceChildren(h('div', { class: 'box auth' },
    h('h1', null, up ? 'Join Hypechess' : 'Log in'), next !== '/' ? h('p', { class: 'muted' }, up ? 'Create a free account to play, train and analyse.' : 'Log in to continue.') : null,
    F.lichessLogin && C.accounts.lichessLogin ? h('a', { class: 'button big lichess-btn', href: '/api/auth/lichess' }, 'Continue with Lichess') : null,
    F.lichessLogin && C.accounts.lichessLogin ? h('p', { class: 'muted small or' }, 'or') : null,
    mode === 'up' && !C.accounts.signups ? h('p', { class: 'alert' }, 'New sign-ups are closed right now.') : null,
    form,
    h('p', { class: 'small' }, up ? h('a', { href: '/login' + location.search }, 'Already have an account? Log in') : C.accounts.signups ? h('a', { href: '/signup' + location.search }, 'New here? Create a free account') : ''),
    !up && F.email ? h('p', { class: 'small' }, h('a', { href: '/forgot' }, 'Forgot password?')) : null,
    up ? h('p', { class: 'muted small' }, 'Free. Just a username and password. Your password is hashed in your browser before it is sent.') : null));
  name.focus();
}
