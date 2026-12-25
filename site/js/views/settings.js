// Hypechess — Settings: a real board on the left, what you can change on the right (AGPL-3.0-or-later)
import { h, prefs, toast, go, bus } from '../util.js';
import { ME, loadMe, api, logout, changePassword } from '../account.js';
import { PIECES } from '../themes.js';
import { pieceName, usePieces, useLook, boardName } from '../skin.js';
import { MEN, readMen, painted } from '../men.js';
import { THEMES, ACCENTS, accentOf, applySite, resetLook } from '../look.js';
import { boardShelves, code } from '../boardeditor.js';
import { tryBoard } from '../tryboard.js';
import { play } from '../sound.js';
import { soundPanel } from '../soundpanel.js';
import { row, group, seg, pref, toggle, flag, range, paint } from '../rows.js';
import { myId, whoBox, setMyId } from '../who.js';
import { nameOf, isLi } from '../data.js';
import { avatarEl, shrink, flagOf } from './user.js';

const TABS = [['board', 'Board'], ['pieces', 'Pieces'], ['moves', 'Moves'], ['clock', 'Clock'], ['sound', 'Sound'], ['site', 'Site'], ['profile', 'Profile'], ['account', 'Account']], OLD = { password: 'account' };
const COUNTRIES = 'AE AR AT AU BA BD BE BG BR CA CH CL CN CO CZ DE DK DZ EG ES FI FR GB GE GR HR HU ID IE IL IN IQ IR IS IT JO JP KE KR KW KZ LB LT LV LY MA MX MY NG NL NO NZ OM PE PH PK PL PS PT QA RO RS RU SA SD SE SG SI SK SY TH TN TR UA US UY UZ VN YE ZA'.split(' ');
const regionName = (() => { try { const d = new Intl.DisplayNames(['en'], { type: 'region' }); return c => d.of(c); } catch (e) { return c => c; } })();
let T = null, off = [];
export function cleanup() { if (T) T.kill(); T = null; off.forEach(f => f()); off = []; sendCard(); }

export async function render(root, section = '') {
  cleanup(); await (ME.ready || loadMe()); section = OLD[section] || section || 'board'; if (!TABS.some(t => t[0] === section)) section = 'board'; const me = section === 'profile' || section === 'account';
  const left = h('div', { class: 'st-b' }), body = h('div', { class: 'st-o' }), tabs = h('nav', { class: 'st-t', 'aria-label': 'Settings' }, ...TABS.map(([k, t]) => h('a', { href: '/settings/' + k, class: k === section ? 'active' : '', 'aria-current': k === section ? 'page' : null }, t)));
  root.replaceChildren(h('div', { class: 'st' + (me ? ' me' : '') }, left, h('div', { class: 'st-m' }, h('header', null, h('h1', null, 'Settings'), tabs), body))); const on = tabs.querySelector('.active'); if (on) tabs.scrollLeft = on.offsetLeft - 40;
  if (!me) T = tryBoard(left); else if (section === 'profile') card(left); ({ board, pieces, moves, clock, sound, site, profile, account })[section](body, left);
}

// ---------- board ----------
function board(el) {
  const L = useLook();
  el.replaceChildren(boardShelves(), group('Around the board',
    row('Coordinates', null, flag('coords', true, 'Coordinates', v => T.cg.set({ coordinates: v }))),
    row('Round corners', null, range('Round corners', L.r, 0, 24, 2, '', v => useLook({ r: v }))),
    row('Frame', null, paint('Frame colour', L.frameC, v => useLook({ frameC: v })), range('Frame', L.frame, 0, 14, 1, '', v => useLook({ frame: v }))),
    row('Board size', 'On this device', range('Board size', prefs.get('boardSize', 100), 60, 100, 5, '%', v => { prefs.set('boardSize', v); applySite(); })), classic()));
}
const classic = () => h('button', { type: 'button', class: 'linkish st-x', onclick: () => { resetLook(); toast('Back to the classic board and settings. Your own boards are still here.', 'ok'); render(document.querySelector('#main'), location.pathname.split('/')[2]); } }, 'Back to the classic look');

