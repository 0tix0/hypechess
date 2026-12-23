// Hypechess — Settings, chess.com style: a menu on the left, one panel at a time (AGPL-3.0-or-later)
import { h, prefs, toast, go } from '../util.js';
import { ME, loadMe, api, logout, changePassword } from '../account.js';
import { PIECES, fixPiece } from '../themes.js';
import { boardEditor } from '../boardeditor.js';
import { play, SOUND_SETS, setSoundSet } from '../sound.js';
import { avatarEl, shrink, flagOf } from './user.js';

const SECTIONS = [['profile', 'Profile'], ['board', 'Board and pieces'], ['sound', 'Sound'], ['password', 'Password'], ['account', 'Account']];
const COUNTRIES = 'AE AR AT AU BA BD BE BG BR CA CH CL CN CO CZ DE DK DZ EG ES FI FR GB GE GR HR HU ID IE IL IN IQ IR IS IT JO JP KE KR KW KZ LB LT LV LY MA MX MY NG NL NO NZ OM PE PH PK PL PS PT QA RO RS RU SA SD SE SG SI SK SY TH TN TR UA US UY UZ VN YE ZA'.split(' ');
const regionName = (() => { try { const d = new Intl.DisplayNames(['en'], { type: 'region' }); return c => d.of(c); } catch (e) { return c => c; } })();

export async function render(root, section = 'profile') {
  await (ME.ready || loadMe());
  if (!ME.user) { go('/login?next=/settings', true); return; }
  const guest = ME.user.guest, LIST = guest ? SECTIONS.filter(s => s[0] === 'board' || s[0] === 'sound') : SECTIONS;
  if (!LIST.some(s => s[0] === section)) section = LIST[0][0];
  const panel = h('div', { class: 'box set-panel' });
  const menu = h('nav', { class: 'set-menu', 'aria-label': 'Settings' }, h('h1', null, 'Settings'),
    ...LIST.map(([k, t]) => h('a', { href: '/settings/' + k, class: k === section ? 'active' : '' }, t)), guest ? h('a', { href: '/signup' }, 'Create an account') : null);
  root.replaceChildren(h('div', { class: 'settings' }, menu, panel));
  ({ profile, board, sound, password, account })[section](panel);
}

const field = (label, control, help) => h('label', { class: 'set-field' }, h('span', { class: 'set-label' }, label), control, help ? h('span', { class: 'set-help' }, help) : null);

function profile(panel) {
  const u = ME.user;
  const pic = h('div', { class: 'set-pic' }, avatarEl(u.name, u.avatar, 'xl'));
  const file = h('input', { type: 'file', accept: 'image/*', hidden: true });
  file.onchange = async () => {
    const f = file.files[0]; if (!f) return; if (f.size > 30e6) return toast('That picture is over 30 MB.', 'bad');
    try { const r = await api('/me/avatar', await shrink(f)); u.avatar = r.v; pic.replaceChildren(avatarEl(u.name, r.v, 'xl')); toast('Picture updated', 'ok'); loadMe(); }
    catch (e) { toast(e.message, 'bad'); } finally { file.value = ''; }
  };
  const bio = h('textarea', { class: 'input', maxlength: 300, rows: 4, placeholder: 'Your chess in a line or two: favourite opening, goals, time control…' }); bio.value = u.bio || '';
  const count = h('span', { class: 'set-help' }, `${bio.value.length}/300`); bio.oninput = () => { count.textContent = `${bio.value.length}/300`; };
  const country = h('select', { class: 'select' }, h('option', { value: '' }, 'Not shown'), ...COUNTRIES.map(c => [c, regionName(c)]).sort((a, b) => a[1].localeCompare(b[1])).map(([c, n]) => h('option', { value: c }, `${flagOf(c)}  ${n}`)));
  country.value = u.country || '';
  const cc = h('input', { class: 'input', placeholder: 'chess.com username', autocomplete: 'off', spellcheck: 'false' }); cc.value = u.chesscom || prefs.get('me', {})?.user || '';
  const save = h('button', { class: 'button', type: 'submit' }, 'Save changes');
  const form = h('form', { class: 'set-form', onsubmit: async e => {
    e.preventDefault(); save.disabled = true;
    try {
      await api('/me/profile', { bio: bio.value, country: country.value || null });
      const name = cc.value.trim();
      if (name !== (u.chesscom || '')) { await api('/account/chesscom', { name }); if (name) prefs.set('me', { site: 'cc', user: name }); }
      await loadMe(); toast('Profile saved', 'ok');
    } catch (err) { toast(err.message, 'bad'); } finally { save.disabled = false; }
  } },
    h('h2', null, 'Profile'),
    h('div', { class: 'set-pic-row' }, pic, h('div', null,
      h('div', { class: 'row' }, h('button', { class: 'button button-empty', type: 'button', onclick: () => file.click() }, 'Upload picture'),
        h('button', { class: 'button button-empty', type: 'button', onclick: async () => { try { await api('/me/avatar', { remove: true }); u.avatar = null; pic.replaceChildren(avatarEl(u.name, null, 'xl')); loadMe(); toast('Picture removed'); } catch (e) { toast(e.message, 'bad'); } } }, 'Remove')),
      h('p', { class: 'set-help' }, 'Any photo works. It is cropped square and shrunk to 256 pixels.'), file)),
    field('Bio', bio, null), count,
    field('Country', country),
    field('chess.com account', cc, 'Used for analysis, clones and puzzles picked for you.'),
    h('div', { class: 'set-actions' }, save, h('a', { class: 'button button-empty', href: '/member/' + encodeURIComponent(u.name) }, 'View profile')));
  panel.replaceChildren(form);
}

