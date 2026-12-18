import { flairSrc } from '../config.js';
// hypechess — public player profile (AGPL-3.0-or-later)
import { h, fx, toast, dateStr } from '../util.js';
import { api, ME, POOL_NAME, ratingText } from '../account.js';

const RES = { win: 'Win', loss: 'Loss', draw: 'Draw', abort: 'Aborted' };
export async function render(root, name) {
  root.replaceChildren(h('div', { class: 'box loading' }, h('p', null, 'Loading…')));
  let p; try { p = await api('/user/' + encodeURIComponent(name)); } catch (e) { root.replaceChildren(h('div', { class: 'box empty' }, h('h2', null, 'Player not found'), h('p', { class: 'muted' }, e.message))); return; }
  const rating = pool => p.ratings.find(r => r.pool === pool);
  const report = h('button', { class: 'button button-empty small', onclick: async () => {
    if (!ME.user) return toast('Sign in to report', 'bad');
    const why = prompt(`Report ${p.name}: what happened?`); if (!why) return;
    try { await api('/report', { target: p.name, kind: 'cheat', reason: why }); toast('Thanks. A moderator will look at it.', 'ok'); } catch (e) { toast(e.message, 'bad'); } } }, 'Report');
  root.replaceChildren(h('div', { class: 'page' },
    h('div', { class: 'box' }, h('h1', null, p.flair ? h('img', { class: 'flair', src: flairSrc(p.flair), alt: '' }) : '', ' ', p.name, p.role ? h('span', { class: 'muted small' }, ' · ' + p.role) : ''),
      p.marked ? h('p', { class: 'alert' }, 'This account broke the fair-play rules.') : null,
      h('div', { class: 'kpis' }, ...['hyper', 'bullet'].map(pool => { const r = rating(pool); return h('div', { class: 'kpi' }, h('strong', null, ratingText(r)), h('span', null, POOL_NAME[pool]), h('em', null, r ? `${r.games} games${r.peak ? ' · peak ' + Math.round(r.peak) : ''}` : 'no games')); }),
        h('div', { class: 'kpi' }, h('strong', null, p.daysPlayed), h('span', null, 'Days played'))),
      h('p', { class: 'muted small' }, `Member since ${new Date(p.since).toLocaleDateString('en-GB')}`, p.chesscom ? ` · chess.com ${p.chesscom}` : ''),
      ME.user && ME.user.name !== p.name ? h('div', { class: 'row' }, report) : null),
    h('div', { class: 'box' }, h('h2', null, 'Recent games'), p.games.length ? h('div', { class: 'tbl' }, h('table', { class: 'slist' },
      h('thead', null, h('tr', null, ...['Date', '', 'Opponent', 'Result', 'Rating'].map(x => h('th', null, x)))),
      h('tbody', null, ...p.games.map(g => h('tr', null, h('td', null, dateStr(Math.floor(g.created_at / 1000))), h('td', null, h('span', { class: 'side ' + g.colour })), h('td', null, `Bot ${g.bot_r} · ${{ 15: '15s', 30: '30s', 60: '1+0', 120: '2+0' }[g.tc]}`),
        h('td', { class: g.result === 'win' ? 'good' : g.result === 'loss' ? 'bad' : '' }, RES[g.result] + (g.reason ? ' · ' + g.reason : '')),
        h('td', { class: 'num' }, g.rated && g.r_after != null ? `${Math.round(g.r_after)} (${g.r_after >= g.r_before ? '+' : ''}${Math.round(g.r_after - g.r_before)})` : 'casual')))))) : h('p', { class: 'muted' }, 'No games yet.'))));
}
