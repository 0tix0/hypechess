// Hypechess — a player's page: their last 64 games as a board, their rating, their records, and how they play (AGPL-3.0-or-later)
// /profile is your own (it needs only a chess name, no account). /member/<name> is the page of an account, for anyone to see.
import { TCS, tcOf } from '../shared/config.js';
import { flairSrc, botName } from '../config.js';
import { h, kv, prefs, toast, dateStr, go, fint } from '../util.js';
import { api, ME, known } from '../account.js';
import { syncPlayer, isLi, nameOf, reviewLink, ccProfile } from '../data.js';
import { myId, setMyId, whoBox, lookup, face, photo } from '../who.js';
import { study, VERSION, SESSION, hoursSay, sessionSay, strong, per100 } from '../mychess.js';
import { roadChart, splitBars } from '../roadchart.js';
import { Sixty } from '../sixty.js';
import { Rank, roll, land } from '../feel.js';
import { getStreak, today } from '../streak.js';
import { MODES } from '../shared/room.js';
import { SKINS, boardTitle } from '../themes.js';
import { pieceName, usePieces, useBoard } from '../skin.js';
import { decode as boardFrom } from '../boardeditor.js';
import { applySite } from '../look.js';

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

const day = (t, o = { day: 'numeric', month: 'short', year: 'numeric' }) => new Date(t).toLocaleDateString('en-GB', o), CLS = { bullet: 'Bullet', blitz: 'Blitz', rapid: 'Rapid' }, plural = (n, w) => `${fint(n)} ${w}${n === 1 ? '' : 's'}`;
const tcWord = tc => { const [b, i] = String(tc).split('+').map(Number), m = b % 60 ? `${b} sec` : `${b / 60} min`; return i ? `${b % 60 ? b : b / 60}+${i}` : m; }, groupName = k => { const [c, tc] = k.split(':'); return tc ? tcWord(tc) : CLS[c]; };
let seq = 0, undo = null; export function cleanup() { seq++; if (undo) undo(); undo = null; }

// ---------- /profile: yours ----------
export async function mine(root) {
  cleanup(); const my = seq; await known(); const u = ME.user, id = myId(); if (my !== seq) return;
  if (u && !u.guest) { const P = await api('/user/' + encodeURIComponent(u.name)).catch(() => null); if (my !== seq) return; return page(root, { P, id, own: true }); }
  if (id) return page(root, { P: null, id, own: true });
  root.replaceChildren(h('div', { class: 'st3' }, h('section', { class: 'panel' }, h('h1', null, 'Your profile'), h('p', { class: 'cl-p' }, 'Your rating, your records, the hours you play best and the people you play most, from your own games.'), whoBox({ big: true, focus: true, pick: x => { setMyId(x); mine(root); } }))));
}
// ---------- /member/<name>: anyone's ----------
export async function render(root, name) {
  cleanup(); const my = seq; if (!name) return go('/profile', true); root.replaceChildren(h('div', { class: 'box loading' }, h('p', null, 'Loading…'))); await known();
  let P; try { P = await api('/user/' + encodeURIComponent(name)); } catch (e) { if (my === seq) root.replaceChildren(h('div', { class: 'box empty' }, h('h2', null, 'Player not found'), h('p', { class: 'muted' }, `There is no Hypechess member called “${name}”.`), h('a', { class: 'button', href: '/' }, 'Back home'))); return; }
  if (my !== seq) return; document.title = `${P.name} · Hypechess`; const own = !!ME.user && ME.user.name.toLowerCase() === P.name.toLowerCase(); page(root, { P, id: own ? myId() || P.chesscom || '' : P.chesscom || '', own });
}

