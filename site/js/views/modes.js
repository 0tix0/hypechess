// Hypechess — Modes: normal chess with one twist, against a friend with a link, the computer, or whoever is around (AGPL-3.0-or-later)
// One board for everything: it shows what a mode is about, and the same board is played on when you press Play. The rules are in
// shared/variant.js and shared/room.js; a match is carried by `net` (this tab, or the server) and drawn by vargame.js or freegame.js.
import { h, kv, go, prefs, toast, bus } from '../util.js';
import { col } from '../board.js';
import { Round, confirmBtn } from '../round.js';
import { START } from '../chesslib.js';
import { MODES, basesOf, baseFor, EMO, Room, fresh, endText } from '../shared/room.js';
import { online, shareBox, waitBox, goneBox, countdown, rematch, laughs } from '../match.js';
import { api, ME, loadMe } from '../account.js';
import { myName, myId, photo } from '../who.js';
import { markActivity } from '../streak.js';
import { endGame } from '../winfx.js';
import { play as sound } from '../sound.js';
import { calm, Rank } from '../feel.js';
import { freeBot } from '../brain/freebot.js';
import { varFoe } from '../brain/varfoe.js';
import { varGame } from '../vargame.js';
import { freeGame } from '../freegame.js';
import { Demo } from '../demos.js';
import { signOf } from '../modesign.js';
import { SHOWN, showSomeone } from '../shown.js';

let live = null, sub = null, seq = 0;
const friday = () => { const d = new Date(); d.setUTCHours(18, 0, 0, 0); d.setUTCDate(d.getUTCDate() + (12 - d.getUTCDay()) % 7); return d; }; // the next Traitor Friday, 18:00 UTC
export function cleanup() { seq++; if (live) live.kill(); live = null; if (sub) sub.cleanup(); sub = null; }
const RACES = { 'missed-mates': 'mates', 'free-or-trap': 'traps' }, LIST = Object.keys(MODES).filter(k => !MODES[k].race), store = () => kv.get('modes', {}), keep = async (k, v) => { const all = await store(); all[k] = v; await kv.set('modes', all); };
const clockWord = (s, k) => (MODES[k].bases ? { 1: 'Fast', 2: 'Normal', 4: 'Slow' }[s] : s < 60 ? `${s} sec` : `${s / 60} min`), baseOf = k => baseFor(k, prefs.get(MODES[k].bases ? 'modeRest' : 'modeBase', 0));

export async function render(root, mode, id) {
  cleanup(); if (mode && !MODES[mode]) return go('/modes', true); if (id === 'friend') return invite(root, mode, false); if (id === 'play') { history.replaceState(history.state, '', '/modes/' + mode); return match(root, mode, null); }
  if (mode && MODES[mode].race) { sub = await import('./rush.js'); return sub.render(root, RACES[mode], null, id ? { id, mode } : null); } return id ? match(root, mode, id) : hall(root, mode);
}

