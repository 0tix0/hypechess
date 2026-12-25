// Hypechess — the hyperbullet trainer: where your seconds go, what costs you most, and the training for it (AGPL-3.0-or-later)
import { h, go, prefs, kv } from '../util.js';
import { makeBoard, col } from '../board.js';
import { ME, loadMe } from '../account.js';
import { nameOf, isLi } from '../data.js';
import { myId, setMyId, loadBox, loadGames, pickCard, findBlunders, groupOf, WHY } from '../blunders.js';
import { STAGES, KEYS, stageOf, stageNorm, fits, budget, loadPace } from '../pace.js';
import { LINES, loadRace, raceBase, keyOf, levelOf, orderOf, myClock } from '../race.js';
import { loadDay, saveDay, SQUARES, WARM } from '../day.js';
import { getStreak, markActivity } from '../streak.js';
import { whoBox } from '../who.js';
import { Rank, land, swap } from '../feel.js';
import { play } from '../sound.js';
import { navIcon } from '../icons.js';

let cur = null;
export function cleanup() { if (cur) { cur.dead = true; cur.stop && cur.stop(); } cur = null; }
const mini = (fen, side, last) => { const el = h('div', { class: 'cg-board-el' }); requestAnimationFrame(() => el.isConnected && makeBoard(el, { fen, orientation: col(side), lastMove: last, viewOnly: true, coordinates: false, animation: { enabled: false } })); return h('div', { class: 'tb' }, el); };
const an = r => (/^(8|11|18)/.test(String(r)) && String(r).length !== 3 ? 'an ' : 'a ') + r, f1 = v => v.toFixed(1), top = r => (r >= 2800 ? '2800+' : r <= 600 ? 'under 600' : String(r));

// what waits on a square, in chess signs: ?? one of your blunders, # a mate, ?! a trap, a bolt for speed
const SIGN = { fix: ['??', 'One of your blunders'], mates: ['#', 'Missed mates'], traps: ['?!', 'Free or trap'] };
const sign = s => { const x = SIGN[s], e = x ? h('b', { class: 'sg' }, x[0]) : navIcon(s === 'puzzle' ? 'puzzles' : 'bullet'); e.title = x ? x[1] : s === 'puzzle' ? 'A puzzle' : STAGES[s.slice(2)].name; return e; };

