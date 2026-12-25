// Hypechess — Modes: chess with one rule turned around, against the computer or against a friend through a link (AGPL-3.0-or-later)
// The rules are in shared/room.js. Here a match is drawn: `net` carries it (this tab, or the server), a driver draws the board of that mode.
import { h, kv, go, now } from '../util.js';
import { makeBoard, col } from '../board.js';
import { Round, confirmBtn } from '../round.js';
import { Chess, START, dests } from '../chesslib.js';
import { MODES, PV, Room, fresh, endText, reach, restFor, where, put, fenOf } from '../shared/room.js';
import { online, shareBox, goneBox, countdown, rematch } from '../match.js';
import { api, ME, loadMe } from '../account.js';
import { myId, myName, myRating } from '../who.js';
import { loadBox } from '../blunders.js';
import { markActivity } from '../streak.js';
import { endGame } from '../winfx.js';
import { play as sound, moveSound, tick, bang, coins, note, chord } from '../sound.js';
import { calm, jolt, land, Rank } from '../feel.js';
import { bears, freeBot } from '../brain/freebot.js';
import { proveBot } from '../brain/provebot.js';
import { lossCards } from './playout.js';

let live = null, sub = null, seq = 0;
export function cleanup() { seq++; if (live) live.kill(); live = null; if (sub) sub.cleanup(); sub = null; }
const KIND = { 'missed-mates': 'mates', 'free-or-trap': 'traps' };
const store = () => kv.get('modes', {}), keep = async (k, v) => { const all = await store(); all[k] = v; await kv.set('modes', all); };
export const bombPic = () => { const e = h('span', { class: 'bm' }); e.innerHTML = '<svg viewBox="0 0 64 64" aria-hidden="true"><path class="f" d="M41 17c3-7 9-9 14-6" fill="none" stroke="#c9a06a" stroke-width="3.6" stroke-linecap="round"/><path class="s" d="M56 3l1.700 4.600L62 6l-1.800 4.400 4 2.200-4.600 1 .8 4.700-3.600-3.100-3.700 2.800 1-4.600-4.300-1.700 4.500-1.500z" fill="#ffd54a"/><rect x="34" y="13" width="12" height="10" rx="2.500" transform="rotate(38 40 18)" fill="#4a4640"/><circle cx="27" cy="38" r="22" fill="#26231f"/><circle cx="27" cy="38" r="22" fill="none" stroke="#5a544c" stroke-width="2"/><path d="M13 32a16 16 0 0 1 11-10" fill="none" stroke="#8d867b" stroke-width="4.500" stroke-linecap="round"/></svg>'; return e; };

export async function render(root, mode, id) {
  cleanup(); if (!mode) return hall(root); const K = MODES[mode]; if (!K) return go('/modes', true);
  if (id === 'friend') return invite(root, mode); if (K.race) { sub = await import('./rush.js'); return sub.render(root, KIND[mode], null, id ? { id, mode } : null); }
  return match(root, mode, id);
}

