// hypechess — admin dashboard (admins and mods) (AGPL-3.0-or-later)
// Queue · Users (bulk actions) · Player · Games (live and replay) · Site control · Flairs · Health · Audit log (undo)
import { LOOK_V, OFFERED } from '../shared/config.js';
import { TCS } from '../shared/config.js';
import { flairSrc } from '../config.js';
import { h, fx, toast, go } from '../util.js';
import { api, ME, loadMe } from '../account.js';
import { makeBoard, col } from '../board.js';
import { Chess } from '../chesslib.js';
import { replay } from '../shared/replay.js';
import { BOARDS, PIECES } from '../themes.js';

const TABS = [['', 'Queue'], ['users', 'Users'], ['player', 'Player'], ['games', 'Games'], ['site', 'Site control'], ['flairs', 'Flairs'], ['health', 'Health'], ['log', 'Audit log']];
const when = t => (t ? new Date(t).toLocaleString('en-GB', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' }) : '—');
const TC = Object.fromEntries(Object.entries(TCS).map(([k, v]) => [k, v.label]));
let timers = [];
export function cleanup() { timers.forEach(clearInterval); timers = []; }

export async function render(root, tab = '', arg) {
  cleanup();
  await (ME.ready || loadMe());
  if (!ME.user || (ME.user.role !== 'admin' && ME.user.role !== 'mod')) { root.replaceChildren(h('div', { class: 'box empty' }, h('h2', null, 'Moderators only'))); return; }
  const isAdmin = ME.user.role === 'admin';
  const navTab = tab === 'game' ? 'games' : tab;
  const nav = h('div', { class: 'tabs' }, ...TABS.filter(([k]) => isAdmin || !['site', 'flairs'].includes(k)).map(([k, t]) => h('a', { href: '/admin' + (k ? '/' + k : ''), class: k === navTab ? 'active' : '' }, t)));
  const body = h('div', { class: 'page admin' }, h('div', { class: 'box loading' }, h('p', null, 'Loading…')));
  root.replaceChildren(h('div', { class: 'page' }, nav, body));
  try {
    const V = { users: usersTab, player, games: gamesTab, game: gameView, site: siteTab, flairs: flairsTab, health, log };
    await (V[tab] || queue)(body, arg, isAdmin);
  } catch (e) { body.replaceChildren(h('div', { class: 'box' }, h('p', { class: 'bad' }, e.message))); }
}
function k(label, v, cls = '', sub = '') { return h('div', { class: 'kpi ' + cls }, h('strong', null, String(v)), h('span', null, label), sub ? h('em', null, sub) : null); }
async function act(target, action, extra = {}) {
  const reason = extra.reason ?? prompt(`${action}${target ? ' ' + target : ''}: reason (saved in the audit log)`);
  if (reason === null) return false;
  try { await api('/admin/action', { target, action, reason, ...extra }); toast('Done', 'ok'); return true; } catch (e) { toast(e.message, 'bad'); return false; }
}

// ---------- Queue ----------
async function queue(body) {
  const [{ reports }, o] = await Promise.all([api('/admin/reports'), api('/admin/overview')]);
  body.replaceChildren(
    h('div', { class: 'box' }, h('h1', null, 'Moderation'),
      h('div', { class: 'kpis' }, k('Open reports', o.openReports, o.openReports ? 'bad' : ''), k('In games now', o.inGame), k('Active last hour', o.lastHour), k('Active today', o.activeToday), k('Games today', o.gamesToday), k('Players', o.users), k('New today', o.newUsers))),
    h('div', { class: 'box' }, h('h2', null, 'Queue'),
      reports.length ? h('div', { class: 'tbl' }, h('table', { class: 'slist' },
        h('thead', null, h('tr', null, ...['Score', 'Player', 'Why', 'Source', 'When', ''].map(x => h('th', null, x)))),
        h('tbody', null, ...reports.map(r => h('tr', null,
          h('td', { class: 'num' }, fx(r.score, 1)), h('td', null, h('a', { href: '/admin/player/' + encodeURIComponent(r.name) }, r.name), r.marked ? h('span', { class: 'bad' }, ' marked') : ''),
          h('td', null, `${r.kind}: ${r.detail || ''} `, r.game_id ? h('a', { href: '/admin/game/' + r.game_id }, 'game') : ''), h('td', null, r.source), h('td', null, when(r.created_at)),
          h('td', null, h('div', { class: 'adm-actions' },
            h('a', { class: 'button small', href: '/admin/player/' + encodeURIComponent(r.name) }, 'Review'),
            h('button', { class: 'button small button-empty', onclick: async () => { if (await act(null, 'dismiss', { report: r.id, reason: 'dismissed' })) queue(body); } }, 'Dismiss')))))))) :
        h('p', { class: 'muted' }, 'Nothing to review.')));
}

// ---------- Users (with bulk actions) ----------
async function usersTab(body, _a, isAdmin) {
  const q = h('input', { class: 'input', placeholder: 'Name starts with…' });
  const f = h('select', { class: 'select' }, ...[['', 'Everyone'], ['staff', 'Staff'], ['banned', 'Banned'], ['marked', 'Marked'], ['closed', 'Closed']].map(([v, t]) => h('option', { value: v }, t)));
  const list = h('div', { class: 'tbl' }); const sel = new Set();
  const count = h('span', { class: 'muted small' }, '0 selected');
  const sync = () => { count.textContent = sel.size + ' selected'; list.querySelectorAll('input[data-n]').forEach(c => { c.checked = sel.has(c.dataset.n); }); };
  const bulkAct = async (action, extra = {}) => {
    if (!sel.size) return toast('Select players first', 'bad');
    const reason = prompt(`${action} ${sel.size} players: reason (saved in the audit log)`); if (reason === null) return;
    let confirmText;
    if (action === 'delete') { confirmText = prompt(`Permanently delete ${sel.size} players and their games? Type DELETE ${sel.size} to confirm.`); if (!confirmText) return; }
    try { const r = await api('/admin/bulk', { action, targets: [...sel], reason, confirm: confirmText, ...extra }); toast(`Done: ${r.done}` + (r.failed.length ? ` · failed: ${r.failed.join('; ')}` : ''), r.failed.length ? 'bad' : 'ok'); sel.clear(); load(); } catch (e) { toast(e.message, 'bad'); }
  };
  const B = (t, a, cls = 'button-empty', extra) => h('button', { class: 'button small ' + cls, onclick: () => bulkAct(a, extra) }, t);
  const bar = h('div', { class: 'adm-actions' }, count,
    h('button', { class: 'button small button-red', onclick: () => { const d = prompt('Ban for how many days? 0 = permanent', '7'); if (d !== null) bulkAct('ban', { value: +d }); } }, 'Ban'),
    B('Unban', 'unban'), B('Mark', 'mark', 'button-red'), B('Unmark', 'unmark'), B('Sign out', 'signout'), B('Reset ratings', 'reset', 'button-red'),
    isAdmin ? B('Close', 'close', 'button-red') : '', isAdmin ? B('Reopen', 'reopen') : '', isAdmin ? B('Ban networks', 'ipban', 'button-red') : '', isAdmin ? B('Delete', 'delete', 'button-red') : '');
  const load = async () => {
    const { users } = await api(`/admin/users?q=${encodeURIComponent(q.value.trim())}&f=${f.value}`);
    const all = h('input', { type: 'checkbox', 'aria-label': 'Select all', onchange: e => { users.forEach(u => (e.target.checked ? sel.add(u.name) : sel.delete(u.name))); sync(); } });
    list.replaceChildren(h('table', { class: 'slist' }, h('thead', null, h('tr', null, h('th', null, all), ...['Player', 'Role', 'Status', 'Hyperbullet', 'Bullet', 'Games', 'Joined'].map(x => h('th', null, x)))),
      h('tbody', null, ...users.map(u => h('tr', null,
        h('td', null, h('input', { type: 'checkbox', dataset: { n: u.name }, onchange: e => { e.target.checked ? sel.add(u.name) : sel.delete(u.name); sync(); } })),
        h('td', null, h('a', { href: '/admin/player/' + encodeURIComponent(u.name) }, u.flair ? h('img', { class: 'flair', src: flairSrc(u.flair), alt: '' }) : '', ' ', u.name)), h('td', null, u.role),
        h('td', { class: u.banned_until || u.marked || u.closed ? 'bad' : '' }, [u.banned_until ? 'banned' : '', u.marked ? 'marked' : '', u.closed ? 'closed' : ''].filter(Boolean).join(', ') || 'ok'),
        h('td', { class: 'num' }, u.hyper ? Math.round(u.hyper) : '—'), h('td', { class: 'num' }, u.bullet ? Math.round(u.bullet) : '—'), h('td', { class: 'num' }, u.games), h('td', null, when(u.created_at)))))));
    sync();
  };
  q.oninput = () => { clearTimeout(q.t); q.t = setTimeout(load, 250); }; f.onchange = load;
  body.replaceChildren(h('div', { class: 'box' }, h('h1', null, 'Users'), h('div', { class: 'row' }, q, f), bar, list)); await load();
}

// ---------- Player ----------
async function player(body, name, isAdmin) {
  const inp = h('input', { class: 'input', placeholder: 'Username', value: name || '' });
  const search = h('form', { class: 'row', onsubmit: e => { e.preventDefault(); if (inp.value.trim()) go('/admin/player/' + encodeURIComponent(inp.value.trim())); } }, inp, h('button', { class: 'button', type: 'submit' }, 'Open'));
  if (!name) { body.replaceChildren(h('div', { class: 'box' }, h('h2', null, 'Find a player'), search)); return; }
  const d = await api('/admin/user/' + encodeURIComponent(name)), u = d.user;
  const refresh = () => player(body, name, isAdmin);
  const A = (label, action, cls = 'button-empty', extra) => h('button', { class: 'button small ' + cls, onclick: async () => { if (await act(u.name, action, extra)) refresh(); } }, label);
  const ask = (label, action, q, def, after) => h('button', { class: 'button small button-empty', onclick: async () => { const v = prompt(q, def ?? ''); if (v === null) return; if (await act(u.name, action, { value: v.trim() })) (after ? after(v.trim()) : refresh()); } }, label);
  const thinks = d.games.flatMap(g => (g.thinks || '').split(' ').map(Number).filter(x => x > 0));
  const bins = [0, 100, 200, 300, 500, 800, 1200, 2000, 3000, 99999], counts = bins.slice(1).map((b, i) => thinks.filter(x => x >= bins[i] && x < b).length), mx = Math.max(1, ...counts);
  const mean = thinks.length ? thinks.reduce((a, b) => a + b, 0) / thinks.length : 0, sd = thinks.length ? Math.sqrt(thinks.reduce((a, b) => a + (b - mean) ** 2, 0) / thinks.length) : 0;
  body.replaceChildren(
    h('div', { class: 'box' }, search),
    h('div', { class: 'box' }, h('h1', null, u.flair ? h('img', { class: 'flair', src: flairSrc(u.flair), alt: '' }) : '', ' ', u.name, ' ', h('span', { class: 'muted small' }, `${u.role}${u.marked ? ' · marked' : ''}${u.closed ? ' · closed' : ''}${u.banned_until ? ' · banned' + (u.banned_until === -1 ? '' : ' until ' + new Date(u.banned_until).toLocaleDateString('en-GB')) : ''}`)),
      u.ban_reason ? h('p', { class: 'alert' }, 'Ban reason: ' + u.ban_reason) : null,
      h('p', { class: 'muted small' }, `Joined ${when(u.created_at)} · ${u.lichess_id ? 'Lichess ' + u.lichess_id : 'password account'} · email ${u.email || 'none'} · chess.com ${u.chesscom || 'none'} · `, h('a', { href: '/member/' + encodeURIComponent(u.name) }, 'public profile')),
      h('div', { class: 'kpis' }, ...d.ratings.map(r => k(r.pool === 'hyper' ? 'Hyperbullet' : 'Bullet', Math.round(r.r), '', `RD ${Math.round(r.rd)} · ${r.games} games`)),
        k('Move time', thinks.length ? Math.round(mean) + ' ms' : '—', '', thinks.length ? `spread ${(sd / (mean || 1)).toFixed(2)} (humans > 0.5)` : '')),
      h('h3', null, 'Moderation'),
      h('div', { class: 'adm-actions' }, A('Note', 'note'), A('Warn', 'warn'), u.marked ? A('Unmark', 'unmark') : A('Mark (fair play)', 'mark', 'button-red'),
        u.banned_until ? A('Unban', 'unban') : h('button', { class: 'button small button-red', onclick: async () => { const dd = prompt('Ban for how many days? 0 = permanent', '7'); if (dd === null) return; if (await act(u.name, 'ban', { value: +dd })) refresh(); } }, 'Ban'),
        A('Sign out everywhere', 'signout'), A('Remove picture and bio', 'clearprofile'), A('Reset ratings', 'reset', 'button-red'),
        isAdmin ? h('button', { class: 'button small button-red', onclick: async () => { if (!confirm('Block every network this player used?')) return; if (await act(u.name, 'ipban')) refresh(); } }, 'Ban network') : ''),
      isAdmin ? h('h3', null, 'Edit') : null,
      isAdmin ? h('div', { class: 'adm-actions' },
        ask('Rename', 'rename', 'New username', u.name, v => { go('/admin/player/' + encodeURIComponent(v)); }),
        ask('Email', 'setemail', 'Email (empty to remove)', u.email || ''), ask('chess.com', 'setchesscom', 'chess.com username (empty to remove)', u.chesscom || ''),
        h('button', { class: 'button small button-empty', onclick: async () => { const pool = prompt('Pool: hyper or bullet', 'hyper'); if (!pool) return; const v = prompt('New rating', '1500'); if (!v) return; if (await act(u.name, 'setrating', { pool, value: +v })) refresh(); } }, 'Set rating'),
        ask('Flair', 'flair', 'Flair id (founder, mod or an uploaded one; empty removes)', u.flair || ''),
        A(u.role === 'mod' ? 'Remove mod' : 'Make mod', 'role', 'button-empty', { value: u.role === 'mod' ? 'user' : 'mod' }),
        u.closed ? A('Reopen', 'reopen') : A('Close account', 'close', 'button-red'),
        h('button', { class: 'button small button-red', onclick: async () => { const c = prompt(`Delete ${u.name} and all their games forever? Type the username to confirm.`); if (!c) return; if (await act(u.name, 'delete', { value: c })) go('/admin/users'); } }, 'Delete forever')) : null),
    h('div', { class: 'cols' },
      h('div', null,
        h('div', { class: 'box' }, h('h2', null, 'Move times'), h('div', { class: 'hist', title: '0–100 ms … 3 s+' }, ...counts.map(c => h('i', { style: `height:${(100 * c) / mx}%` }))), h('p', { class: 'muted small' }, '0.1s bins up to 3s+. A narrow spike with high accuracy is suspicious.')),
        h('div', { class: 'box' }, h('h2', null, 'Games'), h('div', { class: 'tbl' }, h('table', { class: 'slist' }, h('tbody', null, ...d.games.map(g => h('tr', null,
          h('td', null, h('a', { href: '/admin/game/' + g.id }, when(g.created_at))), h('td', null, `Bot ${g.bot_r} · ${TC[g.tc] || g.tc}`),
          h('td', { class: g.result === 'win' ? 'good' : g.result === 'loss' ? 'bad' : '' }, g.result), h('td', { class: 'num' }, g.rated ? `${Math.round(g.r_before)}→${Math.round(g.r_after)}` : 'casual'),
          h('td', null, g.void ? 'void' : h('button', { class: 'button small button-empty', onclick: async () => { if (await act(u.name, 'void', { game: g.id })) refresh(); } }, 'Void'))))))))),
      h('div', null,
        h('div', { class: 'box' }, h('h2', null, 'Reports'), d.reports.length ? d.reports.map(r => h('p', null, h('b', null, r.kind), ` ${r.detail || ''} `, h('span', { class: 'muted small' }, `${r.source} · ${when(r.created_at)} · ${r.status}`))) : h('p', { class: 'muted' }, 'None.')),
        d.bannedNetworks && d.bannedNetworks.length ? h('div', { class: 'box' }, h('h2', null, 'Blocked networks'), ...d.bannedNetworks.map(n => h('p', null, n, ' ', h('button', { class: 'button small button-empty', onclick: async () => { if (await act(null, 'unipban', { value: n })) refresh(); } }, 'Unblock')))) : null,
        h('div', { class: 'box' }, h('h2', null, 'Same network'), d.linked.length ? h('div', { class: 'chips' }, ...d.linked.map(l => h('a', { class: 'chip', href: '/admin/player/' + encodeURIComponent(l.name) }, l.name + (l.marked ? ' (marked)' : '')))) : h('p', { class: 'muted' }, 'No other accounts.')),
        h('div', { class: 'box' }, h('h2', null, 'Notes and actions'), ...d.notes.map(n => h('p', null, n.text, h('span', { class: 'muted small' }, ` · ${n.by}, ${when(n.at)}`))), ...d.actions.map(a => h('p', { class: 'small' }, h('b', null, a.action), ` ${a.reason || ''} `, h('span', { class: 'muted' }, `· ${a.by}, ${when(a.at)}`)))))));
}

// ---------- Games: live list and recent games ----------
async function gamesTab(body) {
  const live = h('div'), recent = h('div');
  const row = (g, isLive) => h('tr', { class: 'clickable', onclick: () => { go('/admin/game/' + g.id); } },
    h('td', null, g.name), h('td', null, `Bot ${g.bot_r} · ${TC[g.tc] || g.tc}`), h('td', null, g.rated ? 'rated' : 'casual'),
    h('td', null, isLive ? 'started ' + when(g.started_at) : `${g.result}${g.reason ? ' · ' + g.reason : ''}${g.void ? ' · void' : ''}`), h('td', null, isLive ? '' : when(g.created_at)));
  const load = async () => {
    const d = await api('/admin/games');
    live.replaceChildren(d.live.length ? h('div', { class: 'tbl' }, h('table', { class: 'slist' }, h('tbody', null, ...d.live.map(g => row(g, true))))) : h('p', { class: 'muted' }, 'No games right now.'));
    recent.replaceChildren(d.recent.length ? h('div', { class: 'tbl' }, h('table', { class: 'slist' }, h('tbody', null, ...d.recent.map(g => row(g, false))))) : h('p', { class: 'muted' }, 'No games yet.'));
  };
  body.replaceChildren(h('div', { class: 'box' }, h('h1', null, 'Games in progress'), live), h('div', { class: 'box' }, h('h2', null, 'Recent games'), recent));
  await load(); timers.push(setInterval(() => load().catch(() => {}), 5000));
}
// watch a live game or replay a finished one
async function gameView(body, id) {
  const boardEl = h('div', { class: 'cg-board-el' });
  const info = h('div'), moves = h('div', { class: 'moves' }), nav = h('div', { class: 'row navbtns' });
  body.replaceChildren(h('div', { class: 'play-grid' }, h('div', { class: 'board-wrap' }, boardEl), h('div', { class: 'box side' }, info, moves, nav)));
  const cg = makeBoard(boardEl, { viewOnly: true });
  let ply = -1, list = [], fens = [], last = '', oriented = false;
  const draw = () => {
    const i = Math.max(-1, Math.min(ply, list.length - 1)), mv = i >= 0 ? list[i] : null;
    cg.set({ fen: fens[i + 1], lastMove: mv ? [mv.from, mv.to] : undefined });
    moves.querySelectorAll('.mv').forEach((m, j) => m.classList.toggle('cur', j === i));
  };
  const show = (meta, colour, ucis, clocks, isLive) => {
    list = replay(Chess, ucis).list; fens = [new Chess().fen(), ...list.map(m => m.fen)];
    moves.replaceChildren();
    list.forEach((m, j) => { if (j % 2 === 0) moves.append(h('span', { class: 'mn' }, j / 2 + 1)); moves.append(h('span', { class: 'mv', onclick: () => { ply = j; draw(); } }, m.san, clocks && clocks[j] > 0 ? h('span', { class: 'tspent' }, fx(clocks[j] / 100, 1)) : '')); });
    if (list.length % 2 === 1) moves.append(h('span'));
    info.replaceChildren(h('h2', null, isLive ? 'Live game' : 'Game replay'), h('p', null, meta), h('p', { class: 'muted small' }, `${list.length} moves${isLive ? ' · updates every 2 seconds' : ' · ← → to step'}`));
    if (!oriented) { cg.set({ orientation: col(colour) }); oriented = true; }
    if (isLive || ply === -1 || ply >= list.length - 2) ply = list.length - 1;
    draw();
  };
  nav.append(...[['«', () => { ply = -1; }], ['‹', () => { ply = Math.max(-1, ply - 1); }], ['›', () => { ply = Math.min(list.length - 1, ply + 1); }], ['»', () => { ply = list.length - 1; }]].map(([t, f]) => h('button', { class: 'button button-empty', onclick: () => { f(); draw(); } }, t)));
  const load = async () => {
    const d = await api('/admin/game/' + id);
    if (d.game) { const g = d.game; cleanup(); if (g.moves === last) return; last = g.moves;
      show(`${g.name} (${g.colour === 'w' ? 'white' : 'black'}) vs Bot ${g.bot_r} · ${TC[g.tc] || g.tc} · ${g.rated ? 'rated' : 'casual'} · ${g.result} (${g.reason})${g.rated ? ` · ${Math.round(g.r_before)} → ${Math.round(g.r_after)}` : ''}${g.void ? ' · void' : ''}`,
        g.colour, (g.moves || '').split(' ').filter(Boolean), (g.clocks || '').split(' ').map(Number), false);
    } else if (d.live) { const L = d.live, key = L.moves.join(' ') + L.status; if (key === last) return; last = key;
      show(`Player (${L.me === 'w' ? 'white' : 'black'}) vs Bot ${L.botR} · ${TC[L.base] || L.base} · ${L.rated ? 'rated' : 'casual'} · ${L.status === 'over' ? L.result + ' (' + L.reason + ')' : 'in progress'}`, L.me, L.moves, null, L.status !== 'over');
      if (L.status === 'over') cleanup(); }
  };
  addEventListener('keydown', function keys(e) { if (!document.body.contains(boardEl)) { removeEventListener('keydown', keys); return; } if (e.key === 'ArrowLeft') { ply = Math.max(-1, ply - 1); draw(); } if (e.key === 'ArrowRight') { ply = Math.min(list.length - 1, ply + 1); draw(); } });
  await load(); timers.push(setInterval(() => load().catch(() => {}), 2000));
}

// ---------- Site control ----------
async function siteTab(body) {
  const [C, me] = await Promise.all([api('/admin/config'), api('/me')]);
  const site = me.site || {};
  const sec = (title, ...kids) => h('div', { class: 'box form site-sec' }, h('h2', null, title), ...kids);
  const row = (label, input, hint) => h('label', null, h('span', null, label, hint ? h('em', { class: 'muted small' }, ' ' + hint) : ''), input);
  const chk = v => h('input', { type: 'checkbox', checked: !!v });
  const num = (v, min, max) => h('input', { class: 'input', type: 'number', value: v, min, max, style: 'max-width:120px' });
  const txt = (v, max, ph) => h('input', { class: 'input', value: v || '', maxlength: max, placeholder: ph || '' });
  const pick = (opts, v) => { const s = h('select', { class: 'select' }, ...opts.map(([a, b]) => h('option', { value: a }, b))); s.value = v; return s; };
  const tcs = Object.fromEntries(OFFERED.map(t => [t, chk(C.play.timeControls[t])]));
  const rated = chk(C.play.rated);
  const botsBox = h('div', { class: 'bot-rows' });
  const botRow = b => { const r = num(b.r, 100, 3200), n = txt(b.name, 30, 'Name'); const el = h('div', { class: 'row' }, r, n, h('button', { class: 'button small button-empty', type: 'button', onclick: () => el.remove() }, 'Remove')); el.get = () => ({ r: +r.value, name: n.value.trim() }); return el; };
  C.play.bots.forEach(b => botsBox.append(botRow(b)));
  const signups = chk(C.accounts.signups), lichess = chk(C.accounts.lichessLogin), minPw = num(C.accounts.minPassword, 4, 64), startR = num(C.accounts.startRating, 400, 2500);
  const reserved = h('textarea', { class: 'input', rows: 4, placeholder: 'one username per line' }); reserved.value = C.accounts.reserved.join('\n');
  const R = C.ratings, farmH = num(R.farmHalfAfter, 1, 100), farmZ = num(R.farmZeroAfter, 1, 200), lbG = num(R.lbMinGames, 0, 1000), lbRd = num(R.lbMaxRd, 45, 350), lbD = num(R.lbActiveDays, 1, 365), range = num(R.ratedRange, 100, 3000);
  const L = C.look, board = pick(BOARDS, L.board), piece = pick(PIECES, L.piece), sname = txt(L.siteName, 30), tag = txt(L.tagline, 120), foot = txt(L.footer, 200, 'Extra footer text');
  const ann = txt(site.announce || '', 300, 'Banner shown to everyone now (empty = none)');
  const maint = site.maintenance === 'on';
  const schedBox = h('div');
  const toLocal = t => (t ? new Date(t - new Date().getTimezoneOffset() * 60e3).toISOString().slice(0, 16) : '');
  const schedRow = x => { const t = txt(x.text, 300, 'Announcement'), a = h('input', { class: 'input', type: 'datetime-local', value: toLocal(x.from) }), b = h('input', { class: 'input', type: 'datetime-local', value: toLocal(x.to) });
    const el = h('div', { class: 'row' }, t, 'from', a, 'to', b, h('button', { class: 'button small button-empty', type: 'button', onclick: () => el.remove() }, 'Remove'));
    el.get = () => ({ text: t.value.trim(), from: a.value ? new Date(a.value).getTime() : 0, to: b.value ? new Date(b.value).getTime() : 0 }); return el; };
  C.content.scheduled.forEach(x => schedBox.append(schedRow(x)));
  const daily = txt(C.content.dailyClone, 30, 'chess.com username'), about = h('textarea', { class: 'input', rows: 6, placeholder: 'Shown at the top of the About page. Blank line = new paragraph.' }); about.value = C.content.about;
  const S = C.safety, lpa = num(S.loginPerAccount, 3, 50), lpi = num(S.loginPerIp, 5, 500), spi = num(S.signupsPerIp, 1, 100), fpi = num(S.forgotPerIp, 1, 100),
    cv = h('input', { class: 'input', type: 'number', value: S.flagTimingCv, min: 0.05, max: 0.9, step: 0.05, style: 'max-width:120px' }), gap = num(S.flagUpsetGap, 100, 2000), vel = num(S.flagVelocity, 100, 2000);
  const save = h('button', { class: 'button big' }, 'Save all settings');
  save.onclick = async () => {
    const cfg = {
      play: { timeControls: Object.fromEntries(Object.entries(tcs).map(([t, c]) => [t, c.checked])), rated: rated.checked, bots: [...botsBox.children].map(e => e.get()) },
      accounts: { signups: signups.checked, lichessLogin: lichess.checked, minPassword: +minPw.value, startRating: +startR.value, reserved: reserved.value.split(/\s+/).filter(Boolean) },
      ratings: { farmHalfAfter: +farmH.value, farmZeroAfter: +farmZ.value, lbMinGames: +lbG.value, lbMaxRd: +lbRd.value, lbActiveDays: +lbD.value, ratedRange: +range.value },
      look: { v: LOOK_V, board: board.value, piece: piece.value, siteName: sname.value, tagline: tag.value, footer: foot.value },
      content: { scheduled: [...schedBox.children].map(e => e.get()), dailyClone: daily.value.trim(), about: about.value },
      safety: { loginPerAccount: +lpa.value, loginPerIp: +lpi.value, signupsPerIp: +spi.value, forgotPerIp: +fpi.value, flagTimingCv: +cv.value, flagUpsetGap: +gap.value, flagVelocity: +vel.value },
    };
    save.disabled = true;
    try {
      await api('/admin/config', { config: cfg, reason: 'site settings' });
      if ((site.announce || '') !== ann.value.trim()) await api('/admin/action', { action: 'announce', value: ann.value.trim(), reason: 'announcement' });
      toast('Saved. Live for everyone within 30 seconds.', 'ok'); siteTab(body);
    } catch (e) { toast(e.message, 'bad'); save.disabled = false; }
  };
  body.replaceChildren(
    h('div', { class: 'box' }, h('h1', null, 'Site control'), h('p', { class: 'muted small' }, 'Every change is logged and can be undone from the Audit log.'),
      h('div', { class: 'row' }, h('button', { class: 'button ' + (maint ? '' : 'button-red'), onclick: async () => { if (await act(null, 'maintenance', { value: maint ? '' : 'on', reason: maint ? 'maintenance off' : 'maintenance on' })) siteTab(body); } }, maint ? 'Maintenance is ON: turn off' : 'Turn maintenance on'),
        h('span', { class: 'muted small' }, 'Pauses new games. Analysis and training keep working.'))),
    sec('Play', h('p', null, 'Time controls: ', ...Object.keys(TCS).map(t => h('label', { class: 'chk' }, tcs[t], ' ' + TC[t] + ' '))), row('Rated games', rated),
      h('h3', null, 'Bots'), h('p', { class: 'muted small' }, 'Rating sets the strength; the name is what players see.'), botsBox, h('button', { class: 'button small button-empty', type: 'button', onclick: () => botsBox.append(botRow({ r: 1500, name: '' })) }, 'Add bot')),
    sec('Accounts', row('New sign-ups open', signups), row('Sign in with Lichess', lichess), row('Minimum password length', minPw), row('Starting rating', startR, 'for new players'), row('Reserved usernames', reserved)),
    sec('Ratings', row('Half rating gain after', farmH, 'games vs the same bot per day'), row('No rating gain after', farmZ, 'games vs the same bot per day'), row('Rated vs bots within', range, 'rating points'),
      h('h3', null, 'Leaderboards'), row('Minimum rated games', lbG), row('Maximum rating deviation', lbRd, 'lower = more settled'), row('Played within (days)', lbD)),
    sec('Look', row('Default board', board, 'for visitors who have not picked one'), row('Default pieces', piece), row('Site name', sname), row('Tagline', tag), row('Footer text', foot)),
    sec('Content', row('Announcement now', ann), h('h3', null, 'Scheduled announcements'), schedBox, h('button', { class: 'button small button-empty', type: 'button', onclick: () => schedBox.append(schedRow({ text: '', from: Date.now(), to: Date.now() + 864e5 })) }, 'Add scheduled'),
      row('Daily clone player', daily), row('About page text', about)),
    sec('Safety', row('Sign-in tries per account', lpa, 'per 15 min'), row('Sign-in tries per network', lpi, 'per hour'), row('Sign-ups per network', spi, 'per day'), row('Reset emails per network', fpi, 'per hour'),
      h('h3', null, 'Cheat flags'), row('Move-time regularity', cv, 'flag below this spread (0.25 default)'), row('Upset gap', gap, 'flag wins vs bots this much higher'), row('Rating jump in 24h', vel)),
    h('div', { class: 'box' }, save));
}

// ---------- Flairs ----------
async function flairsTab(body) {
  const { flairs } = await api('/admin/flairs');
  const id = h('input', { class: 'input', placeholder: 'id, e.g. clone-slayer', maxlength: 30 }), name = h('input', { class: 'input', placeholder: 'Name, e.g. Clone Slayer', maxlength: 40 });
  const file = h('input', { type: 'file', accept: 'image/svg+xml,image/png,image/webp' });
  const up = h('button', { class: 'button' }, 'Upload');
  up.onclick = async () => {
    const f = file.files[0]; if (!f) return toast('Pick an image', 'bad'); if (f.size > 200000) return toast('200 KB max', 'bad');
    const data = await new Promise(r => { const fr = new FileReader(); fr.onload = () => r(String(fr.result).split(',')[1]); fr.readAsDataURL(f); });
    try { await api('/admin/flair', { id: id.value.trim().toLowerCase(), name: name.value.trim(), mime: f.type, data }); toast('Flair uploaded', 'ok'); flairsTab(body); } catch (e) { toast(e.message, 'bad'); }
  };
  const builtIn = [['founder', 'Founder'], ['mod', 'Moderator']];
  body.replaceChildren(
    h('div', { class: 'box' }, h('h1', null, 'Flairs'), h('p', { class: 'muted small' }, 'Give a flair from a player\'s page (Edit → Flair). SVG, PNG or WebP, 200 KB max; square works best.'),
      h('div', { class: 'flairs' }, ...builtIn.map(([i, n]) => h('figure', null, h('img', { src: flairSrc(i), alt: '' }), h('figcaption', null, n, h('br'), h('span', { class: 'muted' }, i + ' · built in')))),
        ...flairs.map(f => h('figure', null, h('img', { src: flairSrc(f.id), alt: '' }), h('figcaption', null, f.name, h('br'), h('span', { class: 'muted' }, `${f.id} · ${f.used} players`)),
          h('button', { class: 'button small button-empty', onclick: async () => { if (!confirm(`Delete flair ${f.name}? It is removed from ${f.used} players.`)) return; try { await api('/admin/flair/delete', { id: f.id }); flairsTab(body); } catch (e) { toast(e.message, 'bad'); } } }, 'Delete'))))),
    h('div', { class: 'box form' }, h('h2', null, 'Upload a flair'), h('label', null, 'Id', id), h('label', null, 'Name', name), h('label', null, 'Image', file), up));
}

// ---------- Health ----------
async function health(body) {
  const o = await api('/admin/overview');
  const bar = (label, used, max) => { const p = Math.min(100, (100 * used) / max); return h('div', null, h('p', { class: 'small' }, `${label}: ${used.toLocaleString()} of ${max.toLocaleString()} a day (estimate)`), h('div', { class: 'tbar' }, h('i', { class: p > 40 ? 'hot' : '', style: `width:${p}%` }))); };
  const days = o.activity, mx = Math.max(1, ...days.map(d => d.n));
  body.replaceChildren(
    h('div', { class: 'box' }, h('h1', null, 'Site health'), h('div', { class: 'kpis' }, k('In games now', o.inGame), k('Active last hour', o.lastHour), k('Active today', o.activeToday), k('Games today', o.gamesToday), k('Rated today', o.ratedToday), k('Players', o.users), k('New today', o.newUsers))),
    h('div', { class: 'box usage' }, h('h2', null, 'Free plan'), bar('Database writes', o.usage.d1Writes, o.usage.d1WritesLimit), bar('Game server requests', o.usage.doRequests, o.usage.doLimit), bar('API requests', o.usage.workerRequests, o.usage.workerLimit),
      h('p', { class: 'muted small' }, 'Limits reset at 02:00 Cairo time (00:00 UTC). If any bar stays above 40% for 3 days, move to Workers Paid ($5/month).')),
    h('div', { class: 'box' }, h('h2', null, 'What people use'), h('p', { class: 'muted small' }, 'Browsers that opened each part, counted once a day each. No names.'), (o.parts || []).length ? h('table', { class: 'slist' }, h('thead', null, h('tr', null, ...['Part', 'Last 7 days', 'Last 30 days'].map(x => h('th', null, x)))),
      h('tbody', null, ...o.parts.map(x => h('tr', null, h('td', null, { play: 'Play page', train: 'Train page', today: "Today's training", daydone: "Finished today's training", warmup: 'Warm-up', drill: 'A part of the trainer', blunders: 'Blunders', puzzles: 'Puzzles', modes: 'Modes', clone: 'Clone page', 'clone-game': 'Played a clone', analysis: 'Analysis', review: 'Game review', fix: 'Fixed moves after a game' }[x.part] || x.part), h('td', { class: 'num' }, x.w), h('td', { class: 'num' }, x.n))))) : h('p', { class: 'muted' }, 'Counting starts today.')),
    h('div', { class: 'box' }, h('h2', null, 'Active players, last 14 days'), days.length ? h('div', { class: 'hist' }, ...days.map(d => h('i', { title: `${d.day}: ${d.n}`, style: `height:${(100 * d.n) / mx}%` }))) : h('p', { class: 'muted' }, 'No activity yet.')));
}

// ---------- Audit log with undo ----------
const NO_UNDO = /^(note|warn|signout|delete|dismiss|resolve|undo|flair-upload|flair-delete)\b/;
async function log(body) {
  const { log: L } = await api('/admin/audit');
  const undo = async a => { const reason = prompt(`Undo "${a.action}"${a.target ? ' on ' + a.target : ''}? Reason:`); if (reason === null) return; try { await api('/admin/undo', { id: a.id, reason }); toast('Undone', 'ok'); log(body); } catch (e) { toast(e.message, 'bad'); } };
  body.replaceChildren(h('div', { class: 'box' }, h('h1', null, 'Audit log'), L.length ? h('div', { class: 'tbl' }, h('table', { class: 'slist' }, h('tbody', null, ...L.map(a => h('tr', { class: a.undone ? 'muted' : '' },
    h('td', null, when(a.at)), h('td', null, a.actor), h('td', null, a.action, a.undone ? ' (undone)' : ''), h('td', null, a.target || ''), h('td', null, a.reason || ''),
    h('td', null, !a.undone && !NO_UNDO.test(a.action) ? h('button', { class: 'button small button-empty', onclick: () => undo(a) }, 'Undo') : '')))))) : h('p', { class: 'muted' }, 'No actions yet.')));
}
