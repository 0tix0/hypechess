// hypechess — moderation dashboard (admins and mods) (AGPL-3.0-or-later)
// Queue of automatic flags and user reports, a player view with timing data and linked accounts, one-click
// actions with a reason, the audit log, and site health with free-plan usage.
import { h, fx, toast } from '../util.js';
import { api, ME, loadMe } from '../account.js';

const TABS = [['', 'Queue'], ['users', 'Users'], ['player', 'Player'], ['site', 'Site'], ['health', 'Health'], ['log', 'Audit log']];
const when = t => new Date(t).toLocaleString('en-GB', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' });

export async function render(root, tab = '', arg) {
  await (ME.ready || loadMe());
  if (!ME.user || (ME.user.role !== 'admin' && ME.user.role !== 'mod')) { root.replaceChildren(h('div', { class: 'box empty' }, h('h2', null, 'Moderators only'))); return; }
  const nav = h('div', { class: 'tabs' }, ...TABS.map(([k, t]) => h('a', { href: '#/admin' + (k ? '/' + k : ''), class: k === tab ? 'active' : '' }, t)));
  const body = h('div', { class: 'page admin' });
  root.replaceChildren(h('div', { class: 'page' }, nav, body));
  try {
    if (tab === 'player') await player(body, arg);
    else if (tab === 'health') await health(body);
    else if (tab === 'users') await usersTab(body);
    else if (tab === 'site') await siteTab(body);
    else if (tab === 'log') await log(body);
    else await queue(body);
  } catch (e) { body.replaceChildren(h('div', { class: 'box' }, h('p', { class: 'bad' }, e.message))); }
}

async function act(target, action, extra = {}) {
  const reason = extra.reason ?? prompt(`${action} ${target || ''}: reason (saved in the audit log)`);
  if (reason === null) return false;
  try { await api('/admin/action', { target, action, reason, ...extra }); toast('Done', 'ok'); return true; } catch (e) { toast(e.message, 'bad'); return false; }
}

async function queue(body) {
  const [{ reports }, o] = await Promise.all([api('/admin/reports'), api('/admin/overview')]);
  body.replaceChildren(
    h('div', { class: 'box' }, h('h1', null, 'Moderation'),
      h('div', { class: 'kpis' }, k('Open reports', o.openReports, o.openReports ? 'bad' : ''), k('Players', o.users), k('Active today', o.activeToday), k('Games today', o.gamesToday), k('New today', o.newUsers))),
    h('div', { class: 'box' }, h('h2', null, 'Queue'),
      reports.length ? h('div', { class: 'tbl' }, h('table', { class: 'slist' },
        h('thead', null, h('tr', null, ...['Score', 'Player', 'Why', 'Source', 'When', ''].map(x => h('th', null, x)))),
        h('tbody', null, ...reports.map(r => h('tr', null,
          h('td', { class: 'num' }, fx(r.score, 1)), h('td', null, h('a', { href: '#/admin/player/' + encodeURIComponent(r.name) }, r.name), r.marked ? h('span', { class: 'bad' }, ' marked') : ''),
          h('td', null, `${r.kind}: ${r.detail || ''}`), h('td', null, r.source), h('td', null, when(r.created_at)),
          h('td', null, h('div', { class: 'adm-actions' },
            h('button', { class: 'button small', onclick: () => location.hash = '#/admin/player/' + encodeURIComponent(r.name) }, 'Review'),
            h('button', { class: 'button small button-empty', onclick: async () => { if (await act(null, 'dismiss', { report: r.id })) render(body.parentNode.parentNode, ''); } }, 'Dismiss')))))))) :
        h('p', { class: 'muted' }, 'Nothing to review.')));
}

async function player(body, name) {
  const inp = h('input', { class: 'input', placeholder: 'Username', value: name || '' });
  const search = h('form', { class: 'row', onsubmit: e => { e.preventDefault(); if (inp.value.trim()) location.hash = '#/admin/player/' + encodeURIComponent(inp.value.trim()); } }, inp, h('button', { class: 'button', type: 'submit' }, 'Open'));
  if (!name) { body.replaceChildren(h('div', { class: 'box' }, h('h2', null, 'Find a player'), search)); return; }
  const d = await api('/admin/user/' + encodeURIComponent(name)), u = d.user;
  const refresh = () => player(body, name);
  const A = (label, action, cls = 'button-empty', extra) => h('button', { class: 'button small ' + cls, onclick: async () => { if (await act(u.name, action, extra)) refresh(); } }, label);
  // move-time histogram from rated games (server-measured think times, premoves excluded)
  const thinks = d.games.flatMap(g => (g.thinks || '').split(' ').map(Number).filter(x => x > 0));
  const bins = [0, 100, 200, 300, 500, 800, 1200, 2000, 3000, 99999], counts = bins.slice(1).map((b, i) => thinks.filter(x => x >= bins[i] && x < b).length), mx = Math.max(1, ...counts);
  const mean = thinks.length ? thinks.reduce((a, b) => a + b, 0) / thinks.length : 0, sd = thinks.length ? Math.sqrt(thinks.reduce((a, b) => a + (b - mean) ** 2, 0) / thinks.length) : 0;
  const isAdmin = ME.user.role === 'admin';
  body.replaceChildren(
    h('div', { class: 'box' }, search),
    h('div', { class: 'box' }, h('h1', null, u.name, ' ', h('span', { class: 'muted small' }, `${u.role}${u.marked ? ' · marked' : ''}${u.closed ? ' · closed' : ''}${u.banned_until ? ' · banned' + (u.banned_until === -1 ? '' : ' until ' + new Date(u.banned_until).toLocaleDateString('en-GB')) : ''}`)),
      u.ban_reason ? h('p', { class: 'alert' }, 'Ban reason: ' + u.ban_reason) : null,
      h('p', { class: 'muted small' }, `Joined ${when(u.created_at)} · ${u.lichess_id ? 'Lichess ' + u.lichess_id : 'password account'}${u.email ? ' · ' + u.email : ''}${u.chesscom ? ' · chess.com ' + u.chesscom : ''} · `, h('a', { href: '#/@/' + encodeURIComponent(u.name) }, 'public profile')),
      h('div', { class: 'kpis' }, ...d.ratings.map(r => k(r.pool === 'hyper' ? 'Hyperbullet' : 'Bullet', Math.round(r.r), '', `RD ${Math.round(r.rd)} · ${r.games} games`)),
        k('Move time', thinks.length ? Math.round(mean) + ' ms' : '—', '', thinks.length ? `spread ${(sd / (mean || 1)).toFixed(2)} (humans > 0.5)` : '')),
      h('div', { class: 'adm-actions' }, A('Note', 'note'), A('Warn', 'warn'), u.marked ? A('Unmark', 'unmark') : A('Mark (fair play)', 'mark', 'button-red'), A('Reset ratings', 'reset', 'button-red'),
        isAdmin ? (u.closed ? A('Reopen', 'reopen') : A('Close account', 'close', 'button-red')) : '',
        isAdmin ? A('Make mod', 'role', 'button-empty', { value: u.role === 'mod' ? 'user' : 'mod' }) : '',
        isAdmin ? h('button', { class: 'button small button-empty', onclick: async () => { const f = prompt('Flair id (e.g. founder, mod) or empty to remove', u.flair || ''); if (f === null) return; if (await act(u.name, 'flair', { value: f.trim(), reason: 'flair' })) refresh(); } }, 'Flair') : ''),
      h('div', { class: 'adm-actions', style: 'margin-top:8px' },
        u.banned_until ? A('Unban', 'unban') : h('button', { class: 'button small button-red', onclick: async () => { const d = prompt('Ban for how many days? 0 = permanent', '7'); if (d === null) return; if (await act(u.name, 'ban', { value: +d })) refresh(); } }, 'Ban'),
        h('button', { class: 'button small button-empty', onclick: async () => { if (await act(u.name, 'signout')) refresh(); } }, 'Sign out everywhere'),
        isAdmin ? h('button', { class: 'button small button-red', onclick: async () => { if (!confirm('Block every network this player used? New sign-ups and sign-ins from there will be refused.')) return; if (await act(u.name, 'ipban')) refresh(); } }, 'Ban network') : '',
        isAdmin ? h('button', { class: 'button small button-empty', onclick: async () => { const n = prompt('New username', u.name); if (!n || n === u.name) return; if (await act(u.name, 'rename', { value: n.trim() })) location.hash = '#/admin/player/' + encodeURIComponent(n.trim()); } }, 'Rename') : '',
        isAdmin ? h('button', { class: 'button small button-empty', onclick: async () => { const pool = prompt('Pool: hyper or bullet', 'hyper'); if (!pool) return; const v = prompt('New rating', '1500'); if (!v) return; if (await act(u.name, 'setrating', { pool, value: +v })) refresh(); } }, 'Set rating') : '',
        isAdmin ? h('button', { class: 'button small button-red', onclick: async () => { const c = prompt(`Delete ${u.name} and all their games forever? Type the username to confirm.`); if (!c) return; if (await act(u.name, 'delete', { value: c })) location.hash = '#/admin/users'; } }, 'Delete forever') : '')),
    h('div', { class: 'cols' },
      h('div', null,
        h('div', { class: 'box' }, h('h2', null, 'Move times'), h('div', { class: 'hist', title: '0–100 ms … 3 s+' }, ...counts.map(c => h('i', { style: `height:${(100 * c) / mx}%` }))), h('p', { class: 'muted small' }, '0.1s bins up to 3s+. A narrow spike with high accuracy is suspicious.')),
        h('div', { class: 'box' }, h('h2', null, 'Games'), h('div', { class: 'tbl' }, h('table', { class: 'slist' }, h('tbody', null, ...d.games.map(g => h('tr', null, h('td', null, when(g.created_at)), h('td', null, `Bot ${g.bot_r} · ${g.tc}s`),
          h('td', { class: g.result === 'win' ? 'good' : g.result === 'loss' ? 'bad' : '' }, g.result), h('td', { class: 'num' }, g.rated ? `${Math.round(g.r_before)}→${Math.round(g.r_after)}` : 'casual'),
          h('td', null, g.void ? 'void' : h('button', { class: 'button small button-empty', onclick: async () => { if (await act(u.name, 'void', { game: g.id })) refresh(); } }, 'Void'))))))))),
      h('div', null,
        h('div', { class: 'box' }, h('h2', null, 'Reports'), d.reports.length ? d.reports.map(r => h('p', null, h('b', null, r.kind), ` ${r.detail || ''} `, h('span', { class: 'muted small' }, `${r.source} · ${when(r.created_at)} · ${r.status}`))) : h('p', { class: 'muted' }, 'None.')),
        d.bannedNetworks && d.bannedNetworks.length ? h('div', { class: 'box' }, h('h2', null, 'Blocked networks'), ...d.bannedNetworks.map(n => h('p', null, n, ' ', h('button', { class: 'button small button-empty', onclick: async () => { if (await act(null, 'unipban', { value: n })) refresh(); } }, 'Unblock')))) : null,
        h('div', { class: 'box' }, h('h2', null, 'Same network'), d.linked.length ? h('div', { class: 'chips' }, ...d.linked.map(l => h('a', { class: 'chip', href: '#/admin/player/' + encodeURIComponent(l.name) }, l.name + (l.marked ? ' (marked)' : '')))) : h('p', { class: 'muted' }, 'No other accounts.')),
        h('div', { class: 'box' }, h('h2', null, 'Notes and actions'), ...d.notes.map(n => h('p', null, n.text, h('span', { class: 'muted small' }, ` · ${n.by}, ${when(n.at)}`))), ...d.actions.map(a => h('p', { class: 'small' }, h('b', null, a.action), ` ${a.reason || ''} `, h('span', { class: 'muted' }, `· ${a.by}, ${when(a.at)}`)))))));
}

async function health(body) {
  const o = await api('/admin/overview');
  const bar = (label, used, max) => { const p = Math.min(100, (100 * used) / max); return h('div', null, h('p', { class: 'small' }, `${label}: ${used.toLocaleString()} of ${max.toLocaleString()} a day (estimate)`), h('div', { class: 'tbar' }, h('i', { class: p > 40 ? 'hot' : '', style: `width:${p}%` }))); };
  const days = o.activity, mx = Math.max(1, ...days.map(d => d.n));
  body.replaceChildren(
    h('div', { class: 'box' }, h('h1', null, 'Site health'), h('div', { class: 'kpis' }, k('Players', o.users), k('Active today', o.activeToday), k('Games today', o.gamesToday), k('Rated today', o.ratedToday), k('New today', o.newUsers))),
    h('div', { class: 'box usage' }, h('h2', null, 'Free plan'), bar('Database writes', o.usage.d1Writes, o.usage.d1WritesLimit), bar('Game server requests', o.usage.doRequests, o.usage.doLimit), bar('API requests', o.usage.workerRequests, o.usage.workerLimit),
      h('p', { class: 'muted small' }, 'Limits reset at 02:00 Cairo time (00:00 UTC). If any bar stays above 40% for 3 days, move to Workers Paid ($5/month).')),
    h('div', { class: 'box' }, h('h2', null, 'Active players, last 14 days'), days.length ? h('div', { class: 'hist' }, ...days.map(d => h('i', { title: `${d.day}: ${d.n}`, style: `height:${(100 * d.n) / mx}%` }))) : h('p', { class: 'muted' }, 'No activity yet.')));
}
async function log(body) {
  const { log: L } = await api('/admin/audit');
  body.replaceChildren(h('div', { class: 'box' }, h('h1', null, 'Audit log'), L.length ? h('div', { class: 'tbl' }, h('table', { class: 'slist' }, h('tbody', null, ...L.map(a => h('tr', null, h('td', null, when(a.at)), h('td', null, a.actor), h('td', null, a.action), h('td', null, a.target || ''), h('td', null, a.reason || '')))))) : h('p', { class: 'muted' }, 'No actions yet.')));
}
async function usersTab(body) {
  const q = h('input', { class: 'input', placeholder: 'Name starts with…' });
  const f = h('select', { class: 'select' }, ...[['', 'Everyone'], ['staff', 'Staff'], ['banned', 'Banned'], ['marked', 'Marked'], ['closed', 'Closed']].map(([v, t]) => h('option', { value: v }, t)));
  const list = h('div', { class: 'tbl' });
  const load = async () => { const { users } = await api(`/admin/users?q=${encodeURIComponent(q.value.trim())}&f=${f.value}`);
    list.replaceChildren(h('table', { class: 'slist' }, h('thead', null, h('tr', null, ...['Player', 'Role', 'Status', 'Hyperbullet', 'Bullet', 'Games', 'Joined'].map(x => h('th', null, x)))),
      h('tbody', null, ...users.map(u => h('tr', { class: 'clickable', onclick: () => location.hash = '#/admin/player/' + encodeURIComponent(u.name) },
        h('td', null, u.flair ? h('img', { class: 'flair', src: `flair/${u.flair}.svg`, alt: '' }) : '', ' ', u.name), h('td', null, u.role),
        h('td', { class: u.banned_until || u.marked || u.closed ? 'bad' : '' }, [u.banned_until ? 'banned' : '', u.marked ? 'marked' : '', u.closed ? 'closed' : ''].filter(Boolean).join(', ') || 'ok'),
        h('td', { class: 'num' }, u.hyper ? Math.round(u.hyper) : '—'), h('td', { class: 'num' }, u.bullet ? Math.round(u.bullet) : '—'), h('td', { class: 'num' }, u.games), h('td', null, when(u.created_at))))))); };
  q.oninput = () => { clearTimeout(q.t); q.t = setTimeout(load, 250); }; f.onchange = load;
  body.replaceChildren(h('div', { class: 'box' }, h('h1', null, 'Users'), h('div', { class: 'row' }, q, f), list)); await load();
}
async function siteTab(body) {
  const me = await api('/me'); const site = me.site || {};
  const ann = h('input', { class: 'input', style: 'flex:1', value: site.announce || '', placeholder: 'Banner shown to everyone (empty = none)', maxlength: 300 });
  const maint = site.maintenance === 'on';
  body.replaceChildren(h('div', { class: 'box' }, h('h1', null, 'Site'),
    h('h3', null, 'Announcement'), h('div', { class: 'row' }, ann, h('button', { class: 'button', onclick: async () => { await act(null, 'announce', { value: ann.value.trim(), reason: 'announcement' }); } }, 'Save')),
    h('h3', null, 'Maintenance'), h('p', { class: 'muted small' }, 'Pauses new games (rated and casual on the server). Analysis and training keep working.'),
    h('button', { class: 'button ' + (maint ? '' : 'button-red'), onclick: async () => { if (await act(null, 'maintenance', { value: maint ? '' : 'on', reason: maint ? 'maintenance off' : 'maintenance on' })) siteTab(body); } }, maint ? 'Turn maintenance off' : 'Turn maintenance on')));
}
function k(label, v, cls = '', sub = '') { return h('div', { class: 'kpi ' + cls }, h('strong', null, String(v)), h('span', null, label), sub ? h('em', null, sub) : null); }
