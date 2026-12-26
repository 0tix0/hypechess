// Hypechess — a party: one link, as many people as you like, always the next game, and a table (AGPL-3.0-or-later)
// The games themselves are ordinary matches (modes.js). This page keeps the table beside the board, opens your next game by itself, and
// shows the best running game while you wait. /friday is the same thing, once a week, with a start time.
import { h, go, prefs, toast, now, bus } from '../util.js';
import { Round } from '../round.js';
import { MODES, basesOf, baseFor } from '../shared/room.js';
import { KINDS, seatOf } from '../shared/party.js';
import { matchAt, cleanup as endMatch } from './modes.js';
import { gameSocket } from '../gamesock.js';
import { api, ME, loadMe } from '../account.js';
import { myId } from '../who.js';
import { nameOf } from '../data.js';
import { Demo } from '../demos.js';
import { signOf } from '../modesign.js';
import { play as sound } from '../sound.js';
import { calm } from '../feel.js';
import { endGame } from '../winfx.js';

let vid = 0, off = [];
export function cleanup() { vid++; endMatch(); for (const f of off.splice(0)) f(); }
const SURPRISE = { name: 'Surprise', line: 'A different mode every game.' }, modeOf = k => (k === 'mix' ? SURPRISE : MODES[k]), LIST = [...Object.keys(MODES).filter(k => !MODES[k].race), 'mix'], timesOf = k => basesOf(k === 'mix' ? 'traitor' : k), timeFor = (k, b) => baseFor(k === 'mix' ? 'traitor' : k, b), clockWord = (s, k) => (modeOf(k).bases ? { 1: 'fast', 2: 'normal', 4: 'slow' }[s] : s < 60 ? `${s} seconds` : `${s / 60} minute${s > 60 ? 's' : ''}`), nth = n => n + (n % 100 > 10 && n % 100 < 14 ? 'th' : ['th', 'st', 'nd', 'rd'][n % 10] || 'th');
const okNick = n => /^[A-Za-z0-9_-]{2,25}$/.test(n || ''), nick = () => (ME.user && !ME.user.guest ? ME.user.name : prefs.get('nick', '') || nameOf(myId()) || ''), left = ms => { const s = Math.max(0, Math.ceil(ms / 1000)), d = Math.floor(s / 86400), hh = Math.floor(s / 3600) % 24, m = Math.floor(s / 60) % 60; return d ? `${d} day${d > 1 ? 's' : ''} ${hh} h` : hh ? `${hh} h ${m} min` : `${m}:${String(s % 60).padStart(2, '0')}`; };
async function copy(url, b) { try { await navigator.clipboard.writeText(url); const t = b.textContent; b.textContent = 'Copied'; setTimeout(() => { b.textContent = t; }, 1500); return true; } catch (e) { return false; } }

export async function render(root, id) { cleanup(); return id ? party(root, id) : open(root); }

