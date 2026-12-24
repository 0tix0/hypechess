// Hypechess — Train: today's eight squares, your own mistakes, speed drills and puzzles, and whether it is working (AGPL-3.0-or-later)
import { h, go, prefs } from '../util.js';
import { makeBoard, col } from '../board.js';
import { ME, loadMe } from '../account.js';
import { isLi, nameOf } from '../data.js';
import { myId, setMyId, loadBox, loadGames, pickCard, findBlunders, groupOf, GROUPS, WHY } from '../blunders.js';
import { DRILLS, SPOT, loadRuns, slowest, fromGames } from '../drills.js';
import { loadDay, saveDay, SQUARES } from '../day.js';
import { getStreak, markActivity } from '../streak.js';
import { whoBox } from '../who.js';
import { Rank, land, swap } from '../feel.js';
import { play } from '../sound.js';
import { leakBox } from './leaks.js';
import { navIcon } from '../icons.js';
import { is30 } from '../leaks.js';

let cur = null;
export function cleanup() { if (cur) { cur.dead = true; cur.stop && cur.stop(); } cur = null; }
const mini = (fen, side, last) => { const el = h('div', { class: 'cg-board-el' }); requestAnimationFrame(() => el.isConnected && makeBoard(el, { fen, orientation: col(side), lastMove: last, viewOnly: true, coordinates: false, animation: { enabled: false } })); return h('div', { class: 'tb' }, el); };