// runs on positions that other bullet players got wrong
const RUNS = { 'missed-mates': 'mates', 'free-or-trap': 'traps' };
export async function render(root, which) {
  cleanup(); const cx = cur = { dead: false, stop: null }; if (which === 'today') return today(root, cx); if (which === 'warmup') return today(root, cx, WARM); const run = RUNS[which]; if (which) { if (!run && !stageOf(which)) return go('/train', true); const m = await import(run ? './rush.js' : './race.js'); if (cx.dead) return; cx.stop = m.cleanup; return m.render(root, run || which); }
  await (ME.ready || loadMe()); const id = myId(), base = raceBase(), [day, st, R, B] = await Promise.all([loadDay(), getStreak(), loadRace(), loadBox(id)]); if (cx.dead) return;

  // ---------- who it is for ----------
  const pick = h('div', { class: 'seg' }, ...[[30, '30 seconds'], [60, '1 minute']].map(([v, t]) => h('button', { type: 'button', 'aria-pressed': String(v === base), onclick: () => { if (v === base) return; prefs.set('raceBase', v); render(root); } }, t)));
  const intro = h('header', { class: 'tr-top' }, h('div', null, h('h1', null, 'Hyperbullet trainer'), h('p', null, 'Built for 15, 30 and 60-second chess. You race the real speed of rated players.')), pick);

  // ---------- today ----------
  const over = day.done >= SQUARES, rank = Rank(SQUARES, { done: day.done, cls: 'xl', icons: day.steps.map(sign) });
  const head = h('section', { class: 'tr-day' }, h('div', { class: 'tr-dh' }, h('h2', null, over ? 'Done for today' : 'Today’s training'), st.current > 1 ? h('span', { class: 'tr-st' }, h('b', { class: 'n' }, st.current), 'days in a row') : ''), rank,
    h('a', { class: 'button big' + (over ? ' button-empty' : ''), href: '/train/today' }, over ? 'Go again' : day.done ? 'Carry on' : 'Start'));
  // ---------- before the first game ----------
  const warm = h('section', { class: 'tr-warm' }, h('div', null, h('b', null, 'Warm up before you play'), h('span', null, 'The first games after a break go worse. Measured on 164,000 games.')), h('a', { class: 'button button-empty', href: '/train/warmup' }, 'Warm up, 2 min'));

  // ---------- your clock: what each part costs you, against the real speed of a better player ----------
  const clock = h('section', { class: 'ck' }), PARTS = ['open', 'ans', 'mid', 'won'];
  const strip = (who, b, hot) => { const used = PARTS.reduce((a, k) => a + b[k], 0), left = Math.max(0, base - used); return h('div', { class: 'ck-r' }, h('b', { class: 'ck-w' }, who), h('div', { class: 'ck-b' }, ...PARTS.map(k => h('i', { class: k === hot ? 'hot' : '', style: `flex-grow:${b[k].toFixed(2)}`, title: `${STAGES[k].name}, ${f1(b[k])} seconds` }, h('span', { dataset: { s: { open: 'Open', ans: 'React', mid: 'Middle', won: 'Win' }[k] } }, STAGES[k].short || STAGES[k].name), h('b', { class: 'n' }, f1(b[k])))), left > .05 ? h('i', { class: 'left', style: `flex-grow:${left.toFixed(2)}` }, h('span', { dataset: { s: 'Left' } }, 'Left'), h('b', { class: 'n' }, f1(left))) : '')); };
  const level = k => { const s = R.st[keyOf(k, base)]; return s && s.n ? h('small', null, 'Training level ', h('b', null, levelOf(R, k, base))) : ''; };
  const row = (k, text, mid, cost, hot) => h('a', { class: 'ck-l' + (hot ? ' hot' : ''), href: k === 'hang' ? '/blunders' : '/train/' + STAGES[k].path }, h('div', { class: 'ck-n' }, h('b', null, k === 'hang' ? 'Blunders' : STAGES[k].name), h('p', null, text), k === 'hang' ? '' : level(k)), mid, cost, h('span', { class: 'button' + (hot ? '' : ' button-empty') }, k === 'hang' ? 'Fix them' : 'Train'));
  const plain = () => h('div', { class: 'ck-ls plain' }, ...KEYS.map(k => row(k, LINES[k], '', '', false)));
  async function blank(note) { // nobody's games yet: what the difference between ratings looks like, and the training
    const P = await loadPace(); if (cx.dead) return; const at = r => budget(P, base, k => stageNorm(P, base, k, r));
    clock.replaceChildren(h('div', { class: 'ck-h' }, h('h2', null, `Where ${base} seconds go`), h('p', null, note || 'Thirty moves, by players of three ratings. Better players save it everywhere.')), h('div', { class: 'ck-s' }, ...[1200, 1800, 2400].map(r => strip(String(r), at(r)))),
      id ? '' : h('div', { class: 'ck-ask' }, h('h3', null, 'Where do yours go?'), whoBox({ big: true, pick: x => { setMyId(x); render(root); } })), plain());
  }
  function draw(C) {
    const { P, M, now, goal, leaks: K, was } = C, hot = K[0].sec > .05 ? K[0].k : null, lo = Math.floor((Math.min(now, ...K.map(x => x.r)) - 100) / 200) * 200, hi = Math.ceil((Math.max(goal, ...K.map(x => Math.min(2800, x.r))) + 100) / 200) * 200, a = Math.max(400, Math.min(lo, now - 500)), z = Math.min(3000, Math.max(hi, now + 500)), X = r => `${(100 * (Math.max(a, Math.min(z, r)) - a) / (z - a)).toFixed(1)}%`;
    const v = k => M.stages[k]?.v ?? stageNorm(P, base, k, M.r), G = an(goal), per = { open: x => `${f1(x.v)}s for eight moves. ${G[0].toUpperCase() + G.slice(1)}: ${f1(x.g)}s.`, ans: x => `${x.v.toFixed(2)}s to reply to a threat. ${G[0].toUpperCase() + G.slice(1)}: ${x.g.toFixed(2)}s.`, mid: x => `${x.v.toFixed(2)}s a move. ${G[0].toUpperCase() + G.slice(1)}: ${x.g.toFixed(2)}s.`,
      won: x => `${x.v.toFixed(2)}s a move, a rook or more up. ${G[0].toUpperCase() + G.slice(1)}: ${x.g.toFixed(2)}s.`, low: x => `${x.v.toFixed(2)}s a move with ${base / 6}s left. ${G[0].toUpperCase() + G.slice(1)}: ${x.g.toFixed(2)}s.`, hang: x => `${f1(x.v)} in 30 moves. ${G[0].toUpperCase() + G.slice(1)}: ${f1(x.g)}.` };
    const SAY = { hang: 'Blunders cost you more than your speed.', open: 'You use too much time in the opening.', ans: 'You react too slowly when they take, check or attack.', mid: 'You use too much time in the middlegame.', won: 'You play too slowly in winning positions.', low: 'You are too slow in time scrambles.' };
    const ticks = []; for (let r = Math.ceil(a / 400) * 400; r <= z; r += 400) if (Math.abs(r - now) > (z - a) / 11) ticks.push(h('span', { style: `left:${X(r)}` }, r));
    clock.replaceChildren(h('div', { class: 'ck-h' }, h('h2', null, hot ? SAY[hot] : `You are already as quick as ${G}.`), h('p', null, `${nameOf(id)}, last ${M.n} games of ${base === 30 ? '30 seconds' : '1 minute'}`)),
      h('div', { class: 'ck-s' }, strip('You', budget(P, base, v), hot), strip(String(goal), budget(P, base, k => stageNorm(P, base, k, goal)))),
      h('div', { class: 'ck-ls' }, h('div', { class: 'ck-ax' }, h('span'), h('div', null, ...ticks, h('b', { style: `left:${X(now)}` }, `You, ${now}`)), h('span', null, 'Time lost per game'), h('span')),
        ...K.map((x, i) => { const b = now, l = Math.min(x.r, b), r = Math.max(x.r, b), w = was && was.stages[x.k]; return row(x.k, per[x.k](x), h('div', { class: 'ck-x ' + (x.r < b ? 'bad' : 'good') }, h('i', { class: 'me', style: `left:${X(b)}` }), h('i', { class: 'bar', style: `left:${X(l)};width:calc(${X(r)} - ${X(l)})` }), w ? h('i', { class: 'was', style: `left:${X(w.r)}`, title: `${top(w.r)} in the 300 games before` }) : '', h('i', { class: 'dot', style: `left:${X(x.r)}` }), h('b', { class: 'n' + (x.r < b ? ' l' : ''), style: `left:${X(x.r)}` }, top(x.r))),
          h('span', { class: 'ck-c' }, x.k === 'won' && M.thrownTime > 2 ? [h('b', { class: 'n' }, M.thrownTime), h('small', null, 'wins lost on time')] : x.sec > .05 ? h('b', { class: 'n' }, f1(x.sec) + 's') : h('em', null, 'Nothing')), i === 0 && hot === x.k); })),
      was ? h('p', { class: 'ck-k' }, h('i', { class: 'was' }), 'the 300 games before') : '');
  }
  if (id) clock.replaceChildren(h('div', { class: 'ck-h' }, h('h2', null, 'Reading your clock…'), h('p', null, nameOf(id))), plain()); else blank().catch(() => clock.remove());

  // ---------- your own mistakes: the next one, on a board ----------
  const fix = h('section', { class: 'tr-fix' });
  const drawFix = () => {
    const c = pickCard(B), n = B.cards.filter(x => !x.due || x.due <= Date.now()).length, done = B.cards.filter(x => x.box > 0).length;
    if (!id) return fix.replaceChildren(h('a', { class: 'tr-big tile', href: '/blunders' }, mini('r2q1rk1/pp2bppp/2n1bn2/3p4/3N4/2N1B1P1/PP2PPBP/R2Q1RK1 w - - 0 1', 'w'), h('div', { class: 'tr-t' }, h('h2', null, 'Your blunders'), h('p', null, 'Every piece you left hanging and every mate you missed comes back until you find the right move.'), h('span', { class: 'button' }, 'Find them'))));
    if (!c) return fix.replaceChildren(h('a', { class: 'tr-big tile', href: '/blunders' }, mini('8/8/8/8/8/8/8/8 w - - 0 1', 'w'), h('div', { class: 'tr-t' }, h('h2', null, 'Your blunders'), h('p', null, B.cards.length ? 'All of them are fixed for now.' : `Find them in ${nameOf(id)}'s newest games.`), h('span', { class: 'button' }, B.cards.length ? 'Look for more' : 'Find them'))));
    const g = B.games[c.gid], by = {}; for (const x of B.cards) (by[x.why] ||= [0, 0])[x.box > 0 ? 1 : 0]++;
    const kinds = Object.entries(by).sort((a, b) => b[1][0] + b[1][1] - a[1][0] - a[1][1]).slice(0, 4), mx = Math.max(...kinds.map(([, [a, b]]) => a + b));
    fix.replaceChildren(h('a', { class: 'tr-big tile', href: '/blunders' }, mini(c.at, c.at.split(' ')[1], c.lead && c.lead.m.length ? [c.lead.m.at(-1).slice(0, 2), c.lead.m.at(-1).slice(2, 4)] : undefined),
      h('div', { class: 'tr-t' }, h('h2', null, 'Your blunders'), h('p', null, 'You played ', h('b', null, c.san), g ? ` against ${g.opp}.` : '.', ' What was better?'),
        h('div', { class: 'tr-ks' }, ...kinds.map(([k, [a, b]]) => h('div', null, h('span', null, WHY[k]), h('i', { style: `--w:${(100 * (a + b) / mx).toFixed(1)}%;--d:${(100 * b / (a + b)).toFixed(1)}%` }), h('b', { class: 'n' }, a + b)))),
        h('span', { class: 'button' }, n ? 'Fix them' : 'Practise'), h('small', null, `${n} waiting, ${done} fixed`))));
  };
  drawFix();

  // ---------- puzzles ----------
  const pz = h('section', { class: 'tr-pz' }, h('a', { class: 'tr-big tile', href: '/puzzles' }, mini('8/8/8/8/8/8/8/8 w - - 0 1', 'w'), h('div', { class: 'tr-t' }, h('h2', null, 'Puzzles'), h('p', null, ' '))));
  import('./puzzles.js').then(m => m.peekPuzzle()).then(p => { if (!p || cx.dead) return pz.remove(); pz.replaceChildren(h('a', { class: 'tr-big tile', href: '/puzzles' }, mini(p.fen, p.side, p.last), h('div', { class: 'tr-t' }, h('h2', null, 'Puzzles'), h('p', null, `${p.side === 'w' ? 'White' : 'Black'} to move. Picked for your level.`), h('div', { class: 'tr-pr' }, h('b', { class: 'n' }, p.mine), h('span', null, 'your puzzle rating')), h('span', { class: 'button' }, 'Solve it')))); }).catch(() => pz.remove());

  // ---------- mates they missed, pieces that are not free ----------
  const best = async (el, k) => { const m = (await kv.get('modes', {}))[k]; if (m && m.best) el.textContent = `Best ${m.best}`; }, runTile = (k, path, art, name, text) => { const b = h('small', null, 'One minute'); best(b, k); return h('a', { class: 'tr-big tile', href: '/train/' + path }, art, h('div', { class: 'tr-t' }, h('h2', null, name), h('p', null, text), h('span', { class: 'button' }, 'Start'), b)); };
  const mates = runTile('mates', 'missed-mates', mini('r1n2rk1/pbpn3p/1pBPp1p1/1N2bpq1/8/2N5/PPP3PP/R2Q1RK1 b - - 0 1', 'b', ['d3', 'c4']), 'Missed mates', 'Mate in one. A real bullet player had each of these and missed it.'), traps = runTile('traps', 'free-or-trap', mini('r1bqkb1r/pppp1ppp/2n5/4p3/2B1n3/2N2N2/PPPP1PPP/R1BQK2R w KQkq - 0 1', 'w', ['f6', 'e4']), 'Free or trap', 'A piece looks free. Take it, or leave it?');

  const keep = ME.user && ME.user.guest && (day.done || Object.values(B.cards).some(c => c.n)) ? h('p', { class: 'tr-keep' }, 'This is only saved in this browser. ', h('a', { href: '/signup?next=/train' }, 'Create an account'), ' and it follows you everywhere.') : '';
  // ---------- what decides these games ----------
  const facts = h('section', { class: 'tr-why' }, h('div', { class: 'tr-h' }, h('h2', null, 'What decides 30-second games'), h('span', null, 'Measured on 177,000 rated games from chess.com')), h('div', { class: 'tr-nums' }, ...[['2 of 3', 'losses below 2200 are on time'], ['Half', 'of the players who lose were a rook or more ahead at some point'], ['35 points', 'is what one second is worth by move 20'], ['70%', 'of the gap between ratings is explained by speed alone']].map(([a, b]) => h('div', null, h('b', { class: 'n' }, a), h('span', null, b)))));
  root.replaceChildren(h('div', { class: 'train' }, intro, h('div', { class: 'tr-now' }, head, warm), keep, clock, h('div', { class: 'tr-two' }, fix, mates, traps, pz), facts,
    h('nav', { class: 'tr-read', 'aria-label': 'Guides' }, h('h2', null, 'Guides'), ...[['premoves', 'Premoves without blundering'], ['time-management', 'Spending 30 seconds well'], ['time-scrambles', 'Winning time scrambles'], ['flagging', 'Winning on time'], ['openings-for-bullet', 'Openings for bullet'], ['bullet-endgames', 'Endgames you must play instantly']].map(([k, t]) => h('a', { href: '/learn/' + k }, t)), h('a', { href: '/learn' }, 'All guides'))));
  if (!id) return;
  try {
    const C = await myClock(base); if (cx.dead) return; const games = C.games;
    if (prefs.get('raceBase', null) == null && base === 30 && !C.M && games.filter(g => fits(g, 60)).length >= 10) { prefs.set('raceBase', 60); return render(root); } // a 1-minute player
    if (C.M) { draw(C); if (!day.done) loadDay().then(d => { if (!cx.dead && d.steps.join() !== day.steps.join()) [...rank.children].forEach((e, i) => e.replaceChildren(sign(d.steps[i]))); }); }
    else await blank(C.n ? `${nameOf(id)} has ${C.n} games at this speed. After ten, this page shows where your seconds go.` : `${nameOf(id)} has no games at this speed yet.`);
    // nothing to fix yet: look for the first few while they read this page
    if (!B.cards.length && games.length) { const n = {}; for (const g of games) { const k = groupOf(g.tc); n[k] = (n[k] || 0) + 1; } const gr = Object.keys(n).sort((x, y) => n[y] - n[x])[0]; await findBlunders(id, B, games, gr, { want: 6, maxGames: 24, stop: () => cx.dead, onCard: () => { if (!cx.dead && B.cards.length % 3 === 1) drawFix(); } }); if (cx.dead) return; drawFix(); }
  } catch (e) { if (!cx.dead) blank('Could not get your games. Training works without them.').catch(() => {}); }
}