// ---------- all of them ----------
const mini = (fen, side, last, shapes = [], over = null) => { const el = h('div', { class: 'cg-board-el' }); requestAnimationFrame(() => el.isConnected && makeBoard(el, { fen, orientation: col(side), lastMove: last, viewOnly: true, coordinates: false, animation: { enabled: false }, drawable: { enabled: false, visible: true, autoShapes: shapes } })); return h('div', { class: 'tb' }, el, over); };
async function hall(root) {
  const my = seq, id = myId(), [M, B] = await Promise.all([store(), loadBox(id).catch(() => ({ cards: [], games: {} }))]); if (my !== seq) return; const lost = lossCards(B), next = lost.find(c => !c.saved) || lost[0];
  const best = k => { const m = M[k] || M[KIND[k]]; if (!m) return ''; return KIND[k] ? (m.best ? `Best ${m.best} in a minute` : '') : m.w + m.l ? `You ${m.w}, computer ${m.l}` : ''; };
  const tile = (k, art, text) => h('article', { class: 'tr-big mo-t' }, h('a', { class: 'mo-a', href: '/modes/' + k, tabindex: -1, 'aria-hidden': 'true' }, art), h('div', { class: 'tr-t' }, h('h2', null, MODES[k].name), h('p', null, text), h('div', { class: 'mo-go' }, h('a', { class: 'button', href: '/modes/' + k }, 'Play'), h('a', { class: 'button button-empty', href: `/modes/${k}/friend` }, MODES[k].race ? 'Race a friend' : 'Play a friend')), best(k) ? h('small', null, best(k)) : ''));
  const A = (orig, dest, brush) => ({ orig, dest, brush }), rest = (...L) => h('div', { class: 'mo-rest' }, ...L.map(([x, y, f]) => h('i', { style: `left:${x * 12.5}%;top:${y * 12.5}%;--f:${f}` }))), g = next && B.games[next.gid];
  root.replaceChildren(h('div', { class: 'train mo' }, h('header', { class: 'tr-top' }, h('div', null, h('h1', null, 'Modes'), h('p', null, 'Chess with one rule turned around. Play the computer, or send a friend a link.'))),
    h('div', { class: 'mo-g' },
      tile('prove-it', mini('6k1/1p3ppp/p7/8/8/1P2Q3/P4PPP/6K1 w - - 0 1', 'w', undefined, [A('e3', 'e8', 'green')], h('b', { class: 'mo-plus pv n' }, '4.3')), 'White is winning. A clock counts up, and the first to press has to checkmate with that many seconds.'),
      tile('no-turns', mini('r2qk2r/ppp2ppp/2n2n2/2bpp1B1/2B1P1b1/2NP1N2/PPP2PPP/R2QK2R w KQkq - 0 1', 'w', undefined, [A('f3', 'e5', 'green'), A('d8', 'd6', 'red'), A('g5', 'f6', 'green'), A('c5', 'f2', 'red')], rest([2, 4, .7], [6, 4, .35], [2, 5, .5])), 'Both sides move at the same time. A piece that has moved rests for two seconds. Take the king to win.'),
      tile('time-thief', mini('r1b1k2r/pppp1ppp/2n5/4N3/1bBn4/2N5/PPPP1PPP/R1BQK2R w KQkq - 0 1', 'w', ['f3', 'e5'], [], h('b', { class: 'mo-plus n' }, '+9s')), 'Every piece you take steals its value from their clock. A queen is worth nine seconds.'),
      tile('time-bomb', mini('r1bqk2r/pppp1ppp/2n2n2/2b1p3/2B1P3/3P1N2/PPP2PPP/RNBQK2R b KQkq - 0 1', 'b', undefined, [], h('span', { class: 'mo-bm' }, bombPic())), 'Every move passes the bomb on. Whoever holds it when it goes off loses their best piece.'),
      tile('missed-mates', mini('r1n2rk1/pbpn3p/1pBPp1p1/1N2bpq1/8/2N5/PPP3PP/R2Q1RK1 b - - 0 1', 'b', ['d3', 'c4']), 'Mate in one, one minute. A real bullet player had each of these and missed it.'),
      tile('free-or-trap', mini('r1bqkb1r/pppp1ppp/2n5/4p3/2B1n3/2N2N2/PPPP1PPP/R1BQK2R w KQkq - 0 1', 'w', ['f6', 'e4'], [A('c3', 'e4', 'blue')]), 'A piece looks free. Take it, or leave it if it is a trap.'),
      next ? h('article', { class: 'tr-big mo-t' }, h('a', { class: 'mo-a', href: '/blunders/play', tabindex: -1, 'aria-hidden': 'true' }, mini(next.at, next.at.split(' ')[1], next.lead && next.lead.m.length ? [next.lead.m.at(-1).slice(0, 2), next.lead.m.at(-1).slice(2, 4)] : undefined)), h('div', { class: 'tr-t' }, h('h2', null, 'Play it again'), h('p', null, 'You lost to ', h('b', null, g.opp), ' after ', h('b', null, next.san), '. Take over from there, with the clocks as they were.'), h('div', { class: 'mo-go' }, h('a', { class: 'button', href: '/blunders/play' }, 'Play')), h('small', null, `${lost.length} lost game${lost.length > 1 ? 's' : ''} waiting`))) : '')));
  land(root.querySelectorAll('.mo-t'), { step: 40 });
}

// ---------- a link for a friend ----------
async function invite(root, mode) {
  const my = seq; root.replaceChildren(h('div', { class: 'box friend-box' }, h('p', { class: 'muted' }, 'Opening a room…')));
  try { await (ME.ready || loadMe()); const { id } = await api('/mode/new', { mode }); if (my === seq) go(`/modes/${mode}/${id}`, true); }
  catch (e) { if (my === seq) root.replaceChildren(h('div', { class: 'box friend-box' }, h('h2', null, 'The room did not open'), h('p', { class: 'muted' }, e.message), h('a', { class: 'button', href: `/modes/${mode}/friend` }, 'Try again'))); }
}
// ---------- what carries a match ----------
function local(mode, names, bot, on) {
  const room = new Room(fresh('here', mode, Date.now()), { Chess }); let timer = 0, dead = false, busy = false;
  const flush = () => { if (busy || dead) return; busy = true; while (room.out.length) { const [to, m] = room.out.shift(), text = JSON.stringify(m); for (const [who, hear] of [['a', on], ['b', m => bot.hear(m)]]) if (to === who || to === '*') try { hear(JSON.parse(text)); } catch (e) { console.error(e); } } // one mistake in drawing never stops the game
    busy = false; clearTimeout(timer); const d = room.due(); if (d != null && !dead) timer = setTimeout(() => { if (dead) return; room.tick(Date.now()); flush(); }, Math.max(4, d - Date.now())); };
  const from = seat => m => { if (dead) return; room.msg(seat, m, Date.now()); if (m.t === 'again' && seat === 'a') room.msg('b', m, Date.now()); flush(); }; bot.send = from('b');
  return { off: 0, send: from('a'), begin() { room.sit('b', 2, names[1], Date.now()); room.sit('a', 1, names[0], Date.now()); flush(); }, close() { dead = true; clearTimeout(timer); bot.end(); } };
}