// ---------- opening one ----------
async function open(root) {
  const my = vid, S = { mode: prefs.get('partyMode', 'traitor'), kind: prefs.get('partyKind', 'all'), base: 0 }; if (!LIST.includes(S.mode)) S.mode = 'traitor'; if (!KINDS[S.kind]) S.kind = 'all'; const baseOf = () => timeFor(S.mode, S.base || prefs.get(modeOf(S.mode).bases ? 'modeRest' : 'modeBase', 0)), box = h('div', { class: 'py-new' }); root.replaceChildren(box); await (ME.ready || loadMe()); if (my !== vid) return;
  const guest = !ME.user || ME.user.guest, name = h('input', { class: 'input', maxlength: '25', value: nick(), placeholder: 'Your name', 'aria-label': 'Your name', autocomplete: 'nickname' });
  const draw = () => box.replaceChildren(h('header', null, h('h1', null, 'Open a party'), h('p', null, 'One link for everybody: friends, a club, a class, a stream. People get their next game by themselves, and a table keeps score. Nobody needs an account.')),
    h('section', null, h('h2', null, 'What do you play?'), h('div', { class: 'py-ms' }, ...LIST.map(k => h('button', { type: 'button', class: 'key', 'aria-pressed': String(k === S.mode), onclick: () => { S.mode = k; S.base = 0; prefs.set('partyMode', k); draw(); } }, signOf(k), h('span', null, modeOf(k).name)))), h('p', { class: 'py-l' }, modeOf(S.mode).line), h('div', { class: 'seg', role: 'group', 'aria-label': 'Time for each side' }, ...timesOf(S.mode).map(b => h('button', { type: 'button', 'aria-pressed': String(b === baseOf()), onclick: () => { S.base = b; draw(); } }, clockWord(b, S.mode).replace(' seconds', ' sec').replace(/ minutes?/, ' min'))))),
    h('section', null, h('h2', null, 'Who plays whom?'), h('div', { class: 'py-ks' }, ...Object.entries(KINDS).map(([k, K]) => h('button', { type: 'button', class: 'key', 'aria-pressed': String(k === S.kind), onclick: () => { S.kind = k; prefs.set('partyKind', k); draw(); } }, h('b', null, K.name), h('span', null, K.line))))),
    guest ? h('section', { class: 'py-nm' }, h('h2', null, 'Your name'), name) : '', h('div', { class: 'py-go' }, h('button', { type: 'button', class: 'button big', onclick: async e => {
      const b = e.currentTarget, n = name.value.trim(); if (guest) { if (!okNick(n)) { name.focus(); return toast('A name of 2 to 25 letters and numbers, without spaces.', 'bad'); } prefs.set('nick', n); } b.disabled = true;
      try { const { id } = await api('/party/new', { mode: S.mode, base: baseOf(), kind: S.kind, name: nick() }); bus.emit('did', 'party'); if (my === vid) go('/party/' + id); } catch (x) { b.disabled = false; toast(x.message, 'bad'); } } }, 'Open the party'))); draw();
}