function page(root, { P, id, own }) {
  const my = seq, now = () => my === seq && root.isConnected, name = P && !P.guest ? P.name : nameOf(id) || (P ? P.name : 'You'), open = g => go(reviewLink(id, g.id));
  const nums = h('div', { class: 'pf-n' }), chart = h('div', { class: 'pf-r' }), six = Sixty([], { open: id ? open : null, id }), rest = h('div', { class: 'pf-m' }), info = h('p', { class: 'pf-w', 'aria-live': 'polite' }), pic = h('div', { class: 'pf-a' }, P && P.avatar ? avatarEl(P.name, P.avatar, 'xl') : avatarEl(name, null, 'xl'));
  const text = P && P.bio ? h('p', { class: 'pf-b' }, P.bio) : own && P && !P.guest ? h('p', { class: 'pf-b' }, h('a', { href: '/settings/profile' }, 'Say something about your chess')) : null, link = id ? h('a', { href: isLi(id) ? 'https://lichess.org/@/' + encodeURIComponent(nameOf(id)) : 'https://www.chess.com/member/' + encodeURIComponent(id), target: '_blank', rel: 'noopener nofollow' }, `${nameOf(id)} on ${isLi(id) ? 'Lichess' : 'chess.com'}`) : null;
  const acts = h('div', { class: 'pf-x' }, own ? h('a', { class: 'button button-empty', href: '/settings/' + (P && !P.guest ? 'profile' : 'board') }, P && !P.guest ? 'Edit' : 'Settings') : id ? h('a', { class: 'button', href: '/clone/' + encodeURIComponent(id) }, 'Play their clone') : null, h('button', { class: 'button button-empty', type: 'button', disabled: true, onclick: e => share(e.currentTarget) }, 'Share'), !own && ME.user && P ? h('button', { class: 'linkish', type: 'button', onclick: async () => { const why = prompt(`Report ${P.name}: what happened?`); if (!why) return; try { await api('/report', { target: P.name, kind: 'cheat', reason: why }); toast('Thanks. A moderator will look at it.', 'ok'); } catch (e) { toast(e.message, 'bad'); } } }, 'Report') : null);
  root.replaceChildren(h('div', { class: 'pf' + (id ? '' : ' bare') }, h('section', { class: 'pf-l' }, six, info), h('section', { class: 'pf-t panel' }, h('header', { class: 'pf-h' }, pic, h('div', { class: 'pf-i' }, h('h1', null, name, P && P.flair ? h('img', { class: 'flair', src: flairSrc(P.flair), alt: '', title: P.flair }) : '', P && P.role ? h('span', { class: 'badge' }, P.role === 'admin' ? 'Founder' : 'Moderator') : '', P && P.country ? h('span', { class: 'cflag', title: P.country }, flagOf(P.country)) : ''), text, h('p', { class: 'pf-s' }, link, P && !P.guest ? h('span', null, 'Joined ' + day(P.since)) : null, P && P.seen && !own ? h('span', null, ago(P.seen)) : null)), acts), nums, chart), rest));
  if (P && P.card && !own) dress(P, six); if (!id) info.textContent = own ? '' : 'No chess.com account linked.';
  let S = null, key = null, stats = null; const own2 = h('div', { class: 'pf-own' }), foot = h('div', { class: 'pf-f' }); if (own) training(own2, id, now).then(() => { if (now() && S && S.n) draw(); }); history(foot, P);
  if (!id) { rest.replaceChildren(own ? h('section', { class: 'panel pf-c wide' }, h('h2', null, 'Bring your games'), h('p', { class: 'cl-p' }, 'Your rating, records and openings come from your chess.com or Lichess games.'), whoBox({ pick: x => { setMyId(x); if (own) mine(root); } })) : '', own2, foot); return; }

  // ---------- ratings, now ----------
  lookup(id).then(p => { if (!now() || !p) return; if (p.pic && !(P && P.avatar)) pic.replaceChildren(h('img', { class: 'avatar xl', src: p.pic, alt: '' })); numbers(p); }).catch(() => {}); let who = null;
  if (!isLi(id)) ccProfile(id).then(p => { stats = p && p.stats; if (now()) { numbers(who); if (S) draw(); } }).catch(() => {});
  function numbers(p) { who = p; const L = Object.entries(CLS).map(([k, t]) => [k, t, p && p.r && p.r[k] || S && S.road[k] && S.road[k].length && S.road[k].at(-1)[1]]).filter(x => x[2]); nums.replaceChildren(...L.map(([k, t, v]) => { const D = S && S.road[k], w = D && D.length > 1 ? v - (D.filter(d => d[0] <= D.at(-1)[0] - 30).at(-1) || D[0])[1] : null, rec = stats && stats['chess_' + k] && stats['chess_' + k].record; return h('button', { type: 'button', class: 'pf-k' + (key && key.split(':')[0] === k ? ' on' : ''), disabled: !(S && S.part[k]) || null, onclick: () => { key = k; draw(); } }, h('b', { class: 'n' }, v), h('span', null, t), w ? h('small', null, h('em', { class: w > 0 ? 'good' : 'bad' }, `${w > 0 ? '+' : '−'}${Math.abs(w)}`), ' in 30 days') : '', rec ? h('small', null, `${fint(rec.win)} won, ${fint(rec.loss)} lost`) : ''); })); }

  // ---------- everything that needs the games ----------
  const cacheKey = 'prof:' + id.toLowerCase() + (own ? '' : ':3'); let range = prefs.get('pfRange', 90);
  function draw() {
    if (!S || !S.n) return; key = key && S.part[key] ? key : S.keys.slice().sort((a, b) => S.part[b].n - S.part[a].n)[0]; const [cls] = key.split(':'), A = S.part[key], D = S.road[cls] || [], goal = own && prefs.get('goal', {})[cls]; numbers(who);
    const tabs = h('div', { class: 'seg seg-sm', role: 'group', 'aria-label': 'Time' }, ...[[30, '30 days'], [90, '90 days'], [0, 'All']].map(([v, t]) => h('button', { type: 'button', 'aria-pressed': String(v === range), onclick: () => { range = v; prefs.set('pfRange', v); draw(); } }, t)));
    chart.replaceChildren(h('div', { class: 'pf-rh' }, h('h2', null, `${CLS[cls]} rating`), own && D.length ? goalLine(cls, D.at(-1)[1], goal) : '', tabs), D.length > 1 ? roadChart(D, { days: range, goal }) : h('p', { class: 'muted' }, 'Not enough rated games yet.'));
    const chips = S.keys.length > 1 ? h('div', { class: 'chips pf-g', role: 'group', 'aria-label': 'Games' }, ...S.keys.map(k => h('button', { type: 'button', class: 'chip', 'aria-pressed': String(k === key), onclick: () => { key = k; const y = scrollY; draw(); scrollTo(0, y); } }, k.includes(':') || S.keys.some(x => x.startsWith(k + ':')) ? (k.includes(':') ? groupName(k) : 'All ' + k) : groupName(k), h('i', null, fint(S.part[k].n))))) : '';
    const [a, b] = own2.parts || []; rest.replaceChildren(chips, records(A, cls), latest(), own ? when(A) : '', openings(A), h('div', { class: 'pf-2' }, ends(A), a || ''), h('div', { class: 'pf-2' }, foes(A), b || ''), foot);
  }
  function goalLine(cls, r, goal) { const el = h('span', { class: 'pf-goal' }), show = () => el.replaceChildren(goal ? (goal > r ? `${goal - r} to go to ${goal}` : `${goal} reached`) : '', h('button', { type: 'button', class: 'linkish', onclick: edit }, goal ? 'Change' : 'Set a goal')); function edit() { const i = h('input', { type: 'number', min: 100, max: 4000, step: 50, value: goal || Math.ceil((r + 100) / 100) * 100, 'aria-label': 'Your goal rating' }); el.replaceChildren(h('form', { onsubmit: e => { e.preventDefault(); const v = Math.round(+i.value); if (v > 0) prefs.set('goal', { ...prefs.get('goal', {}), [cls]: Math.max(100, Math.min(4000, v)) }); draw(); } }, 'Goal ', i, h('button', { class: 'button small' }, 'Save'))); i.focus(); i.select(); } show(); return el; }
  const card = (cls, title, ...k) => h('section', { class: 'panel pf-c ' + cls }, title ? h('h2', null, title) : null, ...k);

  // records: each one opens the game it happened in
  function records(A, cls) {
    const R = A.rec, best = key === cls && stats && stats['chess_' + cls] && stats['chess_' + cls].best, D = S.road[cls] || [], top = best ? { v: best.rating, t: best.date * 1000 } : D.length ? D.reduce((a, b) => (b[1] > a[1] ? b : a)) : null, foe = x => (x.opp ? `against ${x.opp}` : '');
    const T = [top && [top.v || top[1], 'Highest rating', day(top.t || top[0] * 864e5)], R.foe && [R.foe.v, 'Best win', foe(R.foe), R.foe.id], R.run && [R.run.v, 'Wins in a row', day(R.run.end * 1000), R.run.id], R.mate && [R.mate.v + ' moves', 'Fastest checkmate', foe(R.mate), R.mate.id], R.close && [R.close.v.toFixed(1) + ' s', 'Closest win', (R.close.how === 'time' ? 'on time ' : '') + foe(R.close), R.close.id], R.day && [R.day.v, 'Games in one day', `${R.day.w} won, ${R.day.l} lost, ${day(R.day.day * 864e5, { day: 'numeric', month: 'short' })}`]].filter(Boolean);
    return h('section', { class: 'pf-q' }, ...T.map(([v, t, sub, gid]) => h(gid ? 'button' : 'div', { class: 'panel', type: gid ? 'button' : null, title: gid ? 'Open the game' : null, onclick: gid ? () => open({ id: gid }) : null }, h('b', { class: 'n' }, v), h('span', null, t), h('small', null, sub))));
  }
  // the newest games, both players with their picture
  let many = 8;
  function latest() {
    const L = S.last.slice().reverse(), pre = isLi(id) ? 'li:' : '', me = P && P.avatar ? () => h('span', { class: 'face sm' }, avatarEl(P.name, P.avatar)) : () => photo(id, 'sm'), el = card('wide', 'Last games'), box = h('div', { class: 'lg' }), more = h('button', { type: 'button', class: 'linkish', onclick: () => { many = 64; show(); } }, `Show all ${L.length}`); if (!L.length) return '';
    const when = t => { const m = (Date.now() / 1000 - t) / 60; return m < 60 ? `${Math.max(1, Math.round(m))} min ago` : m < 1440 ? `${Math.round(m / 60)} h ago` : m < 2880 ? 'yesterday' : day(t * 1000, { day: 'numeric', month: 'short' }); }, how = g => ({ timeout: 'on time', checkmated: 'checkmate', resigned: 'resigned', abandoned: 'left', stalemate: 'stalemate', repetition: 'repetition', insufficient: 'no material', timevsinsufficient: 'no material', agreed: 'agreed' }[g.how] || '');
    const show = () => { box.replaceChildren(...L.slice(0, many).map(g => h('a', { class: 'lg-g ' + (g.s === 1 ? 'w' : g.s === 0 ? 'l' : 'd'), href: reviewLink(id, g.id) }, me(), photo(pre + g.opp, 'sm', g.opp), h('span', { class: 'lg-n' }, h('b', null, g.opp), g.or ? h('small', null, g.or) : ''), h('span', { class: 'lg-r' }, h('b', null, g.s === 1 ? 'Won' : g.s === 0 ? 'Lost' : 'Draw'), h('small', null, how(g))), h('span', { class: 'lg-c' }, tcWord(g.tc)), h('span', { class: 'lg-t' }, when(g.end))))); more.hidden = many >= L.length; }; show(); el.append(box, more); return el;
  }
  // when you play best: by hour, by day, by game of the sitting
  function when(A) {
    const views = { hour: ['Time of day', () => splitBars(A.hour.map((b, i) => ({ k: `${i}:00`, t: `${i}:00 to ${(i + 1) % 24}:00`, n: b.n, v: per100(b), sure: strong(b) })), { every: 3 })], week: ['Day of the week', () => splitBars(A.week.map((b, i) => ({ k: ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'][i], t: ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'][i], n: b.n, v: per100(b), sure: strong(b) })))], ses: ['Game of the sitting', () => splitBars(A.ses.map((b, i) => ({ k: SESSION[i][2], t: `Games ${SESSION[i][2]} of a sitting`.replace('Games 1st', 'First game').replace('Games after', 'After'), n: b.n, v: per100(b), sure: strong(b) })))] }; let v = prefs.get('pfWhen', 'hour'); if (!views[v]) v = 'hour'; const box = h('div'), say = h('p', { class: 'pf-y' });
    const hm = i => `${i}:00`, H = hoursSay(A.hour), Q = sessionSay(A), lines = { hour: [H.up ? h('span', null, h('b', null, `Best from ${hm(H.up.i)} to ${hm((H.up.i + 3) % 24)}. `)) : '', H.down ? h('span', null, h('b', null, `Worst from ${hm(H.down.i)} to ${hm((H.down.i + 3) % 24)}. `)) : '', !H.up && !H.down ? 'No time of day stands out clearly. You play about the same all day.' : ''], week: [A.week.some(b => strong(b, 2.5)) ? h('span', null, h('b', null, `${['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'][A.week.indexOf(A.week.slice().sort((a, b) => Math.abs(b.x) / Math.sqrt(b.n || 1) - Math.abs(a.x) / Math.sqrt(a.n || 1))[0])]} is different. `), 'The other days are about the same.') : 'Every day is about the same for you.'], ses: [Q.cold ? h('span', null, h('b', null, `Your first game costs you ${Math.abs(per100(Q.cold))} points in 100. `), h('a', { href: '/train/warmup' }, 'Warm up first'), '. ') : per100(A.ses[0]) <= -2 && A.ses[0].n >= 30 ? h('span', null, 'Your first game scores a little lower, which could be chance. For 30-second players in general it costs 3 points in 100. ', h('a', { href: '/train/warmup' }, 'Warm up'), '. ') : 'Your first game goes as well as the others. ', Q.late ? h('b', null, `After 60 games you lose ${Math.abs(per100(Q.late))} points in 100. Stop there.`) : ''] };
    const seg = h('div', { class: 'seg seg-sm', role: 'group', 'aria-label': 'Compare by' }, ...Object.entries(views).map(([k, [t]]) => h('button', { type: 'button', dataset: { k }, onclick: () => { v = k; prefs.set('pfWhen', k); show(); } }, t))), show = () => { seg.querySelectorAll('button').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.k === v))); box.replaceChildren(views[v][1]()); say.replaceChildren(...lines[v]); }; show(); return card('wide', null, h('div', { class: 'pf-rh' }, h('h2', null, 'When you play best'), seg), box, say);
  }
  // how games end: wins to the right, losses to the left
  function ends(A) {
    const max = Math.max(1, ...['time', 'mate', 'resign'].flatMap(k => [A.win[k] || 0, A.loss[k] || 0])), pc = (v, n) => (n ? Math.round(100 * v / n) + '%' : '–'); return card('', 'How the games end', h('div', { class: 'bf' }, h('span', { class: 'bf-h' }, `${fint(A.l)} lost`), h('span'), h('span', { class: 'bf-h r' }, `${fint(A.w)} won`), ...[['time', 'On time'], ['mate', 'Checkmate'], ['resign', 'Resigned']].flatMap(([k, t]) => { const l = A.loss[k] || 0, w = A.win[k] || 0; return [h('span', { class: 'bf-l', title: `${fint(l)} games` }, h('em', { class: 'n' }, pc(l, A.l)), h('i', { style: `width:${100 * l / max}%` })), h('span', { class: 'bf-k' }, t), h('span', { class: 'bf-r', title: `${fint(w)} games` }, h('i', { style: `width:${100 * w / max}%` }), h('em', { class: 'n' }, pc(w, A.w)))]; })), A.d ? h('p', { class: 'pf-y' }, `${plural(A.d, 'draw')}.`) : '');
  }
  const wdl = q => h('span', { class: 'ob', title: `${q.w} won, ${q.d} drawn, ${q.l} lost` }, h('i', { class: 'w', style: `flex:${q.w}` }), q.d ? h('i', { class: 'd', style: `flex:${q.d}` }) : '', h('i', { class: 'l', style: `flex:${q.l}` })), score = q => Math.round(100 * (q.w + q.d / 2) / q.n) + '%';
  function openings(A) { const side = (c, t) => { const L = A.open[c].filter(q => q.n >= 5).slice(0, 5); return h('div', null, h('h3', null, h('i', { class: 'pc ' + c }), t), ...(L.length ? L.map(q => h('div', { class: 'op' }, h('span', { class: 'op-n' }, q.name, h('small', null, fint(q.n))), wdl(q), h('b', { class: 'n' }, score(q)))) : [h('p', { class: 'muted' }, 'Not enough games.')])); }; const avg = ['w', 'b'].flatMap(c => A.open[c]).reduce((a, q) => ({ n: a.n + q.n, x: a.x + q.x }), { n: 0, x: 0 }), m = avg.n ? avg.x / avg.n : 0, bad = ['w', 'b'].flatMap(c => A.open[c].filter(q => q.n >= 30).map(q => ({ ...q, c, z: (q.x / q.n - m) / (.5 / Math.sqrt(q.n)) }))).sort((a, b) => a.z - b.z)[0];
    return card('wide', 'Openings', h('div', { class: 'op-2' }, side('w', 'As White'), side('b', 'As Black')), bad && bad.z <= -2.2 ? h('p', { class: 'pf-y' }, h('b', null, `${bad.name} as ${bad.c === 'w' ? 'White' : 'Black'}`), ` costs ${own ? 'you' : 'them'} the most: ${score(bad)} in ${fint(bad.n)} games, well below ${own ? 'your' : 'their'} other openings.`) : ''); }
  function foes(A) { const L = A.foes.slice(0, 6), pre = isLi(id) ? 'li:' : ''; if (!L.length) return ''; return card('', own ? 'You play them most' : 'They play most', h('div', { class: 'pf-v' }, ...L.map(q => h('div', { class: 'fo' }, photo(pre + q.opp), h('span', null, h('b', null, q.opp), h('small', null, `${q.w} won, ${q.l} lost${q.d ? `, ${q.d} drawn` : ''}`)), h('a', { class: 'button button-empty small', href: `/clone/${encodeURIComponent(pre + q.opp)}?tc=${encodeURIComponent(q.tc)}` }, 'Play clone'))))); }

  // ---------- getting the games ----------
  (async () => {
    const old = await kv.get(cacheKey, null); if (!now()) return; const fine = old && old.v === VERSION; if (fine) { S = old; six.set(S.last); acts.children[1].disabled = false; draw(); info.textContent = since(S); if (Date.now() - old.at < 180e3) return; } else info.replaceChildren(h('i', { class: 'wait-spin sm' }), 'Getting the games…');
    try {
      if (fine && old.last.length) { const L2 = await syncPlayer(id, () => {}, { months: 2 }); if (!now()) return; if (L2.length && L2.at(-1).id === old.last.at(-1).id) { old.at = Date.now(); kv.set(cacheKey, old); return; } }
      const G = await syncPlayer(id, (t, f, n) => { if (now() && !fine) info.replaceChildren(h('i', { class: 'wait-spin sm' }), `${fint(n || 0)} games`); }, { months: own ? 13 : 3 }); if (!now()) return; const N = study(G); await kv.set(cacheKey, N); if (!now()) return; const same = fine && old.last.length && N.last.length && old.last.at(-1).id === N.last.at(-1).id && old.n === N.n; S = N; info.textContent = N.n ? since(N) : 'No games in the last months.'; acts.children[1].disabled = !N.n; if (same) return; six.set(N.last, { pour: !fine }); draw(); if (!fine) land(rest.children, { step: 45 }); if (!N.n) rest.replaceChildren(own2, foot);
    } catch (e) { if (now() && !fine) { info.replaceChildren(e.message, ' ', h('button', { type: 'button', class: 'linkish', onclick: () => page(root, { P, id, own }) }, 'Try again')); rest.replaceChildren(own2, foot); } }
  })();
  const since = s => `The last ${s.last.length} games. ${fint(s.n)} since ${day(s.since * 1000, { month: 'long', year: 'numeric' })}. Click a square to see the game.`;
  async function share(b) { if (!S) return; b.disabled = true; try { const { sharePicture } = await import('../sharecard.js'); await sharePicture({ name, id, S, key, P, stats, link: P && !P.guest ? `${location.origin}/member/${encodeURIComponent(P.name)}` : location.origin }); } catch (e) { toast(e.message || 'Could not make the picture.', 'bad'); } finally { b.disabled = false; } }
}

