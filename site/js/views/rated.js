// hypechess — rated game vs a bot, refereed by the server (AGPL-3.0-or-later)
// The server owns the clocks; this page shows them, sends your moves, and computes the bot's move from
// the game's seed (same choice the server-side replay would make).
import { freeMove } from '../shared/freemove.js';
import { tcOf } from '../shared/config.js';
import { h, fx, toast, now, prefs, liveGames, go } from '../util.js';
import { col, needsPromo, pickPromotion } from '../board.js';
import { Round, confirmBtn, plainBtn, resultText, winnerOf, reasonWord } from '../round.js';
import { flairSrc } from '../config.js';
const cap = s => s.charAt(0).toUpperCase() + s.slice(1);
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
  const u = ME.user;
  let G = null, ch = new Chess(), turnAt = 0, over = false, strength = null, retry = 0, botBusy = -1, lastMv = null;
  const ui = Round(root, { onLive: () => sync(lastMv) });
  const cg = ui.cg; clock = ui.clock;
  const meInfo = () => ({ name: u ? u.name : 'You', href: u ? '/members/' + encodeURIComponent(u.name) : null, flair: u && u.flair ? '/' + flairSrc(u.flair).replace(/^\//, '') : null });
  ui.players({ name: 'Bot', bot: true }, meInfo());
  ui.notice('Connecting…');
  Eng.init();
  liveGames.n++; counted = true;

  const sync = (mv) => { if (mv !== undefined) lastMv = mv; if (!ui.live) return; return cg.set({ fen: ch.fen(), turnColor: col(ch.turn()), lastMove: lastMv ? [lastMv.from, lastMv.to] : undefined, check: ch.inCheck() ? col(ch.turn()) : false,
    movable: free && !over ? { free: true, color: 'both', dests: new Map() } : { free: false, color: over ? undefined : col(G.me), dests: !over && ch.turn() === G.me ? dests(ch) : new Map() } }); };
  const setClocks = c => { clock.stop(); clock.t = { me: c.me / 1000, op: c.bot / 1000 }; clock.draw(); };
  const send = o => { if (ws && ws.readyState === 1) ws.send(JSON.stringify(o)); };
  const drawMoves = () => {};
  const pushMove = (san, mv) => ui.push(san, ch.fen(), mv ? [mv.from, mv.to] : undefined);
  const resignBtn = () => SANS.length < 2 ? confirmBtn('x', 'Abort game', () => send({ t: 'resign' })) : confirmBtn('flag', 'Resign', () => send({ t: 'resign' }));
  const controls = () => ui.controls(freeBtn, resignBtn());
  let freeBtn = null;
  const metaFor = (status = '') => { const t = tcOf(G.tc || G.base), white = G.me === 'w' ? meInfo() : { name: botName(G.botR) }, black = G.me === 'w' ? { name: botName(G.botR) } : meInfo();
    ui.meta({ tc: t.label, kind: cap(t.kind), mode: G.rated ? 'Rated' : 'Casual', white, black, status }); };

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
      ch = new Chess(); SANS = []; freeUsed = !!m.sandbox; const list = []; let mv = null;
      for (const u of m.moves) { if (u.endsWith('!')) { mv = freeMove(ch, u, ch.turn() === 'w' ? 'b' : 'w'); SANS.push(u.slice(0, 2) + '-' + u.slice(2, 4) + '!'); mv = { from: u.slice(0, 2), to: u.slice(2, 4) }; } else { mv = ch.move({ from: u.slice(0, 2), to: u.slice(2, 4), promotion: u[4] || 'q' }); SANS.push(mv ? mv.san : u); } list.push({ san: SANS.at(-1), fen: ch.fen(), last: mv ? [mv.from, mv.to] : undefined }); }
      lastMv = mv;
      if (m.founder) setupFree(m);
      ui.notice(''); ui.orient(m.me); ui.players({ name: botName(m.botR), bot: true }, meInfo()); clock.t0me = m.base; metaFor();
      cg.set({ premovable: { enabled: true, showDests: true, castle: true }, movable: { free: false, showDests: true, events: { after: userMove } } });
      ui.reset(new Chess().fen(), list); sync(); setClocks(m.clocks);
      if (over) return showEnd(m);
      if (m.turn === 'me') { turnAt = now(); if (m.ply > 0) clock.start('me'); }
      else { clock.start('op'); if (m.botDueIn != null) botThink(m.ply, m.botDueIn); }
      controls(); if (!m.ply) play('start');
    } else if (m.t === 'botTurn') {
      setClocks(m.clocks); clock.start('op'); botThink(m.ply, m.dueIn);
    } else if (m.t === 'moved') {
      if (m.by === 'me') { setClocks(m.clocks); if (SANS.length < m.ply) { /* missed our own move (reconnect) */ } return; }
      const apply = () => {
        if (!alive) return;
        const mv = ch.move({ from: m.uci.slice(0, 2), to: m.uci.slice(2, 4), promotion: m.uci[4] || 'q' }); if (mv) { SANS.push(mv.san); pushMove(mv.san, mv); }
        sync(mv); moveSound(mv); setClocks(m.clocks); if (!over) controls();
        if (!over) { turnAt = now(); clock.start('me'); if (ui.live) cg.playPremove(); }
      };
      if (m.showIn > 0) timers.push(setTimeout(apply, m.showIn)); else apply();
    } else if (m.t === 'end') { over = true; timers.push(setTimeout(() => showEnd(m), 30)); }
  }
  // founder only: a switch that lets you move any piece anywhere (the game then doesn't count)
  function setupFree(m) {
    if (freeBtn) return;
    const b = freeBtn = plainBtn('wand', 'Free moves (founder): move any piece anywhere. The game will not count.', () => { free = !free; draw(); sync(); });
    const draw = () => { b.classList.toggle('on', free); b.title = free ? 'Free moves: ON' : 'Free moves: off (founder)'; };
    draw(); if (m.sandbox) ui.notice('Sandbox game: not counted');
  }
  async function userMove(o, d, meta) {
    if (over || ch.turn() !== G.me) return;
    if (free) {
      const mv = freeMove(ch, o + d, G.me === 'w' ? 'b' : 'w');
      if (!mv) { sync(); return; }
      SANS.push(o + '-' + d + '!'); freeUsed = true; pushMove(SANS.at(-1), { from: o, to: d });
      send({ t: 'move', uci: o + d, free: true, ply: SANS.length - 1, think: Math.round(now() - turnAt), pre: false });
      clock.stop(); sync({ from: o, to: d }); moveSound(mv); clock.start('op');
      return;
    }
    let promo = 'q';
    if (needsPromo(ch, o, d) && !(meta && meta.premove)) promo = await pickPromotion(cg.state.dom.elements.board, col(G.me), d, G.me === 'b');
    let mv = null; try { mv = ch.move({ from: o, to: d, promotion: promo }); } catch (e) {}
    if (!mv) { sync(); return; }
    const pre = !!(meta && meta.premove);
    SANS.push(mv.san); pushMove(mv.san, mv);
    send({ t: 'move', uci: mv.from + mv.to + (mv.promotion || ''), ply: SANS.length - 1, think: Math.round(now() - turnAt), pre });
    clock.stop(); sync(mv); moveSound(mv); clock.start('op'); controls();
  }
  async function showEnd(m) {
    if (m.clocks) setClocks(m.clocks); clock.stop(); cg.set({ movable: { color: undefined, dests: new Map() } }); cg.cancelPremove();
    if (counted) { counted = false; liveGames.n = Math.max(0, liveGames.n - 1); }
    const res = m.result, [score, line] = resultText(winnerOf(res, G.me), res === 'abort' ? '' : reasonWord(m.reason));
    ui.result(score, line); ui.controls(); ui.notice(''); metaFor(line);
    const post = ui.post;
    ui.after(h('button', { class: 'button', onclick: () => newRated(G.tc || G.base, G.botR, G.me === 'w' ? 'b' : 'w') }, 'Rematch'),
      h('a', { class: 'button button-empty', href: '/play' }, 'New opponent'),
      res !== 'abort' && SANS.length > 1 ? h('a', { class: 'button review-btn', href: '/review/bot/' + encodeURIComponent(id) }, 'Game Review') : null);
    const r = m.rating;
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
    ws.onopen = () => { retry = 0; ui.notice(''); };
    ws.onmessage = ev => { try { onMsg(JSON.parse(ev.data)); } catch (e) { console.error(e); } };
    ws.onclose = () => { if (!alive || over) return; const wait = [250, 500, 1000, 2000][Math.min(retry++, 3)]; ui.notice('Reconnecting…', 'warn'); timers.push(setTimeout(connect, wait)); };
  }
  connect();
}
export async function newRated(tc, bot, colour) {
  const { api } = await import('../account.js');
  try { const j = await api('/game/new', { tc: +tc, bot: +bot, colour }); go('/play/rated/' + j.id); }
  catch (e) { toast(e.message, 'bad'); }
}
