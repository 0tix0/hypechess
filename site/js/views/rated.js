// hypechess — rated game vs a bot, refereed by the server (AGPL-3.0-or-later)
// The server owns the clocks; this page shows them, sends your moves, and computes the bot's move from
// the game's seed (same choice the server-side replay would make).
import { freeMove } from '../shared/freemove.js';
import { tcOf } from '../shared/config.js';
import { h, fx, toast, now, prefs, liveGames, go } from '../util.js';
import { makeBoard, Clock, col, needsPromo, pickPromotion, playerBar } from '../board.js';
import { Chess, dests } from '../chesslib.js';
import { Eng, analyseGame } from '../engine.js';
import { analyse } from '../chesslib.js';
import { gameAccuracy, oneFix, label } from '../accuracy.js';
import { openingName, bookCandidates } from '../openingbook.js';
import { strengthOf, choose } from '../shared/botcore.js';
import { moveSound, play, endSound } from '../sound.js';
import { ME, POOL_NAME, POOL, loadMe } from '../account.js';
import { markActivity } from '../streak.js';
import { botName } from '../config.js';
import { hunterPick, steerBook, huntSummary, humanPick, levelOf } from '../brain/hunter.js';
import { Maia } from '../brain/maia.js';
import { loadPersona } from '../brain/persona.js';
import { S } from '../data.js';

let ws = null, alive = false, clock = null, timers = [], SANS = [], freeUsed = false, free = false;
export function cleanup() { alive = false; timers.forEach(clearTimeout); timers = []; if (ws) { try { ws.close(); } catch (e) {} ws = null; } if (clock) clock.stop(); liveGames.n = Math.max(0, liveGames.n - (counted ? 1 : 0)); counted = false; }
let counted = false;