function board(panel) {
  const D = document.documentElement;
  const preview = h('div', { class: 'board-wrap set-preview' }, h('div', { class: 'cg-board-el' }));
  const pick = (k, list, cur, apply) => h('div', { class: 'swatches' }, ...list.map(([v, t]) => h('button', { type: 'button', class: 'swatch ' + k, 'aria-pressed': String(v === cur), dataset: { v }, onclick: e => {
    prefs.set(k, v); apply(v); e.currentTarget.parentNode.querySelectorAll('.swatch').forEach(b => b.setAttribute('aria-pressed', String(b === e.currentTarget))); } },
    h('i', { class: 'sw-piece', style: `background-image:url(/piece/${v}/wN.svg)` }), h('span', null, t))));
  const seg = (k, def, opts) => { const cur = String(prefs.get(k, def)); const el = h('div', { class: 'seg' }, ...opts.map(([v, t]) => h('button', { type: 'button', 'aria-pressed': String(String(v) === cur), onclick: e => { prefs.set(k, v); el.querySelectorAll('button').forEach(b => b.setAttribute('aria-pressed', String(b === e.currentTarget))); if (k === 'theme') D.dataset.theme = v; } }, t))); return el; };
  const size = h('input', { type: 'range', min: 60, max: 100, value: prefs.get('boardSize', 100) });
  size.oninput = () => { prefs.set('boardSize', +size.value); D.style.setProperty('--board-scale', size.value / 100); };
  panel.replaceChildren(h('div', { class: 'set-form' }, h('h2', null, 'Board and pieces'),
    h('div', { class: 'set-board' }, h('div', null,
      h('span', { class: 'set-label' }, 'Board'), boardEditor(),
      h('span', { class: 'set-label' }, 'Pieces'), pick('piece', PIECES, fixPiece(prefs.get('piece', 'hype')), v => D.dataset.piece = v)), preview),
    field('Piece animation', seg('anim', 80, [[0, 'Off'], [80, 'Fast'], [200, 'Smooth']])),
    field('Coordinates', seg('coords', true, [[true, 'Show'], [false, 'Hide']])),
    field('Promotion', seg('autoQueen', true, [[true, 'Always queen'], [false, 'Let me choose']])),
    field('Win celebration', h('div', { class: 'row' }, seg('winfx', true, [[true, 'On'], [false, 'Off']]), h('button', { class: 'button button-empty', type: 'button', onclick: () => pv && import('../winfx.js').then(m => { play('win'); m.show(pv, { title: 'Checkmate', note: '3 wins in a row', loser: 'black' }); }) }, 'Show me')), 'Each win in a row plays one step higher.'),
    field('Board size', size),
    field('Site theme', seg('theme', 'dark', [['dark', 'Dark'], ['light', 'Light']]))));
  let pv = null; setTimeout(() => import('../board.js').then(b => { pv = b.makeBoard(preview.firstChild, { fen: 'r1bqkb1r/pppp1ppp/2n2n2/4p3/2B1P3/5N2/PPPP1PPP/RNBQK2R', viewOnly: true, coordinates: true }); }), 0);
}