// somebody else's page is drawn on their board, and it can become yours
function dress(P, six) {
  const [b, set, men] = P.card.split('|'), skin = SKINS[b] || boardFrom(b), C = skin ? [skin.l, skin.d] : { brown: ['#f0d9b5', '#b58863'], green: ['#ffffdd', '#86a666'], walnut: ['#cfa670', '#7a4a2a'], wood4: ['#e7dbc6', '#a88865'] }[b]; if (!C) return; const el = six.closest('.pf') || six; el.style.setProperty('--sq-l', C[0]); el.style.setProperty('--sq-d', C[1]);
  const mineNow = [prefs.get('board', 'brown') === 'custom' ? '' : prefs.get('board', 'brown'), pieceName(), prefs.get('men', '')].join('|'); if (P.card === mineNow) return;
  six.after(h('button', { type: 'button', class: 'linkish pf-u', onclick: e => { const was = [prefs.get('board', 'brown'), prefs.get('skin', null), pieceName(), prefs.get('men', '')], wear = ([n, s, p, m]) => { if (s) prefs.set('skin', s); prefs.set('board', n); prefs.set('piece', p); prefs.set('men', m); useBoard(n, s); usePieces(); applySite(); }; if (!SKINS[b] && skin) prefs.set('boards', [...(prefs.get('boards', null) || []), { id: 'b' + Date.now().toString(36), s: skin }].slice(-12)); wear([SKINS[b] || !skin ? b : 'custom', SKINS[b] ? was[1] : skin || was[1], set, men]); const t = e.currentTarget; t.replaceWith(h('span', { class: 'pf-u' }, 'You are using their board and pieces. ', h('button', { type: 'button', class: 'linkish', onclick: ev => { wear(was); ev.currentTarget.parentNode.remove(); } }, 'Undo'))); } }, `Use ${P.name}’s board${SKINS[b] ? ` (${boardTitle(b)})` : ''} and pieces`));
}

