// Hypechess — Modes: chess with one thing changed, against seven who have a face, a friend with a link, or whoever is around (AGPL-3.0-or-later)
// One board for everything: it shows what a mode is about, and the same board is played on when you press Play. The rules are in
// shared/variant.js and shared/room.js; a match is carried by `net` (this tab, or the server) and drawn by vargame.js or freegame.js.
import { h, kv, go, prefs, toast, bus, now } from '../util.js';
import { col } from '../board.js';
import { Round, confirmBtn } from '../round.js';
import { START } from '../chesslib.js';
import { MODES, basesOf, baseFor, Room, fresh, endText } from '../shared/room.js';
import { online, shareBox, waitBox, goneBox, countdown, rematch, laughs } from '../match.js';
import { api, ME, loadMe } from '../account.js';
import { myName, myId, photo } from '../who.js';
import { markActivity } from '../streak.js';
import { endGame } from '../winfx.js';
import { play as sound, note, chord } from '../sound.js';
import { calm } from '../feel.js';
import { freeBot } from '../brain/freebot.js';
import { varFoe } from '../brain/varfoe.js';
import { varGame } from '../vargame.js';
import { freeGame } from '../freegame.js';
import { Demo } from '../demos.js';
import { signOf } from '../modesign.js';
import { sign } from '../stage.js';
import { SHOWN, showSomeone } from '../shown.js';
import { face } from '../cast.js';
import { FOES, ORDER, GOALS, goalText, at as rec, open, next, known, strength, record, slips as stepOf, GROW } from '../foes.js';
import { Seat } from '../talk.js';
import { haunt } from '../haunt.js';

let live = null, sub = null, seq = 0;
export function cleanup() { seq++; if (live) live.kill(); live = null; if (sub) sub.cleanup(); sub = null; }
const RACES = { 'missed-mates': 'mates', 'free-or-trap': 'traps' }, LIST = Object.keys(MODES).filter(k => !MODES[k].race), store = () => kv.get('modes', {}), keep = async (k, v) => { const all = await store(); all[k] = v; await kv.set('modes', all); };
const clockWord = (s, k) => (MODES[k].bases ? { 1: 'Fast', 2: 'Normal', 4: 'Slow' }[s] : s < 60 ? `${s} sec` : `${s / 60} min`), baseOf = k => baseFor(k, prefs.get(MODES[k].bases ? 'modeRest' : 'modeBase', 0));
const them = who => FOES[who].name.replace('The ', 'the '), met = A => LIST.reduce((n, k) => n + rec(A[k], 'pawn').w + rec(A[k], 'pawn').l, 0); // met: games against the Pawn, in all modes

export async function render(root, mode, id) {
  cleanup(); if (mode && !MODES[mode]) return go('/modes', true); if (id === 'friend') return invite(root, mode, false);
  if (id === 'play' || Object.hasOwn(FOES, id || '')) { history.replaceState(history.state, '', '/modes/' + mode); const S = (await store())[mode]; return match(root, mode, null, null, id !== 'play' && (open(S, id) || (ME.user && ME.user.role === 'admin')) ? id : next(S)); }
  if (mode && MODES[mode].race) { sub = await import('./rush.js'); return sub.render(root, RACES[mode], null, id ? { id, mode } : null); } return id ? match(root, mode, id) : hall(root, mode);
}