// ---------- today's training: one square after another, each on its own page of the same board ----------
async function today(root, cx, plan = null) {
  await (ME.ready || loadMe()); let S = plan ? { steps: plan, done: 0 } : await loadDay(); if (cx.dead) return; if (S.done >= SQUARES) S = { ...S, done: 0, again: true };
  const N = S.steps.length, rank = Rank(N, { done: S.done }); let used = null; cx.stop = () => used && used.cleanup && used.cleanup();
  const step = async () => {
    if (cx.dead) return; if (S.done >= N) return end(); const s = S.steps[S.done]; let gone = false;
    // the view fills its own square; here it is only counted
    const next = async () => { if (gone || cx.dead) return; gone = true; S.done = Math.max(S.done + 1, rank.n); rank.set(S.done); if (!plan) await saveDay(S); markActivity('today').catch(() => {}); step(); }, set = { rank, next, n: 1 };
    const m = s.startsWith('s:') ? await import('./race.js') : s === 'fix' ? await import('./blunders.js') : s === 'puzzle' ? await import('./puzzles.js') : await import('./rush.js'); if (cx.dead) return;
    await swap(() => { if (used && used !== m && used.cleanup) used.cleanup(); used = m; const r = s.startsWith('s:') ? m.step(root, s.slice(2), set) : s === 'fix' ? m.render(root, null, set) : m.render(root, s === 'puzzle' ? 'rated' : s, set); scrollTo({ top: 0 }); return Promise.race([r, new Promise(f => setTimeout(f, 150))]); });
  };
  const end = async () => {
    if (used && used.cleanup) used.cleanup(); const st = await getStreak(); if (cx.dead) return; const r = Rank(N, { done: N, cls: 'xl' }), li = isLi(myId());
    await swap(() => root.replaceChildren(h('div', { class: 'tr-end' }, h('h1', null, plan ? 'You are warmed up' : 'That’s today done'), r, plan ? h('p', null, 'Now go and play.') : h('p', null, st.current > 1 ? h('span', null, h('b', { class: 'n' }, st.current), ' days in a row') : 'Come back tomorrow to start a streak.'), h('div', { class: 'row' }, ...(plan ? [h('a', { class: 'button big', href: li ? 'https://lichess.org/' : 'https://www.chess.com/play/online', target: '_blank', rel: 'noopener' }, li ? 'Play on Lichess' : 'Play on chess.com'), h('a', { class: 'button big button-empty', href: '/' }, 'Play here')] : [h('a', { class: 'button big', href: '/' }, 'Play a game'), h('a', { class: 'button big button-empty', href: '/train' }, 'More training')])))));
    play('win'); r.wave(); if (!plan) import('../saves.js').then(m => m.used('daydone'));
  };
  step();
}