// ---------- what you did here ----------
async function training(el, id, now) {
  const [st, M, D, box, S, O, who] = await Promise.all([getStreak(), kv.get('modes', {}), kv.get('day', null), id ? kv.get('blunders2:' + id.toLowerCase(), null) : null, kv.get('clonescore', {}), kv.get('odds', {}), import('../brain/famous.js').then(m => m.famous()).catch(() => [])]); if (!now()) return;
  const days = new Set(st.days || []), T = today(), cells = Array.from({ length: 35 }, (_, i) => { const d = new Date(Date.now() - (34 - i) * 864e5), k = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; return h('i', { class: days.has(k) ? 'on' : k === T ? 'now' : '', title: d.toLocaleDateString('en-GB', { day: 'numeric', month: 'long' }) + (days.has(k) ? ': trained' : '') }); }), PARTS = (D && D.parts && D.parts.length) || 3, rank = Rank(PARTS, { done: D && new Date().toDateString() === new Date(D.d).toDateString() ? D.done : 0 });
  const cards = box ? box.cards || [] : [], fixed = cards.filter(c => c.n >= 3).length, line = (t, v, href) => h('a', { class: 'pf-e', href }, h('span', null, t), h('b', { class: 'n' }, v)), L = [];
  if (M.mates) L.push(line('Missed mates in a minute', M.mates.best, '/modes/missed-mates')); if (M.traps) L.push(line('Free or trap in a minute', M.traps.best, '/modes/free-or-trap')); for (const k of Object.keys(MODES).filter(k => !MODES[k].race && M[k] && M[k].w + M[k].l > 0).sort((a, b) => M[b].w + M[b].l - M[a].w - M[a].l).slice(0, 4)) L.push(line(MODES[k].name, `${M[k].w}–${M[k].l}`, '/modes/' + k)); if (cards.length) L.push(line('Blunders to fix', cards.length - fixed, '/blunders'));
  const beat = who.map(f => { const b = Object.entries(O).filter(([k, o]) => k.startsWith(f.id.toLowerCase() + ':') && o.best).map(([k, o]) => ({ t: o.best, base: +k.split(':').at(-1).split('+')[0] })).sort((a, b) => b.t / b.base - a.t / a.base)[0]; return b ? { f, b } : null; }).filter(Boolean), names = Object.fromEntries(who.map(f => [f.id.toLowerCase(), f.name])), C = Object.entries(S).map(([k, s]) => ({ k, n: s.w + s.l + s.d, ...s })).sort((a, b) => b.n - a.n).slice(0, 6);
  const parts = el.parts = [h('section', { class: 'panel pf-c' }, h('h2', null, 'Training', h('small', null, st.current ? plural(st.current, 'day') + ' in a row' : ''), st.best > st.current ? h('small', null, `best ${st.best}`) : ''), h('div', { class: 'pf-tr' }, h('div', { class: 'cal', role: 'img', 'aria-label': `${cells.filter(c => c.className === 'on').length} of the last 35 days` }, ...cells), h('div', { class: 'pf-el' }, ...(L.length ? L : [h('p', { class: 'muted' }, 'The last five weeks. Every day you train fills a square.')]))), h('div', { class: 'pf-d' }, rank, h('a', { class: 'button', href: '/train/today' }, rank.n >= PARTS ? 'Go again' : rank.n ? 'Carry on' : 'Start training'))),
    C.length || beat.length ? h('section', { class: 'panel pf-c' }, h('h2', null, 'Clones', who.length ? h('small', null, `${beat.length} of ${who.length} masters beaten`) : ''), h('div', { class: 'pf-v' }, ...C.map(c => { const b = beat.find(x => x.f.id.toLowerCase() === c.k); return h('div', { class: 'fo' }, names[c.k] ? face({ name: names[c.k] }) : photo(c.k), h('span', null, h('b', null, names[c.k] || nameOf(c.k)), h('small', null, `You ${c.w}, they ${c.l}${b ? (b.b.t >= b.b.base ? ', beaten on the same clock' : `, beaten with ${b.b.t} s on their clock`) : ''}`)), h('a', { class: 'button button-empty small', href: '/clone/' + encodeURIComponent(c.k) }, 'Play')); }))) : '']; el.replaceChildren(...parts);
}

