// hypechess — who you are: a chess.com or Lichess name, and the box to type one in (AGPL-3.0-or-later)
import { h, bus, kv, prefs } from './util.js';
import { S, setUser, playerId, isLi, nameOf } from './data.js';
import { ME, api } from './account.js';

// "name" on chess.com, "li:name" on Lichess, '' when nobody has said
export function myId() {
  const p = prefs.get('me', null);
  if (p && p.user) return (p.site === 'lc' ? 'li:' : '') + p.user;
  return (ME.user && ME.user.chesscom) || '';
}
export function setMyId(id) {
  prefs.set('me', id ? { site: isLi(id) ? 'lc' : 'cc', user: nameOf(id) } : null);
  if (id) setUser(isLi(id) ? 'lc' : 'cc', nameOf(id));
  if (id && !isLi(id) && ME.user && !ME.user.guest && ME.user.chesscom !== id) api('/account/chesscom', { name: id }).then(() => { ME.user.chesscom = id; }).catch(() => {});
  bus.emit('kv', 'me'); bus.emit('whoami', id); if (id) bus.emit('did', 'name');
  return id;
}
export const isMe = id => !!id && id.toLowerCase() === myId().toLowerCase();
// make this player the one whose games are open (S in data.js)
export function open(id) { const site = isLi(id) ? 'lc' : 'cc', name = nameOf(id); if (S.site !== site || S.user.toLowerCase() !== name.toLowerCase()) setUser(site, name); }

// ---------- looking a name up: how it is written, and its ratings. Kept for a day ----------
const asked = new Map();
async function get(url) {
  const r = await fetch(url, { signal: AbortSignal.timeout ? AbortSignal.timeout(8000) : undefined });
  if (r.status === 404 || r.status === 410) return null; if (!r.ok) throw new Error('busy'); return r.json();
}
async function ask(id) {
  const n = encodeURIComponent(nameOf(id).toLowerCase());
  if (isLi(id)) {
    const u = await get('https://lichess.org/api/user/' + n); if (!u || !u.id || u.disabled) return null;
    const r = k => (u.perfs && u.perfs[k] && u.perfs[k].games ? u.perfs[k].rating : null);
    return { id: 'li:' + u.username, name: u.username, title: u.title || '', pic: '', playing: !!u.playing, r: { bullet: r('bullet') || r('ultraBullet'), blitz: r('blitz'), rapid: r('rapid') } };
  }
  const [p, s] = await Promise.all([get('https://api.chess.com/pub/player/' + n), get(`https://api.chess.com/pub/player/${n}/stats`).catch(() => null)]);
  if (!p || !p.username) return null;
  const name = (p.url || '').split('/').pop() || p.username, r = k => (s && s['chess_' + k] && s['chess_' + k].last ? s['chess_' + k].last.rating : null);
  return { id: name, name, title: p.title || '', pic: p.avatar || '', r: { bullet: r('bullet'), blitz: r('blitz'), rapid: r('rapid') } };
}
// the picture a player has on chess.com, remembered for three days. Lichess has none
export async function picOf(id) {
  const k = String(id || '').toLowerCase(); if (!k || isLi(id)) return ''; const C = prefs.get('pics', {}), old = C[k]; if (old && Date.now() - old[1] < 3 * 864e5) return old[0];
  const p = await lookup(id).catch(() => null); if (!p) return old ? old[0] : ''; const u = /^https:\/\/images\.chesscomfiles\.com\//.test(p.pic) ? p.pic : '';
  const N = prefs.get('pics', {}); N[k] = [u, Date.now()]; prefs.set('pics', Object.fromEntries(Object.entries(N).sort((a, b) => b[1][1] - a[1][1]).slice(0, 60))); return u;
}
export async function lookup(id) {
  const k = String(id || '').toLowerCase(); if (!k) return null; if (asked.has(k)) return asked.get(k);
  const old = await kv.get('who:' + k); if (old && old.v && Date.now() - old.at < 864e5) return old.v;
  const p = ask(id).then(v => { if (v) kv.set('who:' + k, { at: Date.now(), v }); return v; }); asked.set(k, p); p.catch(() => asked.delete(k)); return p;
}

// ---------- the box ----------
// pick(id, player) is called with a name that exists. Errors show under the box
export function nameBox({ pick, label = 'Your chess name', button = 'Start', value = '', focus = false }) {
  const site = h('select', { 'aria-label': 'Site', onchange: () => prefs.set('whoSite', site.value) }, h('option', { value: 'cc' }, 'chess.com'), h('option', { value: 'lc' }, 'Lichess'));
  site.value = prefs.get('whoSite', 'cc') === 'cc' ? 'cc' : 'lc';
  const input = h('input', { class: 'in', value, placeholder: label, 'aria-label': label, maxlength: 60, autocomplete: 'off', autocapitalize: 'off', spellcheck: 'false', enterkeyhint: 'go' });
  const go = h('button', { class: 'btn' }, button), err = h('p', { class: 'err', role: 'alert' });
  const form = h('form', { onsubmit: async e => {
    e.preventDefault(); const id = playerId(input.value, site.value); err.textContent = '';
    if (!id) return input.focus();
    if (!/^[\w-]{2,30}$/.test(nameOf(id))) { err.textContent = 'A name has only letters, numbers, - and _.'; return; }
    go.disabled = true; let p = null;
    try { p = await lookup(id); } catch (x) { p = { id, name: nameOf(id), r: {} }; } // the site does not answer: go on with the name as it is
    go.disabled = false;
    if (p) pick(p.id, p); else { err.textContent = `Nobody is called ${nameOf(id)} on ${isLi(id) ? 'Lichess' : 'chess.com'}.`; input.select(); }
  } }, h('div', { class: 'ask' }, site, input, go), err);
  if (focus && !matchMedia('(pointer: coarse)').matches) requestAnimationFrame(() => input.focus({ preventScroll: true }));
  return form;
}