// ---------- pieces ----------
function pieces(el) {
  const sets = h('div', { class: 'ps' }), tints = h('div', { class: 'ps ps-c' }), own = h('div', { class: 'st-r' }), L = useLook(), C = () => readMen(prefs.get('men', ''));
  const show = async (box, set, men) => { const c = readMen(men); for (const i of box.querySelectorAll('[data-p]')) i.style.backgroundImage = c ? await painted(set, i.dataset.p, c[i.dataset.p[0]]).catch(() => '') : `url(/piece/${set}/${i.dataset.p}.svg)`; };
  const tile = (k, name, L, on, pick) => h('button', { type: 'button', class: 'pt2 swatch', dataset: { v: k }, 'aria-pressed': String(on), onclick: pick }, h('span', { class: 'pt-b' }, ...L.map((p, i) => h('i', { class: (i + (i > 2)) % 2 ? 'd' : '', 'data-p': p }))), h('span', { class: 'bt-n' }, name));
  function draw() { const set = pieceName(), men = prefs.get('men', '');
    sets.replaceChildren(...PIECES.map(([k, t]) => { const b = tile(k, t, ['wK', 'bN', 'wQ', 'bB', 'wP', 'bR'], k === set, () => { prefs.set('piece', k); usePieces(); draw(); }); show(b, k, men); return b; }));
    tints.replaceChildren(...MEN.map(([m, t]) => { const b = tile(m, t, ['wN', 'bQ'], m === men, () => { prefs.set('men', m); usePieces(); draw(); }); show(b, set, m); return b; }));
    const c = C() || { w: '#ffffff', b: '#2b2723' }, set1 = p => { const n = { ...(C() || c), ...p }; prefs.set('men', `w:${n.w},b:${n.b}`); usePieces(); clearTimeout(draw.t); draw.t = setTimeout(() => { for (const b of sets.children) show(b, b.dataset.v, prefs.get('men', '')); for (const b of tints.children) b.setAttribute('aria-pressed', String(b.dataset.v === prefs.get('men', ''))); }, 160); };
    own.replaceChildren(h('div', { class: 'st-l' }, h('b', null, 'Your own colours'), h('span', null, 'Any set, any two colours')), h('div', { class: 'st-c' }, paint('White pieces', c.w, v => set1({ w: v })), paint('Black pieces', c.b, v => set1({ b: v })))); }
  draw(); el.replaceChildren(sets, group('Colours', tints, own), group('Size', row('Piece size', null, range('Piece size', L.men, 80, 108, 2, '%', v => useLook({ men: v }))), row('Shadow under the pieces', null, toggle('Shadow under the pieces', L.shadow, v => useLook({ shadow: v }))), classic()));
}

// ---------- moves ----------
function moves(el) {
  const L = useLook(), re = () => T.build(); T.show('dots');
  el.replaceChildren(group('Moving',
    row('How you move', 'Drag a piece, or click it and then the square', pref('moveBy', 'both', [['both', 'Both'], ['drag', 'Drag'], ['click', 'Click']], 'How you move', re)),
    row('Piece animation', null, pref('anim', 80, [[0, 'Off'], [80, 'Fast'], [200, 'Smooth']], 'Piece animation', re)),
    row('Promotion', null, pref('autoQueen', true, [[true, 'Always a queen'], [false, 'Ask me']], 'Promotion')),
    row('Ask before you resign', null, flag('askResign', true, 'Ask before you resign'))),
  group('Premoves',
    row('Premoves', 'A premove costs a tenth of a second', pref('premoves', 'many', [['many', 'As many as you like'], ['one', 'One'], ['off', 'Off']], 'Premoves', re)),
    row('Colour', null, paint('Premove colour', L.pre, v => { useLook({ pre: v }); T.show('pre'); }))),
  group('Help on the board',
    row('Where a piece can go', null, seg([['dot', 'Dots'], ['ring', 'Rings'], ['fill', 'Squares'], ['off', 'Off']], L.dots, v => { useLook({ dots: v }); T.show('dots'); }, 'Where a piece can go')),
    row('Show the last move', null, flag('showLast', true, 'Show the last move', v => T.cg.set({ highlight: { lastMove: v } }))),
    row('Arrow colour', 'Draw with the right mouse button', paint('Arrow colour', L.arrow, v => { useLook({ arrow: v }); T.cg.set({ drawable: { autoShapes: [{ orig: 'c4', dest: 'f7', brush: 'orange' }] } }); }))));
}