// ---------- the computer in the two games with turns: a human-like player of your level ----------
function turnBot(rating, mode) {
  let P = null, ch = null, c = 'b', n = 0, hot = false, gen = 0, clk = { w: 30e3, b: 30e3 }; const B = { send: () => {}, end() { gen++; if (P) P.end(); } }, bomb = mode === 'time-bomb';
  const need = off => import('../brain/plain.js').then(m => { if (P) P.end(); P = m.plainPlayer(rating, { base: 30, off }); });
  async function think() {
    const g = ++gen, t0 = now(); if (!P) await need(0); let r; try { r = await P.pick(ch, bomb ? { left: hot ? 2.5 : 9, oppLeft: 9, base: 30, inc: 0, oppElo: rating } : { left: clk[c] / 1000, oppLeft: clk[c === 'w' ? 'b' : 'w'] / 1000, base: 30, inc: 0, oppElo: rating }); } catch (e) { r = { move: ch.moves({ verbose: true })[0], secs: .4 }; }
    if (g !== gen) return; const m = r.move || ch.moves({ verbose: true })[0], secs = bomb ? Math.min(hot ? .5 : 1.8, Math.max(.16, r.secs * (hot ? .55 : .9))) : r.secs; setTimeout(() => { if (g === gen) B.send({ t: 'mv', u: m.from + m.to + (m.promotion || ''), n, ms: Math.round(secs * 1000) }); }, Math.max(0, secs * 1000 - (now() - t0)));
  }
  B.hear = m => {
    if (m.t === 'room') { gen++; if (m.phase !== 'play') { if (m.phase === 'count') need(0).catch(() => {}); return; } ch = new Chess(m.g.fen); c = m.col.b; n = m.g.san.length; hot = false; if (m.g.clk) clk = m.g.clk; if (ch.turn() === c) think(); }
    else if (m.t === 'mv' && ch) { if (m.clk) clk = m.clk; try { ch.move({ from: m.u.slice(0, 2), to: m.u.slice(2, 4), promotion: m.u[4] }); } catch (e) { ch = new Chess(m.fen); } n = m.n; if (ch.isGameOver()) return; if (ch.turn() === c) think(); else if (P) P.ponder(ch, { left: 9, oppLeft: 9, base: 30, inc: 0, oppElo: rating }); }
    else if (m.t === 'boom' && ch) { ch = new Chess(m.fen); hot = false; gen++; if (P) P.off = Math.max(4, n); if (!ch.isGameOver() && ch.turn() === c) think(); } else if (m.t === 'hot') hot = true; else if (m.t === 'over') { gen++; ch = null; } };
  return B;
}

