// hypechess — public player profile at /member/<name> (AGPL-3.0-or-later)
// Anyone can open it. On your own profile you can change your picture and bio.
import { TCS, tcOf } from '../shared/config.js';
import { flairSrc } from '../config.js';
import { h, fx, toast, dateStr, go } from '../util.js';
import { api, ME, loadMe, POOL_NAME, ratingText } from '../account.js';
import { F } from '../features.js';
import { botName } from '../config.js';

const RES = { win: 'Won', loss: 'Lost', draw: 'Draw', abort: 'Aborted' };
const TC = Object.fromEntries(Object.entries(TCS).map(([k, v]) => [k, v.label])), KIND = Object.fromEntries(Object.entries(TCS).map(([k, v]) => [k, v.kind]));
export const flagOf = cc => cc && /^[A-Z]{2}$/.test(cc) ? String.fromCodePoint(...[...cc].map(c => 0x1F1E6 + c.charCodeAt(0) - 65)) : '';
const ago = t => { const d = (Date.now() - t) / 864e5; return d < 1 / 24 ? 'online recently' : d < 1 ? 'seen today' : d < 2 ? 'seen yesterday' : d < 30 ? `seen ${Math.floor(d)} days ago` : 'seen ' + new Date(t).toLocaleDateString('en-GB', { month: 'short', year: 'numeric' }); };
export const avatarEl = (name, v, cls = '') => v ? h('img', { class: 'avatar ' + cls, src: `/api/avatar/${encodeURIComponent(name)}?v=${v}`, alt: name }) : h('span', { class: 'avatar letter ' + cls, 'aria-hidden': 'true' }, name[0].toUpperCase());

// shrink any picture to a 256×256 centre crop (WebP, or JPEG where WebP isn't supported) before upload
async function decode(file) {
  try { return await createImageBitmap(file, { imageOrientation: 'from-image' }); } catch (e) { /* e.g. HEIC on Safari: fall back to <img> */ }
  const url = URL.createObjectURL(file);
  try { const im = new Image(); im.src = url; await im.decode(); return im; }
  catch (e) { throw new Error('This browser cannot read that picture. Try a PNG or JPEG.'); }
  finally { setTimeout(() => URL.revokeObjectURL(url), 5000); }
}
export async function shrink(file) {
  const img = await decode(file);
  const s = Math.min(img.width, img.height), c = document.createElement('canvas'); c.width = c.height = 256;
  c.getContext('2d').drawImage(img, (img.width - s) / 2, (img.height - s) / 2, s, s, 0, 0, 256, 256);
  for (const [mime, q] of [['image/webp', 0.85], ['image/jpeg', 0.85], ['image/webp', 0.6], ['image/jpeg', 0.6]]) {
    const url = c.toDataURL(mime, q); if (!url.startsWith('data:' + mime)) continue;
    const data = url.split(',')[1]; if (data.length < 88000) return { mime, data };
  }
  throw new Error('Could not shrink that picture enough.');
}