export async function render(root, which) {
  cleanup(); const cx = cur = { dead: false, stop: null }; if (which === 'today') return today(root, cx); if (which) return go('/train', true);
  await (ME.ready || loadMe()); const id = myId(), [day, st, D, B] = await Promise.all([loadDay(), getStreak(), loadRuns(), loadBox(id)]); if (cx.dead) return;

  // ---------- today ----------
  const over = day.done >= SQUARES, rank = Rank(SQUARES, { done: day.done, cls: 'xl', icons: day.steps.map(s => { const i = navIcon(s === 'fix' ? 'blunders' : s === 'puzzle' ? 'puzzles' : 'bullet'); i.title = s === 'fix' ? 'One of your blunders' : s === 'puzzle' ? 'A puzzle' : DRILLS[s.slice(2)].name; return i; }) });
  const head = h('section', { class: 'tr-day' }, h('div', { class: 'tr-dh' }, h('h1', null, over ? 'Done for today' : 'Today'), st.current > 1 ? h('span', { class: 'tr-st' }, h('b', { class: 'n' }, st.current), 'days in a row') : ''), rank,
    h('a', { class: 'button big' + (over ? ' button-empty' : ''), href: '/train/today' }, over ? 'Go again' : day.done ? 'Carry on' : 'Start'));

  // ---------- your own mistakes: the next one, on a board ----------
  const fix = h('section', { class: 'tr-fix' });
  const drawFix = () => {
    const c = pickCard(B), n = B.cards.filter(x => !x.due || x.due <= Date.now()).length, done = B.cards.filter(x => x.box > 0).length;
    if (!id) return fix.replaceChildren(h('div', { class: 'tr-ask' }, h('h2', null, 'Train on your own games'), h('p', { class: 'muted' }, 'Every piece you hung and every mate you missed comes back until you find it.'), whoBox({ big: true, pick: async x => { setMyId(x); go('/blunders'); } })));
    if (!c) return fix.replaceChildren(h('a', { class: 'tr-big tile', href: '/blunders' }, mini('8/8/8/8/8/8/8/8 w - - 0 1', 'w'), h('div', { class: 'tr-t' }, h('h2', null, 'Your blunders'), h('p', null, B.cards.length ? 'All of them are fixed for now.' : `Find them in ${nameOf(id)}'s newest games.`), h('span', { class: 'button' }, B.cards.length ? 'Look for more' : 'Find them'))));
    const g = B.games[c.gid], by = {}; for (const x of B.cards) (by[x.why] ||= [0, 0])[x.box > 0 ? 1 : 0]++;
    const kinds = Object.entries(by).sort((a, b) => b[1][0] + b[1][1] - a[1][0] - a[1][1]).slice(0, 4), mx = Math.max(...kinds.map(([, [a, b]]) => a + b));
    fix.replaceChildren(h('a', { class: 'tr-big tile', href: '/blunders' }, mini(c.at, c.at.split(' ')[1], c.lead && c.lead.m.length ? [c.lead.m.at(-1).slice(0, 2), c.lead.m.at(-1).slice(2, 4)] : undefined),
      h('div', { class: 'tr-t' }, h('h2', null, 'Your blunders'), h('p', null, 'You played ', h('b', null, c.san), g ? ` against ${g.opp}.` : '.', ' What was better?'),
        h('div', { class: 'tr-ks' }, ...kinds.map(([k, [a, b]]) => h('div', null, h('span', null, WHY[k]), h('i', { style: `--w:${(100 * (a + b) / mx).toFixed(1)}%;--d:${(100 * b / (a + b)).toFixed(1)}%` }), h('b', { class: 'n' }, a + b)))),
        h('span', { class: 'button' }, n ? 'Fix them' : 'Practise'), h('small', null, `${n} waiting, ${done} fixed`))));
  };
  drawFix();

  // ---------- speed drills ----------
  const FIRST = ['dodge', 'premove', 'opening', 'finish', 'scramble'], MORE = ['hang', 'check', 'retake', 'flow', 'mouse'];
  const drill = k => { const d = DRILLS[k], o = D[k], sp = o && SPOT[k] && slowest(o.tags), v = o && o.best, lo = o ? Math.min(...o.runs.map(r => r.v)) : 0, hi = o ? Math.max(...o.runs.map(r => r.v)) : 0;
    return h('a', { class: 'tile dt', href: '/bullet/' + k }, h('b', null, d.name), h('p', null, sp ? `Slowest: ${SPOT[k](sp.tag)}` : d.short || d.line),
      h('div', { class: 'dt-f' }, v == null ? h('em', null, 'New') : h('span', { class: 'dt-n' }, h('b', { class: 'n' }, d.low ? v.toFixed(1) : Math.round(v)), d.low ? (k === 'finish' ? 's a mate' : 's') : d.unit), o && o.runs.length > 1 ? h('span', { class: 'dt-r' }, ...o.runs.slice(-8).map(r => { const q = hi === lo ? .7 : (r.v - lo) / (hi - lo); return h('i', { style: `height:${Math.round(25 + 75 * (d.low ? 1 - q : q))}%` }); })) : '')); };
  const more = h('div', { class: 'dts' }, ...MORE.map(drill)), open = prefs.get('moreDrills', false); more.hidden = !open;
  const tog = h('button', { class: 'linkish', onclick: () => { more.hidden = !more.hidden; prefs.set('moreDrills', !more.hidden); tog.textContent = more.hidden ? 'More drills' : 'Fewer drills'; if (!more.hidden) land(more.children); } }, open ? 'Fewer drills' : 'More drills');
  const speed = h('section', null, h('div', { class: 'tr-h' }, h('h2', null, 'Speed'), tog), h('div', { class: 'dts' }, ...FIRST.map(drill)), more);

  // ---------- is it working: the same skills in your real games ----------
  const real = h('section', { class: 'tr-real', hidden: true }), leaks = h('section', { class: 'box lk-box', hidden: true });

  // ---------- puzzles ----------
  const pz = h('section', { class: 'tr-pz' }, h('a', { class: 'tr-big tile', href: '/puzzles' }, mini('8/8/8/8/8/8/8/8 w - - 0 1', 'w'), h('div', { class: 'tr-t' }, h('h2', null, 'Puzzles'), h('p', null, ' '))));
  import('./puzzles.js').then(m => m.peekPuzzle()).then(p => { if (!p || cx.dead) return pz.remove(); pz.replaceChildren(h('a', { class: 'tr-big tile', href: '/puzzles' }, mini(p.fen, p.side, p.last), h('div', { class: 'tr-t' }, h('h2', null, 'Puzzles'), h('p', null, `${p.side === 'w' ? 'White' : 'Black'} to move. Picked for your level.`), h('div', { class: 'tr-pr' }, h('b', { class: 'n' }, p.mine), h('span', null, 'your puzzle rating')), h('span', { class: 'button' }, 'Solve it')))); }).catch(() => pz.remove());

  const keep = ME.user && ME.user.guest && (day.done || Object.values(B.cards).some(c => c.n)) ? h('p', { class: 'tr-keep' }, 'This is only saved in this browser. ', h('a', { href: '/signup?next=/train' }, 'Create an account'), ' and it follows you everywhere.') : '';
  root.replaceChildren(h('div', { class: 'train' }, head, keep, h('div', { class: 'tr-two' }, fix, pz), leaks, speed, real));
  if (!id) return;
  try {
    const games = await loadGames(id); if (cx.dead) return; const F = fromGames(games, B, groupOf);
    if (F && Object.keys(F.out).length > 1) { real.hidden = false; real.replaceChildren(h('div', { class: 'tr-h' }, h('h2', null, 'Is it working?'), h('span', null, `Your last ${F.n} games at ${GROUPS[F.group].name}, against the ones before`)),
      h('div', { class: 'tr-nums' }, ...Object.values(F.out).map(x => h('div', null, h('b', { class: 'n' }, x.v), h('span', null, x.t), x.was ? h('em', { class: x.good ? 'good' : 'bad' }, `was ${x.was}`) : h('em', null, 'no change'))))); }
    // nothing to fix yet: look for the first few while they read this page
    if (!B.cards.length && games.length) { const n = {}; for (const g of games) { const k = groupOf(g.tc); n[k] = (n[k] || 0) + 1; } const gr = Object.keys(n).sort((a, b) => n[b] - n[a])[0]; await findBlunders(id, B, games, gr, { want: 6, maxGames: 24, stop: () => cx.dead, onCard: () => { if (!cx.dead && B.cards.length % 3 === 1) drawFix(); } }); if (cx.dead) return; drawFix(); }
    if (games.filter(is30).length >= 20) { leaks.hidden = false; leakBox(leaks, cx).catch(e => console.error(e)); }
  } catch (e) { /* no connection: training works without it */ }
}