// ---------- clock ----------
function clock(el) {
  T.show('low'); const re = () => { applySite(); T.build(); T.show('low'); };
  el.replaceChildren(group(null,
    row('Size', null, pref('clockSize', 'n', [['n', 'Normal'], ['l', 'Large'], ['xl', 'Very large']], 'Clock size', re)),
    row('Their clock', 'Next to yours, you see both at once', pref('clockAt', 'sides', [['sides', 'On their side'], ['together', 'Next to yours']], 'Their clock', re)),
    row('Tenths of a second', null, pref('tenths', 10, [[0, 'Never'], [10, 'Under 10 s'], [20, 'Under 20 s'], [60, 'Under a minute']], 'Tenths of a second', re)),
    row('Low time warning', 'A sound, once', pref('lowAt', 5, [[3, '3 s'], [5, '5 s'], [10, '10 s'], [20, '20 s']], 'Low time warning', () => play('low')))));
}

// ---------- sound ----------
const sound = el => el.replaceWith(soundPanel());

// ---------- site ----------
function site(el) {
  const colours = h('div', { class: 'st-ac', role: 'group', 'aria-label': 'Colour' }), draw = () => colours.replaceChildren(...ACCENTS.map(([k, t]) => { const [p, a] = accentOf(k); return h('button', { type: 'button', title: t, 'aria-label': t, 'aria-pressed': String(prefs.get('accent', '') === k), style: `--a:${p};--b:${a}`, onclick: () => { prefs.set('accent', k); applySite(); draw(); } }, h('i'), h('i'), h('span', null, t)); })); draw();
  const key = (k, t) => h('li', null, h('kbd', null, k), h('span', null, t));
  el.replaceChildren(group('Look', row('Theme', null, pref('theme', 'dark', THEMES, 'Theme', applySite)), h('div', { class: 'st-r tall' }, h('div', { class: 'st-l' }, h('b', null, 'Colour'), h('span', null, 'Buttons, lines and marks')), colours)),
    group('While you play', row('Only the board and the clocks', 'Everything else hides until the game is over', flag('zenAuto', false, 'Only the board and the clocks', () => T.build())),
      row('Celebrate a win', 'Each win in a row plays one step higher', h('button', { type: 'button', class: 'linkish', onclick: () => import('../winfx.js').then(m => { play('win'); m.show(T.cg, { title: 'Checkmate', note: '3 wins in a row', loser: 'black' }); setTimeout(() => T && T.idle(), 3200); }) }, 'Show me'), flag('winfx', true, 'Celebrate a win')),
      row('Less movement', 'No animations around the site', flag('calm', false, 'Less movement', applySite))),
    group('Keys', h('ul', { class: 'st-k' }, key('F', 'Turn the board'), key('Z', 'Only the board and the clocks'), key('← →', 'Go through the moves'), key('↑ ↓', 'First and last move'), key('Enter', 'Next, or start'), key('R', 'Start a run again'), key('Right click', 'Cancel premoves, put a piece back, draw arrows'))), h('section', { class: 'st-g' }, classic()));
}

