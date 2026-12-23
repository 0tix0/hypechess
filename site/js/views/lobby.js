// hypechess — Play: quick pairing lobby and bot games (AGPL-3.0-or-later)
import { TCS } from '../shared/config.js';
import { h, fx, kv, prefs, rnd, toast, now, go, bus } from '../util.js';
import { Live, makeBoard, col } from '../board.js';
import { famous } from '../brain/famous.js';
import { Round, confirmBtn, resultText, winnerOf, reasonWord, icon } from '../round.js';
import { LOBBY, challengeDialog, flairUrl, watchHref, sideName, tcOfGame, myGame } from '../lobbysock.js';
import { Chess, START, mating } from '../chesslib.js';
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
import { play as sound } from '../sound.js';
import { ME, POOL, ratingText } from '../account.js';
import { F, isHidden } from '../features.js';
import { CFG, ready as cfgReady, botName } from '../config.js';

export const POOLS = Object.entries(TCS).map(([id, t]) => ({ id, base: t.base, inc: t.inc, label: t.label, pool: t.kind }));
export const BOTS = [800, 1000, 1200, 1400, 1600, 1800, 2000, 2200, 2500]; // fallback; live list comes from settings
const poolOf = id => POOLS.find(p => p.id === String(id)) || POOLS[1];
const meName = () => (prefs.get('me', null) || {}).user || 'You';

const RES_MARK = { win: ['W', 'good'], loss: ['L', 'bad'], draw: ['D', ''], abort: ['–', 'muted'] };
// a small still board: click it to go there
const mini = (fen, side, last) => { const el = h('div', { class: 'cg-board-el' }); requestAnimationFrame(() => makeBoard(el, { fen, orientation: col(side), lastMove: last, viewOnly: true, coordinates: false, animation: { enabled: false } })); return h('div', { class: 'mc-b' }, el); };
const mcard = (href, board, title, line) => h('a', { class: 'mc', href }, board, h('b', null, title), h('span', null, line));

