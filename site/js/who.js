// Hypechess — who you are: one name for the whole site, and the box you type it in (AGPL-3.0-or-later)
// chess.com or Lichess: you pick the site, and when nobody has that name there, the other one is looked at too. The same box finds a player to clone.
import { h, bus, kv, prefs, sleep } from './util.js';
import { S, setUser, playerId, isLi, nameOf } from './data.js';
import { ME } from './account.js';
import { land, roll, calm } from './feel.js';
import { tap } from './sound.js';

// whose games: the name you gave, else your linked account. '' = only games played on Hypechess
export function myId() {
  const p = prefs.get('me', null); if (p && p.user) return (p.site === 'lc' ? 'li:' : '') + p.user;
  if (ME.user && ME.user.chesscom) return ME.user.chesscom;
  return '';
}
// never been here: no name, no account, nothing started, and not the third visit yet
export const isNew = () => !myId() && !(ME.user && !ME.user.guest) && !prefs.get('beenHere', false) && (prefs.get('visits', null) || { n: 0 }).n < 3;
// what to call you: your account, else your chess name
export const myName = () => (ME.user && !ME.user.guest ? ME.user.name : nameOf(myId()) || (ME.user ? ME.user.name : 'You'));
export function setMyId(text, site) {
  const id = playerId(text, site), was = myId(); prefs.set('me', id ? { site: isLi(id) ? 'lc' : 'cc', user: nameOf(id) } : null);
  if (id && (!S.user || ((S.site === 'lc' ? 'li:' : '') + S.user).toLowerCase() === was.toLowerCase())) setUser(isLi(id) ? 'lc' : 'cc', nameOf(id));
  if (id && !isLi(id) && ME.user && !ME.user.guest && ME.user.chesscom !== id) import('./account.js').then(a => a.api('/account/chesscom', { name: id })).then(() => { ME.user.chesscom = id; }).catch(() => {});
  bus.emit('kv', 'me'); bus.emit('whoami', id); if (id) bus.emit('did', 'name'); return id;
}