// ---------- the three modes, and in each of them seven to beat ----------
const dots = m => h('span', { class: 'cf-m', 'aria-hidden': 'true' }, ...[0, 1, 2].map(i => h('i', { class: m[i] ? 'on' : '' })));
const tick = () => { const e = h('i', { class: 'gl-t' }); e.innerHTML = sign('ok'); return e; };
export const goals = (mode, who, m, got = []) => h('ul', { class: 'gl' }, ...GOALS[mode].map(([t], i) => h('li', { class: (m[i] ? 'on' : '') + (got.includes(i) ? ' got' : '') }, tick(), h('span', null, goalText(t, who)))));
async function hall(root, first) {
  const my = seq, S = await store(); if (my !== seq) return; let at = first || prefs.get('modeLast', LIST[0]); if (!LIST.includes(at)) at = LIST[0]; let demo = null, timer = 0, who = next(S[at]), faces = [];
  const ui = Round(root, { orientation: 'w' }), panel = h('section', { class: 'panel md' }); ui.root.classList.add('mo-round', 'md-round'); ui.metaEl.hidden = true; ui.side.prepend(panel); ui.root.querySelector('.r-table').hidden = true;
  const hint = h('p', { class: 'dm-l' }), line = (t, st) => { hint.textContent = t; hint.className = 'dm-l ' + st; }; ui.boardEl.parentNode.after(hint);
  const tabs = h('div', { class: 'md-t', role: 'tablist', 'aria-label': 'Modes' }, ...LIST.map(k => h('button', { type: 'button', role: 'tab', 'data-k': k, onclick: () => choose(k) }, signOf(k), h('span', null, MODES[k].name)))), body = h('div', { class: 'md-b1' });
  panel.replaceChildren(tabs, body);
  const seg = k => h('div', { class: 'seg seg-sm', role: 'group', 'aria-label': MODES[k].bases ? 'Speed' : 'Time for each side' }, ...basesOf(k).map(b => h('button', { type: 'button', 'aria-pressed': String(b === baseOf(k)), title: MODES[k].bases ? `A piece rests ${b} second${b > 1 ? 's' : ''}` : null, onclick: e => { prefs.set(MODES[k].bases ? 'modeRest' : 'modeBase', b); e.currentTarget.parentNode.replaceWith(seg(k)); } }, clockWord(b, k))));
  // somebody who is waiting for a person right now
  let waiting = []; const wait1 = h('div', { class: 'md-w' }), drawWait = () => { const n = waiting.filter(o => o.mode === at)[0]; wait1.replaceChildren(n ? h('button', { type: 'button', class: 'md-j', onclick: () => go(`/modes/${at}/${n.id}`) }, h('i', { class: 'r-dot on' }), `${n.name} is waiting for somebody`) : ''); };
  function drawBody() {
    faces.forEach(f => f.end()); faces = []; const K = MODES[at], M = S[at], x = rec(M, who), F = FOES[who], done = ORDER.filter(k => rec(M, k).w).length, go1 = h('button', { type: 'button', class: 'button big md-go', onclick: () => play() }, h('span', null, h('b', null, `Play ${them(who)}`), h('small', null, x.w ? `Beaten ${x.w === 1 ? 'once' : x.w + ' times'}` : x.l ? `You have lost ${x.l === 1 ? 'once' : x.l + ' times'}` : done ? 'Not beaten yet' : 'It starts easy')));
    const grid = h('div', { class: 'cf-g', role: 'group', 'aria-label': 'Who you play', style: `--n:${ORDER.length}` }, ...ORDER.map(k => { const ok = open(M, k), r = rec(M, k), f = face(k, { dark: !ok }); faces.push(f); if (ok && r.w && k !== who) f.feel('bored'); return h('button', { type: 'button', class: 'cf' + (k === who ? ' on' : '') + (ok ? '' : ' shut') + (r.w ? ' won' : ''), disabled: !ok || null, 'aria-pressed': String(k === who), title: ok ? FOES[k].name : `Beat ${them(ORDER[ORDER.indexOf(k) - 1])} first`, onclick: () => { who = k; note(ORDER.indexOf(k) % 5, { gain: .5 }); drawBody(); } }, f.el, dots(r.m)); }));
    body.replaceChildren(h('h1', { class: 'sr-only' }, K.name), h('p', { class: 'md-p' }, K.line), grid, h('div', { class: 'cf-i' }, h('h2', null, F.name), h('p', null, F.line), h('p', { class: 'cf-h' + (known(M, who) ? '' : ' un') }, known(M, who) ? F.habit[at] : 'It has a habit. Find out which.'), goals(at, who, x.m)), seg(at), h('div', { class: 'md-b' }, go1, h('a', { class: 'button button-empty big md-f', href: `/modes/${at}/friend` }, signOf('link'), h('span', null, h('b', null, 'Play a friend'), h('small', null, 'Send a link, no account needed')))), wait1, h('nav', { class: 'md-x', 'aria-label': 'More ways to play' }, h('button', { type: 'button', class: 'linkish', onclick: () => seek(root, at) }, 'Play whoever is around'), h('a', { class: 'linkish', href: '/party' }, 'Open a party'), h('a', { class: 'linkish', href: at === 'traitor' ? '/rules/traitor' : '/rules/#' + at }, 'Rules'))); drawWait();
  }
  function choose(k, quiet = false) {
    at = k; who = next(S[k]); prefs.set('modeLast', k); tabs.querySelectorAll('button').forEach(b => b.setAttribute('aria-selected', String(b.dataset.k === k))); if (!quiet) history.replaceState(history.state, '', '/modes/' + k); if (demo) demo.end(); demo = Demo(null, k, { board: ui.cg, line, onTry: () => { const b = body.querySelector('.md-go'); if (!b) return; b.classList.remove('nudge'); void b.offsetWidth; b.classList.add('nudge'); } }); demo.play(); ui.players({ name: '', bot: true }, { name: '' }); document.title = MODES[k].name + ' · Hypechess'; drawBody();
  }
  const play = () => { const k = at, w = who; if (demo) demo.end(); demo = null; stop(); match(root, k, null, null, w); }, stop = () => { clearInterval(timer); clearInterval(odd); removeEventListener('keydown', key, true); faces.forEach(f => f.end()); faces = []; };
  const key = e => { if (!panel.isConnected) return removeEventListener('keydown', key, true); if (e.target.closest && e.target.closest('input, textarea, a, .seg')) return; const L = ORDER.filter(k => open(S[at], k)), i = L.indexOf(who), d = e.key === 'ArrowRight' || e.key === 'ArrowDown' ? 1 : e.key === 'ArrowLeft' || e.key === 'ArrowUp' ? -1 : 0; if (d && L.length > 1) { e.preventDefault(); e.stopImmediatePropagation(); who = L[(i + d + L.length) % L.length]; drawBody(); } else if (e.key === 'Enter' && !e.target.closest('button')) { e.preventDefault(); play(); } }; addEventListener('keydown', key, true);
  const odd = setInterval(() => { const f = faces[0]; if (!f || document.hidden || calm() || !met(S) || Math.random() < .35) return; f.glitch(120); const n = who === 'pawn' && body.querySelector('.cf-i h2'); if (n) { n.textContent = 'The Pawn?'; setTimeout(() => { n.textContent = FOES.pawn.name; }, 170); } }, 7000);
  const look = async () => { if (document.hidden) return; try { const j = await api('/mode/open'); if (my !== seq) return; waiting = j.open || []; drawWait(); } catch (e) { /* later */ } };
  live = { kill() { if (demo) demo.end(); demo = null; stop(); } }; choose(at, true); look(); timer = setInterval(look, 9000);
}

