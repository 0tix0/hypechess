// hypechess — rated game vs a bot, refereed by the server (AGPL-3.0-or-later)
// The server owns the clocks; this page shows them, sends your moves, and computes the bot's move from
// the game's seed (same choice the server-side replay would make).
import { applyToken, replay } from '../shared/replay.js';
import { gameSocket, again } from '../gamesock.js';
import { PREMOVE_S, tcOf } from '../shared/config.js';
import { h, fx, toast, now, prefs, liveGames, go } from '../util.js';
import { col, needsPromo, pickPromotion } from '../board.js';
import { Round, confirmBtn, plainBtn, resultText, winnerOf, reasonWord } from '../round.js';
import { flairSrc } from '../config.js';
const cap = s => s.charAt(0).toUpperCase() + s.slice(1);
import { Chess, dests, START } from '../chesslib.js';
import { Eng, analyseGame } from '../engine.js';
import { analyse } from '../chesslib.js';
import { gameAccuracy, oneFix, label } from '../accuracy.js';
import { openingName, bookCandidates } from '../openingbook.js';
import { strengthOf, choose } from '../shared/botcore.js';
import { moveSound, play } from '../sound.js';
import { endGame } from '../winfx.js';
import { ME, POOL_NAME, POOL, loadMe } from '../account.js';
import { markActivity } from '../streak.js';
import { botName } from '../config.js';
import { hunterPick, steerBook, huntSummary, humanPick, levelOf } from '../brain/hunter.js';
import { Maia } from '../brain/maia.js';
import { loadYou } from '../brain/you.js';
import { S } from '../data.js';
import { alreadyPlaying } from '../running.js';

// the first move was already made on the Play board: it is played the moment the game is open
let opening = null; export const startWith = uci => { opening = uci; };
let cur = null; // the game on screen; everything belongs to it, so an old game can never touch a new one
export function cleanup() { if (!cur) return; const c = cur; cur = null; c.dead = true; c.timers.forEach(clearTimeout); if (c.sock) c.sock.close(); if (c.clock) c.clock.stop(); uncount(c); }
function uncount(c) { if (c.counted) { c.counted = false; liveGames.n = Math.max(0, liveGames.n - 1); } }

