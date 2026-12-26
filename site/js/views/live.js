// Hypechess — a live game between two people, or watching any game: people, bots or clones (AGPL-3.0-or-later)
// The server (worker/src/pvp.js, game.js) owns the clocks and the rules; this page shows the game, sends moves
// and offers, and follows Lichess for everything around them. Whenever this page and the server disagree about
// the position, the page asks for the real game and redraws it; it never guesses.
import { h, now, go, prefs, toast, bus } from '../util.js';
import { col, needsPromo, pickPromotion } from '../board.js';
import { Chess, dests, START } from '../chesslib.js';
import { moveSound, play } from '../sound.js';
import { endGame } from '../winfx.js';
import { ME, known } from '../account.js';
import { botName } from '../config.js';
import { PREMOVE_S, TCS } from '../shared/config.js';
import { applyToken, replay } from '../shared/replay.js';
import { Round, confirmBtn, plainBtn, resultText } from '../round.js';
import { flairUrl } from '../lobbysock.js';
import { gameSocket, again } from '../gamesock.js';

let cur = null; // the game on screen; everything belongs to it, so an old game can never touch a new one
export function cleanup() { if (!cur) return; const c = cur; cur = null; c.dead = true; c.timers.forEach(clearTimeout); clearInterval(c.ticker); if (c.sock) c.sock.close(); }
export const render = (root, id) => show(root, id, 'live');
export const watch = (root, id) => show(root, id, 'game'); // a bot game (its player is on /play/rated)