// ---------- a link for a friend, or a seat for whoever comes ----------
async function invite(root, mode) {
  const my = seq; root.replaceChildren(h('div', { class: 'box friend-box' }, h('p', { class: 'muted' }, 'Opening a room…')));
  try { await (ME.ready || loadMe()); const { id } = await api('/mode/new', { mode, base: baseOf(mode) }); if (my === seq) go(`/modes/${mode}/${id}`, true); }
  catch (e) { if (my === seq) root.replaceChildren(h('div', { class: 'box friend-box' }, h('h2', null, 'The room did not open'), h('p', { class: 'muted' }, e.message), h('div', { class: 'row' }, h('a', { class: 'button', href: `/modes/${mode}/friend` }, 'Try again'), h('a', { class: 'button button-empty', href: `/modes/${mode}/play` }, 'Play the computer')))); }
}
async function seek(root, mode) { const my = seq; try { await (ME.ready || loadMe()); const { id } = await api('/mode/find', { mode, base: baseOf(mode) }); if (my === seq) go(`/modes/${mode}/${id}`); } catch (e) { toast(e.message, 'bad'); } }

// ---------- what carries a match in this tab ----------
function local(mode, names, bot, on, opt) {
  const room = new Room(fresh('here', mode, Date.now(), opt)); let timer = 0, dead = false, busy = false; const net = { off: 0, picked: null };
  const flush = () => { if (busy || dead) return; busy = true; while (room.out.length) { const [to, m] = room.out.shift(), text = JSON.stringify(m); if (m.t === 'dawn' || (m.t === 'room' && m.phase !== 'play')) net.picked = null; for (const [who, hear] of [['a', on], ['b', m => bot.hear(m)]]) if (to === who || to === '*') try { hear(JSON.parse(text)); } catch (e) { console.error(e); } } // one mistake in drawing never stops the game
    busy = false; clearTimeout(timer); const d = room.due(); if (d != null && !dead) timer = setTimeout(() => { if (dead) return; room.tick(Date.now()); flush(); }, Math.max(4, d - Date.now())); };
  const from = seat => m => { if (dead) return; if (seat === 'a' && m.t === 'spy') net.picked = m.at; room.msg(seat, m, Date.now()); if (m.t === 'again' && seat === 'a') room.msg('b', m, Date.now()); flush(); }; bot.send = from('b');
  return Object.assign(net, { send: from('a'), begin() { room.sit('b', 2, names[1], Date.now()); room.sit('a', 1, names[0], Date.now()); flush(); }, close() { dead = true; clearTimeout(timer); bot.end(); }, level(l) { if (bot.level) bot.level(l); } });
}