export async function render(root, id) {
  cleanup(); const cx = cur = { dead: false, timers: [], sock: null, clock: null, counted: false };
  const later = (f, ms) => cx.timers.push(setTimeout(() => { if (!cx.dead) f(); }, ms));
  let SANS = [], freeUsed = false, free = false, pend = null, hold = null, watchers = 0;
  const u = ME.user;
  let G = null, ch = new Chess(), turnAt = 0, turnLeft = 0, over = false, strength = null, botBusy = -1, lastMv = null;
  const ui = Round(root, { onLive: () => sync(lastMv) });
  const cg = ui.cg, clock = cx.clock = ui.clock;
  const meInfo = () => ({ name: u ? u.name : 'You', href: u ? '/member/' + encodeURIComponent(u.name) : null, flair: u && u.flair ? '/' + flairSrc(u.flair).replace(/^\//, '') : null });
  ui.players({ name: 'Bot', bot: true }, meInfo());
  let mine1 = opening; opening = null;
  if (mine1) { const c = new Chess(); c.move({ from: mine1.slice(0, 2), to: mine1.slice(2, 4) }); cg.set({ fen: c.fen(), lastMove: [mine1.slice(0, 2), mine1.slice(2, 4)] }); } else ui.notice('Connecting…');
  Eng.init();
  liveGames.n++; cx.counted = true;

  const sync = (mv) => { if (mv !== undefined) lastMv = mv; if (!ui.live) return; return cg.set({ fen: ch.fen(), turnColor: col(ch.turn()), lastMove: lastMv ? lastMv.last : undefined, check: ch.inCheck() ? col(ch.turn()) : false,
    movable: free && !over ? { free: true, color: 'both', dests: new Map() } : { free: false, color: over ? undefined : col(G.me), dests: !over && ch.turn() === G.me ? dests(ch) : new Map() } }); };
  const setClocks = c => { clock.stop(); clock.t = { me: c.me / 1000, op: c.bot / 1000 }; clock.draw(); };
  const send = (o, sure = false) => cx.sock && cx.sock.send(o, sure);
  const add = mv => { lastMv = mv; SANS.push(mv.san); ui.push(mv.san, mv.fen, mv.last, mv); };
  const resign = () => { send({ t: 'resign' }, true); later(() => { if (!over) { cx.sock.reopen(); send({ t: 'resign' }, true); } }, 2500); }; // no answer: fresh connection, ask again
  // only redrawn when something changed, so an open "Resign?" doesn't vanish when the bot moves
  const controls = () => ui.controlsFor([SANS.length < 2, !!freeBtn].join(), () => [freeBtn, SANS.length < 2 ? confirmBtn('x', 'Abort game', resign) : confirmBtn('flag', 'Resign', resign)]);
  let freeBtn = null;
  const metaFor = (status = '') => { const t = tcOf(G.tc || G.base), white = G.me === 'w' ? meInfo() : { name: botName(G.botR) }, black = G.me === 'w' ? { name: botName(G.botR) } : meInfo();
    ui.meta({ tc: t.label, kind: cap(t.kind), mode: (G.rated ? 'Rated' : 'Casual') + (watchers ? ` • ${watchers} watching` : ''), white, black, status }); };

  // the bot's move: book early (steered into your weak openings if we know them), then the hunter.
  // dueIn = how long the server gives the bot to "think"; the hunter must finish inside it.
  let persona = null, hunts = [];
  Maia.load().catch(() => {});
  async function botThink(ply, dueIn) {
    if (botBusy === ply || over) return; botBusy = ply;
    // after a free move your king can be left hanging: the bot takes it (engines crash on such positions)
    const taken = ch.moves({ verbose: true }).find(m => m.captured === 'k'); if (taken) return send({ t: 'bot', uci: taken.from + taken.to + (taken.promotion || ''), ply }, true);
    try { await think(ply, dueIn); } catch (e) { console.error(e); if (!cx.dead && !over && SANS.length === ply) { const m = ch.moves({ verbose: true })[0]; if (m) send({ t: 'bot', uci: m.from + m.to + (m.promotion || ''), ply }, true); } }
  }
  async function think(ply, dueIn) {
    const t0 = now(), budget = Math.max(40, (dueIn ?? 300) - 40);
    const played = ch.history({ verbose: true }).map(m => m.from + m.to + (m.promotion || ''));
    const legal = ch.moves({ verbose: true }).map(m => m.from + m.to + (m.promotion || '')).sort();
    const book = !freeUsed && ply < strength.book ? await bookCandidates(played) : [];
    const L = levelOf(G.botR);
    let pick = book.length && (!L || L.steer) ? steerBook(ch, book, persona) : null;
    if (!pick && book.length) { const c = choose(G.seed, { ply, low: false, legal, book, lines: [], strength: { ...strength, slip: 0 } }); if (c.why === 'book') pick = { uci: c.uci, why: 'book' }; }
    if (!pick) {
      const pool = POOL[G.base], myR = ME.user && ME.user.ratings && ME.user.ratings[pool] ? ME.user.ratings[pool].r : 1500;
      const o = { ch, botR: G.botR, strength, budgetMs: budget - (now() - t0), seed: G.seed, ply, botLeft: clock.left('op'), base: G.base,
        user: { elo: persona ? persona.elo : myR, persona, left: clock.t.me, base: G.base } };
      pick = L ? await humanPick(o) : await hunterPick(o);
    }
    if (cx.dead || over || SANS.length !== ply) return;
    hunts.push(pick.why);
    send({ t: 'bot', uci: pick.uci, ply }, true);
  }
  function onMsg(m) {
    if (m.t === 'state') {
      const first = !G; G = m; over = m.status === 'over'; if (first && !over) loadYou(m.base).then(p => { persona = p; }).catch(() => {}); strength = strengthOf(m.botR, m.knob || 0); hold = null; botBusy = -1;
      const r = replay(Chess, m.moves); ch = r.ch; lastMv = r.list.at(-1) || null; SANS = r.list.map(x => x.san); freeUsed = !!m.sandbox;
      if (m.founder) setupFree(m);
      ui.orient(m.me); ui.players({ name: botName(m.botR), bot: true }, meInfo()); clock.t0me = m.base; metaFor();
      if (first) cg.set({ premovable: { enabled: true, showDests: true, castle: true }, movable: { free: false, showDests: true, events: { after: userMove } } });
      ui.reset(START, r.list.map(x => ({ san: x.san, fen: x.fen, last: x.last, by: x.by, uci: x.uci }))); setClocks(m.clocks);
      const p = pend; pend = null;
      if (over) { sync(); return showEnd(m); }
      if (m.turn === 'me') { turnAt = now(); if (m.ply > 0) clock.start('me'); }
      else { clock.start('op'); if (m.botDueIn != null) botThink(m.ply, m.botDueIn); }
      if (first && mine1 && !m.ply && m.turn === 'me') { const u1 = mine1; mine1 = null; controls(); userMove(u1.slice(0, 2), u1.slice(2, 4), { quiet: true }); return; }
      sync(); controls(); if (first && !m.ply) play('start');
      // our move was lost with the connection: play it again on the position it was meant for
      if (again(p, m) && (p.free || m.turn === 'me')) { const mv = applyToken(ch, p.free ? p.uci + '!' + botCol() : p.uci); if (mv) { add(mv); sync(); post(p.uci, p.free, p.pre, p.tries + 1); clock.start('op'); } }
    } else if (m.t === 'botTurn') {
      setClocks(m.clocks); clock.start('op'); botThink(m.ply, m.dueIn);
    } else if (m.t === 'moved') {
      if (m.by === 'me') { const l = ui.list.at(-1); if (m.ply === SANS.length && l && l.uci === m.uci) { pend = null; setClocks(m.clocks); } else send({ t: 'sync' }); return; }
      // the bot's move arrives early and is shown when its think time is up
      const f = hold = () => {
        if (hold !== f || cx.dead) return; hold = null;
        if (m.ply !== SANS.length + 1) return send({ t: 'sync' });
        const mv = applyToken(ch, m.uci); if (!mv) return send({ t: 'sync' });
        add(mv); sync(); moveSound(mv); setClocks(m.clocks); if (!over) controls();
        if (!over) { turnAt = now(); turnLeft = clock.t.me; clock.start('me'); if (ui.live && !free) cg.playPremove(); }
      };
      if (m.showIn > 0) later(f, m.showIn); else f();
    } else if (m.t === 'watchers') { if (watchers !== m.n) { watchers = m.n; if (G && !over) metaFor(); } }
    else if (m.t === 'pong') { if (m.ply != null && m.ply !== SANS.length && !pend && !hold && !over) send({ t: 'sync' }); }
    else if (m.t === 'end') { over = true; pend = null; later(() => { if (hold) hold(); showEnd(m); }, 30); }
  }
  const botCol = () => (G.me === 'w' ? 'b' : 'w');
  // founder only: a switch that lets you move any piece anywhere (the game then doesn't count)
  function setupFree(m) {
    if (freeBtn) return;
    const b = freeBtn = plainBtn('wand', 'Free moves (founder)', () => { free = !free; draw(); sync(); });
    const draw = () => { b.classList.toggle('on', free); b.title = free ? 'Free moves: ON. Any piece, any time. The game will not count.' : 'Free moves: off (founder)'; };
    draw(); if (m.sandbox) ui.notice('Sandbox game: not counted');
  }
  function post(uci, isFree, pre, tries = 0) {
    const p = pend = { uci, free: isFree, pre, ply: SANS.length - 1, tries };
    send({ t: 'move', uci, free: isFree || undefined, ply: p.ply, think: Math.round(now() - turnAt), pre });
    later(() => { if (pend === p) send({ t: 'sync' }); }, 2000); later(() => { if (pend === p) cx.sock.reopen(); }, 4000);
  }
  async function userMove(o, d, meta) {
    if (over || !G) return sync();
    if (free && hold) hold(); // a free move while the bot's move is waiting to be shown: show it first
    for (let i = 0; pend && free && i < 50; i++) await new Promise(r => setTimeout(r, 30)); // quick free moves wait for the one before
    if (cx.dead) return; if (pend || over) return sync();
    const legal = ch.turn() === G.me && ch.moves({ square: o, verbose: true }).some(x => x.to === d);
    if (!legal && !free) return sync();
    let uci = o + d; const pre = !!(meta && meta.premove);
    if (legal && needsPromo(ch, o, d)) { uci += pre ? 'q' : await pickPromotion(cg.el, col(G.me), d, cg.orientation === 'black'); if (cx.dead || over || ch.turn() !== G.me) return sync(); }
    const mv = applyToken(ch, legal ? uci : uci + '!' + botCol()); // with the switch on, legal moves are still normal moves
    if (!mv) { if (free) toast('A king can\'t be taken with a free move.', 'bad'); return sync(); }
    if (!legal) freeUsed = true;
    add(mv); post(uci, !legal, pre); clock.stop(); if (pre) clock.t.me = Math.max(0, turnLeft - PREMOVE_S); sync(); if (!(meta && meta.quiet)) moveSound(mv); clock.start('op'); controls();
  }
  async function showEnd(m) {
    if (m.clocks) setClocks(m.clocks); clock.stop(); cg.set({ movable: { color: undefined, dests: new Map() } }); cg.cancelPremove();
    uncount(cx); if (cx.sock) cx.sock.close();
    const res = m.result, [score, line] = resultText(winnerOf(res, G.me), res === 'abort' ? '' : reasonWord(m.reason));
    ui.result(score, line); ui.controls(); ui.notice(''); metaFor(line);
    const post = ui.post;
    ui.after(h('button', { class: 'button', onclick: () => newRated(G.tc || G.base, G.botR, G.me === 'w' ? 'b' : 'w') }, 'Rematch'),
      h('a', { class: 'button button-empty', href: '/play' }, 'New opponent'),
      res !== 'abort' && SANS.length > 1 && !freeUsed ? h('a', { class: 'button review-btn', href: '/review/bot/' + encodeURIComponent(id) }, 'Game Review') : null);
    const r = m.rating;
    if (r) post.replaceChildren(h('p', { class: 'postgame' }, h('span', { class: 'res' }, `${r.after}${r.provisional ? '?' : ''} `), h('b', { class: r.delta >= 0 ? 'good' : 'bad' }, (r.delta >= 0 ? '+' : '') + r.delta)));
    if (res !== 'abort') endGame(cg, res, { title: ch.isCheckmate() ? 'Checkmate' : 'You win', loser: res === 'draw' ? null : col(res === 'win' ? botCol() : G.me), delta: r ? r.delta : null, note: r ? 'rating' : '', big: SANS.length > 9 }); loadMe();
    if (res === 'abort') return;
    const hs = huntSummary(hunts, !!persona); if (hs) post.append(h('p', { class: 'muted small' }, hs));
    const st = await markActivity('game'); if (st.milestone) toast(`${st.milestone}-day streak!`, 'ok');
    if (freeUsed) { post.append(h('p', { class: 'muted small' }, 'Free moves were used, so this game is not analysed or counted.')); return; }
    // quick analysis: accuracy and the one move to fix
    const hist = ch.history({ verbose: true }); if (hist.length < 6) return;
    const g = { id: 'rated:' + id, site: 'bot', c: G.me, tc: String(G.base), san: hist.map(x => x.san), clk: hist.map(() => null), s: res === 'win' ? 1 : res === 'draw' ? 0.5 : 0, how: m.reason };
    import('../blunders.js').then(m => m.keepGame({ ...g, opp: botName(G.botR), end: Math.floor(Date.now() / 1000) })).catch(() => {});
    post.append(h('p', { class: 'muted small' }, 'Analysing…'));
    const e = await analyseGame(g, 30000); if (cx.dead) return;
    const a = analyse(g, e), acc = gameAccuracy(e.ev, true), fix = oneFix(a), op = await openingName(a.fens);
    const cnt = {}; for (const x of a.moves) { const [k] = label(x); cnt[k] = (cnt[k] || 0) + 1; }
    post.lastChild.remove();
    post.append(h('div', { class: 'acc-row' }, h('span', null, 'Accuracy'), h('b', null, fx(G.me === 'w' ? acc.w : acc.b, 0)), h('span', { class: 'muted small' }, 'Bot ' + fx(G.me === 'w' ? acc.b : acc.w, 0)),
      h('span', null, 'Blunders · Mistakes'), h('b', null, `${cnt.blunder || 0} · ${cnt.mistake || 0}`), h('span')),
      op ? h('p', { class: 'muted small' }, `${op.eco} ${op.name}`) : null,
      fix ? h('p', { class: 'fixbox' }, h('b', null, 'Fix: '), `move ${fix.n}, ${fix.san}`) : h('p', { class: 'good' }, 'No blunders.'));
  }
  // someone else's game: watch it instead
  fetch('/api/game/' + encodeURIComponent(id)).then(r => r.ok ? r.json() : r.status === 404 ? { none: true } : null).then(j => { if (cx.dead || !j) return;
    if (j.none) { cleanup(); return root.replaceChildren(h('div', { class: 'box empty' }, h('h2', null, 'No such game'), h('p', { class: 'muted' }, 'This game does not exist or was aborted.'), h('a', { class: 'button', href: '/play' }, 'Back to Play'))); } if (j.live && !j.live.mine) go('/play/watch/' + id, true); else if (j.game && !(u && j.game.name === u.name)) go('/game/' + id, true); }).catch(() => {});
  cx.sock = gameSocket(`/api/game/${encodeURIComponent(id)}/ws`, { onMsg, onUp: () => ui.notice(freeUsed ? 'Sandbox game: not counted' : ''), onDown: () => { if (!over) ui.notice('Reconnecting…', 'warn'); } });
}
// one game at a time: if one is still running, ask what to do with it (again: starts the new game)
export function backToGame(e, again) { const p = e.data && e.data.playing; if (!p || !p.id) return false; alreadyPlaying(p, again); return true; }
export async function newRated(tc, bot, colour, again = 0) {
  const { api } = await import('../account.js');
  try { const j = await api('/game/new', { tc: +tc, bot: +bot, colour }); go('/play/rated/' + j.id); }
  catch (e) {
    if (again && again < 8 && e.status === 409) { await new Promise(r => setTimeout(r, 700)); return newRated(tc, bot, colour, again + 1); } // the old game is just closing
    if (!backToGame(e, () => newRated(tc, bot, colour, 1))) toast(e.message, 'bad');
  }
}