// ---------- looking a name up: picture, title and ratings. Found names are kept for a day ----------
const HITS = new Map();
const get = async url => { const r = await fetch(url, { signal: AbortSignal.timeout ? AbortSignal.timeout(7000) : undefined }); if (r.status === 404 || r.status === 410) return null; if (!r.ok) throw new Error('busy'); return r.json(); };
const last = x => (x && x.last ? x.last.rating : null);
async function ask(id) {
  const n = encodeURIComponent(nameOf(id).toLowerCase());
  if (isLi(id)) {
    const u = await get('https://lichess.org/api/user/' + n); if (!u || !u.id || u.disabled) return null; const f = u.perfs || {}, r = k => (f[k] && f[k].games ? f[k].rating : null);
    return { id: 'li:' + u.username, name: u.username, site: 'Lichess', title: u.title || '', pic: u.flair && /^[\w.-]+$/.test(u.flair) ? `https://lichess1.org/assets/flair/img/${u.flair}.webp` : '', r: { bullet: r('bullet'), blitz: r('blitz'), rapid: r('rapid') }, hyper: r('ultraBullet') };
  }
  const [p, s] = await Promise.all([get('https://api.chess.com/pub/player/' + n), get(`https://api.chess.com/pub/player/${n}/stats`).catch(() => null)]); if (!p || !p.username) return null;
  const name = (p.url || '').split('/').pop() || p.username; return { id: name, name, site: 'chess.com', title: p.title || '', pic: p.avatar || '', r: { bullet: last(s && s.chess_bullet), blitz: last(s && s.chess_blitz), rapid: last(s && s.chess_rapid) } };
}
export async function lookup(id) {
  const k = String(id).toLowerCase(); if (!k) return null; if (HITS.has(k)) return HITS.get(k);
  const old = await kv.get('who:' + k); if (old && Date.now() - old.at < 864e5) return old.v;
  const p = ask(id).then(v => { if (v) { kv.set('who:' + k, { at: Date.now(), v }); if (!isLi(id)) keepPic(k, v.pic); } return v; }); HITS.set(k, p); p.catch(() => HITS.delete(k)); return p;
}
// your rating at a speed ('bullet', 'blitz', 'rapid'): on the site your name is from, else the closest speed you play. null: unknown
export async function myRating(cls = 'bullet') { const id = myId(); if (!id) return null; const p = await Promise.race([lookup(id).catch(() => null), sleep(2500)]), r = p && p.r; return r ? r[cls] || r.bullet || r.blitz || r.rapid || null : null; }
const sign = u => (/\/flair\//.test(u) ? 'sign' : null);
export const face = (p, cls = '') => h('span', { class: 'face ' + cls }, p && p.pic ? h('img', { src: p.pic, alt: '', class: sign(p.pic), onerror: e => e.target.remove() }) : (p && p.name || '?')[0].toUpperCase());

// ---------- pictures: chess.com has one for most players, Lichess only the little sign some players wear. Asked for one after the other, as chess.com wants it, and kept for two weeks ----------
const PICS = new Map(), LINE = []; let asking = false;
const keepPic = (k, u) => { PICS.set(k, Promise.resolve(u || '')); kv.set('pic:' + k, { at: Date.now(), u: u || '' }); };
async function askNext() { // the newest question first: it is about what you are looking at now
  if (asking) return; asking = true;
  while (LINE.length) { const [k, done] = LINE.pop(); let u = null; for (let i = 0; i < 3 && u === null; i++) { try { const r = await fetch('https://api.chess.com/pub/player/' + encodeURIComponent(k)); if (r.status === 429) { await sleep(900 * (i + 1)); continue; } u = r.ok ? (await r.json()).avatar || '' : ''; } catch (e) { await sleep(400); } } if (u !== null) kv.set('pic:' + k, { at: Date.now(), u }); else PICS.delete(k); done(u || ''); }
  asking = false;
}
// a player's picture: its address, or '' when there is none
export function picture(id) {
  const k = String(id || '').toLowerCase(); if (!k || isLi(k) || !/^[\w-]{2,30}$/.test(k)) return Promise.resolve(''); if (PICS.has(k)) return PICS.get(k);
  const p = kv.get('pic:' + k, null).then(old => { const fresh = old && typeof old === 'object' && Date.now() - old.at < (old.u ? 14 : 4) * 864e5; return fresh ? old.u : new Promise(done => { LINE.push([k, done]); askNext(); }); }); PICS.set(k, p); return p;
}
// someone's face: their letter at once, their picture as soon as it is there. It is asked for only when it comes into view
const SEE = 'IntersectionObserver' in window ? new IntersectionObserver(L => { for (const e of L) if (e.isIntersecting) { SEE.unobserve(e.target); if (e.target.look) e.target.look(); } }, { rootMargin: '200px' }) : null;
export function photo(id, cls = '', name = nameOf(id)) {
  const el = face({ name }, cls); if (!id) return el;
  el.look = () => { el.look = null; (isLi(id) ? lookup(id).then(p => (p && p.pic) || '').catch(() => '') : picture(id)).then(u => { if (u) el.replaceChildren(h('img', { src: u, alt: '', class: sign(u), decoding: 'async', onerror: () => { el.replaceChildren((name || '?')[0].toUpperCase()); kv.set('pic:' + String(id).toLowerCase(), { at: Date.now() - 3 * 864e5, u: '' }); } })); }); };
  if (SEE) SEE.observe(el); else el.look(); return el;
}
const RT = { bullet: 'Bullet', blitz: 'Blitz', rapid: 'Rapid' };

// ---------- the box ----------
// pick(id, player): someone was chosen. go: what choosing does, as a word ("Use this")
export function whoBox({ pick, placeholder = 'Your chess name', value = '', hint = '', focus = false, big = false } = {}) {
  let site = prefs.get('whoSite', 'cc'); const SITES = { cc: 'chess.com', li: 'Lichess' }, tabs = h('div', { class: 'seg who-s', role: 'group', 'aria-label': 'Which site' }, ...Object.entries(SITES).map(([k, t]) => h('button', { type: 'button', 'aria-pressed': String(k === site), onclick: () => { site = k; prefs.set('whoSite', k); [...tabs.children].forEach((b, i) => b.setAttribute('aria-pressed', String(Object.keys(SITES)[i] === k))); inp.focus({ preventScroll: true }); look(); } }, t)));
  const inp = h('input', { class: 'who-i', placeholder, value, maxlength: 60, autocomplete: 'off', autocapitalize: 'off', spellcheck: 'false', enterkeyhint: 'go', 'aria-label': placeholder });
  const out = h('div', { class: 'who-hits', 'aria-live': 'polite' }), line = h('p', { class: 'who-hint' }, hint), el = h('form', { class: 'who' + (big ? ' big' : '') }, tabs, h('div', { class: 'who-f' }, inp, h('i', { class: 'who-spin' })), out, line);
  let seq = 0, hits = [], busy = false;
  const choose = async (p, card) => { if (busy) return; busy = true; tap(1, .3); card && card.classList.add('on'); if (!calm()) await sleep(170); busy = false; pick(p.id, p); };
  const card = p => {
    const nums = Object.entries(RT).filter(([k]) => p.r && p.r[k]).map(([k, t]) => { const b = h('b', { class: 'n' }, '0'); requestAnimationFrame(() => roll(b, p.r[k], { from: Math.max(100, p.r[k] - 260), ms: 520 })); return h('span', null, b, t); });
    const c = h('button', { type: 'button', class: 'who-c key', onclick: () => choose(p, c) }, face(p), h('span', { class: 'who-n' }, h('b', null, p.title ? h('i', null, p.title) : null, p.name), h('small', null, p.site)), h('span', { class: 'who-r' }, ...(nums.length ? nums : [h('span', null, p.r ? 'No rated games' : 'Not checked')]))); return c;
  };
  async function look() {
    const my = ++seq, t = inp.value.trim(); hits = []; el.classList.remove('none');
    if (t.length < 2) { el.classList.remove('busy'); out.replaceChildren(); line.textContent = hint; return; }
    el.classList.add('busy'); const id = playerId(t), said = isLi(id) || /chess\.com\//i.test(t), one = said ? [id] : site === 'li' ? ['li:' + id, id] : [id, 'li:' + id]; let down = []; const show = [];
    if (!/^[\w-]{2,30}$/.test(nameOf(id))) { el.classList.remove('busy'); out.replaceChildren(); line.textContent = 'Names have only letters, numbers, - and _.'; return; }
    // the site you picked first. Only when nobody has that name there, the other one is asked
    for (const [i, x] of one.entries()) { let p = null; try { p = await lookup(x); } catch (e) { p = { id: x, name: nameOf(x), site: isLi(x) ? 'Lichess' : 'chess.com', r: null }; down.push(p.site); } if (my !== seq) return; if (!p) continue; hits.push([i, p]); const c = card(p); show.push(c); out.replaceChildren(...show); land([c], { from: 14 }); tap(1.5, .2); break; }
    if (my !== seq) return; el.classList.remove('busy'); const at = x => (isLi(x) ? 'Lichess' : 'chess.com');
    if (!hits.length) { out.replaceChildren(); el.classList.add('none'); line.textContent = `Nobody is called “${nameOf(id)}” on ${one.length > 1 ? 'chess.com or Lichess' : at(id)}.`; }
    else line.textContent = down.length ? `${down.join(' and ')} isn't answering, so the name couldn't be checked.` : hits[0][0] > 0 ? `Not on ${at(one[0])}, but on ${at(one[1])}.` : '';
  }
  let t = 0; inp.addEventListener('input', () => { clearTimeout(t); if (inp.value.trim().length < 2) return look(); el.classList.add('busy'); t = setTimeout(look, 320); });
  el.addEventListener('submit', async e => { e.preventDefault(); clearTimeout(t); if (!inp.value.trim()) return inp.focus(); if (!hits.length) await look(); if (hits.length === 1) choose(hits[0][1], out.firstChild); else if (hits.length) out.firstChild.focus(); });
  el.addEventListener('keydown', e => { if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return; const L = [inp, ...out.children], i = L.indexOf(document.activeElement), n = L[i + (e.key === 'ArrowDown' ? 1 : -1)]; if (n) { e.preventDefault(); n.focus(); } });
  el.input = inp; el.look = look; if (focus && !matchMedia('(pointer: coarse)').matches) requestAnimationFrame(() => inp.focus({ preventScroll: true })); if (value) look(); return el;
}