// ---------- a match on the page ----------
// P: a party has its own panel, its own next game, and its own idea of what happens afterwards (views/party.js) · foe: which of the seven
export function matchAt(root, mode, id, P) { seq++; return match(root, mode, id, P); }
async function match(root, mode, id, P = null, foe = null) {
  if (live) live.kill(); live = null; const my = seq, K = MODES[mode], A0 = await store(), S0 = A0[mode] || { w: 0, l: 0 }, step = foe === 'pawn' || (!foe && !id) ? stepOf(met(A0)) : 0; if (id) await (ME.ready || loadMe()); if (my !== seq) return; if (!id && !foe) foe = next(S0);
  const ui = Round(root, { orientation: 'w', onLive: () => D.resync(), onView: i => D.view && D.view(i), clocks: 'sides' }), F = foe && FOES[foe]; ui.root.classList.add('mo-round', 'mo-' + mode, 'on'); ui.metaEl.hidden = true;
  const score = h('div', { class: 'mo-sc', hidden: true }), side = h('section', { class: 'panel mo-p' + (F ? ' vs' : '') }, h('div', { class: 'mo-ph' }, signOf(mode), h('h1', null, F ? F.name : K.name), h('a', { class: 'linkish', href: '/modes/' + mode }, F ? K.name : 'All modes'))); ui.side.prepend(P ? P.panel : side); if (P) { ui.root.classList.add('py-round'); ui.side.append(ui.root.querySelector('.r-table')); } // one column beside the board, however long the table is
  const fun = laughs(ui, i => net.send({ t: 'emo', i }));
  // whoever sits opposite you: their face beside the board, and small on the line above it
  const seat1 = F ? Seat(foe, { odd: foe === 'pawn' ? [0, .22, .6][step] : 0, bare: foe === 'pawn' && step > 1, first: mode === 'traitor' && foe === 'pawn' && !rec(S0, 'pawn').w && !rec(S0, 'pawn').l, what: () => (bot.secret ? bot.secret() : 0), square: s => { const b = ui.boardEl.getBoundingClientRect(), x = s.charCodeAt(0) - 97, y = +s[1] - 1, q = ui.cg.orientation === 'black'; return [b.left + ((q ? 7 - x : x) + .5) * b.width / 8, b.top + ((q ? y : 7 - y) + .5) * b.height / 8]; } }) : null; let goalsEl = null;
  if (F) { ui.root.classList.add('vs-on'); goalsEl = goals(mode, foe, rec(S0, foe).m); side.append(seat1.card, goalsEl); ui.root.querySelector('.r-top').append(seat1.tip); } else side.append(h('p', null, K.line), score); if (P) P.panel.after(fun.bar); else if (id) side.append(fun.bar);
  const veil = h('div', { class: 'bl-cover mo-veil', hidden: true }), cover = (...k) => { veil.hidden = !k.length; veil.replaceChildren(...k); }; ui.boardEl.parentNode.append(veil);
  let V = null, seat = 'a', names = {}, seen = null, stop = () => {}, over = false, demo = null, began = 0, nights = 0, slips = 0; const watching = () => seat === 's', opp = () => (seat === 'b' ? 'a' : 'b'), who = () => (watching() ? 'a' : seat), tell = (k, x) => { if (seat1) seat1.hear(k, x); if (!ghost) return; if (k === 'dusk') { ghost.night(true); nights++; if (step > 1) bot.level(Math.min(15, Math.round(lv + nights * GROW))); } else if (k === 'pick') ghost.night(false); else if (k === 'betrayed' || k === 'win') setTimeout(() => ghost && ghost.scare(), k === 'win' ? 1500 : 2500); else if (k === 'lost' && x && x.k > 0) { slips++; if (mode !== 'traitor' && slips === 2) setTimeout(() => ghost && ghost.scare(), 700); else if (Math.random() < .6) setTimeout(() => ghost && ghost.strike(1.6), 350); } };
  let ghost = null; const lv = F ? strength(S0, foe, mode) : 0, bot = id ? null : K.turns ? varFoe(lv, mode, { how: mode === 'traitor' ? F.how : {}, tell, saw: () => net.picked }) : freeBot(lv), opt = { base: baseOf(mode), quick: true, ...(F && mode === 'level-up' ? { perk: foe } : {}), ...(F && mode === 'no-turns' ? { rest: F.rest } : {}) };
  const net = id ? online(id, hear) : local(mode, [myName(), F.name], bot, hear, opt), D = K.turns ? varGame(ui, net, mode, { you: () => seat, names: () => names, tell }) : freeGame(ui, net, { tell });
  if (foe === 'pawn') ghost = haunt(ui, seat1, step);
  live = { kill() { if (ghost) ghost.end(); stop(); if (demo) demo.end(); demo = null; net.close(); D.kill(); if (seat1) seat1.end(); } }; ui.cg.set({ fen: START, movable: { color: undefined, dests: new Map() }, viewOnly: false, drawable: { enabled: false, visible: true, autoShapes: [], shapes: [] } });
  // while nobody has come yet, the board shows what the mode is about
  const scene = on => { if (on && id && !demo && !calm()) { demo = Demo(null, mode, { board: ui.cg }); demo.play(); } else if (!on && demo) { demo.end(); demo = null; } };
  function people() {
    const a = who(), b = opp(); ui.players(F ? { name: F.name, pic: seat1.small, bot: true } : { name: names[b] || 'Your opponent', online: V ? V.here[b] : null }, { name: names[a] || 'You', pic: id || !myId() ? null : photo(myId(), 'bar', myName()), online: id && V ? V.here[a] : null });
    if (!F && V && V.score.a + V.score.b + V.score.d) { score.hidden = false; side.classList.add('again'); score.replaceChildren(h('b', { class: 'n' }, V.score[a]), h('span', null, watching() ? names[a] : 'You'), h('b', { class: 'n' }, V.score[b]), h('span', null, names[b] || 'Them')); }
  }
  function hear(m) {
    if (my !== seq) return; if (m.t === 'gone') return P ? P.gone(id) : cover(...goneBox(mode)); if (m.t === 'down') { if (seen) ui.notice('Reconnecting…'); return; } if (m.t === 'up') { ui.notice(''); return; }
    if (m.t === 'here') { V.here = m.here; V.again = m.again; people(); if (over) buttons(); return; }
    if (m.t === 'emo') return fun.show(m, m.seat === who()); if (m.t !== 'room') { if (m.t === 'over') { const w = D.pause ? D.pause() : 0; V.phase = 'over'; if (!w) return end(m); setTimeout(() => { if (my === seq && !over && V.phase === 'over') end(m); }, w); return; } return D.hear(m); } // a secret that ends the game is seen first
    if (m.mode !== mode && !P) return go(`/modes/${m.mode}/${id}`, true); const was = V && V.phase; V = m; seat = m.you; names = m.names; seen = true; people(); scene(m.phase === 'wait'); fun.bar.hidden = m.phase === 'wait' || watching();
    if (m.phase === 'wait') { if (P) return cover(h('b', null, watching() ? `${names.a} and ${names.b}` : `You play ${names[opp()]}`), h('span', null, h('i', { class: 'wait-spin sm' }), 'Sitting down')); if (!id) return; cover(watching() ? h('b', null, 'Waiting for the players') : m.opt && m.opt.open ? waitBox(mode, id, () => { go('/modes/' + mode); }) : shareBox(mode, id)); veil.classList.add('low'); return; } veil.classList.remove('low');
    if (m.phase === 'count') { over = false; ui.result('', ''); ui.after(); ui.post.replaceChildren(); ui.controls(); D.ready(m, who(), watching()); if (!id) return; stop(); stop = countdown(cover, m.in, h('b', null, watching() ? `${names.a} plays ${m.col.a === 'w' ? 'White' : 'Black'}` : `You are ${m.col[seat] === 'w' ? 'White' : 'Black'}`), m.round === 1 ? h('span', null, K.line) : ''); if (was === 'wait') sound('start'); return; }
    stop(); cover(); if (m.phase === 'play') { over = false; ui.root.classList.remove('over'); ui.result('', ''); ui.after(); ui.hush(true); D.begin(m, who(), watching()); if (was !== 'play') { began = now(); sound('start'); if (seat1) { seat1.stand(); const x = rec(S0, foe); tell(x.run > 0 ? 'won' : x.run < 0 ? 'lost' : 'hello'); } if (!watching()) bus.emit('did', 'mode:' + mode); } if (!watching()) ui.controls(confirmBtn('flag', 'Resign', () => net.send({ t: 'quit' }, true))); return; }
    D.begin(m, who(), true); end(m, true);
  }
  if (!id) net.begin(); else cover(h('b', null, 'Connecting…')); // from here on the referee talks
  // the game that just ended as a link, if both secrets and every move are known here
  const tellBtn = () => { const f = over && SHOWN.includes(mode) && D.film ? D.film() : null; if (!f || !f.whole || f.raw.length < 6) return ''; const N = { [V.col.a]: names.a || 'Guest', [V.col.b]: names.b || 'Computer' }; return h('button', { class: 'button button-empty', type: 'button', onclick: () => showSomeone({ mode, hero: f.hero, spies: f.spies, days: f.days, raw: f.raw, names: N, win: V.win ? V.col[V.win] : null, why: V.why, perk: F && mode === 'level-up' ? [V.col.b, foe] : null }, `${N.w} against ${N.b}, ${K.name}`) }, 'Show someone'); };
  const againBtn = (t, cls) => h('button', { class: 'button ' + cls, type: 'button', onclick: () => match(root, mode, null, null, foe) }, t);
  function buttons(res) {
    if (P) return ui.after(...P.buttons(watching()), tellBtn()); if (id) return ui.after(...(watching() ? [] : [rematch(V, seat, net, true)]), tellBtn(), h('a', { class: 'button button-empty', href: '/modes' }, 'All modes'));
    const n = next(S0), nx = n !== foe && res === 'win' ? n : null; let f = null; if (nx) { f = face(nx); f.feel('smug', 1800); } ui.after(nx ? h('button', { class: 'button big nx', type: 'button', onclick: () => match(root, mode, null, null, nx) }, f.el, h('span', null, h('small', null, 'Next'), h('b', null, FOES[nx].name))) : againBtn('Again', 'big'), nx ? againBtn(`Again against ${them(foe)}`, 'button-empty') : h('a', { class: 'button button-empty', href: '/modes/' + mode }, 'Somebody else'), h('a', { class: 'button button-empty', href: `/modes/${mode}/friend` }, 'Play a friend'), tellBtn());
  }
  async function end(m, quiet = false) {
    if (over && !quiet) return; over = true; ui.root.classList.add('over'); V.phase = 'over'; V.score = m.score; V.win = m.win; V.why = m.why; V.again = { a: false, b: false }; const a = who(), res = !m.win ? 'draw' : m.win === a ? 'win' : 'loss', w = m.win ? V.col[m.win] : null, secs = (now() - began) / 1000; D.over(m, res); people(); ui.controls();
    ui.result(w === 'w' ? '1-0' : w === 'b' ? '0-1' : '½-½', watching() ? (m.win ? `${names[m.win]} wins` : 'Draw') : endText(m.why, res)); if (!quiet) endGame(ui.cg, res, { title: F ? `You beat ${them(foe)}` : 'You win', loser: res === 'draw' || m.why === 'king' ? null : col(res === 'win' ? V.col[opp()] : V.col[a]) }); if (P) P.over(id, res, watching(), quiet);
    if (!quiet && !watching() && K.turns && ME.user && ME.user.role === 'admin') import('../reel.js').then(async R => { const at = await R.keepMode(mode, D.film(), { names: { [V.col.a]: names.a, [V.col.b]: names.b }, over: m.why, win: w, title: `${K.name} against ${names[opp()] || 'the computer'}` }); if (at && over && my === seq) ui.more(R.button(at)); }).catch(() => {});
    // whenever you beat the Pawn, its face slips. Did you see that?
    if (id || quiet) return buttons(res); tell(res === 'win' ? 'loss' : res === 'loss' ? 'win' : 'peace'); if (res === 'win') setTimeout(() => { if (my === seq && over) seat1.fall(); }, 500); if (res === 'win' && foe === 'pawn') setTimeout(() => { if (my === seq && over) seat1.glitch(130); }, 3400); markActivity('mode').catch(() => {});
    const S = (await store())[mode] || S0, knew = known(S, foe), all = { ...(D.facts ? D.facts() : {}), s: secs }; S.w = (S.w || 0) + (res === 'win'); S.l = (S.l || 0) + (res === 'loss'); S.d = (S.d || 0) + (res === 'draw'); const got = record(S, foe, mode, all, res); S.runs = [...(S.runs || []), { at: Date.now(), v: ORDER.filter(k => rec(S, k).w).length }].slice(-40); await keep(mode, S); S0.foes = S.foes; if (my !== seq || !over) return; buttons(res);
    const x = rec(S, foe), G = goals(mode, foe, x.m, got); goalsEl.replaceWith(G); goalsEl = G; got.forEach((_, i) => setTimeout(() => { if (my === seq) note(5 + i * 2, { long: .5 }); }, 900 + i * 260)); if (got.length > 1) setTimeout(() => { if (my === seq) chord(6); }, 1300 + got.length * 200);
    if (!knew && known(S, foe)) ui.post.append(h('section', { class: 'vg-hs hab' }, h('h2', null, 'Now you know'), h('p', null, F.habit[mode])));
  }
}
