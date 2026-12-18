// hypechess — Play: quick pairing lobby and bot games (AGPL-3.0-or-later)
import { h, fx, kv, prefs, rnd, toast, now } from '../util.js';
import { makeBoard, Clock, Live } from '../board.js';
import { Chess, START, mating } from '../chesslib.js';
import { analyse } from '../chesslib.js';
import { Eng, analyseGame } from '../engine.js';
import { gameAccuracy, practical, clockModel, oneFix, label } from '../accuracy.js';
import { bookMove, bookCandidates, openingName } from '../openingbook.js';
import { strengthOf } from '../shared/botcore.js';
import { hunterPick, steerBook, huntSummary } from '../brain/hunter.js';
import { Maia } from '../brain/maia.js';
import { loadPersona } from '../brain/persona.js';
import { S, key } from '../data.js';
import { getStreak, markActivity, today } from '../streak.js';
import { play as sound } from '../sound.js';
import { ME, POOL, ratingText } from '../account.js';
import { CFG, ready as cfgReady, botName } from '../config.js';

export const POOLS = [
  { id: '15', base: 15, label: '15s', pool: 'Hyperbullet' },
  { id: '30', base: 30, label: '30s', pool: 'Hyperbullet' },
  { id: '60', base: 60, label: '1+0', pool: 'Bullet' },
  { id: '120', base: 120, label: '2+0', pool: 'Bullet' },
];
export const BOTS = [800, 1000, 1200, 1400, 1600, 1800, 2000, 2200, 2500]; // fallback; live list comes from settings
const poolOf = id => POOLS.find(p => p.id === String(id)) || POOLS[1];
const meName = () => (prefs.get('me', null) || {}).user || 'You';