// ---------- a match on the page ----------
async function match(root, mode, id) {
  const my = seq, K = MODES[mode], proof = !!K.to, free = mode === 'no-turns' || proof, S0 = (await store())[mode] || { w: 0, l: 0, d: 0 }; if (free) S0.lv ??= 4; else if (!id) S0.r ??= Math.round((await myRating('bullet')) || 1300); if (id) await (ME.ready || loadMe()); if (my !== seq) return;
  const ui = Round(root, { orientation: 'w', onLive: () => D.resync(), clocks: mode === 'time-bomb' ? 'sides' : null }); ui.root.classList.add('mo-round', 'mo-' + mode); ui.metaEl.hidden = true;
  const score = h('div', { class: 'mo-sc', hidden: true }), side = h('section', { class: 'panel mo-p' }, h('a', { class: 'linkish', href: '/modes' }, 'Modes'), h('h1', null, K.name), h('p', null, K.line), score); ui.side.insertBefore(side, ui.post);
  const veil = h('div', { class: 'bl-cover mo-veil' }), cover = (...k) => { veil.hidden = !k.length; veil.replaceChildren(...k); }; ui.boardEl.parentNode.append(veil);
  let V = null, seat = 'a', names = {}, seen = null, stop = () => {}, over = false; const watching = () => seat === 's', opp = () => (seat === 'b' ? 'a' : 'b'), who = () => (watching() ? 'a' : seat);
  const net = id ? online(id, hear) : local(mode, [myName(), 'Computer'], proof ? proveBot(S0.lv) : free ? freeBot(S0.lv) : turnBot(S0.r, mode), hear), D = (proof ? proveGame : free ? freeGame : turnGame)(ui, net, mode, { you: () => seat, names: () => names });
  live = { kill() { stop(); net.close(); D.kill(); } };
  cg0(ui); if (!id) intro(); else cover(h('b', null, 'Connecting…'));
  function intro() { cover(h('b', null, K.name), h('span', null, K.line), h('button', { class: 'button big', onclick: () => { net.begin(); } }, 'Start')); const key = e => { if (!veil.isConnected || over) return removeEventListener('keydown', key); if (e.key === 'Enter') { removeEventListener('keydown', key); const b = veil.querySelector('.button'); if (b) { e.preventDefault(); b.click(); } } }; addEventListener('keydown', key); }
  function people() {
    const a = who(), b = opp(), rt = !id && !free ? String(S0.r) : ''; ui.players({ name: names[b] || (id ? 'Your friend' : 'Computer'), rating: rt, bot: !id, online: id && V ? V.here[b] : null }, { name: names[a] || 'You', online: id && V ? V.here[a] : null });
    if (V && V.score.a + V.score.b + V.score.d) { score.hidden = false; score.replaceChildren(h('b', { class: 'n' }, V.score[a]), h('span', null, watching() ? names[a] : 'You'), h('b', { class: 'n' }, V.score[b]), h('span', null, names[b] || 'Computer')); }
  }
  function hear(m) {
    if (my !== seq) return; if (m.t === 'gone') return cover(...goneBox(mode)); if (m.t === 'down') { if (seen) ui.notice('Reconnecting…'); return; } if (m.t === 'up') { ui.notice(''); return; }
    if (m.t === 'here') { V.here = m.here; V.again = m.again; people(); if (V.phase === 'over') buttons(); return; }
    if (m.t !== 'room') { if (m.t === 'over') return end(m); return D.hear(m); }
    if (m.mode !== mode) return go(`/modes/${m.mode}/${id}`, true); const was = V && V.phase; V = m; seat = m.you; names = m.names; seen = true; people();
    if (m.phase === 'wait') { cover(watching() ? h('b', null, 'Waiting for the players') : shareBox(mode, id)); return; }
    if (m.phase === 'count') { over = false; ui.result('', ''); ui.after(); ui.post.replaceChildren(); ui.controls(); D.ready(m, who(), watching()); stop(); stop = countdown(cover, m.in, h('b', null, proof ? `First to ${K.to} points` : watching() ? `${names.a} plays ${m.col.a === 'w' ? 'White' : 'Black'}` : `You are ${m.col[seat] === 'w' ? 'White' : 'Black'}`), id && m.round === 1 ? h('span', null, K.line) : ''); if (was === 'wait') sound('start'); return; }
    stop(); cover(); if (m.phase === 'play') { over = false; ui.result('', ''); ui.after(); ui.hush(true); D.begin(m, who(), watching()); if (was !== 'play') sound('start'); if (!watching()) ui.controls(confirmBtn('flag', 'Resign', () => net.send({ t: 'quit' }, true))); return; }
    D.begin(m, who(), true); end(m, true);
  }
  const buttons = () => ui.after(...(watching() ? [] : [rematch(V, seat, net, !!id), id ? '' : h('a', { class: 'button button-empty', href: `/modes/${mode}/friend` }, 'Play a friend')]), h('a', { class: 'button button-empty', href: '/modes' }, 'Modes'));
  async function end(m, quiet = false) {
    over = true; V.phase = 'over'; V.score = m.score; V.win = m.win; V.again = { a: false, b: false }; const a = who(), res = !m.win ? 'draw' : m.win === a ? 'win' : 'loss', w = m.win ? V.col[m.win] : null; D.over(m, res); people(); ui.controls(); ui.notice('');
    ui.result(proof ? D.score() : w === 'w' ? '1-0' : w === 'b' ? '0-1' : '½-½', watching() ? (m.win ? `${names[m.win]} wins` : 'Draw') : endText(m.why, res)); if (!quiet) { endGame(ui.cg, res, { title: 'You win', loser: res === 'draw' || m.why === 'king' || proof ? null : col(res === 'win' ? V.col[opp()] : V.col[a]) }); } buttons();
    if (id || quiet) return; markActivity('mode').catch(() => {}); const S = (await store())[mode] || S0, was = free ? S0.lv : S0.r; S.w = (S.w || 0) + (res === 'win'); S.l = (S.l || 0) + (res === 'loss'); S.d = (S.d || 0) + (res === 'draw'); const step = res === 'win' ? 1 : res === 'loss' ? -1 : 0, few = S.w + S.l + S.d <= 6;
    if (free) S.lv = S0.lv = Math.max(0, Math.min(12, was + step)); else S.r = S0.r = Math.max(400, Math.min(3000, was + step * (few ? 70 : 35))); S.runs = [...(S.runs || []), { at: Date.now(), v: free ? S.lv : S.r }].slice(-40); await keep(mode, S); if (my === seq && over && step) ui.post.replaceChildren(h('p', { class: 'cl-next' }, step > 0 ? 'The computer plays a little better next time.' : 'The computer plays a little easier next time.'));
  }
}
const cg0 = ui => ui.cg.set({ fen: START, movable: { color: undefined, dests: new Map() }, viewOnly: false, drawable: { enabled: false, visible: true, autoShapes: [], shapes: [] } });
// something flies from a square (or an element) to an element
function fly(what, from, to, ms = 620) { if (calm() || !from || !to) return Promise.resolve(); const e = h('div', { class: 'mo-fly' }, what); document.body.append(e); const a = from.getBoundingClientRect ? from.getBoundingClientRect() : from, b = to.getBoundingClientRect(), p = r => [r.left + r.width / 2, r.top + r.height / 2], [x, y] = p(a), [u, v] = p(b); e.style.left = x + 'px'; e.style.top = y + 'px';
  return e.animate([{ transform: 'translate(-50%,-50%) scale(.6)', opacity: 0 }, { transform: 'translate(-50%,-90%) scale(1.25)', opacity: 1, offset: .22 }, { transform: 'translate(-50%,-90%) scale(1.15)', opacity: 1, offset: .5 }, { transform: `translate(calc(-50% + ${u - x}px), calc(-50% + ${v - y}px)) scale(.55)`, opacity: .4 }], { duration: ms, easing: 'cubic-bezier(.4,0,.3,1)' }).finished.catch(() => {}).then(() => e.remove()); }