// ---------- profile ----------
const needAccount = (el, what) => el.replaceChildren(group(null, h('div', { class: 'st-no' }, h('h3', null, what), h('p', null, 'With a free account your name, training and settings follow you to every device.'), h('div', { class: 'row' }, h('a', { class: 'button big', href: '/signup' }, 'Create an account'), h('a', { class: 'button button-empty big', href: '/login' }, 'Log in')))));
// how other people see you
function card(el) {
  const draw = () => { const u = ME.user; el.replaceChildren(!u || u.guest ? h('div', { class: 'pc-c' }, avatarEl(nameOf(myId()) || '?', null, 'xl'), h('h2', null, nameOf(myId()) || 'You')) : h('div', { class: 'pc-c' }, avatarEl(u.name, u.avatar, 'xl'), h('h2', null, u.name, u.country ? h('span', { class: 'cflag', title: u.country }, flagOf(u.country)) : ''), h('p', null, u.bio || h('span', { class: 'muted' }, 'No bio yet.')), h('a', { class: 'button button-empty', href: '/member/' + encodeURIComponent(u.name) }, 'See your profile'))); }; draw(); off.push(bus.on('me', draw) || (() => {}));
}
function profile(el) {
  const u = ME.user, name = h('div', { class: 'st-r tall' }), drawName = () => name.replaceChildren(h('div', { class: 'st-l' }, h('b', null, 'Your chess name'), h('span', null, 'Your statistics, training and clones come from its games')), h('div', { class: 'st-c wide' }, myId() ? [h('b', { class: 'st-id' }, nameOf(myId()), h('small', null, isLi(myId()) ? 'Lichess' : 'chess.com')), h('button', { type: 'button', class: 'button button-empty small', onclick: () => name.replaceChildren(whoBox({ focus: true, pick: id => { setMyId(id); drawName(); toast('Name saved', 'ok'); } })) }, 'Change')] : whoBox({ pick: id => { setMyId(id); drawName(); } }))); drawName();
  if (!u || u.guest) { const box = h('div'); needAccount(box, 'Your own profile'); return el.replaceChildren(group(null, name), ...box.childNodes); }
  const changed = (v, text) => { u.avatar = v; toast(text, 'ok'); loadMe(); }, busy = async (b, f) => { b.disabled = true; try { await f(); } catch (e) { toast(e.message, 'bad'); } finally { b.disabled = false; } };
  const file = h('input', { type: 'file', accept: 'image/*', hidden: true, onchange: async () => { const f = file.files[0]; if (!f) return; if (f.size > 30e6) return toast('That picture is over 30 MB.', 'bad'); try { changed((await api('/me/avatar', await shrink(f))).v, 'Picture updated'); } catch (e) { toast(e.message, 'bad'); } finally { file.value = ''; } } });
  // a picture made from your own board and pieces
  const men = h('div', { class: 'st-av' }, ...['wK', 'wQ', 'wR', 'wB', 'wN', 'wP', 'bK', 'bQ', 'bR', 'bB', 'bN', 'bP'].map((p, i) => h('button', { type: 'button', class: (i + (i > 5)) % 2 ? '' : 'd', 'aria-label': 'Use this piece as your picture', onclick: e => busy(e.currentTarget, async () => changed((await api('/me/avatar', await piecePicture(p, !((i + (i > 5)) % 2)))).v, 'Picture updated')) }, h('i', { class: 'hbp ' + p }))));
  const bio = h('textarea', { class: 'input', maxlength: 300, rows: 3, placeholder: 'Your favourite opening, your goal, your time control…' }), count = h('small', null), say = () => { count.textContent = `${bio.value.length} of 300`; }; bio.value = u.bio || ''; bio.oninput = () => { say(); later(); }; say();
  const country = h('select', { class: 'select', onchange: () => save() }, h('option', { value: '' }, 'Not shown'), ...COUNTRIES.map(c => [c, regionName(c)]).sort((a, b) => a[1].localeCompare(b[1])).map(([c, n]) => h('option', { value: c }, `${flagOf(c)}  ${n}`))); country.value = u.country || '';
  const state = h('span', { class: 'st-s', 'aria-live': 'polite' }); let t = 0; const later = () => { clearTimeout(t); state.textContent = ''; t = setTimeout(save, 900); };
  async function save() { clearTimeout(t); try { await api('/me/profile', { bio: bio.value, country: country.value || null }); u.bio = bio.value.trim(); u.country = country.value || null; state.textContent = 'Saved'; bus.emit('me'); } catch (e) { state.textContent = e.message; } }
  off.push(() => { if (t && bio.value.trim() !== (u.bio || '')) save(); });
  el.replaceChildren(group('Picture', h('div', { class: 'row st-pic' }, h('button', { type: 'button', class: 'button', onclick: () => file.click() }, 'Upload a picture'), u.chesscom || (myId() && !isLi(myId())) ? h('button', { type: 'button', class: 'button button-empty', onclick: e => busy(e.currentTarget, async () => changed((await api('/me/avatar', { from: 'chesscom' })).v, 'Picture updated')) }, 'Use my chess.com picture') : null, h('button', { type: 'button', class: 'button button-empty', onclick: e => busy(e.currentTarget, async () => { await api('/me/avatar', { remove: true }); changed(null, 'Picture removed'); }) }, 'Remove'), file), h('p', { class: 'st-h' }, 'Or one of your own pieces on your own board:'), men),
    group('About you', h('label', { class: 'st-f' }, h('b', null, 'Bio', count), bio), row('Country', null, country), name, h('div', { class: 'st-e' }, state)));
}
async function piecePicture(p, dark) {
  const n = 256, cv = h('canvas', { width: n, height: n }), c = cv.getContext('2d'), css = getComputedStyle(document.documentElement), men = readMen(prefs.get('men', '')), im = new Image();
  const bg = document.querySelector('.hb-bg') || document.body.appendChild(h('div', { class: 'hb-bg', hidden: true })), url = /url\("?([^")]+)"?\)/.exec(getComputedStyle(bg).backgroundImage); c.fillStyle = css.getPropertyValue(dark ? '--sq-d' : '--sq-l').trim() || (dark ? '#b58863' : '#f0d9b5'); c.fillRect(0, 0, n, n);
  if (url) try { const b = new Image(); b.src = url[1]; await b.decode(); const q = b.width / 8; c.drawImage(b, dark ? q * 3 : q * 2, q * 2, q, q, 0, 0, n, n); } catch (e) { /* the plain colour is fine */ }
  im.src = men ? (await painted(pieceName(), p, men[p[0]])).slice(5, -2) : `/piece/${pieceName()}/${p}.svg`; await im.decode(); const s = n * .9; c.drawImage(im, (n - s) / 2, (n - s) / 2, s, s); const [mime, d] = [['image/webp', cv.toDataURL('image/webp', .9)], ['image/png', cv.toDataURL('image/png')]].find(([m, u]) => u.startsWith('data:' + m)); return { mime, data: d.split(',')[1] };
}

