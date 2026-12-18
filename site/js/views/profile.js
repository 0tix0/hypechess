// hypechess — Profile: you, your record vs bots, goal, flairs (AGPL-3.0-or-later)
import { h, fx, kv, prefs, toast } from '../util.js';
import { S } from '../data.js';
import { getStreak } from '../streak.js';
import { POOLS } from './lobby.js';
import { pickFile } from './home.js';
import { setUser } from '../data.js';

const FLAIRS = [
  ['founder', 'Founder', 'Made hypechess'],
  ['mod', 'Moderator', 'Keeps the site fair'],
];

export async function render(root) {
  const me = prefs.get('me', null), goal = prefs.get('goal', null);
  const games = await kv.get('botgames', []); const st = await getStreak();
  const rows = POOLS.map(p => { const l = games.filter(g => g.pool === p.id && g.res !== 'abort'); const w = l.filter(g => g.res === 'win').length, d = l.filter(g => g.res === 'draw').length;
    const acc = l.filter(g => g.acc != null); return { p, n: l.length, w, d, l: l.length - w - d, acc: acc.length ? acc.reduce((a, g) => a + g.acc, 0) / acc.length : null }; });
  const user = h('input', { class: 'input', value: me ? me.user : '', placeholder: 'chess.com username', autocomplete: 'off' });
  const target = h('input', { class: 'input', type: 'number', min: 400, max: 3500, step: 50, value: goal ? goal.target : '', placeholder: 'e.g. 2100', style: 'width:110px' });
  const gtc = h('select', { class: 'select' }, h('option', { value: '30' }, '30s'), h('option', { value: '60' }, '1+0'), h('option', { value: '15' }, '15s'), h('option', { value: '120' }, '2+0')); if (goal) gtc.value = goal.tc;
  const cur = me && S.user && S.user.toLowerCase() === me.user.toLowerCase() ? S.games.filter(g => String(g.tc) === (goal ? goal.tc : '30') && g.r).at(-1)?.r : null;
  root.replaceChildren(h('div', { class: 'page' },
    h('div', { class: 'box' }, h('h1', null, me ? me.user : 'Profile'),
      h('div', { class: 'kpis' },
        h('div', { class: 'kpi' }, h('strong', null, st.current), h('span', null, 'Streak'), h('em', null, `best ${st.best}`)),
        h('div', { class: 'kpi' }, h('strong', null, games.filter(g => g.res !== 'abort').length), h('span', null, 'Games vs bots')),
        cur ? h('div', { class: 'kpi' }, h('strong', null, cur), h('span', null, 'chess.com rating'), h('em', null, goal ? `goal ${goal.target}` : '')) : null),
      h('p', { class: 'muted small' }, 'hypechess accounts, ratings and leaderboards are coming. Until then your progress is saved in this browser.')),
    h('div', { class: 'cols' },
      h('div', null,
        h('div', { class: 'box' }, h('h2', null, 'Record vs bots'),
          h('div', { class: 'tbl' }, h('table', { class: 'slist' }, h('thead', null, h('tr', null, h('th', null, ''), h('th', { class: 'num' }, 'Games'), h('th', { class: 'num' }, 'W · D · L'), h('th', { class: 'num' }, 'Accuracy'))),
            h('tbody', null, ...rows.map(r => h('tr', null, h('td', null, `${r.p.label} ${r.p.pool}`), h('td', { class: 'num' }, r.n), h('td', { class: 'num' }, `${r.w} · ${r.d} · ${r.l}`), h('td', { class: 'num' }, fx(r.acc, 0)))))))),
        h('div', { class: 'box' }, h('h2', null, 'Flairs'), h('div', { class: 'flairs' }, ...FLAIRS.map(([f, n, d]) => h('figure', { class: 'locked', title: d }, h('img', { src: `flair/${f}.svg`, alt: '' }), h('figcaption', null, n)))),
          h('p', { class: 'muted small' }, 'Flairs are earned or granted once accounts open.'))),
      h('div', null,
        h('div', { class: 'box form' }, h('h2', null, 'Your chess.com'),
          h('label', null, 'Username', user),
          h('div', { class: 'row' }, h('button', { class: 'button', onclick: () => { const u = user.value.trim(); if (!u) return; prefs.set('me', { site: 'cc', user: u }); location.hash = '#/u/' + encodeURIComponent(u); } }, 'Save and analyse'),
            h('button', { class: 'button button-empty', onclick: () => { setUser('li', 'imported'); pickFile(); } }, 'Import Lichess PGN'))),
        h('div', { class: 'box form' }, h('h2', null, 'Rating goal'),
          h('label', null, 'Target', target), h('label', null, 'Time control', gtc),
          h('button', { class: 'button', onclick: () => { const v = +target.value; if (!v) { prefs.set('goal', null); toast('Goal cleared'); return; } prefs.set('goal', { target: v, tc: gtc.value }); toast('Goal saved', 'ok'); } }, 'Save goal')),
        h('div', { class: 'box' }, h('h2', null, 'More'), h('div', { class: 'row' }, h('a', { class: 'button button-empty', href: '#/settings' }, 'Settings'), h('a', { class: 'button button-empty', href: '#/playbook' }, 'Playbook'), h('a', { class: 'button button-empty', href: '#/about' }, 'About')))))));
}
