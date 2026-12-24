// hypechess — Play: quick pairing lobby and bot games (AGPL-3.0-or-later)
import { TCS } from '../shared/config.js';
import { h, fx, kv, prefs, rnd, toast, now, go, bus } from '../util.js';
import { Live, makeBoard, col } from '../board.js';
import { Round, confirmBtn, resultText, winnerOf, reasonWord, icon } from '../round.js';
import { LOBBY, challengeDialog, flairUrl, watchHref } from '../lobbysock.js';
import { Chess, START, dests } from '../chesslib.js';
import { analyse } from '../chesslib.js';
import { Eng, analyseGame } from '../engine.js';
import { gameAccuracy, practical, clockModel, oneFix, label } from '../accuracy.js';
import { bookMove, bookCandidates, openingName } from '../openingbook.js';
import { strengthOf } from '../shared/botcore.js';
import { hunterPick, steerBook, huntSummary } from '../brain/hunter.js';
import { Maia } from '../brain/maia.js';
import { loadYou } from '../brain/you.js';
import { S, key, playerId } from '../data.js';
import { getStreak, markActivity, today } from '../streak.js';
import { moveSound } from '../sound.js';
import { ME, POOL, ratingText } from '../account.js';
import { F } from '../features.js';
import { CFG, ready as cfgReady, botName } from '../config.js';

export const POOLS = Object.entries(TCS).map(([id, t]) => ({ id, base: t.base, inc: t.inc, label: t.label, pool: t.kind }));
export const BOTS = [800, 1000, 1200, 1400, 1600, 1800, 2000, 2200, 2500]; // fallback; live list comes from settings
const poolOf = id => POOLS.find(p => p.id === String(id)) || POOLS[1];
const meName = () => (prefs.get('me', null) || {}).user || 'You';

// ---------- Play: a board that is ready to go. Move a piece and the game starts ----------
const LEVELS = [['P', 'New player'], ['N', 'Casual player'], ['B', 'Club player'], ['R', 'Strong player'], ['Q', 'Engine, aims at your weak openings']];
const TC_WORD = { 15: '15 sec', 30: '30 sec', 60: '1 min', 120: '2 min', 121: '2 | 1', 180: '3 min', 182: '3 | 2', 300: '5 min', 600: '10 min', 910: '15 | 10' };
const men = p => h('i', { class: 'man', style: `background-image:url(/piece/${document.documentElement.dataset.piece || 'hype'}/${p}.svg)` });
let home = null;
function leaveHome() { if (home) removeEventListener('keydown', home); home = null; }