// ---------- lobby ----------
export async function render(root) {
  await cfgReady; const C = CFG.v;
  const pools = POOLS.filter(p => C.play.timeControls[p.id]), bots = C.play.bots.map(b => b.r);
  let botR = prefs.get('botR', 1200); if (!bots.includes(botR)) { botR = bots.reduce((a, b) => Math.abs(b - 1200) < Math.abs(a - 1200) ? b : a, bots[0]); prefs.set('botR', botR); }
  const colour = prefs.get('colour', 'r');
  const record = await kv.get('botgames', []);
  const chip = (v, t, k, cur) => h('button', { class: 'chip', 'aria-pressed': String(v === cur), onclick: e => { prefs.set(k, v); e.target.parentNode.querySelectorAll('.chip').forEach(c => c.setAttribute('aria-pressed', String(c === e.target))); } }, t);
  const poolRow = p => { if (ME.user) return 'Rated · ' + ratingText(ME.user.ratings[POOL[p.id]]); const l = record.filter(g => g.pool === p.id); const w = l.filter(g => g.res === 'win').length; return l.length ? `${w}/${l.length} won` : 'vs bots'; };
  const start = async p => {
    const R = prefs.get('botR', 1200), c = prefs.get('colour', 'r');
    if (ME.user) { const { newRated } = await import('./rated.js'); return newRated(p.id, R, c === 'r' ? undefined : c); }
    location.hash = `#/play/game/${p.id}/${R}`;
  };
  const tiles = h('div', { class: 'pairing' }, ...pools.map(p => h('button', { class: 'pool', onclick: () => start(p) },
    h('span', { class: 'tc' }, p.label), h('span', { class: 'pk' }, p.pool), h('span', { class: 'rt' }, poolRow(p)))));
  const st = await getStreak();
  const daily = await kv.get('daily:' + today(), null);
  const goal = prefs.get('goal', null), me = prefs.get('me', null);
  const side = h('div', { class: 'lobby-side' },
    h('div', { class: 'box' }, h('h2', null, 'Streak'),
      h('div', { class: 'streak' }, h('span', { class: 'n' }, st.current), h('div', null,
        h('div', null, st.today ? 'Done today' : 'Play 1 game or the Daily 5'),
        h('div', { class: 'muted small' }, `Best ${st.best} · ${st.freezes} freeze${st.freezes === 1 ? '' : 's'}`))),
      h('div', { class: 'row' }, h('a', { class: 'button', href: '#/train/daily' }, daily && daily.done ? 'Daily 5 done' : 'Daily 5'))),
    h('div', { class: 'box' }, h('h2', null, 'Analysis'),
      me ? h('p', null, h('b', null, me.user), h('span', { class: 'muted' }, ' · chess.com')) : h('p', { class: 'muted' }, 'Link your chess.com games for accuracy, blunders and time trouble.'),
      h('a', { class: 'button button-empty', href: me ? '#/u/' + encodeURIComponent(me.user) : '#/analysis' }, me ? 'Open' : 'Link games')),
    goal && me ? h('div', { class: 'box goal' }, h('h2', null, 'Goal'), h('p', null, `${goal.target} on chess.com ${goal.tc === '30' ? '30s' : goal.tc}`), h('a', { class: 'small', href: '#/profile' }, 'Edit')) : null);
  root.replaceChildren(h('div', { class: 'lobby' },
    h('div', { class: 'page' },
      h('div', { class: 'box' }, h('h2', null, 'Quick pairing'), tiles,
        !ME.user ? h('p', { class: 'muted small', style: 'margin-top:10px' }, h('a', { href: '#/login/up' }, 'Create a free account'), ' for ratings, leaderboards and flairs. Games below are casual.') : null,
        h('p', { class: 'muted small', style: 'margin-top:12px' }, 'Opponent'), h('div', { class: 'bots' }, ...C.play.bots.map(b => chip(b.r, b.name, 'botR', botR))),
        h('p', { class: 'muted small', style: 'margin-top:10px' }, 'Colour'), h('div', { class: 'bots' }, chip('r', 'Random', 'colour', colour), chip('w', 'White', 'colour', colour), chip('b', 'Black', 'colour', colour))),
      h('div', { class: 'grid2' },
        C.content.dailyClone ? h('a', { class: 'box kpi', href: '#/play/clone/' + encodeURIComponent(C.content.dailyClone) }, h('strong', null, 'Daily clone: ' + C.content.dailyClone), h('span', null, 'Today\'s challenge: beat their clone')) : null,
        h('a', { class: 'box kpi', href: '#/play/clone' }, h('strong', null, 'Clone'), h('span', null, 'Play a bot built from any player\'s real games')),
        h('a', { class: 'box kpi', href: '#/play/replay' }, h('strong', null, 'Replay losses'), h('span', null, 'Restart lost games from where they turned')))),
    side));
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
  const P = poolOf(poolId), R = Math.max(400, Math.min(3000, +botR || 1200));
  const me = colour === 'w' || colour === 'b' ? colour : (prefs.get('colour', 'r') === 'r' ? rnd(['w', 'b']) : prefs.get('colour', 'r'));
  const boardEl = h('div', { class: 'cg-board-el' });
  const opRow = h('div', { class: 'clock-row' }, h('span', { class: 'who' }, h('b', null, botName(R))), h('span', { class: 'clock', role: 'timer' }, '—'));
  const meRow = h('div', { class: 'clock-row' }, h('span', { class: 'who' }, h('b', null, meName())), h('span', { class: 'clock', role: 'timer' }, '—'));
  const moves = h('div', { class: 'moves', 'aria-label': 'Moves' });
  const status = h('p', { class: 'fb', 'aria-live': 'polite' });
  const ctl = h('div', { class: 'row' });
  const post = h('div', { class: 'postgame' });
  const side = h('div', { class: 'box side' }, h('h2', null, `${P.label} · ${P.pool}`), h('p', { class: 'muted small' }, `vs Bot ${R} · casual`), moves, status, ctl, post);
  root.replaceChildren(h('div', { class: 'play-grid' }, h('div', null, opRow, h('div', { class: 'board-wrap' }, boardEl), meRow), side));
  const cg = makeBoard(boardEl);
  const clock = new Clock(meRow.querySelector('.clock'), opRow.querySelector('.clock'));
  Eng.init();
  let persona = null; loadPersona(ME.user && ME.user.chesscom || S.user).then(p => { persona = p; }); Maia.load().catch(() => {});
  const myR = () => (ME.user && ME.user.ratings && ME.user.ratings[POOL[P.base]] ? ME.user.ratings[POOL[P.base]].r : 1500);
  const bot = makeBot(R, P.base, () => ({ persona, elo: persona ? persona.elo : myR(), left: clock.left('me') }));
  const drawMoves = gm => {
    const hist = gm.ch.history(); moves.replaceChildren();
    for (let i = 0; i < hist.length; i += 2) moves.append(h('span', { class: 'mn' }, i / 2 + 1), h('span', { class: 'mv' }, hist[i]), h('span', { class: 'mv' }, hist[i + 1] || ''));
    moves.scrollTop = moves.scrollHeight;
  };
  const start = Date.now();
  live = new Live({ cg, clock, fen: START, me, myTime: P.base, opTime: P.base,
    pick: ch => bot.pick(ch, clock.left('op')), delay: ch => bot.delay(ch, clock.left('op')),
    onMove: gm => { drawMoves(gm); ctl.replaceChildren(resignBtn()); },
    onEnd: (res, why, gm, kind) => finished(res, why, gm, kind) });
  const resignBtn = () => {
    const mine = live.log.filter(l => l.by === 'me').length;
    return mine < 1 ? h('button', { class: 'button button-empty', onclick: () => live.finish('abort', 'Game aborted.') }, 'Abort')
      : h('button', { class: 'button button-empty', onclick: () => live.finish('loss', 'You resigned.', 'resign') }, 'Resign');
  };
  ctl.replaceChildren(resignBtn());
  status.textContent = me === 'w' ? 'Your move.' : 'Bot to move.';
  live.begin();
  // abort if the player never makes a first move
  abortTimer = setTimeout(() => { if (live && !live.over && !live.log.some(l => l.by === 'me')) live.finish('abort', 'Aborted: no first move in 15 seconds.'); }, 15000 + (me === 'b' ? 3000 : 0));

  async function finished(res, why, gm, kind) {
    clearTimeout(abortTimer);
    const head = { win: 'You won', loss: 'You lost', draw: 'Draw', abort: 'Aborted' }[res];
    status.className = 'fb ' + (res === 'win' ? 'good' : res === 'loss' ? 'bad' : '');
    status.textContent = res === 'abort' ? why : `${head}. ${why}`;
    if (res !== 'abort') { const hs = huntSummary(bot.whys, !!persona); if (hs) post.append(h('p', { class: 'muted small' }, hs)); }
    ctl.replaceChildren(
      h('button', { class: 'button', onclick: () => game2(me === 'w' ? 'b' : 'w') }, 'Rematch'),
      h('a', { class: 'button button-empty', href: '#/' }, 'New game'));
    if (res === 'abort') return;
    const hist = gm.ch.history({ verbose: true });
    const g = { id: 'bot:' + start, site: 'bot', c: me, tc: String(P.base), san: hist.map(m => m.san), clk: hist.map((m, i) => gm.log[i] ? +gm.log[i].left.toFixed(2) : null),
      s: res === 'win' ? 1 : res === 'draw' ? 0.5 : 0, how: kind === 'resign' ? 'resigned' : /flag/i.test(why) ? 'timeout' : /mate/i.test(why) ? 'checkmated' : 'other', opp: 'Bot ' + R, end: Math.floor(Date.now() / 1000) };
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
  function game2(c) { location.hash = `#/play/game/${P.id}/${R}/${c}`; }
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
      h('button', { class: 'button small button-empty', onclick: async () => {
        const k = 'custom:bot';
        const list = await kv.get(k, []); list.push({ id: 'bot:' + m.fen, fen: m.fen, best: m.best, played: m.uci, san: m.san, before: m.before, clk: m.myClk, tags: m.tags || [] });
        await kv.set(k, list.slice(-200)); toast('Added to Train · Blunders', 'ok'); sound('notify');
      } }, 'Practise it')));
}