// ---------- account ----------
const device = ua => { const os = /iPhone|iPad/.test(ua) ? 'iPhone or iPad' : /Android/.test(ua) ? 'Android' : /Windows/.test(ua) ? 'Windows' : /Mac OS/.test(ua) ? 'Mac' : /CrOS/.test(ua) ? 'Chromebook' : /Linux/.test(ua) ? 'Linux' : '', br = /Edg\//.test(ua) ? 'Edge' : /OPR\//.test(ua) ? 'Opera' : /Firefox\//.test(ua) ? 'Firefox' : /Chrome\//.test(ua) ? 'Chrome' : /Safari\//.test(ua) ? 'Safari' : 'A browser'; return br + (os ? ` on ${os}` : ''); };
function account(el, left) {
  const u = ME.user; card(left); if (!u || u.guest) return needAccount(el, 'You are playing as a guest');
  const list = h('div', { class: 'st-dv' }, h('p', { class: 'muted' }, 'Loading…')), draw = async () => { try { const { rows } = await api('/account/devices'); list.replaceChildren(...rows.map(d => row(device(d.ua), (d.here ? 'This one. ' : '') + 'Signed in ' + new Date(d.at).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric' }), d.here ? h('span', { class: 'st-here' }, 'Now') : h('button', { type: 'button', class: 'button button-empty small', onclick: async () => { try { await api('/account/devices', { id: d.id }); toast('Signed out there', 'ok'); draw(); } catch (e) { toast(e.message, 'bad'); } } }, 'Sign out')))); } catch (e) { list.replaceChildren(h('p', { class: 'muted' }, e.message)); } }; draw();
  const field = (t, i, help) => h('label', { class: 'st-f' }, h('b', null, t, help ? h('small', null, help) : null), i), pw = a => h('input', { class: 'input', type: 'password', autocomplete: a, required: true, minlength: a[0] === 'n' ? 8 : null });
  const cur = pw('current-password'), nw = pw('new-password'), nw2 = pw('new-password'), msg = h('p', { class: 'fb bad', 'aria-live': 'polite' }), btn = h('button', { class: 'button', type: 'submit' }, 'Change password'), old = pw('current-password'), rec = h('div');
  const change = h('form', { onsubmit: async e => { e.preventDefault(); msg.textContent = nw.value.length < 8 ? 'Use at least 8 characters.' : nw.value !== nw2.value ? 'The new passwords do not match.' : ''; if (msg.textContent) return; btn.disabled = true; try { await changePassword(cur.value, nw.value); cur.value = nw.value = nw2.value = ''; toast('Password changed. Other devices are signed out.', 'ok'); draw(); } catch (x) { msg.textContent = x.message; } finally { btn.disabled = false; } } }, field('Current password', cur), field('New password', nw, 'at least 8 characters'), field('New password again', nw2), msg, btn);
  rec.append(h('form', { onsubmit: async e => { e.preventDefault(); try { const [{ recoveryCode }, { showCode }] = await Promise.all([import('../account.js'), import('./login.js')]); showCode(rec, await recoveryCode(old.value)); } catch (x) { toast(x.message, 'bad'); } } }, h('p', { class: 'st-h' }, 'If you forget your password, this code lets you set a new one. A new code cancels the old one.'), field('Your password', old), h('button', { class: 'button', type: 'submit' }, 'Get a new code')));
  el.replaceChildren(group('Where you are signed in', list, h('div', { class: 'row st-pic' }, h('button', { type: 'button', class: 'button button-empty', onclick: async () => { await logout(); go('/'); } }, 'Sign out'), h('button', { type: 'button', class: 'button button-empty', onclick: async () => { await logout(true); go('/'); toast('Signed out everywhere', 'ok'); } }, 'Sign out everywhere'))),
    group('Password', h('details', { class: 'st-d' }, h('summary', null, 'Change your password'), change), h('details', { class: 'st-d' }, h('summary', null, 'Get a recovery code'), rec)),
    group('Your data', row('Download everything', 'What Hypechess keeps about you, in one file', h('a', { class: 'button button-empty small', href: '/api/account/export' }, 'Download')),
      row('Delete the account', 'Your games, puzzles and picture go for good. Games against other people stay, without your name', h('button', { type: 'button', class: 'button button-red small', onclick: async () => { const c = prompt(`Delete your account for good? Type ${u.name} to confirm.`); if (!c) return; try { await api('/account/delete', { confirm: c }); await loadMe(); go('/'); toast('Your account is deleted.'); } catch (e) { toast(e.message, 'bad'); } } }, 'Delete'))));
}

// your board and pieces, for your profile page
function sendCard() { const u = ME.user; if (!u || u.guest) return; const b = boardName(), c = [b === 'custom' ? code(prefs.get('skin', null)) : b, pieceName(), prefs.get('men', '')].join('|'); if (c === (u.card || 'brown|cburnett|')) return; u.card = c; api('/me/card', { card: c }).catch(() => {}); }