export async function render(root) {
  leaveHome(); await cfgReady; const C = CFG.v;
  const pools = POOLS.filter(p => C.play.timeControls[p.id]), bots = C.play.bots.slice().sort((a, b) => a.r - b.r);
  let botR = prefs.get('botR', 1200); if (!bots.some(b => b.r === botR)) botR = bots.reduce((a, b) => Math.abs(b.r - 1200) < Math.abs(a.r - 1200) ? b : a, bots[0]).r;
  let tc = String(prefs.get('tcPick', '30')); if (!pools.some(p => p.id === tc)) tc = (pools[1] || pools[0]).id;
  let side = prefs.get('colour', 'r'), going = false;
  const start = async first => {
    if (going) return; going = true; goBtn.classList.add('busy'); const c = first ? 'w' : side === 'r' ? undefined : side;
    try { if (ME.user) { const m = await import('./rated.js'); if (first) m.startWith(first); await m.newRated(tc, botR, c); } else go(`/play/game/${tc}/${botR}` + (c ? '/' + c : '')); }
    finally { going = false; goBtn.classList.remove('busy'); if (root.isConnected && first) ready(); }
  };

  // ---------- the board ----------
  const boardEl = h('div', { class: 'cg-board-el' }), hint = h('p', { class: 'hm-hint' });
  const cg = makeBoard(boardEl, { movable: { free: false, showDests: true, events: { after: (o, d) => { const c = new Chess(), m = c.move({ from: o, to: d }); moveSound(m); start(o + d); } } }, premovable: { enabled: false } });
  const ready = () => { const w = side !== 'b', c = new Chess(); cg.set({ fen: START, orientation: w ? 'white' : 'black', turnColor: 'white', lastMove: undefined, movable: { color: w ? 'white' : undefined, dests: w ? dests(c) : new Map() } }); hint.textContent = w ? 'Move a piece to start' : 'You have Black. Press Play'; };

  // ---------- what to play ----------
  const pickOne = (box, b) => box.querySelectorAll('button').forEach(x => x.setAttribute('aria-pressed', String(x === b)));
  const tcs = h('div', { class: 'keys tcs', role: 'group', 'aria-label': 'Time' }, ...pools.map(p => { const [n, u] = (TC_WORD[p.id] || p.label).split(' '); return h('button', { class: 'key', 'aria-pressed': String(p.id === tc), onclick: e => { tc = p.id; prefs.set('tcPick', tc); pickOne(tcs, e.currentTarget); } }, h('b', { class: 'n' }, n), h('span', null, u || p.pool)); }));
  const note = h('p', { class: 'foe-t' }), setNote = () => { const i = bots.findIndex(b => b.r === botR); note.replaceChildren(h('b', null, botName(botR)), h('span', null, (LEVELS[i] || LEVELS[1])[1])); };
  const foes = h('div', { class: 'keys foes', role: 'group', 'aria-label': 'Bot level' }, ...bots.map((b, i) => h('button', { class: 'key', 'aria-label': botName(b.r), title: botName(b.r), 'aria-pressed': String(b.r === botR), onclick: e => { botR = b.r; prefs.set('botR', botR); pickOne(foes, e.currentTarget); setNote(); } }, men('b' + (LEVELS[i] || LEVELS[4])[0]))));
  const sides = h('div', { class: 'keys sides', role: 'group', 'aria-label': 'Side' }, ...[['w', 'White'], ['r', 'Random'], ['b', 'Black']].map(([c, t]) => h('button', { class: 'key s-' + c, title: t, 'aria-label': t, 'aria-pressed': String(c === side), onclick: e => { side = c; prefs.set('colour', c); pickOne(sides, e.currentTarget); ready(); } }, ...(c === 'r' ? [h('span', { class: 'half' }, men('wK'), men('bK'))] : [men(c + 'K')]))));
  const goBtn = h('button', { class: 'button big go', onclick: () => start() }, 'Play');
  setNote();

  // ---------- people: only when somebody is there ----------
  const people = h('div', { class: 'hm-people' });
  const drawPeople = () => {
    const list = ME.user ? LOBBY.online.filter(p => p.name !== ME.user.name).sort((a, b) => !!b.playing - !!a.playing) : [];
    people.replaceChildren(...list.slice(0, 5).map(p => h('div', { class: 'ol-row' + (p.playing ? ' busy' : '') }, h('i', { class: 'ol-dot', title: p.playing ? 'Playing' : 'Online' }),
      h('a', { class: 'ol-name', href: '/member/' + encodeURIComponent(p.name) }, p.name, p.flair ? h('img', { class: 'flair', src: flairUrl(p.flair), alt: '' }) : null),
      p.playing ? h('a', { class: 'ol-act', href: watchHref(p.playing), title: 'Watch ' + p.name }, icon('eye'), 'Watch') : h('button', { class: 'ol-act go', title: 'Challenge ' + p.name, onclick: () => challengeDialog(p.name) }, 'Play'))),
      list.length > 5 ? h('p', { class: 'muted small' }, `and ${list.length - 5} more online`) : '', h('a', { class: 'fr-open', href: '/friend' }, 'Play a friend'));
  };
  drawPeople(); const off = bus.on('lobby', () => { if (!people.isConnected) return off(); drawPeople(); });

  const you = h('aside', { class: 'r-side hm-you' });
  root.replaceChildren(h('div', { class: 'round home' }, you, h('div', { class: 'r-board' }, h('div', { class: 'board-wrap' }, boardEl), hint),
    h('section', { class: 'panel hm-go' }, h('h1', null, 'Play'), h('div', { class: 'pn' }, tcs), h('div', { class: 'pn' }, foes, note), h('div', { class: 'pn' }, sides), h('div', { class: 'pn dock' }, goBtn), h('div', { class: 'pn' }, people))));
  ready(); import('../you.js').then(m => m.youCard(you)).catch(e => console.error(e));
  // the keyboard works too: Enter plays, 1 to 5 picks the level
  home = e => { if (!goBtn.isConnected) return leaveHome(); if (e.ctrlKey || e.metaKey || e.altKey || e.repeat || (e.target.closest && e.target.closest('input, select, textarea, button, a, .modal-veil'))) return; if (e.key === 'Enter') { e.preventDefault(); goBtn.click(); } else if (foes.children[+e.key - 1]) foes.children[+e.key - 1].click(); };
  addEventListener('keydown', home);
}