export async function render(root, id) {
  cleanup(); alive = true; free = false;
  const boardEl = h('div', { class: 'cg-board-el' });
  const u = ME.user;
  const opRow = playerBar('Bot', { bot: true });
  const meRow = playerBar(u ? u.name : 'You', { avatar: u && u.avatar ? `/api/avatar/${encodeURIComponent(u.name)}?v=${u.avatar}` : null });
  const title = h('h2', null, 'Game'), sub = h('p', { class: 'muted small' });
  const moves = h('div', { class: 'moves' }); const status = h('p', { class: 'fb', 'aria-live': 'polite' }, 'Connecting…');
  const ctl = h('div', { class: 'row' }); const post = h('div', { class: 'postgame' });
  root.replaceChildren(h('div', { class: 'play-grid game' }, h('div', { class: 'board-col' }, opRow, h('div', { class: 'board-wrap' }, boardEl), meRow), h('div', { class: 'box side game-side' }, title, sub, moves, status, ctl, post)));
  const cg = makeBoard(boardEl);
  clock = new Clock(meRow.querySelector('.clock'), opRow.querySelector('.clock'));
  Eng.init();
  let G = null, ch = new Chess(), turnAt = 0, over = false, strength = null, retry = 0, botBusy = -1;
  liveGames.n++; counted = true;

  const drawMoves = () => { const hist = SANS; moves.replaceChildren(); for (let i = 0; i < hist.length; i += 2) moves.append(h('span', { class: 'mn' }, i / 2 + 1), h('span', { class: 'mv' }, hist[i]), h('span', { class: 'mv' }, hist[i + 1] || '')); moves.scrollTop = moves.scrollHeight; };
  const sync = (mv) => { if (G) { opRow.setMaterial(ch.fen(), G.me === 'w' ? 'b' : 'w'); meRow.setMaterial(ch.fen(), G.me); } return cg.set({ fen: ch.fen(), turnColor: col(ch.turn()), lastMove: mv ? [mv.from, mv.to] : undefined, check: ch.inCheck() ? col(ch.turn()) : false,
    movable: free && !over ? { free: true, color: 'both', dests: new Map() } : { free: false, color: over ? undefined : col(G.me), dests: !over && ch.turn() === G.me ? dests(ch) : new Map() } }); };
  const setClocks = c => { clock.stop(); clock.t = { me: c.me / 1000, op: c.bot / 1000 }; clock.draw(); };
  const send = o => { if (ws && ws.readyState === 1) ws.send(JSON.stringify(o)); };
  const resignBtn = () => h('button', { class: 'button button-empty', onclick: () => send({ t: 'resign' }) }, SANS.length < 2 ? 'Abort' : 'Resign');

  // the bot's move: book early (steered into your weak openings if we know them), then the hunter.
  // dueIn = how long the server gives the bot to "think"; the hunter must finish inside it.
  let persona = null, hunts = [];
  loadPersona(ME.user && ME.user.chesscom || S.user).then(p => { persona = p; });
  Maia.load().catch(() => {});
  async function botThink(ply, dueIn) {
    if (botBusy === ply || over) return; botBusy = ply;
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
    if (!alive || SANS.length !== ply) return;
    hunts.push(pick.why);
    send({ t: 'bot', uci: pick.uci, ply });
  }
  function onMsg(m) {
    if (m.t === 'state') {
      G = m; over = m.status === 'over'; strength = strengthOf(m.botR, m.knob || 0);
      ch = new Chess(); SANS = []; freeUsed = !!m.sandbox;
      for (const u of m.moves) { if (u.endsWith('!')) { freeMove(ch, u, ch.turn() === 'w' ? 'b' : 'w'); SANS.push(u.slice(0, 2) + '-' + u.slice(2, 4) + '!'); } else { const x = ch.move({ from: u.slice(0, 2), to: u.slice(2, 4), promotion: u[4] || 'q' }); SANS.push(x ? x.san : u); } }
      if (m.founder) setupFree(m);
      opRow.setName(botName(m.botR)); clock.t0me = m.base; title.textContent = `${tcOf(m.tc || m.base).label} · ${tcOf(m.tc || m.base).kind}`;
      sub.textContent = m.rated ? 'Rated' : 'Casual';
      cg.set({ orientation: col(m.me), premovable: { enabled: true, showDests: true, castle: true }, movable: { free: false, showDests: true, events: { after: userMove } } });
      sync(); drawMoves(); setClocks(m.clocks);
      if (over) return showEnd(m);
      if (m.turn === 'me') { turnAt = now(); if (m.ply > 0) clock.start('me'); status.textContent = 'Your move.'; }
      else { clock.start('op'); status.textContent = 'Bot to move.'; if (m.botDueIn != null) botThink(m.ply, m.botDueIn); }
      ctl.replaceChildren(resignBtn()); if (!m.ply) play('start');
    } else if (m.t === 'botTurn') {
      setClocks(m.clocks); clock.start('op'); botThink(m.ply, m.dueIn);
    } else if (m.t === 'moved') {
      if (m.by === 'me') { setClocks(m.clocks); if (SANS.length < m.ply) { /* missed our own move (reconnect) */ } return; }
      const apply = () => {
        if (!alive) return;
        const mv = ch.move({ from: m.uci.slice(0, 2), to: m.uci.slice(2, 4), promotion: m.uci[4] || 'q' }); if (mv) SANS.push(mv.san);
        sync(mv); moveSound(mv); drawMoves(); setClocks(m.clocks); if (!over) ctl.replaceChildren(resignBtn());
        if (!over) { turnAt = now(); clock.start('me'); cg.playPremove(); status.textContent = 'Your move.'; }
      };
      if (m.showIn > 0) timers.push(setTimeout(apply, m.showIn)); else apply();
    } else if (m.t === 'end') { over = true; timers.push(setTimeout(() => showEnd(m), 30)); }
  }
  // founder only: a switch that lets you move any piece anywhere (the game then doesn't count)
  function setupFree(m) {
    if (ctl.dataset.free) return; ctl.dataset.free = '1';
    const b = h('button', { class: 'button button-empty small free-btn', title: 'Founder: move any piece anywhere. The game will not count.' });
    const draw = () => { b.textContent = free ? 'Free moves: ON' : 'Free moves: off'; b.classList.toggle('on', free); };
    b.onclick = () => { free = !free; draw(); sync(); }; draw();
    title.after(h('div', { class: 'row' }, b, m.sandbox ? h('span', { class: 'muted small' }, 'Sandbox game: not counted') : null));
  }
  async function userMove(o, d, meta) {
    if (over || ch.turn() !== G.me) return;
    if (free) {
      const mv = freeMove(ch, o + d, G.me === 'w' ? 'b' : 'w');
      if (!mv) { sync(); return; }
      SANS.push(o + '-' + d + '!'); freeUsed = true;
      send({ t: 'move', uci: o + d, free: true, ply: SANS.length - 1, think: Math.round(now() - turnAt), pre: false });
      clock.stop(); sync({ from: o, to: d }); moveSound(mv); drawMoves(); clock.start('op'); status.textContent = 'Bot to move.';
      return;
    }
    let promo = 'q';
    if (needsPromo(ch, o, d) && !(meta && meta.premove)) promo = await pickPromotion(cg.state.dom.elements.board, col(G.me), d, G.me === 'b');
    let mv = null; try { mv = ch.move({ from: o, to: d, promotion: promo }); } catch (e) {}
    if (!mv) { sync(); return; }
    const pre = !!(meta && meta.premove);
    SANS.push(mv.san);
    send({ t: 'move', uci: mv.from + mv.to + (mv.promotion || ''), ply: SANS.length - 1, think: Math.round(now() - turnAt), pre });
    clock.stop(); sync(mv); moveSound(mv); drawMoves(); clock.start('op'); status.textContent = 'Bot to move.';
  }
  async function showEnd(m) {
    clock.stop(); cg.set({ movable: { color: undefined, dests: new Map() } }); cg.cancelPremove();
    if (counted) { counted = false; liveGames.n = Math.max(0, liveGames.n - 1); }
    const res = m.result, head = { win: 'You won', loss: 'You lost', draw: 'Draw', abort: 'Aborted' }[res];
    status.className = 'fb ' + (res === 'win' ? 'good' : res === 'loss' ? 'bad' : ''); status.textContent = `${head} · ${m.reason}`;
    const r = m.rating;
    ctl.replaceChildren(h('button', { class: 'button', onclick: () => newRated(G.base, G.botR, G.me === 'w' ? 'b' : 'w') }, 'Rematch'), h('a', { class: 'button button-empty', href: '/' }, 'New game'));
    if (r) post.replaceChildren(h('p', { class: 'postgame' }, h('span', { class: 'res' }, `${r.after}${r.provisional ? '?' : ''} `), h('b', { class: r.delta >= 0 ? 'good' : 'bad' }, (r.delta >= 0 ? '+' : '') + r.delta)));
    endSound(res); loadMe();
    if (res === 'abort') return;
    const hs = huntSummary(hunts, !!persona); if (hs) post.append(h('p', { class: 'muted small' }, hs));
    const st = await markActivity('game'); if (st.milestone) toast(`${st.milestone}-day streak!`, 'ok');
    if (freeUsed) { post.append(h('p', { class: 'muted small' }, 'Free moves were used, so this game is not analysed or counted.')); return; }
    // quick analysis: accuracy and the one move to fix
    const hist = ch.history({ verbose: true }); if (hist.length < 6) return;
    const g = { id: 'rated:' + id, site: 'bot', c: G.me, tc: String(G.base), san: hist.map(x => x.san), clk: hist.map(() => null), s: res === 'win' ? 1 : res === 'draw' ? 0.5 : 0, how: m.reason };
    post.append(h('p', { class: 'muted small' }, 'Analysing…'));
    const e = await analyseGame(g, 30000); if (!alive) return;
    const a = analyse(g, e), acc = gameAccuracy(e.ev, true), fix = oneFix(a), op = await openingName(a.fens);
    const cnt = {}; for (const x of a.moves) { const [k] = label(x); cnt[k] = (cnt[k] || 0) + 1; }
    post.lastChild.remove();
    post.append(h('div', { class: 'acc-row' }, h('span', null, 'Accuracy'), h('b', null, fx(G.me === 'w' ? acc.w : acc.b, 0)), h('span', { class: 'muted small' }, 'Bot ' + fx(G.me === 'w' ? acc.b : acc.w, 0)),
      h('span', null, 'Blunders · Mistakes'), h('b', null, `${cnt.blunder || 0} · ${cnt.mistake || 0}`), h('span')),
      op ? h('p', { class: 'muted small' }, `${op.eco} ${op.name}`) : null,
      fix ? h('p', { class: 'fixbox' }, h('b', null, 'Fix: '), `move ${fix.n}, ${fix.san}`) : h('p', { class: 'good' }, 'No blunders.'));
  }
  function connect() {
    const proto = location.protocol === 'https:' ? 'wss:' : 'ws:';
    ws = new WebSocket(`${proto}//${location.host}/api/game/${encodeURIComponent(id)}/ws`);
    ws.onopen = () => { retry = 0; };
    ws.onmessage = ev => { try { onMsg(JSON.parse(ev.data)); } catch (e) { console.error(e); } };
    ws.onclose = () => { if (!alive || over) return; const wait = [250, 500, 1000, 2000][Math.min(retry++, 3)]; status.textContent = 'Reconnecting…'; timers.push(setTimeout(connect, wait)); };
  }
  connect();
}
export async function newRated(tc, bot, colour) {
  const { api } = await import('../account.js');
  try { const j = await api('/game/new', { tc: +tc, bot: +bot, colour }); go('/play/rated/' + j.id); }
  catch (e) { toast(e.message, 'bad'); }
}