const square = (cg, s) => { const b = cg.el.getBoundingClientRect(), u = b.width / 8, f = cg.orientation === 'black', x = s.charCodeAt(0) - 97, y = +s[1] - 1; return { left: b.left + (f ? 7 - x : x) * u, top: b.top + (f ? y : 7 - y) * u, width: u, height: u }; };

// ---------- Time thief and Time bomb: turns, as usual ----------
function turnGame(ui, net, mode) {
  const { cg, clock } = ui, bomb = mode === 'time-bomb', slot = ui.clocks; let ch = new Chess(), me = 'w', n = 0, on = false, last, at = 0, beat = 0, hot = false; const B = bomb ? h('span', { class: 'mo-bomb' }, bombPic()) : null; if (bomb) for (const e of Object.values(slot)) e.classList.add('mo-slot'); clock.onFlag = null;
  const mine = () => ch.turn() === me, draw = () => { if (!ui.live) return; cg.set({ fen: ch.fen(), turnColor: col(ch.turn()), lastMove: last, check: ch.inCheck() ? col(ch.turn()) : false, premovable: { enabled: true, showDests: true, castle: true }, movable: { free: false, color: on ? col(me) : undefined, dests: on && mine() ? dests(ch) : new Map(), events: { after: mv } } }); };
  // the clocks as the referee has them, plus the time that has passed since
  const clocks = (c, when) => { if (!c) return; const o = me === 'w' ? 'b' : 'w', gone = Math.max(0, Math.min(1500, Date.now() + net.off - when)) / 1000; clock.stop(); clock.t = { me: c[me] / 1000, op: c[o] / 1000 }; clock.t0me ||= 30; if (on) { clock.start(mine() ? 'me' : 'op'); clock.since -= gone * 1000; } else clock.draw(); };
  // the bomb is where the turn is
  const pass = (jump = false) => { if (!bomb) return; const to = slot[mine() ? 'me' : 'op']; if (B.parentNode === to) return; const a = B.isConnected && !jump && !calm() ? B.getBoundingClientRect() : null; to.replaceChildren(B); if (a) { const b = B.getBoundingClientRect(); B.animate([{ transform: `translate(${a.left - b.left}px, ${a.top - b.top}px) rotate(-14deg)` }, { transform: 'none' }], { duration: 190, easing: 'cubic-bezier(.3,.7,.3,1)' }); } };
  const ticking = () => { clearTimeout(beat); if (!bomb || !on) return; tick(hot, !mine()); beat = setTimeout(ticking, hot ? 165 : 480); };
  function mv(o, d, meta) {
    if (!on || !mine()) return draw(); let m = null; try { m = ch.move({ from: o, to: d, promotion: 'q' }); } catch (e) { return draw(); } const pre = !!(meta && meta.premove), msg = { t: 'mv', u: m.from + m.to + (m.promotion || ''), n, ms: pre ? 0 : Math.round(now() - at) }; n++; last = [m.from, m.to]; if (!bomb) clock.stop(); moveSound(m); ui.push(m.san, ch.fen(), last); draw(); pass(); net.send(msg, true); // sent last: in this tab the answer comes back at once
  }
  const begin = (V, who, watch, go1) => { clearTimeout(beat); on = go1 && !watch; me = V.col[who]; ui.orient(me); ch = new Chess(V.g ? V.g.fen : START); n = V.g ? V.g.san.length : 0; last = V.g && V.g.last || undefined; hot = !!(V.g && V.g.hot); ui.reset(ch.fen(), []); at = now(); if (bomb) { B.classList.toggle('hot', hot); pass(true); B.hidden = !go1; } draw(); clock.t0me = 30; clock.warned = false; if (!bomb) { if (go1) { const was = on; on = true; clocks(V.g.clk, V.now); on = was; } else { clock.stop(); clock.t = { me: 30, op: 30 }; clock.draw(); } } if (go1) ticking(); };
  return {
    ready: (V, who, watch) => begin(V, who, watch, false), begin: (V, who, watch) => begin(V, who, watch, V.phase === 'play'), resync: () => draw(),
    hear(m) {
      if (m.t === 'hot') { hot = true; B.classList.add('hot'); return; }
      if (m.t === 'boom') { // the piece is gone, the bomb starts again in the same hands
        hot = false; B.classList.remove('hot'); ch = new Chess(m.fen); cg.cancelPremove(); bang(); jolt(ui.boardEl.parentNode, 2.2); burst(cg, m.s); if (ui.list.length) ui.list.at(-1).fen = m.fen; else ui.start = m.fen; draw(); ui.material(); at = now(); if (!calm()) B.animate([{ transform: 'scale(1)', opacity: 1 }, { transform: 'scale(2.6)', opacity: 0, offset: .25 }, { transform: 'scale(.2)', opacity: 0, offset: .7 }, { transform: 'none', opacity: 1 }], { duration: 620 }); return;
      }
      if (m.t !== 'mv') return; const own = m.n <= n;
      if (!own) { let x = null; try { x = ch.move({ from: m.u.slice(0, 2), to: m.u.slice(2, 4), promotion: m.u[4] }); } catch (e) { ch = new Chess(m.fen); } n = m.n; last = [m.u.slice(0, 2), m.u.slice(2, 4)]; if (x) { moveSound(x); ui.push(x.san, ch.fen(), last); } at = now(); draw(); pass(); }
      if (m.clk) { clocks(m.clk, m.now); if (m.st) steal(m); } if (!own && on) cg.playPremove();
    },
    over(m) { on = false; clearTimeout(beat); cg.cancelPremove(); if (m.g && m.g.fen && m.g.fen.split(' ')[0] !== ch.fen().split(' ')[0]) ch = new Chess(m.g.fen); if (m.g && m.g.clk) { const c = m.g.clk, o = me === 'w' ? 'b' : 'w'; clock.stop(); clock.t = { me: c[me] / 1000, op: c[o] / 1000 }; clock.draw(); } if (B) B.hidden = true; draw(); },
    kill() { on = false; clearTimeout(beat); clock.stop(); },
  };
  // seconds fly from the taken piece to the clock of whoever took it
  function steal(m) { const s = m.u.slice(2, 4), taker = m.fen.split(' ')[1] === me ? 'op' : 'me', good = taker === 'me'; coins(m.st, good); fly(h('b', { class: 'n ' + (good ? 'good' : 'bad') }, (good ? '+' : '−') + m.st + 's'), square(cg, s), slot.me); for (const [k, up] of [[taker, true], [taker === 'me' ? 'op' : 'me', false]]) { const e = slot[k]; e.classList.remove('got', 'lost'); void e.offsetWidth; e.classList.add(up ? 'got' : 'lost'); } }
}
// squares fly out of the place where a piece stood
function burst(cg, s) {
  if (calm()) return; const q = square(cg, s), b = cg.el.getBoundingClientRect(), box = h('div', { class: 'mo-burst', style: `left:${(100 * (q.left - b.left) / b.width).toFixed(2)}%;top:${(100 * (q.top - b.top) / b.height).toFixed(2)}%` }); cg.el.append(box); box.append(h('u'));
  for (let i = 0; i < 18; i++) { const e = h('i'), a = Math.random() * 6.28, r = q.width * (.8 + Math.random() * 2.6), z = 7 + Math.random() * 13; e.style.cssText = `width:${z}px;height:${z}px;background:${['#ffd54a', '#ff7a45', '#f0d9b5', '#b58863', '#3a3530'][i % 5]}`; box.append(e); e.animate([{ transform: 'translate(-50%,-50%) rotate(0)', opacity: 1 }, { transform: `translate(calc(-50% + ${Math.cos(a) * r}px), calc(-50% + ${Math.sin(a) * r + 26}px)) rotate(${Math.random() * 720 - 360}deg)`, opacity: 0 }], { duration: 480 + Math.random() * 420, easing: 'cubic-bezier(.15,.7,.4,1)', fill: 'forwards' }); }
  setTimeout(() => box.remove(), 1000);
}