const other = c => (c === 'w' ? 'b' : 'w');
async function show(root, id, src) {
  cleanup(); const cx = cur = { dead: false, timers: [], ticker: 0, sock: null };
  const later = (f, ms) => cx.timers.push(setTimeout(() => { if (!cx.dead) f(); }, ms));
  await known(); if (cx.dead) return;
  const base = `/api/${src === 'game' ? 'game' : 'live'}/${encodeURIComponent(id)}`;
  let G = null, ch = new Chess(), me = null, over = false, lastMv = null, rtt = 120, chatLines = [], free = false, asked = 0;
  let turnLeft = 0; // our clock when our turn began
  let pend = null; // our move, until the server confirms it: { uci, free, ply, tries }
  const ui = Round(root, { chat: true, onLive: () => sync() }), cg = ui.cg, clock = ui.clock;
  ui.notice('Connecting…');
  const send = (o, sure = false) => cx.sock && cx.sock.send(o, sure);
  const resync = () => { const t = now(); if (t - asked < 400) return; asked = t; send({ t: 'sync' }); };
  const plies = () => ui.list.length, isPlayer = () => me === 'w' || me === 'b';
  const bottom = () => (isPlayer() ? me : G && G.bot ? other(G.bot) : 'w'), top = () => other(bottom());
  const nameOf = c => (c === 'w' ? G.w : G.b) || (G.botR ? botName(G.botR) : 'Bot');
  const hrefOf = c => (c === G.bot ? null : '/member/' + encodeURIComponent(nameOf(c)));
  const player = c => ({ name: nameOf(c), href: hrefOf(c), flair: flairUrl(c === 'w' ? G.wf : G.bf), bot: c === G.bot, online: G.here ? !!G.here[c] : null });

  function sync() {
    if (!ui.live || !G) return;
    const mine = isPlayer() && !over, myTurn = mine && ch.turn() === me;
    // the founder's free moves work at any time, also while the opponent is thinking
    cg.set({ fen: ch.fen(), turnColor: col(ch.turn()), lastMove: lastMv ? lastMv.last : undefined, check: ch.inCheck() ? col(ch.turn()) : false,
      movable: free && mine ? { free: true, color: 'both', dests: new Map() } : { free: false, color: mine ? col(me) : undefined, dests: myTurn ? dests(ch) : new Map() } });
  }
  function setClocks(c, running = !over && G.started) {
    clock.stop(); clock.t = { me: c[bottom()] / 1000, op: c[top()] / 1000 }; turnLeft = clock.t.me; clock.draw();
    if (running) clock.start(ch.turn() === bottom() ? 'me' : 'op');
  }
  function meta() {
    const t = TCS[G.tc] || { label: G.label || G.tc, kind: G.base >= 600 ? 'Rapid' : G.base >= 180 ? 'Blitz' : 'Bullet' }, n = G.here ? G.here.spec : 0;
    ui.meta({ tc: t.label, kind: t.kind, mode: 'Casual' + (n ? ` • ${n} watching` : ''), white: { name: nameOf('w'), href: hrefOf('w') }, black: { name: nameOf('b'), href: hrefOf('b') },
      status: over ? (G.winner ? resultText(G.winner, G.reason)[1] : G.reason || 'Game aborted') : '' });
  }
  // ---------- controls and offers ----------
  const resign = t => { send({ t }, true); later(() => { if (!over) { cx.sock.reopen(); send({ t }, true); } }, 2500); }; // no answer: fresh connection, ask again
  function controls() {
    if (!isPlayer() || over) return ui.controls();
    const o = G.offers || {}, moved = ui.list.some(m => m.by === me), tbSent = o.takeback === me, drawSent = o.draw === me;
    // only redrawn when something changed, so a confirm you just opened doesn't vanish when your opponent moves
    ui.controlsFor([G.started, moved, tbSent, drawSent, free, !!G.youFounder].join(), () => {
      const wand = G.youFounder ? plainBtn('wand', free ? 'Free moves: ON (founder). Any piece, any time.' : 'Free moves: off (founder)', () => { free = !free; controls(); sync(); }, free ? 'on' : '') : null;
      if (!G.started) return [wand, confirmBtn('x', 'Abort game', () => resign('abort'))];
      const tb = plainBtn('back', tbSent ? 'Takeback sent' : 'Propose a takeback', () => { if (!tbSent) send({ t: 'tb-offer' }, true); }, tbSent ? 'on' : ''); tb.disabled = tbSent || !moved;
      const draw = drawSent ? plainBtn('half', 'Draw offer sent', () => {}, 'on') : confirmBtn('half', 'Offer draw', () => send({ t: 'draw-offer' }, true));
      return [wand, tb, draw, confirmBtn('flag', 'Resign', () => resign('resign'))];
    });
  }
  let noticeKey = '';
  function offers() {
    const op = other(me), o = G.offers || {}, kids = [], key = [];
    const add = (k, el) => { key.push(k); kids.push(el); };
    const ask = (text, yes, no) => h('div', { class: 'r-offer' }, h('span', null, text), h('button', { class: 'r-btn yes', title: 'Accept', onclick: yes }, '✓'), h('button', { class: 'r-btn no', title: 'Decline', onclick: no }, '✕'));
    if (G.free) add('free', h('div', { class: 'r-offer warn' }, 'Founder free moves were used in this game (marked !).'));
    if (isPlayer() && !over) {
      if (o.draw === op) add('draw', ask('Your opponent offers a draw', () => send({ t: 'draw-offer' }, true), () => send({ t: 'draw-no' }, true)));
      if (o.takeback === op) add('tb', ask('Your opponent proposes a takeback', () => send({ t: 'tb-yes' }, true), () => send({ t: 'tb-no' }, true)));
      const gone = G.gone && G.gone[op];
      if (gone && G.started) {
        const left = Math.ceil((gone + G.goneMs - (Date.now() + offset)) / 1000);
        if (left > 0) add('gone' + left, h('div', { class: 'r-offer warn' }, `Your opponent left the game. You can claim victory in ${left} seconds.`));
        else add('claim', h('div', { class: 'r-offer warn col' }, h('span', null, 'Your opponent left the game.'), h('div', { class: 'row' },
          h('button', { class: 'button small', onclick: () => send({ t: 'claim' }, true) }, 'Force resignation'), h('button', { class: 'button small button-empty', onclick: () => send({ t: 'claim', draw: true }, true) }, 'Force draw'))));
      }
    }
    if (!over && !G.started && G.firstLeft != null) {
      const left = Math.max(0, Math.ceil((firstDeadline - now()) / 1000)), who = ch.turn();
      add('first' + left + who, h('div', { class: 'r-offer ' + (left <= 5 ? 'warn' : '') }, isPlayer() && who === me ? `You have ${left} seconds to play your first move!` : `${who === 'w' ? 'White' : 'Black'} has ${left} seconds to play the first move.`));
    }
    if (key.join() === noticeKey) return; noticeKey = key.join(); ui.notice(kids.length ? kids : '');
  }
  function after() {
    if (!over) return ui.after();
    const op = other(me), o = G.offers || {}, src2 = src === 'game' ? 'bot' : 'live';
    const rv = G.winner && !G.free && plies() > 1 && !(G.bot && src === 'live') ? h('a', { class: 'button review-btn', href: `/review/${src2}/` + encodeURIComponent(id) }, 'Game Review') : null;
    if (!isPlayer()) return ui.after(G.rematch ? h('a', { class: 'button', href: '/play/live/' + G.rematch }, 'Watch the rematch') : null, rv, h('a', { class: 'button button-empty', href: '/play' }, 'Watch other games'));
    const opHere = !G.here || G.here[op];
    const rm = G.rematch ? h('a', { class: 'button glow', href: '/play/live/' + G.rematch }, 'Go to the rematch')
      : o.rematch === me ? h('button', { class: 'button', onclick: () => send({ t: 'rematch-no' }, true) }, 'Rematch offer sent · Cancel')
      : o.rematch === op ? h('button', { class: 'button glow', onclick: () => send({ t: 'rematch' }, true) }, 'Accept rematch')
      : h('button', { class: 'button', disabled: !opHere, onclick: e => { e.currentTarget.disabled = true; send({ t: 'rematch' }, true); } }, opHere ? 'Rematch' : 'Opponent left');
    ui.after(rv, rm, o.rematch === op && !G.rematch ? h('button', { class: 'button button-empty', onclick: () => send({ t: 'rematch-no' }, true) }, 'Decline rematch') : null, h('a', { class: 'button button-empty', href: '/play' }, 'New opponent'));
  }
  // ---------- chat ----------
  const chatList = h('div', { class: 'cl', 'aria-live': 'polite' }); let chatInput = null, chatSent = '', chatFor = null;
  function drawChat() {
    const stick = chatList.scrollHeight - chatList.scrollTop - chatList.clientHeight < 40;
    chatList.replaceChildren(...(chatLines.length ? chatLines.map(l => h('div', { class: l.by === me ? 'mine' : '' }, h('b', null, nameOf(l.by)), l.text != null ? l.text : (G.presets || [])[l.i] || '')) : [h('span', { class: 'sys' }, isPlayer() ? 'Say hello!' : 'No messages yet.')]));
    if (stick) chatList.scrollTop = chatList.scrollHeight;
  }
  function chatBox() {
    if (G.bot) { ui.chatEl.hidden = true; return; } // bots don't talk
    const as = isPlayer() ? me : 's'; if (chatFor === as) return drawChat(); chatFor = as;
    if (!isPlayer()) { ui.chatEl.replaceChildren(h('h3', null, 'Chat room'), chatList, h('p', { class: 'muted small chat-ro' }, 'Only the players can write here.')); return drawChat(); }
    chatInput = h('input', { class: 'chat-in', maxlength: '140', placeholder: 'Please be nice in the chat!', autocomplete: 'off', enterkeyhint: 'send', 'aria-label': 'Chat message' });
    const form = h('form', { class: 'chat-form', onsubmit: e => { e.preventDefault(); const t = chatInput.value.trim(); if (!t) return; chatSent = t; send({ t: 'chat', text: t }, true); chatInput.value = ''; } }, chatInput, h('button', { class: 'chat-send', type: 'submit', 'aria-label': 'Send' }, '➤'));
    const presets = h('div', { class: 'presets', hidden: prefs.get('chatPresets', true) === false }, ...(G.presets || []).map((t, i) => h('button', { type: 'button', onclick: () => send({ t: 'chat', i }, true) }, t)));
    const tog = h('button', { class: 'chat-tog', type: 'button', title: 'Quick phrases', onclick: () => { presets.hidden = !presets.hidden; prefs.set('chatPresets', !presets.hidden); } }, '…');
    ui.chatEl.replaceChildren(h('h3', null, 'Chat room', tog), chatList, presets, form); drawChat();
  }
  // ---------- messages ----------
  let firstDeadline = 0, offset = 0;
  let held = null; // watching a bot: its move is shown when its thinking time is up, the same moment the player sees it
  function onMsg(m) {
    if (m.now) offset = m.now - Date.now();
    if (m.t === 'state') held = null;
    if (held && (m.t === 'move' || m.t === 'end' || m.t === 'pong')) { if (m.t !== 'pong') held.push(m); return; }
    if (m.showIn > 0) { const q = held = [{ ...m, showIn: 0 }]; return later(() => { if (held !== q) return; held = null; q.forEach(onMsg); }, m.showIn); }
    if (m.t === 'state') return onState(m);
    if (!G) return;
    if (m.t === 'move') {
      if (m.started && !G.started && isPlayer()) bus.emit('did', 'game'); if (m.offers) G.offers = m.offers; G.started = m.started; G.firstLeft = m.firstLeft; if (m.firstLeft != null) firstDeadline = now() + m.firstLeft; if (m.free) G.free = true;
      const last = ui.list.at(-1);
      if (m.ply === plies() && last && last.uci === m.uci) { /* our own move, confirmed */ if (pend && pend.ply === m.ply - 1) pend = null; setClocks(m.clocks); controls(); offers(); return; }
      if (m.ply !== plies() + 1 || pend) return resync();
      const mv = applyToken(ch, m.uci); if (!mv || mv.fen !== m.fen) return resync();
      lastMv = mv; ui.push(mv.san, mv.fen, mv.last, mv); sync(); moveSound(mv); setClocks(m.clocks); controls(); offers();
      if (isPlayer() && !free && ch.turn() === me && ui.live) cg.playPremove();
    } else if (m.t === 'offers') {
      const b = G.offers || {}, op = other(me); G.offers = m.offers;
      if (isPlayer() && ['draw', 'takeback', 'rematch'].some(k => m.offers[k] === op && b[k] !== op)) play('notify');
      controls(); offers(); after();
    } else if (m.t === 'crowd') { G.here = m.here; G.gone = m.gone; ui.players(player(top()), player(bottom())); meta(); offers(); if (over) after(); }
    else if (m.t === 'chat') { chatLines.push(m.line); drawChat(); if (m.line.by !== me) play('chat'); else chatSent = ''; }
    else if (m.t === 'chat-slow') { toast('Slow down a little.', 'bad'); if (chatInput && !chatInput.value) chatInput.value = chatSent; }
    else if (m.t === 'err') { toast(m.text, 'bad'); after(); }
    else if (m.t === 'end') { over = true; pend = null; Object.assign(G, { status: 'over', winner: m.winner, reason: m.reason }); setClocks(m.clocks, false); showEnd(true); }
    else if (m.t === 'rematch') { G.rematch = m.id; if (isPlayer()) { play('start'); go('/play/live/' + m.id); } else after(); }
    else if (m.t === 'pong') { rtt = Math.min(2000, Date.now() - m.at); if (m.ply != null && m.ply !== plies() && !pend) resync(); }
  }
  function onState(m) {
    const first = !G, wasLive = ui.live, moved = !first && m.moves.length !== plies();
    G = m; me = m.you === 'w' || m.you === 'b' ? m.you : null; over = m.status === 'over'; if (!m.youFounder) free = false;
    const r = replay(Chess, m.moves); ch = r.ch; lastMv = r.list.at(-1) || null;
    ui.orient(bottom()); ui.players(player(top()), player(bottom()));
    if (first) cg.set({ premovable: { enabled: isPlayer(), showDests: true, castle: true }, movable: { free: false, showDests: true, events: { after: userMove } }, viewOnly: !isPlayer() });
    ui.reset(START, r.list.map(x => ({ san: x.san, fen: x.fen, last: x.last, by: x.by, uci: x.uci })));
    clock.t0me = m.base; chatLines = m.chat || []; firstDeadline = m.firstLeft != null ? now() + m.firstLeft : 0; noticeKey = '-';
    // our move was lost with the connection: play it again, once the position is the one it was meant for
    const p = pend; pend = null;
    if (!over && again(p, m) && (p.free || ch.turn() === me)) {
      const mv = applyToken(ch, p.free ? p.uci + '!' + other(me) : p.uci);
      if (mv) { lastMv = mv; ui.push(mv.san, mv.fen, mv.last, mv); post(p.uci, p.free, p.tries + 1); }
    }
    chatBox(); meta(); sync(); setClocks(m.clocks); controls(); offers(); after();
    if (over) showEnd(false); else if (first && !m.moves.length) play('start'); else if (moved && !wasLive) sync();
    if (m.rematch && isPlayer() && !first) go('/play/live/' + m.rematch); // it started while we were reconnecting
  }
  function showEnd(fresh) {
    clock.stop(); cg.set({ movable: { color: undefined, dests: new Map() } }); cg.cancelPremove();
    const [score, line] = resultText(G.winner, G.winner ? G.reason : '');
    ui.result(G.winner ? score : '', G.winner ? line : G.reason || 'Game aborted'); controls(); offers(); after(); meta();
    if (fresh && isPlayer() && !G.free && plies() > 15) import('../blunders.js').then(m => m.keepGame({ id: 'live:' + id, c: me, tc: String(G.base || G.tc), san: ui.list.map(x => x.san), clk: [], s: G.winner === me ? 1 : G.winner === 'd' ? 0.5 : 0, opp: nameOf(other(me)), end: Math.floor(Date.now() / 1000) })).catch(() => {});
    if (fresh) endGame(cg, !isPlayer() ? 'draw' : G.winner === me ? 'win' : G.winner === 'd' || !G.winner ? 'draw' : 'loss', { title: ch.isCheckmate() ? 'Checkmate' : 'You win', loser: G.winner === 'w' ? 'black' : G.winner === 'b' ? 'white' : null, big: plies() > 9 });
    if (G.bot && cx.sock) cx.sock.close(); // bot and clone games are finished for good
  }
  // ---------- our moves ----------
  function post(uci, isFree, tries = 0, pre = false) {
    const p = pend = { uci, free: isFree, ply: plies() - 1, tries };
    send({ t: 'move', uci, free: isFree || undefined, ply: p.ply, lag: Math.round(rtt / 2), pre: pre || undefined });
    later(() => { if (pend === p) resync(); }, 2000); later(() => { if (pend === p) cx.sock.reopen(); }, 4000);
  }
  async function userMove(o, d, m2) {
    if (over || !isPlayer()) return sync();
    for (let i = 0; pend && free && i < 50; i++) await new Promise(r => setTimeout(r, 30)); // quick free moves wait for the one before
    if (cx.dead) return; if (pend || over) return sync();
    const myTurn = ch.turn() === me, legal = myTurn && ch.moves({ square: o, verbose: true }).some(x => x.to === d);
    if (!legal && !free) return sync();
    let uci = o + d;
    if (legal && needsPromo(ch, o, d)) { uci += (m2 && m2.premove) ? 'q' : await pickPromotion(cg.el, col(me), d, cg.orientation === 'black', () => cx.dead || over); if (cx.dead || over || ch.turn() !== me) return sync(); }
    const mv = applyToken(ch, legal ? uci : uci + '!' + other(me)); // with the switch on, legal moves are still normal moves
    if (!mv) { if (free) toast('A king can\'t be taken with a free move.', 'bad'); return sync(); }
    lastMv = mv; if (!legal) G.free = true; const pre = legal && !!(m2 && m2.premove); ui.push(mv.san, mv.fen, mv.last, mv); post(uci, !legal, 0, pre);
    if (G.started) { clock.stop(); if (pre) clock.t.me = Math.max(0, turnLeft - PREMOVE_S); clock.start(ch.turn() === me ? 'me' : 'op'); }
    sync(); moveSound(mv); controls(); offers();
  }
  // check the game exists first: a finished game whose room is gone is shown from the archive
  try {
    const r = await fetch(base); if (cx.dead) return;
    if (r.status === 404) { root.replaceChildren(h('div', { class: 'box' }, h('h2', null, 'No such game'), h('p', { class: 'muted' }, 'This game does not exist or was aborted.'), h('a', { class: 'button', href: '/play' }, 'Back to Play'))); return; }
    const j = await r.json(); if (cx.dead) return;
    if (src === 'game') { if (j.game) return go('/game/' + id, true); if (j.live && j.live.mine) return go('/play/rated/' + id, true); }
    if (j.archived) { const a = j.archived; return onState({ t: 'state', id, you: null, w: a.w, b: a.b, tc: String(a.tc), base: (TCS[a.tc] || {}).base || 60, moves: (a.moves || '').split(' ').filter(Boolean), clocks: { w: 0, b: 0 }, started: true, status: 'over', free: /!/.test(a.moves || ''),
      winner: a.result, reason: a.reason, offers: {}, gone: {}, here: { w: false, b: false, spec: 0 }, chat: (() => { try { return JSON.parse(a.chat || '[]'); } catch (e) { return []; } })(), presets: [] }); }
  } catch (e) { /* offline: the connection will retry */ }
  if (cx.dead) return;
  cx.ticker = setInterval(() => { if (G && !over) offers(); }, 1000); // countdowns
  cx.sock = gameSocket(base + '/ws', { onMsg, onUp: () => { noticeKey = '-'; ui.notice(''); }, onDown: () => { noticeKey = '-'; ui.notice('Reconnecting…', 'warn'); } });
}
