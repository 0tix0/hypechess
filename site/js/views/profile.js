// hypechess — Profile: you, your record vs bots, goal, flairs (AGPL-3.0-or-later)
import { h, fx, kv, prefs, toast, go } from '../util.js';
import { S } from '../data.js';
import { getStreak } from '../streak.js';
import { POOLS } from './lobby.js';
import { pickFile } from './home.js';
import { setUser } from '../data.js';
import { ME, loadMe, api, logout, changePassword, POOL_NAME, ratingText, setEmail } from '../account.js';
import { F } from '../features.js';

function accountBox() {
  const u = ME.user;
  if (!u) return h('div', { class: 'box' }, h('h2', null, 'Account'), h('p', null, 'Ratings, leaderboards, flairs and your streak on every device need a free account.'),
    h('div', { class: 'row' }, h('a', { class: 'button', href: '/login/up' }, 'Create account'), h('a', { class: 'button button-empty', href: '/login' }, 'Sign in')));
  const oldPw = h('input', { class: 'input', type: 'password', autocomplete: 'current-password', placeholder: 'Current password' });
  const newPw = h('input', { class: 'input', type: 'password', autocomplete: 'new-password', placeholder: 'New password (8+)' });
  return h('div', { class: 'box' }, h('h2', null, 'Account'),
    F.ratings && h('div', { class: 'kpis' }, ...['hyper', 'bullet'].map(p => { const r = u.ratings[p]; return h('a', { class: 'kpi', href: '/member/' + encodeURIComponent(u.name) }, h('strong', null, ratingText(r)), h('span', null, POOL_NAME[p]), h('em', null, `${r.games} rated games`)); })),
    u.marked ? h('p', { class: 'alert' }, 'Your account is marked for breaking fair-play rules. Your games are unrated.') : null,
    h('p', { class: 'muted small' }, `Signed in as ${u.name}${u.role !== 'user' ? ' · ' + u.role : ''}`),
    h('div', { class: 'row' }, u.lichess || !F.lichessLogin ? null : h('a', { class: 'button button-empty', href: '/api/auth/lichess' }, 'Link Lichess'),
      h('button', { class: 'button button-empty', onclick: async () => { await logout(); go('/'); } }, 'Sign out'),
      h('button', { class: 'button button-empty', onclick: async () => { await logout(true); go('/'); toast('Signed out everywhere', 'ok'); } }, 'Sign out everywhere')),
    F.email && (() => { const em = h('input', { class: 'input', type: 'email', placeholder: 'you@example.com', autocomplete: 'email' }), pw = h('input', { class: 'input', type: 'password', placeholder: 'Your password', autocomplete: 'current-password' });
      return h('details', null, h('summary', null, u.email ? 'Change email' : 'Add email (for password reset)'), h('div', { class: 'row' }, em, pw,
        h('button', { class: 'button', onclick: async () => { try { await setEmail(em.value.trim(), pw.value); pw.value = ''; toast('Email saved', 'ok'); loadMe(); } catch (e) { toast(e.message, 'bad'); } } }, 'Save'))); })(),
    h('details', null, h('summary', null, 'Change password'), h('div', { class: 'row' }, oldPw, newPw,
      h('button', { class: 'button', onclick: async () => { if (newPw.value.length < 8) return toast('Use 8+ characters', 'bad'); try { await changePassword(oldPw.value, newPw.value); toast('Password changed', 'ok'); oldPw.value = newPw.value = ''; } catch (e) { toast(e.message, 'bad'); } } }, 'Change'))),
    h('details', null, h('summary', null, 'Your data'), h('div', { class: 'row' },
      h('a', { class: 'button button-empty', href: '/api/account/export' }, 'Download my data'),
      h('button', { class: 'button button-red', onclick: async () => { const c = prompt(`Delete your account for good? Type ${u.name} to confirm.`); if (!c) return; try { await api('/account/delete', { confirm: c }); ME.user = null; go('/'); toast('Account deleted', 'ok'); } catch (e) { toast(e.message, 'bad'); } } }, 'Delete account'))));
}

const FLAIRS_ = [
  ['founder', 'Founder', 'Made Hypechess'],
  ['mod', 'Moderator', 'Keeps the site fair'],
];