// ---------- bot opponent ----------
const gauss = () => { let u = 0, v = 0; while (!u) u = Math.random(); while (!v) v = Math.random(); return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v); };
function makeBot(R, base, getUser) {
  const strength = strengthOf(R), seed = (Math.random() * 2 ** 31) >>> 0; let planned = 300;
  const bot = {
    // the bot's think time is decided first, then the hunter gets that long to find its move
    async pick(ch, clockLeft) {
      const moves = ch.moves({ verbose: true }); planned = bot.plan(ch, clockLeft); if (moves.length === 1) return moves[0];
      const ply = ch.history().length, u = getUser();
      const played = ch.history({ verbose: true }).map(m => m.from + m.to + (m.promotion || ''));
      let pick = null;
      if (ply < strength.book) { const b = await bookCandidates(played); if (b.length) pick = steerBook(ch, b, u.persona) || (Math.random() < 0.85 ? { uci: b[Math.floor(Math.random() * b.length)] } : null); }
      if (!pick) pick = await hunterPick({ ch, botR: R, strength, budgetMs: planned - 40, seed, ply, user: { ...u, base } });
      bot.whys.push(pick.why || 'book');
      return { from: pick.uci.slice(0, 2), to: pick.uci.slice(2, 4), promotion: pick.uci[4] || 'q' };
    },
    delay() { return planned; },
    whys: [],
    // think time: log-normal around a share of the base time; fast on book moves, recaptures and when low
    plan(ch, clockLeft) {
      const hist = ch.history({ verbose: true }), last = hist[hist.length - 1], ply = hist.length;
      let mu = base * (ply < 14 ? 0.008 : 0.02) * (1.15 - R / 5000);
      if (ch.moves().length <= 2) mu *= 0.3;
      if (last && last.captured && ch.moves({ verbose: true }).some(m => m.to === last.to)) mu *= 0.45;
      if (clockLeft < base * 0.15) mu = Math.min(mu, 0.22);
      return Math.max(100, Math.min(clockLeft * 1000 * 0.3, mu * Math.exp(0.55 * gauss()) * 1000));
    },
  };
  return bot;
}

// ---------- game page ----------
let live = null, abortTimer = 0;
export function cleanup() { leaveHome(); if (live) live.kill(); live = null; clearTimeout(abortTimer); }