function sound(panel) {
  const vol = h('input', { type: 'range', min: 0, max: 100, value: prefs.get('volume', 70) });
  const val = h('b', null, `${vol.value}%`);
  vol.oninput = () => { val.textContent = `${vol.value}%`; }; vol.onchange = () => { prefs.set('volume', +vol.value); play('move'); };
  const test = (t, k) => h('button', { class: 'button button-empty', type: 'button', onclick: () => play(k) }, t);
  const cur = prefs.get('soundSet', 'wood');
  const sets = h('div', { class: 'bots' }, ...SOUND_SETS.map(([k, t]) => h('button', { type: 'button', class: 'chip', 'aria-pressed': String(k === cur), onclick: async e => {
    sets.querySelectorAll('.chip').forEach(c => c.setAttribute('aria-pressed', String(c === e.currentTarget))); await setSoundSet(k); play('move'); } }, t)));
  panel.replaceChildren(h('div', { class: 'set-form' }, h('h2', null, 'Sound'),
    h('span', { class: 'set-label' }, 'Sound set'), sets, h('p', { class: 'set-help', style: 'margin:6px 0 18px' }, 'Wood, Felt and Stone are Hypechess\'s own. Piano, Retro, Futuristic and Effects are Lichess\'s free sound sets (by Enigmahack).'),
    field('Volume', h('div', { class: 'row' }, vol, val), 'Set it to 0 to turn sounds off.'),
    h('span', { class: 'set-label' }, 'Listen'), h('div', { class: 'row' }, test('Move', 'move'), test('Capture', 'capture'), test('Check', 'check'), test('Castle', 'castle'), test('Promotion', 'promote'), test('Game start', 'start'), test('Win', 'win'), test('Loss', 'loss'), test('Draw', 'draw'), test('Low time', 'low'))));
}

function password(panel) {
  const cur = h('input', { class: 'input', type: 'password', autocomplete: 'current-password', required: true });
  const nw = h('input', { class: 'input', type: 'password', autocomplete: 'new-password', required: true, minlength: 8 });
  const nw2 = h('input', { class: 'input', type: 'password', autocomplete: 'new-password', required: true, minlength: 8 });
  const msg = h('p', { class: 'fb bad', 'aria-live': 'polite' });
  const btn = h('button', { class: 'button', type: 'submit' }, 'Change password');
  panel.replaceChildren(h('form', { class: 'set-form narrow', onsubmit: async e => {
    e.preventDefault(); msg.textContent = '';
    if (nw.value.length < 8) { msg.textContent = 'Use at least 8 characters.'; return; }
    if (nw.value !== nw2.value) { msg.textContent = 'The new passwords do not match.'; return; }
    btn.disabled = true;
    try { await changePassword(cur.value, nw.value); cur.value = nw.value = nw2.value = ''; toast('Password changed', 'ok'); }
    catch (err) { msg.textContent = err.message; } finally { btn.disabled = false; }
  } }, h('h2', null, 'Password'), field('Current password', cur), field('New password', nw, 'At least 8 characters.'), field('Repeat new password', nw2), msg, h('div', { class: 'set-actions' }, btn)));
}

function account(panel) {
  const u = ME.user;
  panel.replaceChildren(h('div', { class: 'set-form' }, h('h2', null, 'Account'),
    h('p', null, 'Signed in as ', h('b', null, u.name), '.'),
    h('div', { class: 'set-actions' },
      h('button', { class: 'button button-empty', onclick: async () => { await logout(); go('/'); } }, 'Sign out'),
      h('button', { class: 'button button-empty', onclick: async () => { await logout(true); go('/'); toast('Signed out everywhere', 'ok'); } }, 'Sign out on all devices')),
    h('h3', null, 'Your data'), h('p', { class: 'set-help' }, 'Download everything Hypechess stores about you.'),
    h('div', { class: 'set-actions' }, h('a', { class: 'button button-empty', href: '/api/account/export' }, 'Download my data')),
    h('h3', { class: 'danger' }, 'Delete account'), h('p', { class: 'set-help' }, 'Removes your account, bot games, puzzles and picture for good. Games against other people stay, without your name. This cannot be undone.'),
    h('div', { class: 'set-actions' }, h('button', { class: 'button button-red', onclick: async () => {
      const c = prompt(`Delete your account for good? Type ${u.name} to confirm.`); if (!c) return;
      try { await api('/account/delete', { confirm: c }); ME.user = null; go('/'); toast('Account deleted', 'ok'); } catch (e) { toast(e.message, 'bad'); } } }, 'Delete my account'))));
}