export async function render(root) {
  await cfgReady; const C = CFG.v;
  const pools = POOLS.filter(p => C.play.timeControls[p.id]), bots = C.play.bots;
  let botR = prefs.get('botR', 1200); if (!bots.some(b => b.r === botR)) { botR = bots.reduce((a, b) => Math.abs(b.r - 1200) < Math.abs(a.r - 1200) ? b : a, bots[0]).r; prefs.set('botR', botR); }
  const start = async (poolId, R = prefs.get('botR', 1200), c = prefs.get('colour', 'r')) => {
    if (ME.user) { const { newRated } = await import('./rated.js'); return newRated(poolId, R, c === 'r' ? undefined : c); }
    go(`/play/game/${poolId}/${R}`);
  };
  // one click on a time control starts the game
  const tiles = h('div', { class: 'pairing' }, ...pools.map(p => h('button', { class: 'pool', onclick: () => start(p.id) }, h('span', { class: 'tc' }, p.label), h('span', { class: 'pk' }, p.pool))));
  const LEVEL_NOTE = ['New player', 'Casual player', 'Club player', 'Strong player', 'Engine, aims at your weak openings'];
  const sorted = bots.slice().sort((a, b) => a.r - b.r);
  const levelNote = h('span', { class: 'lv-note' }), setNote = r => { levelNote.textContent = LEVEL_NOTE[sorted.findIndex(b => b.r === r)] || ''; };
  const botCards = h('div', { class: 'lv-row' }, ...sorted.map((b, i) => h('button', { class: 'lv-btn', 'aria-label': botName(b.r), 'aria-pressed': String(b.r === botR), title: botName(b.r), onclick: e => { prefs.set('botR', b.r); setNote(b.r); botCards.querySelectorAll('.lv-btn').forEach(c => c.setAttribute('aria-pressed', String(c === e.currentTarget))); } }, String(i + 1))));
  setNote(botR);
  const colour = prefs.get('colour', 'r');
  const kingBtn = (c, t) => h('button', { class: 'ch-col sm ' + t.toLowerCase(), 'aria-pressed': String(c === colour), title: t, 'aria-label': t, onclick: e => { prefs.set('colour', c); seg.querySelectorAll('.ch-col').forEach(x => x.setAttribute('aria-pressed', String(x === e.currentTarget))); } }, h('i', { class: 'ch-king' }));
  const seg = h('div', { class: 'ch-cols sm lob-cols' }, kingBtn('b', 'Black'), kingBtn('r', 'Random'), kingBtn('w', 'White'));

  // three things to do besides a game, each with its next position on a small board
  const blunder = h('div', { class: 'mc-slot' }), puzzle = h('div', { class: 'mc-slot' }), clones = h('div', { class: 'box fam-box' }, h('h2', null, 'Clones'));
  const nm = h('input', { class: 'input', placeholder: 'chess.com name', autocomplete: 'off', spellcheck: 'false', 'aria-label': 'Your chess.com username' });
  const ask = () => h('form', { class: 'mc mc-ask', onsubmit: async e => { e.preventDefault(); if (!nm.value.trim()) return nm.focus(); (await import('../blunders.js')).setMyId(nm.value.trim(), 'cc'); go('/blunders'); } }, h('div', { class: 'mc-b' }, h('p', null, 'Your own blunders, one after another.'), nm, h('button', { class: 'button', type: 'submit' }, 'Find mine')), h('b', null, 'Fix your blunders'), h('a', { href: '/blunders' }, 'I play on Lichess'));
  (async () => {
    const { myId, loadBox, pickCard } = await import('../blunders.js'), B = await loadBox(myId()), c = pickCard(B);
    blunder.replaceChildren(c ? mcard('/blunders', mini(c.at, c.at.split(' ')[1], c.pre ? [c.pre.slice(0, 2), c.pre.slice(2, 4)] : undefined), 'Fix your blunders', `You played ${c.san}`) : myId() ? mcard('/blunders', mini(START, 'w'), 'Fix your blunders', 'Find more in your games') : ask());
  })().catch(() => blunder.replaceChildren(ask()));
  import('./puzzles.js').then(m => m.peekPuzzle()).then(p => { if (p) puzzle.replaceChildren(mcard('/puzzles', mini(p.fen, p.side, p.last), 'Puzzles', `${p.side === 'w' ? 'White' : 'Black'} to move`)); else puzzle.remove(); }).catch(() => puzzle.remove());
  famous().then(l => clones.append(...l.slice(0, 5).map(f => h('a', { class: 'fam-p', href: '/clone/' + encodeURIComponent(f.id) }, h('b', null, f.title ? h('i', null, f.title) : null, f.name))), h('a', { class: 'fam-all', href: '/clone' }, l.length ? 'Clone anyone else' : 'Clone any player')));

  const recent = h('div', { class: 'recent' }, h('p', { class: 'muted small' }, 'Loading…')), recentBox = h('div', { class: 'box' }, h('h2', null, 'Your games'), recent);
  // people online right now: challenge them, watch them, or send a friend a link
  const onlineBox = ME.user ? h('div', { class: 'box online-box' }) : null, nowBox = h('div', { class: 'box now-box', hidden: true });
  const drawOnline = () => {
    const me = ME.user.name, list = LOBBY.online.filter(p => p.name !== me).sort((a, b) => !!b.playing - !!a.playing);
    onlineBox.replaceChildren(h('h2', null, 'Online now', h('span', { class: 'count' }, LOBBY.up ? String(list.length) : '')),
      !LOBBY.up ? h('p', { class: 'muted small' }, 'Connecting…') : !list.length ? h('p', { class: 'muted small' }, 'Nobody else right now.')
      : h('div', { class: 'ol' }, ...list.slice(0, 8).map(p => h('div', { class: 'ol-row' + (p.playing ? ' busy' : '') },
          h('i', { class: 'ol-dot', title: p.playing ? 'Playing' : 'Online' }),
          h('a', { class: 'ol-name', href: '/member/' + encodeURIComponent(p.name) }, p.name, p.flair ? h('img', { class: 'flair', src: flairUrl(p.flair), alt: '' }) : null),
          p.playing ? h('a', { class: 'ol-act', href: watchHref(p.playing), title: 'Watch ' + p.name }, icon('eye'), 'Watch')
            : h('button', { class: 'ol-act go', title: 'Challenge ' + p.name, onclick: () => challengeDialog(p.name) }, 'Play')))),
      list.length > 8 ? h('p', { class: 'muted small' }, `and ${list.length - 8} more`) : '', h('a', { class: 'fr-open', href: '/friend' }, 'Play a friend with a link'));
    const mineG = myGame(); nowBox.hidden = !mineG;
    if (mineG) nowBox.replaceChildren(h('b', null, 'You\'re in a game'), h('span', { class: 'muted' }, `${sideName(mineG.w)} vs ${sideName(mineG.b)} · ${tcOfGame(mineG)}`), h('a', { class: 'button small', href: mineG.href }, 'Return'));
  };
  if (ME.user) { drawOnline(); const off = bus.on('lobby', () => { if (!onlineBox.isConnected) return off(); drawOnline(); }); }
  root.replaceChildren(h('div', { class: 'lobby' },
    h('div', { class: 'page' }, nowBox,
      h('div', { class: 'box play-box' }, h('h1', null, 'Play'), tiles,
        h('div', { class: 'lob-row' }, h('div', { class: 'lob-bots' }, h('span', { class: 'lob-l' }, 'Bot level'), botCards, levelNote), h('div', { class: 'lob-side' }, h('span', { class: 'lob-l' }, 'Side'), seg))),
      h('div', { class: 'mcs' }, blunder, puzzle, clones)),
    h('div', { class: 'lobby-side' }, onlineBox, recentBox)));
  if (!ME.user) { recentBox.remove(); return; }
  try {
    const { api } = await import('../account.js'); const p = await api('/user/' + encodeURIComponent(ME.user.name));
    const games = (p.games || []).concat(p.live || []).filter(g => g.result !== 'abort').sort((a, b) => b.created_at - a.created_at).slice(0, 6);
    if (!games.length) return recentBox.remove();
    recent.replaceChildren(...games.map(g => { const [m, cls] = RES_MARK[g.result] || ['?', '']; const pool = POOLS.find(x => x.id === String(g.tc));
      return h('a', { class: 'rg', href: (g.pvp ? '/play/live/' : '/game/') + g.id }, h('span', { class: 'rg-mark ' + cls }, m), h('span', { class: 'rg-who' }, g.pvp ? g.opp : botName(g.bot_r)), h('span', { class: 'rg-tc muted' }, pool ? pool.label : g.tc + 's'), h('span', { class: 'rg-when muted' }, ago(g.created_at))); }), h('a', { class: 'fam-all', href: '/member/' + encodeURIComponent(ME.user.name) }, 'All games'));
  } catch (e) { recent.replaceChildren(h('p', { class: 'muted' }, 'Could not load your games.')); }
}
function ago(ms) { const d = (Date.now() - ms) / 1000; if (d < 3600) return Math.max(1, Math.round(d / 60)) + 'm'; if (d < 86400) return Math.round(d / 3600) + 'h'; return Math.round(d / 86400) + 'd'; }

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
      return Math.max(60, Math.min(clockLeft * 1000 * 0.3, mu * Math.exp(0.55 * gauss()) * 1000));
    },
  };
  return bot;
}

// ---------- game page ----------
let live = null, abortTimer = 0;
export function cleanup() { if (live) live.kill(); live = null; clearTimeout(abortTimer); }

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
    pick: ch => bot.pick(ch, clock.left('op')), delay: ch => bot.delay(ch, clock.left('op')),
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
      h('button', { class: 'button small', onclick: show }, 'Show'),
      isHidden('train') ? null : h('button', { class: 'button small button-empty', onclick: async () => {
        const k = 'custom:bot';
        const list = await kv.get(k, []); list.push({ id: 'bot:' + m.fen, fen: m.fen, best: m.best, played: m.uci, san: m.san, before: m.before, clk: m.myClk, tags: m.tags || [] });
        await kv.set(k, list.slice(-200)); toast('Added to Train · Blunders', 'ok'); sound('notify');
      } }, 'Practise it')));
}