// ---------- Prove it: the clock counts up, the first to press has to do it in that time ----------
function proveGame(ui, net, mode, { you, names }) {
  const { cg, clock } = ui, TO = MODES[mode].to, T = turnGame(ui, net, mode), num = h('b', { class: 'n' }, '1.0'), btn = h('button', { class: 'button pv-b', type: 'button', hidden: true, onpointerdown: e => { e.preventDefault(); press(); } }, num, h('span', null, 'I can do it')), strip = h('div', { class: 'pv-s', hidden: true, 'aria-live': 'polite' }), lamp = { op: Rank(TO, { cls: 'pv-r' }), me: Rank(TO, { cls: 'pv-r' }) };
  ui.root.querySelector('.r-top .r-user').append(lamp.op); ui.root.querySelector('.r-bot .r-user').append(lamp.me); ui.root.querySelector('.r-bot').append(btn); ui.boardEl.parentNode.append(strip); let g = null, watch = false, bottom = 'a', raf = 0, sent = false, was = 0;
  const now0 = () => Date.now() + net.off, offer = () => Math.max(PV.from, PV.from + now0() - g.at), hot = () => g && g.st === 'bid' && now0() >= g.at && !watch && !sent, key = e => { if (e.code !== 'Space' && e.key !== 'Enter') return; if (e.target.closest && e.target.closest('input, textarea')) return; if (g && g.st === 'bid') { e.preventDefault(); if (!e.repeat) press(); } }; addEventListener('keydown', key);
  const tell = (big, small = '', cls = '') => { strip.hidden = !big; strip.className = 'pv-s ' + cls; strip.replaceChildren(h('b', null, big), small ? h('span', null, small) : ''); if (big && !calm()) strip.animate([{ opacity: 0, transform: 'translateY(-50%) scaleY(.6)' }, { opacity: 1, transform: 'translateY(-50%)' }], { duration: 170, easing: 'cubic-bezier(.2,.9,.3,1.2)' }); };
  const who = s => (s === you() ? 'You' : names()[s] || 'Computer'), secs = ms => (Math.floor(ms / 100) / 10).toFixed(1), clocks = on => { for (const c of ui.root.querySelectorAll('.r-clock')) c.hidden = !on; };
  function press() { if (!hot()) return; sent = true; const s = secs(offer()); num.textContent = s; btn.disabled = true; sound('confirm'); net.send({ t: 'mine', s: +s }, true); } // the number on the button is the number you get
  function count() { cancelAnimationFrame(raf); if (!g || g.st !== 'bid') return; const ready = now0() >= g.at, v = offer() / 1000; if (!sent) num.textContent = secs(offer()); btn.disabled = watch || !ready || sent; btn.classList.toggle('wait', !ready); const n = Math.floor(v); if (ready && n !== was) { was = n; note(Math.min(9, n - 1), { gain: .5, long: .12 }); } raf = requestAnimationFrame(count); }
  function lamps(fill = null) { const o = bottom === 'a' ? 'b' : 'a'; for (const [k, s] of [['me', bottom], ['op', o]]) { if (fill === s) { lamp[k].set(g.pts[s] - 1); lamp[k].fill(true); } else lamp[k].set(g.pts[s]); } }
  // a new state from the referee
  function state(m, quiet = false) {
    const from = g && g.st; g = m.g; lamps(g.st === 'show' && !quiet ? g.res.seat : null); btn.hidden = g.st !== 'bid' && g.st !== 'claim'; clocks(g.st !== 'bid' && g.st !== 'claim');
    if (g.st === 'bid') { sent = false; was = 0; tell(''); ui.notice(''); T.over({}); ui.orient('w'); ui.reset(g.fen, []); cg.set({ fen: g.fen, turnColor: 'white', lastMove: undefined, check: false, movable: { color: undefined, dests: new Map() } }); if (!quiet) sound(g.n > 1 && from === 'show' ? 'move' : 'start'); count(); return; }
    if (g.st === 'claim') { cancelAnimationFrame(raf); num.textContent = secs(g.secs); btn.disabled = true; return tell(`${who(g.who)}: ${secs(g.secs)} seconds`); }
    const white = g.who, mine = bottom === white ? 'w' : 'b'; if (g.st === 'set') { ui.orient(mine); clock.stop(); clock.t = mine === 'w' ? { me: g.clk.w / 1000, op: g.clk.b / 1000 } : { me: g.clk.b / 1000, op: g.clk.w / 1000 }; clock.t0me = 20; clock.draw(); tell(`${who(g.who)}: ${secs(g.secs)} seconds`, watch ? '' : g.who === you() ? 'Checkmate them' : 'Hold on until their time is up', g.who === you() ? 'me' : ''); return sound('notify'); }
    if (g.st === 'play') { tell(''); const o = bottom === 'a' ? 'b' : 'a'; T.begin({ phase: 'play', col: { [bottom]: mine, [o]: mine === 'w' ? 'b' : 'w' }, g: { fen: g.fen, san: g.san, last: g.last, clk: g.clk }, now: m.now }, bottom, watch); clock.warned = true; if (!quiet) sound('start'); return; }
    if (g.st === 'show') { T.over({ g: { fen: g.fen, clk: g.clk } }); const r = g.res, good = r.seat === you(), line = r.why === 'mate' ? (r.white ? `Checkmate with ${secs(r.left)} s left` : 'Checkmate by the other side') : r.why === 'time' ? (r.white ? 'The defender ran out of time' : 'Out of time') : r.why === 'stalemate' ? 'Stalemate' : 'A draw is not enough'; tell(line, `Point for ${who(r.seat).replace('You', 'you')}`, watch ? '' : good ? 'me' : 'no'); if (watch) sound('draw'); else if (good) chord(); else sound('error'); }
  }
  return {
    ready(V, w, wa) { watch = wa; bottom = w; g = null; cancelAnimationFrame(raf); T.ready({ ...V, g: null }, w, wa); ui.orient('w'); lamp.me.set(0); lamp.op.set(0); btn.hidden = true; clocks(false); tell(''); },
    begin(V, w, wa) { watch = wa || you() === 's'; bottom = w; if (V.g) state({ g: V.g, now: V.now }, V.phase !== 'play'); }, resync: () => T.resync(), score: () => (g ? `${g.pts[bottom]}–${g.pts[bottom === 'a' ? 'b' : 'a']}` : ''),
    hear(m) { if (m.t === 'pv') return state(m); if (m.t === 'mv') { if (g) { g.san = [...g.san, m.san]; g.fen = m.fen; g.last = [m.u.slice(0, 2), m.u.slice(2, 4)]; } T.hear(m); } },
    over(m) { cancelAnimationFrame(raf); if (m.g) { g = m.g; lamps(); } T.over(m); btn.hidden = true; clocks(false); tell(''); }, kill() { cancelAnimationFrame(raf); removeEventListener('keydown', key); T.kill(); },
  };
}