export async function game(root, poolId = '30', botR = '1200', colour) {
  cleanup();
  if (ME.user) return import('./rated.js').then(m => m.newRated(poolId, botR, colour)); // signed in: always the refereed game
  const P = poolOf(poolId), R = Math.max(400, Math.min(3000, +botR || 1200));
  const me = colour === 'w' || colour === 'b' ? colour : (prefs.get('colour', 'r') === 'r' ? rnd(['w', 'b']) : prefs.get('colour', 'r'));
  const ui = Round(root, { orientation: me, onLive: () => live && live.resync && live.resync() });
  const cg = ui.cg, clock = ui.clock; ui.orient(me);
  const meP = { name: meName() }, botP = { name: botName(R) };
  ui.players({ ...botP, bot: true }, meP);
  ui.meta({ tc: P.label, kind: P.pool.charAt(0).toUpperCase() + P.pool.slice(1), mode: 'Casual', white: me === 'w' ? meP : botP, black: me === 'w' ? botP : meP });
  const post = ui.post;
  Eng.init();
  let persona = null; loadYou(P.base).then(p => { persona = p; }).catch(() => {}); Maia.load().catch(() => {});
  const myR = () => (ME.user && ME.user.ratings && ME.user.ratings[POOL[P.base]] ? ME.user.ratings[POOL[P.base]].r : 1500);
  const bot = makeBot(R, P.base, () => ({ persona, elo: persona ? persona.elo : myR(), left: clock.left('me') }));
  const drawMoves = gm => {
    const hist = gm.ch.history({ verbose: true }), m = hist.at(-1);
    if (m && hist.length === ui.list.length + 1) return ui.push(m.san, gm.ch.fen(), [m.from, m.to]);
    if (hist.length === ui.list.length) return;
    const c = new Chess(); ui.reset(c.fen(), hist.map(x => { c.move(x.san); return { san: x.san, fen: c.fen(), last: [x.from, x.to] }; }));
  };
  const start = Date.now();
  live = new Live({ cg, clock, fen: START, me, myTime: P.base, opTime: P.base,
    pick: ch => bot.pick(ch, clock.left('op')), delay: ch => bot.delay(ch, clock.left('op')), cost: () => bot.delay() / 1000,
    onMove: gm => { drawMoves(gm); if (!gm.over) ui.controlsFor(live.log.some(l => l.by === 'me'), () => [resignBtn()]); },
    onEnd: (res, why, gm, kind) => finished(res, why, gm, kind), isPast: () => !ui.live });
  ui.reset(START, []);
  const resignBtn = () => {
    const mine = live.log.filter(l => l.by === 'me').length;
    return mine < 1 ? confirmBtn('x', 'Abort game', () => live.finish('abort', 'Game aborted.'))
      : confirmBtn('flag', 'Resign', () => live.finish('loss', 'You resigned.', 'resign'));
  };
  ui.controls(resignBtn());
  live.begin();
  // abort if the player never makes a first move
  abortTimer = setTimeout(() => { if (live && !live.over && !live.log.some(l => l.by === 'me')) live.finish('abort', 'Aborted: no first move in 15 seconds.'); }, 15000 + (me === 'b' ? 3000 : 0));

  async function finished(res, why, gm, kind) {
    clearTimeout(abortTimer);
    const [score, line] = resultText(winnerOf(res, me), res === 'abort' ? '' : reasonWord(kind === 'resign' ? (me === 'w' ? 'White resigned' : 'Black resigned') : why));
    ui.result(score, line); ui.controls();
    if (res !== 'abort') { const hs = huntSummary(bot.whys, !!persona); if (hs) post.append(h('p', { class: 'muted small' }, hs)); }
    const histV = gm.ch.history();
    ui.after(
      res !== 'abort' && histV.length > 1 ? h('button', { class: 'button review-btn', onclick: () => import('./review.js').then(m => m.openReview({ white: me === 'w' ? { name: meName() } : { name: botName(R) }, black: me === 'w' ? { name: botName(R) } : { name: meName() },
        moves: histV, clocks: gm.log.map(l => l.left), tc: P.base, result: res === 'draw' ? '½-½' : (res === 'win') === (me === 'w') ? '1-0' : '0-1', reason: why, orient: me, back: '/play' })) }, 'Game Review') : null,
      h('button', { class: 'button', onclick: () => game2(me === 'w' ? 'b' : 'w') }, 'Rematch'),
      h('a', { class: 'button button-empty', href: '/play' }, 'New opponent'));
    if (res === 'abort') return;
    const hist = gm.ch.history({ verbose: true });
    const g = { id: 'bot:' + start, site: 'bot', c: me, tc: String(P.base), san: hist.map(m => m.san), clk: hist.map((m, i) => gm.log[i] ? +gm.log[i].left.toFixed(2) : null),
      s: res === 'win' ? 1 : res === 'draw' ? 0.5 : 0, how: kind === 'resign' ? 'resigned' : /flag/i.test(why) ? 'timeout' : /mate/i.test(why) ? 'checkmated' : 'other', opp: botName(R), end: Math.floor(Date.now() / 1000) };
    const st = await markActivity('game');
    if (st.milestone) toast(`${st.milestone}-day streak!`, 'ok');
    const rec = { t: start, pool: P.id, botR: R, res, moves: hist.length, c: me };
    const list = await kv.get('botgames', []); list.push(rec); await kv.set('botgames', list.slice(-500));
    post.replaceChildren(h('p', { class: 'muted small' }, 'Analysing…'));
    if (hist.length < 6) { post.replaceChildren(); return; }
    // quick engine pass: Accuracy, clock-adjusted accuracy and the one move to fix
    const e = await analyseGame(g, 30000);
    if (gm !== live) return;
    const a = analyse(g, e);
    const acc = gameAccuracy(e.ev, true);
    const model = clockModel(S.games && S.games.length ? S.games : []);
    const prac = practical(g, a, model);
    rec.acc = me === 'w' ? acc.w : acc.b; rec.accClock = prac; await kv.set('botgames', (await kv.get('botgames', [])).map(x => x.t === rec.t ? rec : x));
    const fix = oneFix(a);
    const op = await openingName(a.fens);
    const counts = {}; for (const m of a.moves) { const [k] = label(m); counts[k] = (counts[k] || 0) + 1; }
    post.replaceChildren(
      h('div', { class: 'acc-row' },
        h('span', null, 'Accuracy'), h('b', null, fx(rec.acc, 0)), h('span', { class: 'muted small' }, `Bot ${fx(me === 'w' ? acc.b : acc.w, 0)}`),
        h('span', null, 'Blunders · Mistakes'), h('b', null, `${counts.blunder || 0} · ${counts.mistake || 0}`), h('span')),
      op ? h('p', { class: 'muted small' }, `${op.eco} ${op.name}`) : null,
      fix ? fixBox(fix, cg, me) : h('p', { class: 'good' }, 'No blunders. Clean game.'));
  }
  function game2(c) { go(`/play/game/${P.id}/${R}/${c}`); }
}

function fixBox(m, cg, me) {
  const ch = new Chess(m.fen); let bestSan = m.best;
  try { bestSan = ch.move({ from: m.best.slice(0, 2), to: m.best.slice(2, 4), promotion: m.best[4] || 'q' }).san; } catch (e) {}
  const show = () => cg.set({ fen: m.fen, lastMove: undefined, orientation: me === 'w' ? 'white' : 'black', drawable: { autoShapes: [
    { orig: m.uci.slice(0, 2), dest: m.uci.slice(2, 4), brush: 'red' }, { orig: m.best.slice(0, 2), dest: m.best.slice(2, 4), brush: 'green' }] } });
  return h('div', { class: 'fixbox' },
    h('p', null, h('b', null, 'Fix: '), `move ${m.n}, ${m.san} → ${bestSan}`, m.myClk != null ? h('span', { class: 'muted' }, ` (${fx(m.myClk, 1)}s left)`) : null),
    h('div', { class: 'row' },
      h('button', { class: 'button small', onclick: show }, 'Show')));
}