// ---------- all of them: the list, and the board that shows the one you look at ----------
async function hall(root, first) {
  const my = seq, S = await store(); if (my !== seq) return; let at = first || prefs.get('modeLast', LIST[0]); if (!LIST.includes(at)) at = LIST[0]; let demo = null, open = [], timer = 0;
  const ui = Round(root, { orientation: 'w' }), panel = h('section', { class: 'panel md' }); ui.root.classList.add('mo-round', 'md-round'); ui.metaEl.hidden = true; ui.side.prepend(panel); ui.root.querySelector('.r-table').hidden = true;
  const hint = h('p', { class: 'dm-l' }), line = (t, st) => { hint.textContent = t; hint.className = 'dm-l ' + st; }; ui.boardEl.parentNode.after(hint);
  const score = k => { const m = S[k]; return m && (m.w || m.l) ? h('small', { title: `You won ${m.w || 0}, the computer ${m.l || 0}` }, h('b', { class: 'n' }, m.w || 0), '–', h('b', { class: 'n' }, m.l || 0)) : ''; }, rows = {};
  const list = h('div', { class: 'md-l', role: 'listbox', 'aria-label': 'Modes' }), pickBase = k => h('div', { class: 'seg seg-sm', role: 'group', 'aria-label': MODES[k].bases ? 'Speed' : 'Time for each side' }, ...basesOf(k).map(b => h('button', { type: 'button', 'aria-pressed': String(b === baseOf(k)), title: MODES[k].bases ? `A piece rests ${b} second${b > 1 ? 's' : ''}` : null, onclick: e => { e.stopPropagation(); prefs.set(MODES[k].bases ? 'modeRest' : 'modeBase', b); list.querySelectorAll('.md-o .seg').forEach(s => s.replaceWith(seg(s.dataset.k))); } }, clockWord(b, k))));
  const seg = k => { const e = pickBase(k); e.dataset.k = k; return e; };
  for (const k of LIST) { const K = MODES[k]; rows[k] = h('article', { class: 'md-r', role: 'option', 'aria-selected': 'false' }, h('button', { type: 'button', class: 'md-h', onclick: () => { if (at !== k || !rows[k].classList.contains('on')) choose(k); } }, signOf(k), h('b', null, K.name), h('i', { class: 'md-w' }), score(k)), h('div', { class: 'md-o' }, h('div', null, h('p', null, K.line), seg(k),
    h('div', { class: 'md-b' }, h('a', { class: 'button big md-f', href: `/modes/${k}/friend` }, signOf('link'), h('span', null, h('b', null, 'Play a friend'), h('small', null, 'Send a link, they need no account'))), h('button', { type: 'button', class: 'button button-empty big md-f', onclick: () => play() }, signOf('bot'), h('span', null, h('b', null, 'Play the computer'), h('small', { class: 'md-lv' }, `Level ${((S[k] && S[k].lv) ?? 4) + 1}, it adapts to you`))), h('button', { type: 'button', class: 'linkish', onclick: () => seek(root, k) }, 'Or play whoever is around'))))); list.append(rows[k]); }
  panel.replaceChildren(h('header', null, h('h1', null, 'Modes'), h('p', null, 'Normal chess with one twist. No check: take the king to win.')), list, h('nav', { class: 'md-x', 'aria-label': 'With many people' }, h('a', { href: '/party' }, signOf('party'), h('span', null, h('b', null, 'Open a party'), h('small', null, 'One link for many'))), h('a', { href: '/friday' }, signOf('friday'), h('span', null, h('b', null, 'Traitor Friday'), h('small', null, `From ${friday().toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' })}`)))));
  function choose(k, quiet = false) {
    at = k; prefs.set('modeLast', k); for (const [n, r] of Object.entries(rows)) { r.classList.toggle('on', n === k); r.setAttribute('aria-selected', String(n === k)); } if (!quiet) history.replaceState(history.state, '', '/modes/' + k); if (demo) demo.end(); demo = Demo(null, k, { board: ui.cg, line, onTry: () => { const b = rows[k].querySelector('a.md-f'); b.classList.remove('nudge'); void b.offsetWidth; b.classList.add('nudge'); } }); demo.play(); ui.players({ name: '', bot: true }, { name: '' }); document.title = MODES[k].name + ' · Hypechess';
    if (!quiet && matchMedia('(max-width: 760px)').matches) scrollTo({ top: 0, behavior: calm() ? 'auto' : 'smooth' });
  }
  const play = () => { const k = at; if (demo) demo.end(); demo = null; clearInterval(timer); removeEventListener('keydown', key); match(root, k, null); };
  const key = e => { if (!panel.isConnected) return removeEventListener('keydown', key); if (e.target.closest && e.target.closest('input, textarea, a, .md-b, .seg')) return; const i = LIST.indexOf(at), d = e.key === 'ArrowDown' ? 1 : e.key === 'ArrowUp' ? -1 : 0; if (d) { e.preventDefault(); e.stopImmediatePropagation(); choose(LIST[(i + d + LIST.length) % LIST.length]); } else if (e.key === 'Enter' && !e.target.closest('button')) { e.preventDefault(); play(); } }; addEventListener('keydown', key, true);
  // who is waiting for somebody right now
  const look = async () => { if (document.hidden) return; try { const j = await api('/mode/open'); if (my !== seq) return; open = j.open || []; for (const k of LIST) { const n = open.filter(o => o.mode === k); rows[k].querySelector('.md-w').replaceChildren(n.length ? h('button', { type: 'button', class: 'md-j', onclick: e => { e.stopPropagation(); go(`/modes/${k}/${n[0].id}`); } }, `${n[0].name} is waiting`) : ''); } } catch (e) { /* later */ } };
  live = { kill() { if (demo) demo.end(); demo = null; clearInterval(timer); removeEventListener('keydown', key, true); } }; choose(at, true); look(); timer = setInterval(look, 9000);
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
  const room = new Room(fresh('here', mode, Date.now(), opt)); let timer = 0, dead = false, busy = false;
  const flush = () => { if (busy || dead) return; busy = true; while (room.out.length) { const [to, m] = room.out.shift(), text = JSON.stringify(m); for (const [who, hear] of [['a', on], ['b', m => bot.hear(m)]]) if (to === who || to === '*') try { hear(JSON.parse(text)); } catch (e) { console.error(e); } } // one mistake in drawing never stops the game
    busy = false; clearTimeout(timer); const d = room.due(); if (d != null && !dead) timer = setTimeout(() => { if (dead) return; room.tick(Date.now()); flush(); }, Math.max(4, d - Date.now())); };
  const from = seat => m => { if (dead) return; room.msg(seat, m, Date.now()); if (m.t === 'again' && seat === 'a') room.msg('b', m, Date.now()); flush(); }; bot.send = from('b');
  return { off: 0, send: from('a'), begin() { room.sit('b', 2, names[1], Date.now()); room.sit('a', 1, names[0], Date.now()); flush(); }, close() { dead = true; clearTimeout(timer); bot.end(); }, level(l) { if (bot.level) bot.level(l); } };
}

