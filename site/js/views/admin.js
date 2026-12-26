// Hypechess — the owner's dashboard: visitors, players, games, messages, the site's switches and its code (AGPL-3.0-or-later)
// Helpers (role "mod") see players and games only. The pages themselves are in js/admin/.
import { h } from '../util.js';
import { api, ME, known } from '../account.js';

const TABS = [['', 'Visitors', 1], ['players', 'Players'], ['games', 'Games'], ['messages', 'Messages', 1], ['videos', 'Videos', 1], ['site', 'Site', 1], ['code', 'Code', 1]], UNDER = { player: 'players', game: 'games', users: 'players' };
let keep = {}, frame = null, styled = null;
export function cleanup() { if (keep.off) keep.off(); keep = {}; }
const style = () => styled || (styled = new Promise(r => { const l = h('link', { rel: 'stylesheet', href: '/css/admin.css', onload: r, onerror: r }); document.head.append(l); }));

export async function render(root, tab = '', arg) {
  cleanup(); await Promise.all([known(), style()]); const u = ME.user;
  if (!u || (u.role !== 'admin' && u.role !== 'mod')) { root.replaceChildren(h('div', { class: 'box empty' }, h('h2', null, 'Only for the owner'), h('a', { class: 'button', href: u && !u.guest ? '/' : '/login?next=/admin' }, u && !u.guest ? 'Back to Play' : 'Log in'))); return; }
  const boss = u.role === 'admin', at = UNDER[tab] || (TABS.some(t => t[0] === tab) ? tab : ''), now = !boss && ['', 'messages', 'videos', 'site', 'code'].includes(at) ? 'players' : at, mail = h('i', { class: 'ad-n', hidden: true }), here = h('i', { class: 'ad-n live', hidden: true, title: 'Here now' });
  const nav = h('nav', { class: 'ad-nav', 'aria-label': 'Dashboard' }, ...TABS.filter(t => boss || !t[2]).map(([k, t]) => h('a', { href: '/admin' + (k ? '/' + k : ''), class: k === now ? 'on' : '', ...(k === now ? { 'aria-current': 'page' } : {}) }, t, k === 'messages' ? mail : k === '' ? here : ''))), body = h('div', { class: 'ad-b' });
  const badge = (el, n) => { el.hidden = !n; el.textContent = n > 99 ? '99+' : n; }; keep.onMail = n => badge(mail, n); keep.onLive = n => badge(here, n); frame = h('div', { class: 'ad' }, nav, body); root.replaceChildren(frame); const on = nav.querySelector('.on'); if (on) nav.scrollLeft = on.offsetLeft - (nav.clientWidth - on.offsetWidth) / 2;
  if (boss) api('/admin/overview').then(o => { if (now !== 'messages') badge(mail, o.unread); }).catch(() => {});
  try {
    if (tab === 'player' && arg) await (await import('../admin/people.js')).player(body, arg); else if (tab === 'game' && arg) await (await import('../admin/people.js')).game(body, arg, keep);
    else if (now === 'players') await (await import('../admin/people.js')).players(body); else if (now === 'games') await (await import('../admin/people.js')).games(body, keep);
    else if (now === 'videos') keep.off = await (await import('/api/studio/main.js')).videos(body); // the server gives this program to the owner only
    else if (now === 'messages' || now === 'site' || now === 'code') await (await import('../admin/owner.js'))[now](body, keep); else await (await import('../admin/visitors.js')).visitors(body, keep);
  } catch (e) { body.replaceChildren(h('section', { class: 'panel' }, h('p', { class: 'bad' }, e.message))); }
}