// ---------- games played on this site ----------
function history(el, P) {
  if (!P) return; const FILTERS = [['all', 'All'], ['people', 'Against people'], ['hyper', 'Hyperbullet'], ['bullet', 'Bullet'], ['blitz', 'Blitz'], ['rapid', 'Rapid'], ['win', 'Wins'], ['loss', 'Losses']], games = (P.games || []).concat(P.live || []).filter(g => g.result !== 'abort').sort((a, b) => b.created_at - a.created_at); if (!games.length) return;
  const has = k => games.some(g => pass(g, k)), pass = (g, k) => k === 'all' || (k === 'people' ? g.pvp : ['hyper', 'bullet', 'blitz', 'rapid'].includes(k) ? tcOf(g.tc).pool === k : g.result === k); let filter = 'all', all = false; const list = h('tbody'), more = h('button', { type: 'button', class: 'linkish', onclick: () => { all = true; draw(); } });
  const draw = () => { const rows = games.filter(g => pass(g, filter)), L = all ? rows : rows.slice(0, 12); more.hidden = L.length === rows.length; more.textContent = `Show all ${rows.length}`; list.replaceChildren(...L.map(g => h('tr', { class: 'clickable', onclick: () => go((g.pvp ? '/play/live/' : '/game/') + g.id) }, h('td', { class: 'gh-tc' }, h('b', null, tcOf(g.tc).label || TC[g.tc] || g.tc + 's'), h('span', null, tcOf(g.tc).kind || KIND[g.tc] || '')), h('td', { class: 'gh-players' }, h('div', null, h('i', { class: 'pc ' + g.colour }), P.name), h('div', null, h('i', { class: 'pc ' + (g.colour === 'w' ? 'b' : 'w') }), g.pvp ? h('a', { href: '/member/' + encodeURIComponent(g.opp), onclick: e => e.stopPropagation() }, g.opp) : botName(g.bot_r))), h('td', { class: 'gh-res' }, h('span', { class: 'rg-mark ' + (g.result === 'win' ? 'good' : g.result === 'loss' ? 'bad' : '') }, g.result === 'win' ? 'W' : g.result === 'loss' ? 'L' : 'D'), h('span', { class: 'muted small' }, g.reason || RES[g.result])), h('td', { class: 'num muted' }, g.plies ? Math.ceil(g.plies / 2) : '–'), h('td', { class: 'num muted' }, dateStr(Math.floor(g.created_at / 1000)))))); };
  const chips = h('div', { class: 'seg seg-sm' }, ...FILTERS.filter(([k]) => has(k)).map(([k, t]) => h('button', { type: 'button', 'aria-pressed': String(k === filter), onclick: e => { filter = k; all = false; chips.querySelectorAll('button').forEach(b => b.setAttribute('aria-pressed', String(b === e.currentTarget))); draw(); } }, t))); draw(); const R = P.record || {};
  el.replaceChildren(h('section', { class: 'panel pf-c wide' }, h('div', { class: 'card-head' }, h('h2', null, 'Games on Hypechess', h('small', null, `${fint((R.n || 0) + (P.live || []).length)}`)), chips), h('div', { class: 'tbl' }, h('table', { class: 'slist ghist' }, h('thead', null, h('tr', null, h('th', null, 'Time'), h('th', null, 'Players'), h('th', null, 'Result'), h('th', { class: 'num' }, 'Moves'), h('th', { class: 'num' }, 'Date'))), list)), more));
}