// ---------- a match on the page ----------
// P: a party has its own panel, its own next game, and its own idea of what happens afterwards (views/party.js)
export function matchAt(root, mode, id, P) { seq++; return match(root, mode, id, P); }
async function match(root, mode, id, P = null) {
  if (live) live.kill(); live = null; const my = seq, K = MODES[mode], S0 = (await store())[mode] || { w: 0, l: 0 }; S0.lv ??= 4; if (id) await (ME.ready || loadMe()); if (my !== seq) return;
  const ui = Round(root, { orientation: 'w', onLive: () => D.resync(), onView: i => D.view && D.view(i), clocks: 'sides' }); ui.root.classList.add('mo-round', 'mo-' + mode, 'on'); ui.metaEl.hidden = true;
  const score = h('div', { class: 'mo-sc', hidden: true }), side = h('section', { class: 'panel mo-p' }, h('div', { class: 'mo-ph' }, signOf(mode), h('h1', null, K.name), h('a', { class: 'linkish', href: '/modes' }, 'All modes')), h('p', null, K.line), score); ui.side.prepend(P ? P.panel : side); if (P) { ui.root.classList.add('py-round'); ui.side.append(ui.root.querySelector('.r-table')); } // one column beside the board, however long the table is
  const fun = laughs(ui, i => net.send({ t: 'emo', i })), TOP = K.turns ? 16 : 12, ladder = id ? null : Rank(TOP + 1, { done: S0.lv + 1, cls: 'mo-lad' }); if (P) P.panel.after(fun.bar); else if (id) side.append(fun.bar); else side.append(ladder); // against the computer: how far up you are
  const veil = h('div', { class: 'bl-cover mo-veil', hidden: true }), cover = (...k) => { veil.hidden = !k.length; veil.replaceChildren(...k); }; ui.boardEl.parentNode.append(veil);
  let V = null, seat = 'a', names = {}, seen = null, stop = () => {}, over = false, demo = null; const watching = () => seat === 's', opp = () => (seat === 'b' ? 'a' : 'b'), who = () => (watching() ? 'a' : seat), opt = { base: baseOf(mode) };
  const net = id ? online(id, hear) : local(mode, [myName(), 'Computer'], K.turns ? varFoe(S0.lv, mode) : freeBot(S0.lv), hear, opt), D = K.turns ? varGame(ui, net, mode, { you: () => seat, names: () => names }) : freeGame(ui, net);
  live = { kill() { stop(); if (demo) demo.end(); demo = null; net.close(); D.kill(); } }; ui.cg.set({ fen: START, movable: { color: undefined, dests: new Map() }, viewOnly: false, drawable: { enabled: false, visible: true, autoShapes: [], shapes: [] } });
  // while nobody has come yet, the board shows what the mode is about
  const scene = on => { if (on && id && !demo && !calm()) { demo = Demo(null, mode, { board: ui.cg }); demo.play(); } else if (!on && demo) { demo.end(); demo = null; } };
  function people() {
    const a = who(), b = opp(); ui.players({ name: names[b] || (id ? 'Your opponent' : 'Computer'), rating: id ? '' : `Level ${S0.lv + 1}`, bot: !id, online: id && V ? V.here[b] : null }, { name: names[a] || 'You', online: id && V ? V.here[a] : null });
    if (V && V.score.a + V.score.b + V.score.d) { score.hidden = false; side.classList.add('again'); score.replaceChildren(h('b', { class: 'n' }, V.score[a]), h('span', null, watching() ? names[a] : 'You'), h('b', { class: 'n' }, V.score[b]), h('span', null, names[b] || 'Computer')); }
  }
  function hear(m) {
    if (my !== seq) return; if (m.t === 'gone') return P ? P.gone(id) : cover(...goneBox(mode)); if (m.t === 'down') { if (seen) ui.notice('Reconnecting…'); return; } if (m.t === 'up') { ui.notice(''); return; }
    if (m.t === 'here') { V.here = m.here; V.again = m.again; people(); if (over) buttons(); return; }
    if (m.t === 'emo') return fun.show(m, m.seat === who()); if (m.t !== 'room') { if (m.t === 'over') { const w = D.pause ? D.pause() : 0; V.phase = 'over'; if (!w) return end(m); setTimeout(() => { if (my === seq && !over && V.phase === 'over') end(m); }, w); return; } return D.hear(m); } // a secret that ends the game is seen first
    if (m.mode !== mode && !P) return go(`/modes/${m.mode}/${id}`, true); const was = V && V.phase; V = m; seat = m.you; names = m.names; seen = true; people(); scene(m.phase === 'wait'); fun.bar.hidden = m.phase === 'wait' || watching();
    if (m.phase === 'wait') { if (P) return cover(h('b', null, watching() ? `${names.a} and ${names.b}` : `You play ${names[opp()]}`), h('span', null, h('i', { class: 'wait-spin sm' }), 'Sitting down')); cover(watching() ? h('b', null, 'Waiting for the players') : m.opt && m.opt.open ? waitBox(mode, id, () => { go('/modes/' + mode); }) : shareBox(mode, id)); veil.classList.add('low'); return; } veil.classList.remove('low');
    if (m.phase === 'count') { over = false; ui.result('', ''); ui.after(); ui.post.replaceChildren(); ui.controls(); D.ready(m, who(), watching()); stop(); stop = countdown(cover, m.in, h('b', null, watching() ? `${names.a} plays ${m.col.a === 'w' ? 'White' : 'Black'}` : `You are ${m.col[seat] === 'w' ? 'White' : 'Black'}`), m.round === 1 ? h('span', null, K.line) : ''); if (was === 'wait') sound('start'); return; }
    stop(); cover(); if (m.phase === 'play') { over = false; ui.result('', ''); ui.after(); ui.hush(true); D.begin(m, who(), watching()); if (was !== 'play') { sound('start'); if (!watching()) bus.emit('did', 'mode:' + mode); } if (!watching()) ui.controls(confirmBtn('flag', 'Resign', () => net.send({ t: 'quit' }, true))); return; }
    D.begin(m, who(), true); end(m, true);
  }
  if (!id) net.begin(); else cover(h('b', null, 'Connecting…')); // from here on the referee talks
  // the game that just ended as a link, if both secrets and every move are known here
  const tellBtn = () => { const f = over && SHOWN.includes(mode) && D.film ? D.film() : null; if (!f || !f.whole || f.raw.length < 6) return ''; const N = { [V.col.a]: names.a || 'Guest', [V.col.b]: names.b || 'Computer' }; return h('button', { class: 'button button-empty', type: 'button', onclick: () => showSomeone({ mode, hero: f.hero, spies: f.spies, raw: f.raw, names: N, win: V.win ? V.col[V.win] : null, why: V.why }, `${N.w} against ${N.b}, ${K.name}`) }, 'Show someone'); };
  function buttons() { if (P) return ui.after(...P.buttons(watching()), tellBtn()); ui.after(...(watching() ? [] : [rematch(V, seat, net, !!id), id ? '' : h('a', { class: 'button button-empty', href: `/modes/${mode}/friend` }, 'Play a friend')]), tellBtn(), h('a', { class: 'button button-empty', href: '/modes' }, 'All modes')); }
  async function end(m, quiet = false) {
    over = true; V.phase = 'over'; V.score = m.score; V.win = m.win; V.why = m.why; V.again = { a: false, b: false }; const a = who(), res = !m.win ? 'draw' : m.win === a ? 'win' : 'loss', w = m.win ? V.col[m.win] : null; D.over(m, res); people(); ui.controls();
    ui.result(w === 'w' ? '1-0' : w === 'b' ? '0-1' : '½-½', watching() ? (m.win ? `${names[m.win]} wins` : 'Draw') : endText(m.why, res)); if (!quiet) endGame(ui.cg, res, { title: 'You win', loser: res === 'draw' || ['king', 'found', 'boom'].includes(m.why) ? null : col(res === 'win' ? V.col[opp()] : V.col[a]) }); if (P) P.over(id, res, watching(), quiet); buttons();
    if (!quiet && !watching() && K.turns && ME.user && ME.user.role === 'admin') import('../reel.js').then(async R => { const at = await R.keepMode(mode, D.film(), { names: { [V.col.a]: names.a, [V.col.b]: names.b }, over: m.why, win: w, title: `${K.name} against ${names[opp()] || 'the computer'}` }); if (at && over && my === seq) ui.more(R.button(at)); }).catch(() => {});
    if (id || quiet) return; markActivity('mode').catch(() => {}); const S = (await store())[mode] || S0, was = S0.lv; S.w = (S.w || 0) + (res === 'win'); S.l = (S.l || 0) + (res === 'loss'); S.d = (S.d || 0) + (res === 'draw'); const step = res === 'win' ? 1 : res === 'loss' ? -1 : 0;
    S.lv = S0.lv = Math.max(0, Math.min(K.turns ? 16 : 12, was + step)); S.top = Math.max(S.top || 0, S.lv); S.runs = [...(S.runs || []), { at: Date.now(), v: S.lv }].slice(-40); await keep(mode, S); if (my === seq && over && step) ui.notice(step > 0 ? `Level ${S.lv + 1} next: a little stronger` : `Level ${S.lv + 1} next: a little easier`, step > 0 ? 'good' : ''); net.level(S.lv); people(); if (ladder && step > 0 && S.lv > was) ladder.fill(); else if (ladder) ladder.set(S.lv + 1);
  }
}
