// Hypechess — live lobby client: who is online, challenges in and out (AGPL-3.0-or-later)
// Every signed-in tab keeps one socket to the lobby, so a challenge reaches you on any page, like Lichess.
import { h, bus, go, toast } from './util.js';
import { ME } from './account.js';
import { play } from './sound.js';
import { TCS, PVP_TCS } from './shared/config.js';
import { flairSrc, botName } from './config.js';
import { gameSocket } from './gamesock.js';

export const LOBBY = { online: [], games: [], incoming: [], outgoing: null, playing: null, up: false };
export const DECLINE = { generic: "I'm not accepting challenges at the moment.", later: 'This is not the right time for me, please ask again later.', tc: "I'm not accepting challenges with this time control." };
export const flairUrl = f => (f ? '/' + flairSrc(f).replace(/^\//, '') : null);
let sock = null, wantId = null;
const emit = () => bus.emit('lobby', LOBBY);
const tx = o => { if (sock && sock.send(o)) return true; toast('Not connected. Try again in a moment.', 'bad'); return false; };

// ---------- games in progress ----------
export const gameOf = id => LOBBY.games.find(g => g.id === id) || null;
export const sideName = p => (p.botR ? botName(p.botR) : p.name);
export const watchHref = id => { const g = gameOf(id); return (g && g.kind === 'bot' ? '/play/watch/' : '/play/live/') + id; };
export const tcOfGame = g => (TCS[g.tc] || {}).label || g.label || g.tc;
// your own running game: where to go back to (a clone game only lives in the tab that plays it)
export const myGame = () => { const g = LOBBY.playing && gameOf(LOBBY.playing); return g && g.kind !== 'clone' ? { ...g, href: (g.kind === 'bot' ? '/play/rated/' : '/play/live/') + g.id } : null; };

export function startLobby() {
  const check = () => { const id = ME.user ? ME.user.name : null; if (id === wantId) return; stop(); wantId = id; if (id) connect(); };
  bus.on('me', check); check();
}
function stop() { if (sock) sock.close(); sock = null; Object.assign(LOBBY, { online: [], games: [], incoming: [], outgoing: null, playing: null, up: false }); emit(); }
function connect() { sock = gameSocket('/api/lobby/ws', { onMsg, beat: 15000, onUp: () => { LOBBY.up = true; emit(); }, onDown: () => { LOBBY.up = false; emit(); } }); }
function onMsg(m) {
  const me = ME.user && ME.user.name;
  switch (m.t) {
    case 'pong': return;
    case 'hello':
      LOBBY.online = m.list; LOBBY.games = m.games || []; LOBBY.playing = m.playing;
      LOBBY.incoming = m.challenges.filter(c => c.to.name === me); LOBBY.outgoing = m.challenges.find(c => c.from.name === me) || null;
      if (LOBBY.outgoing) waiting(LOBBY.outgoing); break;
    case 'online': LOBBY.online = m.list; LOBBY.games = m.games || []; LOBBY.playing = (m.list.find(p => p.name === me) || {}).playing || null; break;
    case 'challenge': LOBBY.incoming = LOBBY.incoming.filter(c => c.id !== m.c.id).concat(m.c); play('challenge'); bus.emit('challenge-in', m.c); break;
    case 'sent': LOBBY.outgoing = m.c; waiting(m.c); break;
    case 'declined': if (LOBBY.outgoing && LOBBY.outgoing.id === m.id) { play('notify'); LOBBY.outgoing = null; waiting(null, `${m.by} declined the challenge.`, DECLINE[m.reason] || DECLINE.generic); } break;
    case 'gone':
      LOBBY.incoming = LOBBY.incoming.filter(c => c.id !== m.id);
      if (LOBBY.outgoing && LOBBY.outgoing.id === m.id) { const c = LOBBY.outgoing; LOBBY.outgoing = null;
        if (m.why === 'expired') waiting(null, 'No answer.', `${c.to.name} did not answer in time.`); else if (m.why === 'left') waiting(null, `${c.to.name} has left.`); else if (m.why === 'playing') waiting(null, `${c.to.name} started another game.`); else waiting(null); }
      break;
    case 'start': LOBBY.outgoing = null; LOBBY.incoming = []; waiting(null); play('start'); go('/play/live/' + m.id); break;
    case 'invite': bus.emit('invite', m); break;
    case 'invited': bus.emit('invited', m); break;
    case 'err': toast(m.text, 'bad'); bus.emit('lobby-err', m.text); break;
  }
  emit();
}
export const invite = (tc, colour) => tx({ t: 'invite', tc, colour });
export const uninvite = () => { if (sock) sock.send({ t: 'uninvite' }); };
export const peek = id => sock && sock.send({ t: 'peek', id });
export const join = id => tx({ t: 'join', id });
export const challenge = (name, tc, colour) => tx({ t: 'challenge', to: name, tc, colour });
export const cancel = () => { if (LOBBY.outgoing) tx({ t: 'cancel', id: LOBBY.outgoing.id }); LOBBY.outgoing = null; waiting(null); emit(); };
export const accept = id => tx({ t: 'accept', id });
export const decline = (id, reason = 'generic') => { tx({ t: 'decline', id, reason }); LOBBY.incoming = LOBBY.incoming.filter(c => c.id !== id); emit(); };
export const tcText = id => { const t = TCS[id]; return t ? `${t.label} • ${t.kind}` : id; };
const colourText = c => (c === 'w' ? 'White' : c === 'b' ? 'Black' : 'Random side');

// ---------- the waiting box after you send a challenge (Lichess "Waiting for opponent") ----------
let box = null;
function waiting(c, head = '', text = '') {
  if (box) { box.remove(); box = null; }
  if (!c && !head) return;
  const kids = c
    ? [h('div', { class: 'wait-spin' }), h('p', null, 'Waiting for ', h('b', null, c.to.name), '…'), h('p', { class: 'muted small' }, `${tcText(c.tc)} • Casual • ${colourText(c.colour)}`),
      h('button', { class: 'button button-empty', onclick: cancel }, 'Cancel')]
    : [h('p', null, h('b', null, head)), text ? h('p', { class: 'muted' }, text) : null, h('button', { class: 'button', onclick: () => waiting(null) }, 'OK')];
  box = h('div', { class: 'modal-veil' }, h('div', { class: 'modal wait-box', role: 'dialog', 'aria-live': 'polite' }, ...kids));
  document.body.append(box);
}

// ---------- the challenge dialog: time control grid, then pick a colour to send ----------
export function challengeDialog(name, send = (tc, c) => challenge(name, tc, c), title = null) {
  let tc = localStorage.getItem('hc:pvpTc') || '60'; if (!PVP_TCS.includes(tc)) tc = '60';
  const grid = h('div', { class: 'ch-grid' }, ...PVP_TCS.map(id => { const t = TCS[id];
    return h('button', { class: 'ch-tc', 'aria-pressed': String(id === tc), onclick: e => { tc = id; grid.querySelectorAll('.ch-tc').forEach(b => b.setAttribute('aria-pressed', String(b === e.currentTarget))); } },
      h('span', { class: 'ch-l' }, t.label), h('span', { class: 'ch-k' }, t.kind)); }));
  const king = (c, t) => h('button', { class: 'ch-col ' + c, title: t, 'aria-label': 'Play as ' + t.toLowerCase(), onclick: () => { localStorage.setItem('hc:pvpTc', tc); close(); send(tc, c === 'random' ? 'r' : c[0]); } },
    h('i', { class: 'ch-king' }));
  const veil = h('div', { class: 'modal-veil', onclick: e => { if (e.target === veil) close(); } },
    h('div', { class: 'modal ch-modal', role: 'dialog', 'aria-label': 'Challenge ' + name },
      h('button', { class: 'modal-x', 'aria-label': 'Close', onclick: () => close() }, '×'),
      h('h2', null, title || ['Challenge ', h('b', null, name)]), h('p', { class: 'muted small' }, 'Casual'), grid,
      h('div', { class: 'ch-cols' }, king('black', 'Black'), king('random', 'Random'), king('white', 'White'))));
  const onKey = e => { if (e.key === 'Escape') close(); };
  function close() { veil.remove(); removeEventListener('keydown', onKey); }
  addEventListener('keydown', onKey); document.body.append(veil);
}

// ---------- header: the challenge icon, its badge and menu ----------
export function challengeButton() {
  const badge = h('i', { class: 'ch-badge', hidden: true });
  const btn = h('button', { class: 'ch-btn', title: 'Challenges', 'aria-label': 'Challenges', 'aria-haspopup': 'menu' });
  btn.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 3l7.5 7.5M3 4l1-1M14.5 9.5L20 4V3h-1l-5.5 5.5M7 13l-3 3 1 1-2 2 2 2 2-2 1 1 3-3M17 13l3 3-1 1 2 2-2 2-2-2-1 1-3-3M9.5 14.5l-6-6M14.5 14.5l6-6" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/></svg>';
  btn.append(badge);
  const menu = h('div', { class: 'ch-menu', hidden: true, role: 'menu' });
  const wrap = h('span', { class: 'ch-wrap', hidden: true }, btn, menu);
  const draw = () => {
    wrap.hidden = !ME.user; const n = LOBBY.incoming.length; badge.hidden = !n; badge.textContent = n;
    menu.replaceChildren(...(n ? LOBBY.incoming.map(row) : [h('p', { class: 'muted ch-empty' }, 'No challenges.')]));
    if (!n && !menu.hidden && document.activeElement !== btn) menu.hidden = true;
  };
  const row = c => {
    const reasons = h('div', { class: 'ch-reasons', hidden: true }, ...Object.entries(DECLINE).map(([k, t]) => h('button', { onclick: () => decline(c.id, k) }, t)));
    return h('div', { class: 'ch-row' },
      h('div', { class: 'ch-who' }, h('span', { class: 'avatar sm letter' }, c.from.name[0].toUpperCase()),
        h('div', null, h('b', null, c.from.name, c.from.flair ? h('img', { class: 'flair', src: flairUrl(c.from.flair), alt: '' }) : null), h('span', { class: 'muted small' }, `${tcText(c.tc)} • Casual`))),
      h('div', { class: 'ch-act' },
        h('button', { class: 'ch-yes', title: 'Accept', 'aria-label': 'Accept', onclick: () => accept(c.id) }, '✓'),
        h('button', { class: 'ch-no', title: 'Decline', 'aria-label': 'Decline', onclick: e => { e.stopPropagation(); reasons.hidden = !reasons.hidden; } }, '✕')), reasons);
  };
  btn.onclick = e => { e.stopPropagation(); menu.hidden = !menu.hidden; };
  document.addEventListener('click', e => { if (!wrap.contains(e.target)) menu.hidden = true; });
  bus.on('lobby', draw); bus.on('me', draw);
  bus.on('challenge-in', () => { draw(); menu.hidden = false; }); // a new challenge opens the menu
  draw();
  return wrap;
}