export async function render(root) {
  await (ME.ready || loadMe());
  const q = new URLSearchParams(location.search);
  if (q.get('e')) toast({ oauth: 'Lichess sign-in expired. Try again.', cancelled: 'Lichess sign-in cancelled.', lichess: 'Lichess did not answer. Try again.', closed: 'That account is closed.' }[q.get('e')] || 'Sign-in failed', 'bad');
  const me = prefs.get('me', null), goal = prefs.get('goal', null);
  const games = await kv.get('botgames', []); const st = await getStreak();
  const rows = POOLS.map(p => { const l = games.filter(g => g.pool === p.id && g.res !== 'abort'); const w = l.filter(g => g.res === 'win').length, d = l.filter(g => g.res === 'draw').length;
    const acc = l.filter(g => g.acc != null); return { p, n: l.length, w, d, l: l.length - w - d, acc: acc.length ? acc.reduce((a, g) => a + g.acc, 0) / acc.length : null }; });
  const user = h('input', { class: 'input', value: me ? me.user : '', placeholder: 'chess.com username', autocomplete: 'off' });
  const target = h('input', { class: 'input', type: 'number', min: 400, max: 3500, step: 50, value: goal ? goal.target : '', placeholder: 'e.g. 2100', style: 'width:110px' });
  const gtc = h('select', { class: 'select' }, h('option', { value: '30' }, '30s'), h('option', { value: '60' }, '1+0'), h('option', { value: '15' }, '15s'), h('option', { value: '120' }, '2+0')); if (goal) gtc.value = goal.tc;
  const cur = me && S.user && S.user.toLowerCase() === me.user.toLowerCase() ? S.games.filter(g => String(g.tc) === (goal ? goal.tc : '30') && g.r).at(-1)?.r : null;
  root.replaceChildren(h('div', { class: 'page' },
    accountBox(),
    h('div', { class: 'box' }, h('h1', null, ME.user ? ME.user.name : me ? me.user : 'Profile'),
      h('div', { class: 'kpis' },
        h('div', { class: 'kpi' }, h('strong', null, st.current), h('span', null, 'Streak'), h('em', null, `best ${st.best}`)),
        h('div', { class: 'kpi' }, h('strong', null, games.filter(g => g.res !== 'abort').length), h('span', null, 'Games vs bots')),
        cur ? h('div', { class: 'kpi' }, h('strong', null, cur), h('span', null, 'chess.com rating'), h('em', null, goal ? `goal ${goal.target}` : '')) : null),
      h('p', { class: 'muted small' }, 'Streak and casual games are saved in this browser.')),
    h('div', { class: 'cols' },
      h('div', null,
        h('div', { class: 'box' }, h('h2', null, 'Record vs bots'),
          h('div', { class: 'tbl' }, h('table', { class: 'slist' }, h('thead', null, h('tr', null, h('th', null, ''), h('th', { class: 'num' }, 'Games'), h('th', { class: 'num' }, 'W · D · L'), h('th', { class: 'num' }, 'Accuracy'))),
            h('tbody', null, ...rows.map(r => h('tr', null, h('td', null, `${r.p.label} ${r.p.pool}`), h('td', { class: 'num' }, r.n), h('td', { class: 'num' }, `${r.w} · ${r.d} · ${r.l}`), h('td', { class: 'num' }, fx(r.acc, 0)))))))),
        h('div', { class: 'box' }, h('h2', null, 'Flairs'), h('div', { class: 'flairs' }, ...FLAIRS_.map(([f, n, d]) => h('figure', { class: ME.user && ME.user.flair === f ? '' : 'locked', title: d }, h('img', { src: `flair/${f}.svg`, alt: '' }), h('figcaption', null, n)))),
          h('p', { class: 'muted small' }, ME.user && ME.user.flair ? 'Your flair: ' + ME.user.flair : 'Flairs are earned or granted.'))),
      h('div', null,
        h('div', { class: 'box form' }, h('h2', null, 'Your chess.com'),
          h('label', null, 'Username', user),
          h('div', { class: 'row' }, h('button', { class: 'button', onclick: () => { const u = user.value.trim(); if (!u) return; prefs.set('me', { site: 'cc', user: u }); go('/u/' + encodeURIComponent(u)); } }, 'Save and analyse'),
            F.lichessImport ? h('button', { class: 'button button-empty', onclick: () => { setUser('li', 'imported'); pickFile(); } }, 'Import Lichess PGN') : null)),
        h('div', { class: 'box form' }, h('h2', null, 'Rating goal'),
          h('label', null, 'Target', target), h('label', null, 'Time control', gtc),
          h('button', { class: 'button', onclick: () => { const v = +target.value; if (!v) { prefs.set('goal', null); toast('Goal cleared'); return; } prefs.set('goal', { target: v, tc: gtc.value }); toast('Goal saved', 'ok'); } }, 'Save goal')),
        h('div', { class: 'box' }, h('h2', null, 'More'), h('div', { class: 'row' }, h('a', { class: 'button button-empty', href: '/settings' }, 'Settings'), h('a', { class: 'button button-empty', href: '/about' }, 'About')))))));
}