// ---------- at one ----------
export async function party(root, id, F = null) {
  const my = vid; root.replaceChildren(h('div', { class: 'box friend-box' }, h('p', { class: 'muted' }, h('i', { class: 'wait-spin sm' }), 'Opening the party…'))); await (ME.ready || loadMe()); if (my !== vid) return; const url = `${location.origin}/${F ? 'friday' : 'party/' + id}`, phone = navigator.share && matchMedia('(pointer: coarse)').matches;
  let V = null, me = 0, host = false, out = false, shift = 0, sock = null, inside = false, cur = { id: null, mine: false, done: 0 }, ui = null, demo = null, tick = 0, veil = null, ended = false, opened = false;
  const panel = h('section', { class: 'panel py' }), head = h('header'), say = h('p', { class: 'py-s', role: 'status' }), rows = h('ol', { class: 'py-t' }), foot = h('div', { class: 'py-f' }), change = h('div', { class: 'py-c', hidden: true }); panel.append(head, change, say, rows, foot);
  const at = () => Date.now() + shift, closing = () => !!V.over || (!!V.ends && V.ends <= at()), person = k => V && V.people.map(seatOf).find(p => p.k === k), myGame = () => (me && V ? V.games.find(g => g[1] === me || g[2] === me) : null), P = { panel, buttons: () => [], over: (g, res, watching, quiet) => { if (g !== cur.id || cur.done) return; cur.done = quiet ? 1 : now(); setTimeout(settle, watching ? 3200 : 5200); status(); }, gone: g => { if (g === cur.id) { cur.done = 1; settle(); } } };
  function join(play) { inside = play; if (sock) sock.close(); const q = new URLSearchParams(); if (play) q.set('play', '1'); if (nick()) q.set('n', nick()); let trip = 1e9; sock = gameSocket(`/api/party/${id}/ws?${q}`, { onDown: () => { say.textContent = V ? 'Reconnecting…' : say.textContent; }, onUp: () => { if (V) status(); }, onMsg: m => { if (my !== vid) return; if (m.t === 'pong') { const d = Date.now() - m.at; if (d < trip * 1.3 + 5) { trip = Math.min(trip, d); shift = m.now + d / 2 - Date.now(); } return; } if (m.t === 'you') { me = m.k; host = !!m.host; out = !!m.out; if (out) { sock.close(); say.textContent = 'You were taken off this party.'; } return; } if (m.t === 'party') { if (!V) shift = m.now - Date.now(); hear(m); } } }); }
  off.push(() => { if (sock) sock.close(); clearInterval(tick); if (demo) demo.end(); document.title = 'Hypechess'; });

  const endBtn = h('button', { class: 'button button-empty', type: 'button', onclick: () => { if (endBtn.dataset.sure) return sock.send({ t: 'end' }, true); endBtn.dataset.sure = 1; endBtn.textContent = 'Really end it?'; setTimeout(() => { delete endBtn.dataset.sure; endBtn.textContent = 'End the party'; }, 3000); } }, 'End the party');

  // ---------- the board: your game, else the best one, else the mode by itself ----------
  function show(g, mine) { if (demo) demo.end(); demo = null; veil = null; ui = null; cur = { id: g[0], mine, done: 0 }; matchAt(root, g[3], g[0], P); if (mine && document.hidden) { sound('notify'); document.title = '● Your game is ready'; } else document.title = V.name + ' · Hypechess'; }
  function rest() { // nothing to see yet: the board shows what the mode is about
    if (cur.id == null && ui) return cover(); endMatch(); if (demo) demo.end(); cur = { id: null, mine: false, done: 0 }; ui = Round(root, { orientation: 'w' }); ui.root.classList.add('mo-round', 'py-round', 'py-idle'); ui.metaEl.hidden = true; ui.root.querySelector('.r-table').hidden = true; ui.side.prepend(panel); ui.players({ name: '', bot: true }, { name: '' }); demo = calm() ? null : Demo(null, V.mode === 'mix' ? 'traitor' : V.mode, { board: ui.cg }); if (demo) demo.play(); veil = h('div', { class: 'bl-cover mo-veil low' }); ui.boardEl.parentNode.append(veil); cover();
  }
  function cover() { // what to do now, over the lower part of the board
    if (!veil) return; const n = V.people.map(seatOf).filter(p => p.on).length; if (V.over) return podium(); if (!inside) return veil.replaceChildren(nameBox());
    if (V.starts > at()) return veil.replaceChildren(h('b', { class: 'n' }, left(V.starts - at())), h('span', null, n > 1 ? `${n} people are here. It starts by itself.` : 'You are in. It starts by itself, keep this page open.')); if (veil.firstChild && veil.dataset.n === String(n)) return; veil.dataset.n = n;
    veil.replaceChildren(h('div', { class: 'mo-share' }, h('b', null, n > 1 ? 'The next game starts in a moment' : 'Send the link to everybody'), n > 1 ? '' : h('div', { class: 'row fr-link' }, h('input', { class: 'input', readonly: true, value: url.replace(/^https?:\/\//, ''), onclick: e => e.target.select(), 'aria-label': 'Link' }), h('button', { class: 'button', type: 'button', onclick: e => copy(url, e.currentTarget) }, 'Copy')), n > 1 ? '' : h('span', null, h('i', { class: 'wait-spin sm' }), 'The first game starts when somebody comes.')));
  }
  function nameBox() {
    const i = h('input', { class: 'input', maxlength: '25', value: nick() || '', placeholder: 'Your name', 'aria-label': 'Your name', autocomplete: 'nickname', onkeydown: e => { if (e.key === 'Enter') enter(); } }), enter = () => { const n = i.value.trim(); if (!okNick(n)) { i.focus(); return toast('A name of 2 to 25 letters and numbers, without spaces.', 'bad'); } if (ME.user && ME.user.guest) prefs.set('nick', n); if (veil) { veil.replaceChildren(); delete veil.dataset.n; } join(true); };
    return h('div', { class: 'mo-share' }, h('b', null, ME.user && !ME.user.guest ? `Play as ${ME.user.name}` : 'What is your name?'), h('div', { class: 'row fr-link' }, ME.user && !ME.user.guest ? '' : i, h('button', { class: 'button', type: 'button', onclick: enter }, 'Join')), h('span', null, 'No account needed.'));
  }
  function podium() { const top = V.people.map(seatOf).slice(0, 3); veil.classList.remove('low'); veil.replaceChildren(h('div', { class: 'py-w' }, h('b', null, top[0] && top[0].p ? `${top[0].n} wins` : 'The party is over'), h('ol', null, ...top.filter(p => p.p).map((p, i) => h('li', { class: 'p' + (i + 1) }, h('i', { class: 'n' }, i + 1), h('span', null, p.n), h('strong', { class: 'n' }, p.p)))), h('div', { class: 'row' }, h('a', { class: 'button', href: F ? '/modes/traitor' : '/party' }, F ? 'Play Traitor' : 'Open another party')))); if (!ended) { ended = true; if (inside && top[0] && top[0].p) { if (top[0].k === me) endGame(ui.cg, 'win', { title: 'You win', note: `${top[0].p} points` }); else sound('promote'); } } }
  function settle() {
    if (my !== vid || !V) return; if (V.over) return (cur.mine && !cur.done) || (cur.done > 1 && now() - cur.done < 3000) ? undefined : rest(); const g = myGame(); if (g) { if (cur.id !== g[0]) show(g, true); return; } if (cur.id && !cur.done && V.games.some(x => x[0] === cur.id)) return; if (cur.id && cur.done > 1 && now() - cur.done < (cur.mine ? 5000 : 3000)) return; if (cur.id && !cur.done && cur.mine) return; // the end of my own game comes from the game itself
    const pts = k => (person(k) || { p: 0 }).p, best = V.over ? null : V.games.slice().sort((a, b) => pts(b[1]) + pts(b[2]) - pts(a[1]) - pts(a[2]))[0]; if (best && inside) return cur.id === best[0] ? null : show(best, false); rest();
  }

  // ---------- the panel ----------
  function hear(m) {
    const first = !V, was = V; V = m; if (first || was.name !== m.name || was.mode !== m.mode || was.base !== m.base || was.kind !== m.kind || opened !== host || was.ends !== m.ends || known !== knows()) { opened = host; known = knows(); title(); } if (was && was.mode !== m.mode && !cur.id && ui) { ui = null; } table(); status(); settle(); if (!tick) tick = setInterval(() => { status(); if (V.starts > at() || V.over) cover(); }, 500);
  }
  const knows = () => { const M = person(me); return !!M && M.w + M.d + M.l > 0; }; let known = false; // the rule is only for people who have not played here yet
  // for people in the same room, or in front of a stream: the link as big as the screen
  async function big() { const { qrSvg } = await import('../qr.js'), pic = h('div', { class: 'py-qr-c' }), v = h('div', { class: 'py-qr', role: 'dialog', 'aria-label': 'QR code of the party', tabindex: '-1' }, pic, h('div', null, h('b', null, V.name), h('span', null, 'Point your phone here, type a name and play.'), h('strong', null, url.replace(/^https?:\/\//, '')), h('small', null, 'Press anywhere to close'))), close = e => { if (e.type === 'keydown' && e.key !== 'Escape') return; v.remove(); removeEventListener('keydown', close); }; pic.innerHTML = qrSvg(url); v.onclick = close; addEventListener('keydown', close); document.body.append(v); v.focus(); off.push(() => v.remove()); }
  function title() {
    const line = F ? 'Every Friday, one hour. Win as many games as you can.' : KINDS[V.kind].line; head.replaceChildren(h('div', { class: 'py-h' }, signOf(V.mode), h('h1', null, V.name), h('button', { class: 'button button-empty', type: 'button', onclick: e => (phone ? navigator.share({ title: V.name, text: `${modeOf(V.mode).name} on Hypechess`, url }).catch(() => {}) : copy(url, e.currentTarget)) }, phone ? 'Share' : 'Copy the link')), h('p', null, h('b', null, `${modeOf(V.mode).name}, ${clockWord(V.base, V.mode)}. `), line, knows() ? '' : h('span', { class: 'muted' }, ' ' + modeOf(V.mode).line)), h('div', { class: 'py-x' }, h('button', { class: 'linkish', type: 'button', onclick: big }, 'QR code'), host && !closing() ? h('button', { class: 'linkish', type: 'button', onclick: () => { change.hidden = !change.hidden; } }, 'Change the next games') : ''));
    const pick = (label, L, v, f) => h('label', null, label, h('select', { onchange: e => f(e.target.value) }, ...L.map(([k, t]) => h('option', { value: k, selected: String(k) === String(v) }, t)))); change.replaceChildren(...(host ? [pick('Mode', LIST.map(k => [k, modeOf(k).name]), V.mode, v => sock.send({ t: 'set', mode: v, base: timeFor(v, V.base) })), pick('Time', timesOf(V.mode).map(b => [b, clockWord(b, V.mode)]), V.base, v => sock.send({ t: 'set', mode: V.mode, base: +v })), pick('Who plays whom', Object.entries(KINDS).map(([k, K]) => [k, K.name]), V.kind, v => sock.send({ t: 'set', kind: v }))] : []));
  }
  function table() {
    const L = V.people.map(seatOf), n = L.filter(p => p.on).length; rows.replaceChildren(...L.map((p, i) => h('li', { class: (p.k === me ? 'me ' : '') + (!p.on || p.rest ? 'away ' : '') + (p.plays ? 'plays' : '') }, h('i', { class: 'n' }, i + 1), h('span', { class: 'py-n' }, p.n, p.k === V.king && V.kind === 'hill' ? h('small', null, 'stays') : p.s > 1 ? h('small', { class: p.s > 2 ? 'hot' : '' }, `${p.s} in a row`) : p.rest && p.on ? h('small', null, 'on a break') : ''), h('em', { class: 'n' }, `${p.w}–${p.l}`), h('strong', { class: 'n' }, p.p), host && p.k !== me && !V.over ? h('button', { type: 'button', title: `Take ${p.n} off the party`, 'aria-label': `Take ${p.n} off the party`, onclick: e => { const b = e.currentTarget; if (b.dataset.sure) sock.send({ t: 'kick', k: p.k }); else { b.dataset.sure = 1; b.textContent = 'Sure?'; setTimeout(() => { if (b.isConnected) { delete b.dataset.sure; b.textContent = '✕'; } }, 2500); } } }, '✕') : '')));
    const M = person(me); foot.replaceChildren(h('span', { class: 'muted' }, `${n} ${n === 1 ? 'person' : 'people'} here, ${V.n} game${V.n === 1 ? '' : 's'} played. A win is 2 points, and 4 after two in a row.`), h('div', { class: 'row' }, M && !closing() ? h('button', { class: 'button button-empty', type: 'button', onclick: () => sock.send({ t: 'rest', on: !M.rest }, true) }, M.rest ? 'I’m back' : 'Take a break') : !inside && !V.over && cur.id ? h('button', { class: 'button', type: 'button', onclick: () => { inside = false; rest(); } }, 'Join') : '', host && !closing() ? endBtn : ''));
  }
  function status() {
    if (!V || out) return; const M = person(me), g = myGame(), t = at(), others = V.people.map(seatOf).filter(p => p.on && !p.rest && p.k !== me).length; let s = '';
    if (V.over) s = ''; else if (!g && V.starts <= t && closing()) return void (say.hidden = false, say.textContent = 'The last games are running. The result comes in a moment.'); else if (V.starts > t) s = [`Starts in `, h('b', { class: 'n' }, left(V.starts - t))]; else if (g) s = ['You play ', h('b', null, (person(g[1] === me ? g[2] : g[1]) || { n: 'somebody' }).n)]; else if (M && M.rest) s = 'You are on a break. Press “I’m back” for the next game.';
    else if (M && cur.mine && cur.done > 1 && now() - cur.done < 5000) s = ['Next game in ', h('b', { class: 'n' }, Math.ceil((5000 - (now() - cur.done)) / 1000))]; else if (M && !others) s = 'Nobody else is here yet. Send the link.'; else if (M && V.kind !== 'all') { const i = V.line.indexOf(me); s = V.king === me || (V.kind === 'host' && host) ? 'The next one in line plays you in a moment.' : i >= 0 ? `You are ${nth(i + 1)} in line.` : 'You get in line in a moment.'; } else if (M) s = 'You get the next player who is free.'; else if (cur.id) s = 'You are watching.';
    if (V.ends && V.starts <= t && !V.over && s) s = [...[].concat(s), h('span', { class: 'muted' }, t < V.ends ? `, ${left(V.ends - t)} left` : '. This is the last game')]; say.hidden = !s; if (!(typeof s === 'string' && say.textContent === s)) say.replaceChildren(...[].concat(s));
  }
  const info = await api('/party/' + id).catch(() => null); if (my !== vid) return; if (!info) return root.replaceChildren(h('div', { class: 'box friend-box' }, h('h2', null, 'This party is over'), h('p', { class: 'muted' }, 'A link works for a day after the last game.'), h('a', { class: 'button big', href: '/party' }, 'Open a new one')));
  join(!!nick());
}
