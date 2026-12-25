// Hypechess — Modes: chess with one rule changed, against the computer, a friend with a link, or whoever is around (AGPL-3.0-or-later)
// One board for everything: it shows what a mode is about, and the same board is played on when you press Play. The rules are in
// shared/variant.js and shared/room.js; a match is carried by `net` (this tab, or the server) and drawn by vargame.js or freegame.js.
import { h, kv, go, prefs, toast, bus } from '../util.js';
import { col } from '../board.js';
import { Round, confirmBtn } from '../round.js';
import { START } from '../chesslib.js';
import { MODES, BASES, Room, fresh, endText } from '../shared/room.js';
import { online, shareBox, waitBox, goneBox, countdown, rematch } from '../match.js';
import { api, ME, loadMe } from '../account.js';
import { myName, myId, photo } from '../who.js';
import { markActivity } from '../streak.js';
import { endGame } from '../winfx.js';
import { play as sound } from '../sound.js';
import { calm } from '../feel.js';
import { freeBot } from '../brain/freebot.js';
import { varFoe } from '../brain/varfoe.js';
import { varGame } from '../vargame.js';
import { freeGame } from '../freegame.js';
import { Demo } from '../demos.js';

let live = null, sub = null, seq = 0;
export function cleanup() { seq++; if (live) live.kill(); live = null; if (sub) sub.cleanup(); sub = null; }
const RACES = { 'missed-mates': 'mates', 'free-or-trap': 'traps' }, LIST = Object.keys(MODES).filter(k => !MODES[k].race), store = () => kv.get('modes', {}), keep = async (k, v) => { const all = await store(); all[k] = v; await kv.set('modes', all); };
// a sign for each mode, drawn like the ones the pieces wear
const SIGN = {
  'powers': 'M13.500 2 5 13.500h5.500L9 22l10-12.500h-6z', 'falling-board': 'M3 3h8v8H3zM13 3h8v5l-3 3h-5zM3 13h8v4l-4 4H3zM14.500 14.500l5.500-1 1.200 5.600-5.500 1.200z', 'traitor': 'M3 7c3-1.500 6-1.500 9 0 3-1.500 6-1.500 9 0 .5 5-1.500 9-5 9-2 0-3-1.500-4-3-1 1.500-2 3-4 3-3.500 0-5.500-4-5-9zm3.200 2.700c.8 2 2.400 2 3.800 1.100-.9-1.300-2.500-1.700-3.800-1.100zm11.600 0c-1.300-.6-2.900-.2-3.800 1.100 1.400.9 3 .8 3.800-1.100z', 'say-no': 'M12 2.500a9.500 9.500 0 1 1 0 19 9.500 9.500 0 0 1 0-19zm-5.200 5.900a6.300 6.300 0 0 0 8.800 8.800zm1.600-1.600 8.800 8.800A6.300 6.300 0 0 0 8.400 6.800z',
  'recruit': 'M12 4a8 8 0 0 1 7.700 5.800l2-.6-2.400 5-4.600-3 2-.6A5.200 5.200 0 0 0 7.400 9.500L5.200 7.800A8 8 0 0 1 12 4zm0 16a8 8 0 0 1-7.700-5.800l-2 .6 2.400-5 4.600 3-2 .6a5.200 5.200 0 0 0 9.300 1.100l2.200 1.700A8 8 0 0 1 12 20z', 'level-up': 'M12 2.500l8.500 8.500h-5v3h-7v-3h-5zM8.500 16h7v2h-7zM8.500 19.700h7v2h-7z', 'no-turns': 'M3 8.500 8 3.500v3h9v4H8v3zM21 15.500l-5 5v-3H7v-4h9v-3z', 'random-army': 'M4 3h16a1 1 0 0 1 1 1v16a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1V4a1 1 0 0 1 1-1zm4 3.400a1.900 1.900 0 1 0 0 3.800 1.900 1.900 0 0 0 0-3.800zm8 0a1.900 1.900 0 1 0 0 3.800 1.900 1.900 0 0 0 0-3.800zm-4 3.700a1.900 1.900 0 1 0 0 3.800 1.900 1.900 0 0 0 0-3.800zm-4 3.700a1.900 1.900 0 1 0 0 3.800 1.900 1.900 0 0 0 0-3.800zm8 0a1.900 1.900 0 1 0 0 3.800 1.900 1.900 0 0 0 0-3.800z', 'time-thief': 'M12 3.500a8.500 8.500 0 1 1-7.800 5.100l-2-.9 4.900-3.300 1.300 5.700-1.700-.7A5.700 5.700 0 1 0 12 6.300zm-1.200 4.200h2.400v4l3 1.800-1.200 2-4.200-2.500z',
};
const signOf = k => { const e = h('span', { class: 'md-s' }); e.innerHTML = `<svg viewBox="0 0 24 24" aria-hidden="true"><path fill-rule="evenodd" d="${SIGN[k]}"/></svg>`; return e; };
const clockWord = s => (s < 60 ? `${s} sec` : `${s / 60} min`), baseOf = mode => MODES[mode].base || prefs.get('modeBase', 60);