export async function render(root, name) {
  if (!name) { root.replaceChildren(h('div', { class: 'box empty' }, h('h2', null, 'Find a player'), h('p', { class: 'muted' }, 'Open a member from their game or profile link.'))); return; }
  root.replaceChildren(h('div', { class: 'box loading' }, h('p', null, 'Loading…')));
  await (ME.ready || loadMe());
  let p; try { p = await api('/user/' + encodeURIComponent(name)); }
  catch (e) { root.replaceChildren(h('div', { class: 'box empty' }, h('h2', null, 'Player not found'), h('p', { class: 'muted' }, `There is no Hypechess member called “${name}”.`), h('a', { class: 'button', href: '/' }, 'Back home'))); return; }
  document.title = `${p.name} · Hypechess`;
  const mine = ME.user && ME.user.name.toLowerCase() === p.name.toLowerCase();
  const R = { ...(p.record || { n: p.games.length, w: 0, d: 0, l: 0, timeWins: 0 }) };
  for (const g of p.live || []) { R.n++; if (g.result === 'win') { R.w++; if (/time/i.test(g.reason || '')) R.timeWins++; } else if (g.result === 'draw') R.d++; else R.l++; }
  const pct = x => R.n ? Math.round(100 * x / R.n) : 0;
  const report = !mine && ME.user ? h('button', { class: 'button button-empty small', onclick: async () => {
    const why = prompt(`Report ${p.name}: what happened?`); if (!why) return;
    try { await api('/report', { target: p.name, kind: 'cheat', reason: why }); toast('Thanks. A moderator will look at it.', 'ok'); } catch (e) { toast(e.message, 'bad'); } } }, 'Report') : null;
  const joined = new Date(p.since).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });

  // the record: games, a win / draw / loss bar, wins on time, days played
  const wdl = h('div', { class: 'wdl' }, h('div', { class: 'wdl-bar' }, h('i', { class: 'w', style: `width:${pct(R.w)}%` }), h('i', { class: 'd', style: `width:${pct(R.d)}%` }), h('i', { class: 'l', style: `width:${pct(R.l)}%` })),
    h('div', { class: 'wdl-key' }, h('span', null, h('b', { class: 'good' }, R.w), ' won'), h('span', null, h('b', null, R.d), ' drawn'), h('span', null, h('b', { class: 'bad' }, R.l), ' lost')));
  const stat = (v, t) => h('div', { class: 'pstat' }, h('strong', null, v), h('span', null, t));

  // game history, chess.com style, with quick filters
  const FILTERS = [['all', 'All'], ['people', 'vs People'], ['hyper', 'Hyperbullet'], ['bullet', 'Bullet'], ['blitz', 'Blitz'], ['rapid', 'Rapid'], ['win', 'Wins'], ['loss', 'Losses']];
  let filter = 'all';
  const list = h('tbody');
  const games = p.games.concat(p.live || []).filter(g => g.result !== 'abort').sort((a, b) => b.created_at - a.created_at);
  const drawList = () => {
    const rows = games.filter(g => filter === 'all' || (filter === 'people' ? g.pvp : ['hyper', 'bullet', 'blitz', 'rapid'].includes(filter) ? tcOf(g.tc).pool === filter : g.result === filter));
    list.replaceChildren(...(rows.length ? rows.map(g => h('tr', { class: 'clickable', onclick: () => go((g.pvp ? '/play/live/' : '/game/') + g.id) },
      h('td', { class: 'gh-tc' }, h('b', null, tcOf(g.tc).label || TC[g.tc] || g.tc + 's'), h('span', null, tcOf(g.tc).kind || KIND[g.tc] || '')),
      h('td', { class: 'gh-players' }, h('div', null, h('i', { class: 'pc ' + g.colour }), p.name), h('div', null, h('i', { class: 'pc ' + (g.colour === 'w' ? 'b' : 'w') }), g.pvp ? h('a', { href: '/member/' + encodeURIComponent(g.opp), onclick: e => e.stopPropagation() }, g.opp) : botName(g.bot_r))),
      h('td', { class: 'gh-res' }, h('span', { class: 'rg-mark ' + (g.result === 'win' ? 'good' : g.result === 'loss' ? 'bad' : '') }, g.result === 'win' ? 'W' : g.result === 'loss' ? 'L' : 'D'), h('span', { class: 'muted small' }, g.reason || RES[g.result])),
      h('td', { class: 'num muted' }, g.plies ? Math.ceil(g.plies / 2) : '—'),
      h('td', { class: 'num muted' }, dateStr(Math.floor(g.created_at / 1000))))) :
      [h('tr', null, h('td', { colspan: 5, class: 'muted empty-row' }, games.length ? 'No games match this filter.' : mine ? h('span', null, 'No games yet. ', h('a', { href: '/' }, 'Play your first game')) : 'No games yet.'))]));
  };
  const chips = h('div', { class: 'seg seg-sm' }, ...FILTERS.map(([k, t]) => h('button', { 'aria-pressed': String(k === filter), onclick: e => { filter = k; chips.querySelectorAll('button').forEach(b => b.setAttribute('aria-pressed', String(b === e.currentTarget))); drawList(); } }, t)));
  drawList();

  root.replaceChildren(h('div', { class: 'page member' },
    h('section', { class: 'box member-head' },
      avatarEl(p.name, p.avatar, 'xl'),
      h('div', { class: 'member-info' },
        h('h1', null, p.name, p.flair ? h('img', { class: 'flair', src: flairSrc(p.flair), alt: '', title: p.flair }) : '', p.role ? h('span', { class: 'badge' }, p.role === 'admin' ? 'Founder' : 'Moderator') : '', p.country ? h('span', { class: 'cflag', title: p.country }, flagOf(p.country)) : ''),
        p.bio ? h('p', { class: 'bio' }, p.bio) : mine && !ME.user.guest ? h('p', { class: 'bio muted' }, h('a', { href: '/settings/profile' }, 'Add a short bio')) : null,
        h('p', { class: 'meta' }, h('span', null, 'Joined ' + joined), p.seen ? h('span', null, ago(p.seen)) : null,
          p.chesscom ? h('span', null, 'chess.com ', h('a', { href: 'https://www.chess.com/member/' + encodeURIComponent(p.chesscom), target: '_blank', rel: 'noopener nofollow' }, p.chesscom)) : null)),
      h('div', { class: 'member-actions' }, mine && ME.user.guest ? h('a', { class: 'button button-empty', href: '/signup' }, 'Keep this account') : mine ? h('a', { class: 'button button-empty', href: '/settings/profile' }, 'Edit profile') : null, report)),
    h('section', { class: 'box member-stats' }, stat(R.n, 'Games'), h('div', { class: 'pstat wide' }, wdl), stat(R.timeWins || 0, 'Wins on time'), p.puzzle ? stat(p.puzzle.r, 'Puzzle rating') : stat(p.daysPlayed, 'Days played')),
    h('section', { class: 'box' }, h('div', { class: 'card-head' }, h('h2', null, 'Game history'), chips),
      h('div', { class: 'tbl' }, h('table', { class: 'slist ghist' }, h('thead', null, h('tr', null, h('th', null, 'Time'), h('th', null, 'Players'), h('th', null, 'Result'), h('th', { class: 'num' }, 'Moves'), h('th', { class: 'num' }, 'Date'))), list)))));
}
