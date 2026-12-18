// hypechess — public player profile at /members/<name> (AGPL-3.0-or-later)
// Anyone can open it. On your own profile you can change your picture and bio.
import { flairSrc } from '../config.js';
import { h, fx, toast, dateStr } from '../util.js';
import { api, ME, loadMe, POOL_NAME, ratingText } from '../account.js';
import { F } from '../features.js';
import { botName } from '../config.js';

const RES = { win: 'Win', loss: 'Loss', draw: 'Draw', abort: 'Aborted' };
const TC = { 15: '15s', 30: '30s', 60: '1+0', 120: '2+0' };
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
async function shrink(file) {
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
  catch (e) { root.replaceChildren(h('div', { class: 'box empty' }, h('h2', null, 'Player not found'), h('p', { class: 'muted' }, `There is no Hypechess member called “${name}”.`), h('a', { class: 'button', href: '/players' }, 'Browse players'))); return; }
  document.title = `${p.name} · Hypechess`;
  const mine = ME.user && ME.user.name.toLowerCase() === p.name.toLowerCase();
  const rating = pool => p.ratings.find(r => r.pool === pool);
  const total = p.record ? p.record.n : p.ratings.reduce((a, r) => a + r.games, 0);
  const wins = p.games.filter(g => g.result === 'win').length;

  const pic = h('div', { class: 'avatar-wrap' }, avatarEl(p.name, p.avatar, 'xl'));
  const bio = h('p', { class: 'bio' + (p.bio ? '' : ' muted') }, p.bio || (mine ? 'Add a short bio so people know who you are.' : 'No bio yet.'));
  const edit = mine ? editor(p, pic, bio) : null;
  const report = !mine && ME.user ? h('button', { class: 'button button-empty small', onclick: async () => {
    const why = prompt(`Report ${p.name}: what happened?`); if (!why) return;
    try { await api('/report', { target: p.name, kind: 'cheat', reason: why }); toast('Thanks. A moderator will look at it.', 'ok'); } catch (e) { toast(e.message, 'bad'); } } }, 'Report') : null;

  root.replaceChildren(h('div', { class: 'page member' },
    h('div', { class: 'box member-head' },
      pic,
      h('div', { class: 'member-info' },
        h('h1', null, p.flair ? h('img', { class: 'flair', src: flairSrc(p.flair), alt: '', title: p.flair }) : '', ' ', p.name, p.role ? h('span', { class: 'badge' }, p.role === 'admin' ? 'Staff' : 'Moderator') : ''),
        h('p', { class: 'muted small' }, `Member since ${new Date(p.since).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric' })}`, p.seen ? ' · ' + ago(p.seen) : '',
          p.chesscom ? [' · chess.com ', h('a', { href: 'https://www.chess.com/member/' + encodeURIComponent(p.chesscom), target: '_blank', rel: 'noopener nofollow' }, p.chesscom)] : ''),
        bio,
        p.marked ? h('p', { class: 'alert' }, 'This account broke the fair-play rules.') : null,
        h('div', { class: 'row' }, mine ? h('a', { class: 'button button-empty small', href: '/profile' }, 'Account settings') : null, report),
        edit)),
    h('div', { class: 'kpis member-stats' },
      ...(F.ratings ? ['hyper', 'bullet'] : []).map(pool => { const r = rating(pool); return h('div', { class: 'kpi' }, h('strong', null, ratingText(r)), h('span', null, POOL_NAME[pool]), h('em', null, r ? `${r.games} games${r.peak ? ' · peak ' + Math.round(r.peak) : ''}` : 'unrated')); }),
      h('div', { class: 'kpi' }, h('strong', null, total), h('span', null, 'Games')),
      h('div', { class: 'kpi' }, h('strong', null, p.daysPlayed), h('span', null, 'Days played')),
      p.games.length ? h('div', { class: 'kpi' }, h('strong', null, Math.round(100 * wins / p.games.length) + '%'), h('span', null, 'Recent win rate'), h('em', null, `last ${p.games.length} games`)) : null),
    h('div', { class: 'box' }, h('h2', null, 'Recent games'), p.games.length ? h('div', { class: 'tbl' }, h('table', { class: 'slist' },
      h('thead', null, h('tr', null, ...['Date', '', 'Opponent', 'Result', F.ratings ? 'Rating' : ''].map(x => h('th', null, x)))),
      h('tbody', null, ...p.games.map(g => h('tr', null, h('td', null, dateStr(Math.floor(g.created_at / 1000))), h('td', null, h('span', { class: 'side ' + g.colour })), h('td', null, `${botName(g.bot_r)} · ${TC[g.tc] || g.tc}`),
        h('td', { class: g.result === 'win' ? 'good' : g.result === 'loss' ? 'bad' : '' }, RES[g.result] + (g.reason ? ' · ' + g.reason : '')),
        F.ratings && h('td', { class: 'num' }, g.rated && g.r_after != null ? `${Math.round(g.r_after)} (${g.r_after >= g.r_before ? '+' : ''}${Math.round(g.r_after - g.r_before)})` : 'casual')))))) :
      h('p', { class: 'muted' }, mine ? h('span', null, 'No games yet. ', h('a', { href: '/' }, 'Play your first game')) : 'No games yet.'))));
}

function editor(p, pic, bioEl) {
  const file = h('input', { type: 'file', accept: 'image/*', hidden: true });
  const text = h('textarea', { class: 'input', maxlength: 300, rows: 3, placeholder: 'A line about you: your chess, your goals, your favourite opening…' }); text.value = p.bio || '';
  const count = h('span', { class: 'muted small' }, `${text.value.length}/300`); text.oninput = () => { count.textContent = `${text.value.length}/300`; };
  file.onchange = async () => {
    const f = file.files[0]; if (!f) return; if (f.size > 30e6) return toast('That picture is over 30 MB.', 'bad');
    try { const img = await shrink(f); const r = await api('/me/avatar', img); p.avatar = r.v; pic.replaceChildren(avatarEl(p.name, r.v, 'xl')); toast('Picture updated', 'ok'); loadMe(); }
    catch (e) { toast(e.message, 'bad'); } finally { file.value = ''; }
  };
  const form = h('details', { class: 'member-edit' }, h('summary', { class: 'button button-empty small' }, 'Edit profile'),
    h('div', { class: 'form' },
      h('div', { class: 'row' }, h('button', { class: 'button small', type: 'button', onclick: () => file.click() }, 'Upload picture'),
        h('button', { class: 'button small button-empty', type: 'button', onclick: async () => { try { await api('/me/avatar', { remove: true }); p.avatar = null; pic.replaceChildren(avatarEl(p.name, null, 'xl')); loadMe(); toast('Picture removed'); } catch (e) { toast(e.message, 'bad'); } } }, 'Remove picture'), file),
      h('label', null, 'Bio', text), count,
      h('div', { class: 'row' }, h('button', { class: 'button small', type: 'button', onclick: async () => {
        try { await api('/me/profile', { bio: text.value }); p.bio = text.value.trim(); bioEl.textContent = p.bio || 'Add a short bio so people know who you are.'; bioEl.className = 'bio' + (p.bio ? '' : ' muted'); form.open = false; toast('Profile saved', 'ok'); }
        catch (e) { toast(e.message, 'bad'); } } }, 'Save bio')),
      h('p', { class: 'muted small' }, 'Pictures are cropped square and shrunk to 256 pixels. Keep it friendly: moderators remove offensive pictures and bios.')));
  return form;
}
