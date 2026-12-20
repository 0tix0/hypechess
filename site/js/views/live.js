// Hypechess — a live game between two people, or watching one (AGPL-3.0-or-later)
// The server (worker/src/pvp.js) owns the clocks and the rules; this page shows the game, sends moves and
// offers, and follows Lichess for everything around them.
import { h, now, go, prefs, toast } from '../util.js';
import { col, needsPromo, pickPromotion } from '../board.js';
import { Chess, dests } from '../chesslib.js';
import { moveSound, play, endSound } from '../sound.js';
import { ME, loadMe } from '../account.js';
import { TCS } from '../shared/config.js';
import { Round, confirmBtn, plainBtn, resultText } from '../round.js';
import { flairUrl } from '../lobbysock.js';
import { freeMove } from '../shared/freemove.js';

let ws = null, alive = false, timers = [], ticker = 0, pings = 0;
export function cleanup() { alive = false; timers.forEach(clearTimeout); timers = []; clearInterval(ticker); if (ws) { try { ws.close(); } catch (e) {} ws = null; } }

export async function render(root, id) {
  cleanup(); alive = true; await (ME.ready || loadMe());
  let G = null, ch = new Chess(), me = null, over = false, lastMv = null, rtt = 120, retry = 0, chatLines = [], free = false;
  const plies = () => ui.list.length;
  // every move we send must come back from the server; if it doesn't within 2 s, ask for the real game state
  let waitFor = 0, waitT = 0;
  const expect = n => { waitFor = n; clearTimeout(waitT); waitT = setTimeout(() => { if (alive && waitFor === n) send({ t: 'sync' }); }, 2000); };
  const ui = Round(root, { chat: true, onLive: () => sync() });
  const cg = ui.cg, clock = ui.clock;
  ui.notice('Connecting…');
  const send = o => { if (ws && ws.readyState === 1) ws.send(JSON.stringify(o)); };
  const bottom = () => (me === 'b' ? 'b' : 'w'), top = () => (bottom() === 'w' ? 'b' : 'w');
  const nameOf = c => (c === 'w' ? G.w : G.b), flairOf = c => flairUrl(c === 'w' ? G.wf : G.bf);
  const player = c => ({ name: nameOf(c), href: '/members/' + encodeURIComponent(nameOf(c)), flair: flairOf(c), online: G.here ? !!G.here[c] : null });
  const isPlayer = () => me === 'w' || me === 'b';

  function sync() {
    if (!ui.live || !G) return;
    const mine = isPlayer() && !over, myTurn = mine && ch.turn() === me;
    cg.set({ fen: ch.fen(), turnColor: col(ch.turn()), lastMove: lastMv ? [lastMv.from, lastMv.to] : undefined, check: ch.inCheck() ? col(ch.turn()) : false,
      movable: free && myTurn ? { free: true, color: 'both', dests: new Map() } : { free: false, color: mine ? col(me) : undefined, dests: myTurn ? dests(ch) : new Map() } });
  }
  function setClocks(c, running = !over && G.started) {
    clock.stop(); clock.t = { me: c[bottom()] / 1000, op: c[top()] / 1000 }; clock.draw();
    if (running) clock.start(ch.turn() === bottom() ? 'me' : 'op');
  }
  function meta() {
    const t = TCS[G.tc] || { label: G.tc, kind: '' }, spec = G.here ? G.here.spec : 0;
    ui.meta({ tc: t.label, kind: t.kind, mode: 'Casual' + (spec ? ` • ${spec} watching` : ''), white: { name: G.w, href: '/members/' + encodeURIComponent(G.w) }, black: { name: G.b, href: '/members/' + encodeURIComponent(G.b) },
      status: over ? (G.winner ? resultText(G.winner, G.reason)[1] : 'Game aborted') : '' });
  }
  // ---------- controls and offers ----------
  function controls() {
    if (!isPlayer() || over) return ui.controls();
    const wand = G.youFounder ? plainBtn('wand', free ? 'Free moves: ON (founder). Your opponent sees them.' : 'Free moves: off (founder)', () => { free = !free; controls(); sync(); }, free ? 'on' : '') : null;
    if (!G.started) return ui.controls(wand, confirmBtn('x', 'Abort game', () => send({ t: 'abort' })));
    const tbSent = G.offers.takeback === me, drawSent = G.offers.draw === me;
    const tb = plainBtn('back', tbSent ? 'Takeback sent' : 'Propose a takeback', () => { if (!tbSent) send({ t: 'tb-offer' }); }, tbSent ? 'on' : '');
    tb.disabled = tbSent || plies() < (me === 'w' ? 1 : 2);
    const draw = drawSent ? plainBtn('half', 'Draw offer sent', () => {}, 'on') : confirmBtn('half', 'Offer draw', () => send({ t: 'draw-offer' }));
    ui.controls(wand, tb, draw, confirmBtn('flag', 'Resign', () => send({ t: 'resign' })));
  }
  function offers() {
    const op = me === 'w' ? 'b' : 'w', o = G.offers || {}, kids = [];
    if (G.free) kids.push(h('div', { class: 'r-offer warn' }, 'Founder free moves were used in this game (marked !).'));
    const ask = (text, yes, no) => h('div', { class: 'r-offer' }, h('span', null, text), h('button', { class: 'r-btn yes', title: 'Accept', onclick: yes }, '✓'), h('button', { class: 'r-btn no', title: 'Decline', onclick: no }, '✕'));
    if (isPlayer() && !over) {
      if (o.draw === op) kids.push(ask('Your opponent offers a draw', () => send({ t: 'draw-offer' }), () => send({ t: 'draw-no' })));
      if (o.takeback === op) kids.push(ask('Your opponent proposes a takeback', () => send({ t: 'tb-yes' }), () => send({ t: 'tb-no' })));
      const gone = G.gone && G.gone[op];
      if (gone && G.started) {
        const left = Math.ceil((gone + G.goneMs - serverNow()) / 1000);
        if (left > 0) kids.push(h('div', { class: 'r-offer warn' }, `Your opponent left the game. You can claim victory in ${left} seconds.`));
        else kids.push(h('div', { class: 'r-offer warn col' }, h('span', null, 'Your opponent left the game.'), h('div', { class: 'row' },
          h('button', { class: 'button small', onclick: () => send({ t: 'claim' }) }, 'Force resignation'), h('button', { class: 'button small button-empty', onclick: () => send({ t: 'claim', draw: true }) }, 'Force draw'))));
      }
    }
    if (!over && !G.started && G.status === 'playing') {
      const left = Math.max(0, Math.ceil((firstDeadline - now()) / 1000)), whoMoves = ch.turn();
      kids.push(h('div', { class: 'r-offer ' + (left <= 5 ? 'warn' : '') }, isPlayer() && whoMoves === me ? `You have ${left} seconds to play your first move!` : `${whoMoves === 'w' ? 'White' : 'Black'} has ${left} seconds to play the first move.`));
    }
    ui.notice(kids.length ? kids : '');
  }
  function after() {
    if (!over) return ui.after();
    const op = me === 'w' ? 'b' : 'w', o = G.offers || {};
    if (!isPlayer()) return ui.after(G.winner && !G.free && plies() > 1 ? h('a', { class: 'button review-btn', href: '/review/live/' + encodeURIComponent(id) }, 'Game Review') : null, h('a', { class: 'button button-empty', href: '/play' }, 'Watch other games'));
    const rm = o.rematch === me ? h('button', { class: 'button', onclick: () => send({ t: 'rematch-no' }) }, 'Rematch offer sent · Cancel')
      : o.rematch === op ? h('button', { class: 'button glow', onclick: () => send({ t: 'rematch' }) }, 'Accept rematch')
      : h('button', { class: 'button', onclick: () => send({ t: 'rematch' }) }, 'Rematch');
    const rv = G.winner && !G.free && plies() > 1 ? h('a', { class: 'button review-btn', href: '/review/live/' + encodeURIComponent(id) }, 'Game Review') : null;
    ui.after(rv, rm, o.rematch === op ? h('button', { class: 'button button-empty', onclick: () => send({ t: 'rematch-no' }) }, 'Decline rematch') : null, h('a', { class: 'button button-empty', href: '/play' }, 'New opponent'));
  }
  // ---------- chat (preset messages only) ----------
  const chatList = h('div', { class: 'cl', 'aria-live': 'polite' });
  function drawChat() {
    chatList.replaceChildren(...chatLines.map(l => h('div', { class: l.by === me ? 'mine' : '' }, h('b', null, nameOf(l.by)), l.text != null ? l.text : (G.presets || [])[l.i] || '')));
    chatList.scrollTop = chatList.scrollHeight;
  }
  function chatBox() {
    if (!isPlayer()) { ui.chatEl.replaceChildren(h('h3', null, 'Chat room'), chatList, h('p', { class: 'muted small', style: 'padding:8px 12px;margin:0' }, 'Only the players can write here.')); return drawChat(); }
    const input = h('input', { class: 'chat-in', maxlength: '140', placeholder: 'Please be nice in the chat!', autocomplete: 'off', 'aria-label': 'Chat message' });
    const form = h('form', { class: 'chat-form', onsubmit: e => { e.preventDefault(); const t = input.value.trim(); if (!t) return; send({ t: 'chat', text: t }); input.value = ''; } }, input);
    const presets = h('div', { class: 'presets', hidden: prefs.get('chatPresets', true) === false }, ...(G.presets || []).map((t, i) => h('button', { type: 'button', onclick: () => send({ t: 'chat', i }) }, t)));
    const tog = h('button', { class: 'chat-tog', type: 'button', title: 'Quick phrases', onclick: () => { presets.hidden = !presets.hidden; prefs.set('chatPresets', !presets.hidden); } }, '…');
    ui.chatEl.replaceChildren(h('h3', null, 'Chat room', tog), chatList, presets, form); drawChat();
  }
  // ---------- messages ----------
  let firstDeadline = 0, offset = 0; const serverNow = () => Date.now() + offset;
  function onMsg(m) {
    if (m.t === 'state') {
      waitFor = 0; G = m; me = m.you === 'w' || m.you === 'b' ? m.you : null; over = m.status === 'over';
      ch = new Chess(); const list = []; lastMv = null;
      m.moves.forEach((u, i) => { let mv; if (u.endsWith('!')) { mv = freeMove(ch, u.slice(0, -1), i % 2 ? 'w' : 'b'); if (mv) mv.san = u.slice(0, 2) + '-' + u.slice(2, 4) + '!'; } else mv = ch.move({ from: u.slice(0, 2), to: u.slice(2, 4), promotion: u[4] || 'q' }); if (!mv) return; lastMv = mv; list.push({ san: mv.san, fen: ch.fen(), last: [mv.from, mv.to] }); });
      ui.orient(bottom()); ui.players(player(top()), player(bottom()));
      cg.set({ premovable: { enabled: true, showDests: true, castle: true }, movable: { free: false, showDests: true, events: { after: userMove } }, viewOnly: !isPlayer() });
      ui.reset(new Chess().fen(), list); clock.t0me = m.base; chatLines = m.chat || [];
      firstDeadline = m.firstLeft != null ? now() + m.firstLeft : 0;
      if (!ui.chatEl.childElementCount) chatBox(); else drawChat();
      meta(); sync(); setClocks(m.clocks); controls(); offers(); after();
      if (over) showEnd(false); else if (!m.moves.length) play('start');
      if (m.rematch && isPlayer()) go('/play/live/' + m.rematch, true);
      return;
    }
    if (!G) return;
    if (m.t === 'move') {
      G.offers = m.offers || G.offers; G.started = m.started;
      if (m.firstLeft != null) firstDeadline = now() + m.firstLeft;
      if (m.free) G.free = true;
      if (m.ply === waitFor) waitFor = 0;
      if (m.ply === plies()) { /* our own move coming back */ setClocks(m.clocks); controls(); offers(); return; }
      let mv = null;
      if (m.free) { mv = freeMove(ch, m.uci.slice(0, -1), ch.turn() === 'w' ? 'b' : 'w'); if (mv) { mv.san = m.san; if (m.fen && ch.fen() !== m.fen) ch.load(m.fen, { skipValidation: true }); } }
      else { try { mv = ch.move({ from: m.uci.slice(0, 2), to: m.uci.slice(2, 4), promotion: m.uci[4] || 'q' }); } catch (e) {} }
      if (!mv) return location.reload();
      lastMv = mv; ui.push(mv.san, ch.fen(), [mv.from, mv.to]); sync(); moveSound(mv); setClocks(m.clocks); controls(); offers();
      if (isPlayer() && ch.turn() === me && ui.live) cg.playPremove();
    } else if (m.t === 'offers') { const before = G.offers || {}; G.offers = m.offers; const op = me === 'w' ? 'b' : 'w';
      if (isPlayer() && ((m.offers.draw === op && before.draw !== op) || (m.offers.takeback === op && before.takeback !== op) || (m.offers.rematch === op && before.rematch !== op))) play('notify');
      controls(); offers(); after();
    } else if (m.t === 'crowd') { G.here = m.here; G.gone = m.gone; ui.players(player(top()), player(bottom())); meta(); offers(); }
    else if (m.t === 'chat') { chatLines.push(m.line); drawChat(); if (m.line.by !== me) play('chat'); }
    else if (m.t === 'chat-slow') { toast('Slow down a little.', 'bad'); }
    else if (m.t === 'end') { over = true; G.status = 'over'; G.winner = m.winner; G.reason = m.reason; setClocks(m.clocks, false); showEnd(true); }
    else if (m.t === 'rematch') { if (isPlayer()) { play('start'); go('/play/live/' + m.id); } else ui.after(h('a', { class: 'button', href: '/play/live/' + m.id }, 'Watch the rematch')); }
    else if (m.t === 'pong') { rtt = Math.min(2000, Date.now() - m.at); if (m.ply != null && m.ply !== plies() && !waitFor) send({ t: 'sync' }); } // out of step: fetch the real game
  }
  function showEnd(fresh) {
    clock.stop(); cg.set({ movable: { color: undefined, dests: new Map() } }); cg.cancelPremove();
    const [score, line] = resultText(G.winner, G.winner ? G.reason : '');
    ui.result(G.winner ? score : '', G.winner ? line : 'Game aborted'); controls(); offers(); after(); meta();
    if (fresh) endSound(!isPlayer() ? 'draw' : G.winner === me ? 'win' : G.winner === 'd' || !G.winner ? 'draw' : 'loss');
  }
  async function userMove(o, d, meta2) {
    if (over || !isPlayer() || ch.turn() !== me) return sync();
    if (free) { // founder: any piece anywhere; the server replays it the same way
      const mv = freeMove(ch, o + d, me === 'w' ? 'b' : 'w'); if (!mv) return sync();
      mv.san = o + '-' + d + '!'; lastMv = mv; G.free = true; ui.push(mv.san, ch.fen(), [o, d]);
      send({ t: 'move', uci: o + d, free: true, ply: plies() - 1, lag: Math.round(rtt / 2) }); expect(plies());
      if (G.started) { clock.stop(); clock.start('op'); }
      sync(); moveSound(mv); controls(); offers(); return;
    }
    let promo = 'q';
    if (needsPromo(ch, o, d) && !(meta2 && meta2.premove)) promo = await pickPromotion(cg.state.dom.elements.board, col(me), d, me === 'b');
    let mv = null; try { mv = ch.move({ from: o, to: d, promotion: promo }); } catch (e) {}
    if (!mv) return sync();
    lastMv = mv; ui.push(mv.san, ch.fen(), [mv.from, mv.to]);
    send({ t: 'move', uci: mv.from + mv.to + (mv.promotion || ''), ply: plies() - 1, lag: Math.round(rtt / 2) }); expect(plies());
    if (G.started) { clock.stop(); clock.start('op'); }
    sync(); moveSound(mv); controls();
  }
  function connect() {
    ws = new WebSocket(`${location.protocol === 'https:' ? 'wss:' : 'ws:'}//${location.host}/api/live/${encodeURIComponent(id)}/ws`);
    ws.onopen = () => { retry = 0; ui.notice(''); };
    ws.onmessage = ev => { try { onMsg(JSON.parse(ev.data)); } catch (e) { console.error(e); } };
    ws.onclose = () => { if (!alive) return; ui.notice('Reconnecting…', 'warn'); timers.push(setTimeout(connect, [250, 500, 1000, 2000, 4000][Math.min(retry++, 4)])); };
  }
  // check the game exists first: a finished game whose room is gone is shown from the archive
  try {
    const r = await fetch('/api/live/' + encodeURIComponent(id)); if (!alive) return;
    if (r.status === 404) { root.replaceChildren(h('div', { class: 'box' }, h('h2', null, 'No such game'), h('p', { class: 'muted' }, 'This game does not exist or was aborted.'), h('a', { class: 'button', href: '/play' }, 'Back to Play'))); return; }
    const j = await r.json();
    if (j.archived) { const a = j.archived; return onMsg({ t: 'state', id, you: null, w: a.w, b: a.b, tc: String(a.tc), base: (TCS[a.tc] || {}).base || 60, moves: (a.moves || '').split(' ').filter(Boolean), clocks: { w: 0, b: 0 }, turn: 'w', started: true, status: 'over',
      winner: a.result, reason: a.reason, offers: {}, gone: {}, here: { w: false, b: false, spec: 0 }, chat: (() => { try { return JSON.parse(a.chat || '[]'); } catch (e) { return []; } })(), presets: [] }); }
  } catch (e) { /* offline: the socket will retry */ }
  // a once-a-second refresh for countdowns, and a ping for lag
  ticker = setInterval(() => { if (!alive) return clearInterval(ticker); if (G && !over && (!G.started || (G.gone && (G.gone.w || G.gone.b)))) offers(); if (ws && ws.readyState === 1 && ++pings % 3 === 0) send({ t: 'ping', at: Date.now() }); }, 1000);
  connect();
}