// ---------- today's training: one square after another, each on its own page of the same board ----------
async function today(root, cx) {
  await (ME.ready || loadMe()); let S = await loadDay(); if (cx.dead) return; if (S.done >= SQUARES) S = { ...S, done: 0, again: true };
  const rank = Rank(SQUARES, { done: S.done }); let used = null; cx.stop = () => used && used.cleanup && used.cleanup();
  const step = async () => {
    if (cx.dead) return; if (S.done >= SQUARES) return end(); const s = S.steps[S.done]; let gone = false;
    // the view fills its own square; here it is only counted
    const next = async () => { if (gone || cx.dead) return; gone = true; S.done = Math.max(S.done + 1, rank.n); rank.set(S.done); await saveDay(S); markActivity('today').catch(() => {}); step(); }, set = { rank, next, n: 1 };
    const m = s.startsWith('d:') ? await import('./bullet.js') : s === 'fix' ? await import('./blunders.js') : await import('./puzzles.js'); if (cx.dead) return;
    await swap(() => { if (used && used !== m && used.cleanup) used.cleanup(); used = m; const r = s.startsWith('d:') ? m.step(root, s.slice(2), set) : s === 'fix' ? m.render(root, null, set) : m.render(root, 'rated', set); return Promise.race([r, new Promise(f => setTimeout(f, 150))]); });
  };
  const end = async () => {
    if (used && used.cleanup) used.cleanup(); const st = await getStreak(); if (cx.dead) return; const r = Rank(SQUARES, { done: SQUARES, cls: 'xl' });
    await swap(() => root.replaceChildren(h('div', { class: 'tr-end' }, h('h1', null, 'That’s today done'), r, h('p', null, st.current > 1 ? h('span', null, h('b', { class: 'n' }, st.current), ' days in a row') : 'Come back tomorrow to start a run.'), h('div', { class: 'row' }, h('a', { class: 'button big', href: '/' }, 'Play a game'), h('a', { class: 'button big button-empty', href: '/train' }, 'More training')))));
    play('win'); r.wave(); import('../saves.js').then(m => m.used('daydone'));
  };
  step();
}