// ---------- No turns: every piece of yours can move as soon as it has rested ----------
function freeGame(ui, net) {
  const { cg } = ui, restEl = h('div', { class: 'nt-rest', 'aria-hidden': 'true' }); ui.boardEl.append(restEl);
  let srv = {}, men = {}, me = 'w', on = false, pend = [], queue = {}, at = 0, last, timer = 0, danger = false, fast = 0, shown = ''; const R = new Map(), T = () => Date.now() + net.off, copy = m => { const o = {}; for (const i in m) o[i] = { ...m[i] }; return o; };
  // what the referee has confirmed, plus what you have done since
  const build = () => { men = copy(srv); pend = pend.filter(p => { if (!men[p.i] || !reach(men, p.i).includes(p.to)) return false; put(men, p.i, p.to, p.until); return true; }); };
  function draw() {
    const W = where(men), D = new Map(); let king = null; for (const i in men) { const q = men[i]; if (q.p === me + 'K') king = q; if (on && q.p[0] === me) { const L = reach(men, i, W); if (L.length) D.set(q.s, L); } }
    const was = danger; danger = !!king && Object.values(men).some(q => q.p[0] !== me && bears(q, king.s, W)); if (danger && !was && on) sound('check', { gain: .8 });
    for (const i in queue) if (!men[i]) delete queue[i];
    cg.set({ fen: fenOf(men, me), turnColor: col(me), lastMove: last, check: danger ? col(me) : false, premovable: { enabled: false }, movable: { free: false, color: on ? col(me) : undefined, dests: D, events: { after: hand } }, drawable: { autoShapes: Object.entries(queue).map(([i, to]) => ({ orig: men[i].s, dest: to, brush: 'blue' })) } });
    const f = fenOf(men).split(' ')[0]; if (f.replace(/[\d/]/g, '').length !== shown.length) { shown = f.replace(/[\d/]/g, ''); ui.reset(fenOf(men), []); } rests();
  }
  // a shade over every piece that is still resting; it drains as the piece wakes up
  function rests() {
    const t = T(), keepIt = new Set(), black = cg.orientation === 'black'; let next = Infinity;
    for (const i in men) { const q = men[i], left = q.r - t; if (left <= 15) continue; next = Math.min(next, q.r); const k = `${i}:${q.r}:${q.s}:${black}`; keepIt.add(k); if (R.has(k)) continue; const x = q.s.charCodeAt(0) - 97, y = +q.s[1] - 1, e = h('b', { style: `left:${(black ? 7 - x : x) * 12.5}%;top:${(black ? y : 7 - y) * 12.5}%` }, h('i', { style: `animation-duration:${Math.round(left)}ms` })); restEl.append(e); R.set(k, e); }
    for (const [k, e] of R) if (!keepIt.has(k)) { e.remove(); R.delete(k); } clearTimeout(timer); if (next < Infinity) timer = setTimeout(wake, Math.max(4, next - t + 4));
  }
  function wake() { if (!on) return rests(); for (const i of Object.keys(queue)) { const q = men[i]; if (!q) { delete queue[i]; continue; } if (q.r <= T() + 6) { const to = queue[i]; delete queue[i]; if (reach(men, i).includes(to)) shoot(i, to); } } draw(); }
  function hand(from, to) { const i = where(men)[from]; if (!on || !i) return draw(); if (men[i].r > T() + 6) { queue[i] = to; sound('premove'); return draw(); } delete queue[i]; shoot(i, to); draw(); }
  function shoot(i, to) { const took = where(men)[to], w = took && men[took].p, from = men[i].s; pend.push({ i, to, until: T() + restFor(T() - at) }); build(); last = [from, to]; moveSound({ san: w ? 'x' : '', to, captured: !!w, color: me }); net.send({ t: 'mv', i, to }); }
  const begin = (V, who, watch, go1) => { on = go1 && !watch; me = V.col[who]; ui.orient(me); pend = []; queue = {}; last = undefined; fast = 0; shown = ''; danger = false; srv = V.g ? V.g.men : null; at = V.g ? V.now - V.g.el : T(); for (const e of R.values()) e.remove(); R.clear(); if (srv) { build(); draw(); } else { men = {}; cg.set({ fen: START, turnColor: 'white', lastMove: undefined, check: false, movable: { color: undefined, dests: new Map() }, drawable: { autoShapes: [] } }); ui.reset(START, []); } };
  return {
    ready: (V, who, watch) => begin(V, who, watch, false), begin: (V, who, watch) => begin(V, who, watch, V.phase === 'play'), resync: () => draw(),
    hear(m) {
      if (m.t === 'no') { srv = m.men; pend = pend.filter(p => p.i !== m.i); build(); draw(); return sound('error'); } if (m.t !== 'mv') return; const mine = srv[m.i] && srv[m.i].p[0] === me; put(srv, m.i, m.to, m.r);
      if (mine) { const k = pend.findIndex(p => p.i === m.i && p.to === m.to); if (k >= 0) pend.splice(k, 1); else last = [m.from, m.to]; } else { last = [m.from, m.to]; moveSound({ san: m.cap ? 'x' : '', to: m.to, captured: !!m.cap, color: me === 'w' ? 'b' : 'w' }); if (m.what && m.what[0] === me && m.what[1] !== 'P') jolt(ui.boardEl.parentNode, .8); }
      const f = restFor(T() - at) < 2000 ? restFor(T() - at) < 1200 ? 2 : 1 : 0; if (f !== fast) { fast = f; ui.notice(f === 1 ? 'Faster: pieces rest 1.2 seconds now' : 'Faster: pieces rest 0.7 seconds now', 'good'); sound('low'); } build(); draw();
    },
    over(m) { on = false; queue = {}; pend = []; if (m.g) { srv = m.g.men; build(); } draw(); clearTimeout(timer); for (const e of R.values()) e.remove(); R.clear(); },
    kill() { on = false; clearTimeout(timer); },
  };
}