export async function render(root, mode, id) {
  cleanup(); if (mode && !MODES[mode]) return go('/modes', true); if (id === 'friend') return invite(root, mode, false);
  if (mode && MODES[mode].race) { sub = await import('./rush.js'); return sub.render(root, RACES[mode], null, id ? { id, mode } : null); } return id ? match(root, mode, id) : hall(root, mode);
}

// ---------- all of them: the list, and the board that shows the one you look at ----------
async function hall(root, first) {
  const my = seq, S = await store(); if (my !== seq) return; let at = first || prefs.get('modeAt', LIST[0]); if (!LIST.includes(at)) at = LIST[0]; let demo = null, open = [], timer = 0;
  const ui = Round(root, { orientation: 'w' }), panel = h('section', { class: 'panel md' }); ui.root.classList.add('mo-round', 'md-round'); ui.metaEl.hidden = true; ui.side.prepend(panel); ui.root.querySelector('.r-table').hidden = true;
  const score = k => { const m = S[k]; return m && (m.w || m.l) ? h('small', { title: `You won ${m.w || 0}, the computer ${m.l || 0}` }, h('b', { class: 'n' }, m.w || 0), '–', h('b', { class: 'n' }, m.l || 0)) : ''; }, rows = {};
  const list = h('div', { class: 'md-l', role: 'listbox', 'aria-label': 'Modes' }), pickBase = k => h('div', { class: 'seg seg-sm', role: 'group', 'aria-label': 'Time for each side' }, ...BASES.map(b => h('button', { type: 'button', 'aria-pressed': String(b === baseOf(k)), onclick: e => { e.stopPropagation(); prefs.set('modeBase', b); list.querySelectorAll('.md-o .seg').forEach(s => s.replaceWith(pickBase(at))); } }, clockWord(b))));
  for (const k of LIST) { const K = MODES[k]; rows[k] = h('article', { class: 'md-r', role: 'option', 'aria-selected': 'false' }, h('button', { type: 'button', class: 'md-h', onclick: () => (at === k && rows[k].classList.contains('on') ? play() : choose(k)), ondblclick: () => play() }, signOf(k), h('b', null, K.name), h('i', { class: 'md-w' }), score(k)), h('div', { class: 'md-o' }, h('div', null, h('p', null, K.line), K.turns && !K.base ? pickBase(k) : '', h('div', { class: 'md-b' }, h('button', { type: 'button', class: 'button big', onclick: () => play() }, 'Play the computer'), h('a', { class: 'button button-empty', href: `/modes/${k}/friend` }, 'Play a friend'), h('button', { type: 'button', class: 'button button-empty', onclick: () => seek(root, k) }, 'Play anyone'))))); list.append(rows[k]); }
  panel.replaceChildren(h('header', null, h('h1', null, 'Modes'), h('p', null, 'Chess with one rule changed. No check, no draws: take the king to win.')), list);
  function choose(k, quiet = false) {
    at = k; prefs.set('modeAt', k); for (const [n, r] of Object.entries(rows)) { r.classList.toggle('on', n === k); r.setAttribute('aria-selected', String(n === k)); } if (!quiet) history.replaceState(history.state, '', '/modes/' + k); if (demo) demo.end(); demo = Demo(null, k, { board: ui.cg }); demo.play(); ui.players({ name: '', bot: true }, { name: '' }); document.title = MODES[k].name + ' · Hypechess';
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
  catch (e) { if (my === seq) root.replaceChildren(h('div', { class: 'box friend-box' }, h('h2', null, 'The room did not open'), h('p', { class: 'muted' }, e.message), h('a', { class: 'button', href: `/modes/${mode}/friend` }, 'Try again'))); }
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
async function match(root, mode, id) {
  if (live) live.kill(); live = null; const my = seq, K = MODES[mode], S0 = (await store())[mode] || { w: 0, l: 0 }; S0.lv ??= 4; if (id) await (ME.ready || loadMe()); if (my !== seq) return;
  const ui = Round(root, { orientation: 'w', onLive: () => D.resync(), onView: i => D.view && D.view(i), clocks: 'sides' }); ui.root.classList.add('mo-round', 'mo-' + mode, 'on'); ui.metaEl.hidden = true;
  const score = h('div', { class: 'mo-sc', hidden: true }), side = h('section', { class: 'panel mo-p' }, h('div', { class: 'mo-ph' }, signOf(mode), h('h1', null, K.name), h('a', { class: 'linkish', href: '/modes' }, 'All modes')), h('p', null, K.line), score); ui.side.prepend(side);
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
    if (my !== seq) return; if (m.t === 'gone') return cover(...goneBox(mode)); if (m.t === 'down') { if (seen) ui.notice('Reconnecting…'); return; } if (m.t === 'up') { ui.notice(''); return; }
    if (m.t === 'here') { V.here = m.here; V.again = m.again; people(); if (V.phase === 'over') buttons(); return; }
    if (m.t !== 'room') { if (m.t === 'over') return end(m); return D.hear(m); }
    if (m.mode !== mode) return go(`/modes/${m.mode}/${id}`, true); const was = V && V.phase; V = m; seat = m.you; names = m.names; seen = true; people(); scene(m.phase === 'wait');
    if (m.phase === 'wait') { cover(watching() ? h('b', null, 'Waiting for the players') : m.opt && m.opt.open ? waitBox(mode, id, () => { go('/modes/' + mode); }) : shareBox(mode, id)); veil.classList.add('low'); return; } veil.classList.remove('low');
    if (m.phase === 'count') { over = false; ui.result('', ''); ui.after(); ui.post.replaceChildren(); ui.controls(); D.ready(m, who(), watching()); stop(); stop = countdown(cover, m.in, h('b', null, watching() ? `${names.a} plays ${m.col.a === 'w' ? 'White' : 'Black'}` : `You are ${m.col[seat] === 'w' ? 'White' : 'Black'}`), m.round === 1 ? h('span', null, K.line) : ''); if (was === 'wait') sound('start'); return; }
    stop(); cover(); if (m.phase === 'play') { over = false; ui.result('', ''); ui.after(); ui.hush(true); D.begin(m, who(), watching()); if (was !== 'play') { sound('start'); if (!watching()) bus.emit('did', 'mode:' + mode); } if (!watching()) ui.controls(confirmBtn('flag', 'Resign', () => net.send({ t: 'quit' }, true))); return; }
    D.begin(m, who(), true); end(m, true);
  }
  if (!id) net.begin(); else cover(h('b', null, 'Connecting…')); // from here on the referee talks
  function buttons() { ui.after(...(watching() ? [] : [rematch(V, seat, net, !!id), id ? '' : h('a', { class: 'button button-empty', href: `/modes/${mode}/friend` }, 'Play a friend')]), h('a', { class: 'button button-empty', href: '/modes' }, 'Modes')); }
  async function end(m, quiet = false) {
    over = true; V.phase = 'over'; V.score = m.score; V.win = m.win; V.again = { a: false, b: false }; const a = who(), res = !m.win ? 'draw' : m.win === a ? 'win' : 'loss', w = m.win ? V.col[m.win] : null; D.over(m, res); people(); ui.controls();
    ui.result(w === 'w' ? '1-0' : w === 'b' ? '0-1' : '½-½', watching() ? (m.win ? `${names[m.win]} wins` : 'Draw') : endText(m.why, res)); if (!quiet) endGame(ui.cg, res, { title: 'You win', loser: res === 'draw' || ['king', 'fell', 'joined'].includes(m.why) ? null : col(res === 'win' ? V.col[opp()] : V.col[a]) }); buttons();
    if (id || quiet) return; markActivity('mode').catch(() => {}); const S = (await store())[mode] || S0, was = S0.lv; S.w = (S.w || 0) + (res === 'win'); S.l = (S.l || 0) + (res === 'loss'); S.d = (S.d || 0) + (res === 'draw'); const step = res === 'win' ? 1 : res === 'loss' ? -1 : 0;
    S.lv = S0.lv = Math.max(0, Math.min(K.turns ? 16 : 12, was + step)); S.top = Math.max(S.top || 0, S.lv); S.runs = [...(S.runs || []), { at: Date.now(), v: S.lv }].slice(-40); await keep(mode, S); if (my === seq && over && step) ui.notice(step > 0 ? `Level ${S.lv + 1} next: a little stronger` : `Level ${S.lv + 1} next: a little easier`, step > 0 ? 'good' : ''); net.level(S.lv); people();
  }
}
