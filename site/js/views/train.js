// Hypechess — the trainer: the one habit that costs you most, your own positions to train it, and whether it works in your real games (AGPL-3.0-or-later)
import { h, s, go, prefs, kv, bus, fint } from '../util.js';
import { makeBoard, col } from '../board.js';
import { Chess } from '../chesslib.js';
import { ME, known } from '../account.js';
import { nameOf, isLi } from '../data.js';
import { myId, setMyId, loadGames } from '../blunders.js';
import { stageOf, STAGES } from '../pace.js';
import { myClock } from '../race.js';
import { HABITS, SPEEDS, SPEED, ONE, readAll, price, road, goalOf, threwAway, moments, countSpeeds, speedFor } from '../habits.js';
import { loadDay, saveDay, focusOf, setFocus, PART, WARM } from '../day.js';
import { loadField } from './mines.js';
import { loadBack, order, when } from './back.js';
import { getStreak, markActivity } from '../streak.js';
import { whoBox, photo } from '../who.js';
import { Rank, swap, calm } from '../feel.js';
import { play } from '../sound.js';

let cur = null; export function cleanup() { if (cur) { cur.dead = true; clearTimeout(cur.t); cur.stop && cur.stop(); } cur = null; }
const RUNS = { 'missed-mates': 'mates', 'free-or-trap': 'traps' }, r1 = v => (v >= 10 ? v.toFixed(0) : v >= 1 ? v.toFixed(1) : v.toFixed(2)), PC = { p: 'pawn', n: 'knight', b: 'bishop', r: 'rook', q: 'queen', k: 'king' };
const SIGN = { mine: '<path d="M12 5.500a6.800 6.800 0 1 0 0 13.600 6.800 6.800 0 0 0 0-13.600z"/><path d="M11 2h2v4h-2zM11 18.500h2v4h-2zM2 11.300h4v2H2zM18 11.300h4v2h-4zM4.600 6l1.400-1.400 2.800 2.800-1.400 1.400zM15.200 16.600l1.400-1.400 2.800 2.800-1.400 1.400zM4.600 18.600l2.800-2.800 1.400 1.400L6 20zM15.200 8l2.800-2.800 1.400 1.400-2.800 2.800z"/>', fast: '<path d="M13.4 1.8 4.8 13.6h5.3L8.8 22.2l9.9-12.9h-5.6z"/>', back: '<path d="M12 4a8 8 0 1 1-7.700 10.200l2.500-.7A5.400 5.400 0 1 0 8 8.300L10.800 11H3V3.200l3.100 3.200A8 8 0 0 1 12 4z"/>', mate: '<path d="M9 3h2.600l-.8 5h3.400l.8-5h2.600l-.8 5H20v2.500h-3.600l-.5 3H19V16h-3.500l-.8 5H12l.8-5H9.500l-.8 5H6l.8-5H4v-2.500h3.200l.5-3H5V8h3.100zm1.400 7.500-.5 3h3.300l.5-3z"/>' };
const icon = k => { const e = h('span', { class: 'ni' }); e.innerHTML = `<svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">${SIGN[k]}</svg>`; return e; };

export async function render(root, which, arg) {
  cleanup(); const cx = cur = { dead: false, t: 0, stop: null }; if (which === 'today') return today(root, cx); if (which === 'warmup') return today(root, cx, WARM);
  if (which === 'minefield' || which === 'back') { const m = await import(which === 'back' ? './back.js' : './mines.js'); if (cx.dead) return; cx.stop = m.cleanup; return m.render(root, which === 'back' ? arg : arg || 'into'); }
  const run = RUNS[which]; if (which) { if (!run && !stageOf(which)) return go('/train', true); const m = await import(run ? './rush.js' : './race.js'); if (cx.dead) return; cx.stop = m.cleanup; return m.render(root, run || which); }
  await known(); const id = myId(); if (cx.dead) return;
  const pick = h('div', { class: 'seg', hidden: true }), sub = h('p', null, id ? 'Reading your games…' : 'Made for fast chess, from your own games.'), hero = h('section', { class: 'fo' }), back = h('section', { class: 'wb', hidden: true }), lad = h('section', { class: 'la', hidden: true }), proof = h('section', { class: 'pf2', hidden: true });
  root.replaceChildren(h('div', { class: 'train t3' }, h('header', { class: 'tr-top' }, h('div', null, h('h1', null, 'Train'), sub), pick), hero, proof, back, lad, await extra()));
  if (!id) return stranger(hero, root, cx); hero.append(h('div', { class: 'fo-w' }, h('i', { class: 'wait-spin' }), h('p', null, `Reading ${nameOf(id)}’s games…`)));
  let A = null, sp = 30; try { const g = await loadGames(id, t => { if (!cx.dead) sub.textContent = t; }); if (cx.dead) return; sp = speedFor(g); const n = countSpeeds(g), have = SPEEDS.filter(k => n[k] >= 20 || k === sp);
    if (have.length > 1) { pick.hidden = false; pick.replaceChildren(...have.map(k => h('button', { type: 'button', 'aria-pressed': String(k === sp), onclick: () => { if (k === sp) return; prefs.set('trainAt', k); if (k < 180) prefs.set('raceBase', k); kv.del('day').then(() => render(root)); } }, SPEED[k]))); }
    A = await readAll(id, g, sp, { stop: () => cx.dead }); } catch (e) { if (!cx.dead) { sub.textContent = 'Could not get your games. The training works without them.'; stranger(hero, root, cx, true); } return; } if (cx.dead) return;
  if (A.list.length < 20) { sub.textContent = A.list.length ? `${nameOf(id)} has ${A.list.length} rated ${ONE[sp]} games in the last months. From 20 on, this page is made from them.` : `${nameOf(id)} has no rated games in the last months.`; return stranger(hero, root, cx, true); }
  const now = Math.round(A.list.slice(0, 12).reduce((a, x) => a + (x.g.r || 0), 0) / Math.min(12, A.list.length)), goal = goalOf(now, sp), P = price(A, { to: 400, goal }), f = await focusOf(P, sp), W = threwAway(A), B = await loadBack(); if (cx.dead) return;
  sub.replaceChildren('Made from ', h('b', null, fint(A.list.length)), ` ${ONE[sp]} games of `, h('b', null, nameOf(id)), '.');
  focus(hero, { A, P, f, W, goal, now, root, cx, sp }); drawProof(proof, A, P, f, goal); drawBack(back, W, B, id); ladder(lad, P, f, goal, root, sp);
  if (sp < 180) myClock(sp).catch(() => {}); // the races use your real speed
}

// ---------- the week's habit: a real moment of it on the board, and today's three parts ----------
async function focus(el, { A, P, f, W, goal, now, root, cx, sp }) {
  const x = P.list.find(q => q.k === f.k), day = await loadDay(P, f, W.length > 0, sp), st = await getStreak(); if (cx.dead) return; const H = HABITS[f.k], over = day.done >= day.parts.length, wk = Array.from({ length: 7 }, (_, i) => { const d = new Date(f.at + i * 864e5), key = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; return h('i', { class: f.done.includes(key) ? 'on' : d.toDateString() === new Date().toDateString() ? 'now' : '', title: d.toLocaleDateString('en-GB', { weekday: 'long' }) }, d.toLocaleDateString('en-GB', { weekday: 'narrow' })); });
  const NUM = { open: () => [`${((A.list.slice(0, 300).reduce((a, { g }) => a + (parseInt(g.tc, 10) - (g.clk[g.c === 'w' ? 14 : 15] ?? parseInt(g.tc, 10))), 0)) / Math.min(300, A.list.length)).toFixed(1)}s`, 'for your first eight moves'], quit: () => [`${x.times}`, `times in ${P.n} games`], won: () => ['', ''] }, [big, unit] = NUM[f.k] ? NUM[f.k]() : [r1(x.n), x.n >= .3 ? 'times a game' : 'a game'];
  const parts = h('ol', { class: 'fo-p' }, ...day.parts.map((p, i) => h('li', { class: i < day.done ? 'on' : i === day.done ? 'now' : '' }, icon(PART[p][1]), h('span', null, PART[p][0])))), art = h('div', { class: 'fo-b' });
  el.replaceChildren(art, h('div', { class: 'fo-t' }, h('div', { class: 'fo-wk' }, h('span', null, 'This week'), h('div', { class: 'fo-d' }, ...wk)), h('h2', null, H.say),
    h('div', { class: 'fo-n' }, big ? h('div', null, h('b', { class: 'n' }, big), h('span', null, unit)) : '', !NUM[f.k] ? h('div', null, h('b', { class: 'n dim' }, r1(x.gn)), h('span', null, `for players rated ${goal}`)) : '', x.pts > 2 ? h('div', { class: 'up' }, h('b', { class: 'n' }, '+' + x.pts), h('span', null, 'rating points in it for you')) : ''),
    parts, h('div', { class: 'row fo-go' }, h('a', { class: 'button big', href: '/train/today' }, over ? 'Go again' : day.done ? 'Carry on' : 'Start today’s training'), st.current > 1 ? h('span', null, h('b', { class: 'n' }, st.current), ' days in a row') : h('span', null, over ? 'Done for today. Now play.' : 'About five minutes'))));
  show(art, A, f.k, cx);
}
// real moments, one after another: what you did, and what they did with it
function show(el, A, k, cx) {
  const L = (moments(A, k, 40).length ? moments(A, k, 40) : moments(A, 'into', 40)).filter(m => m.cost >= .08).slice(0, 8), b = h('div', { class: 'cg-board-el' }), cap = h('p'); el.replaceChildren(h('div', { class: 'fo-bb' }, b), cap); if (!L.length) return; let cg = null, i = 0;
  const wait = (ms, fn) => { cx.t = setTimeout(() => { if (!cx.dead && el.isConnected) fn(); }, ms); };
  const one = () => {
    const m = L[i++ % L.length], g = m.g, ch = new Chess(); let last = null; try { for (let j = 0; j < m.ply; j++) last = ch.move(g.san[j]); } catch (e) { return; } const side = ch.turn(), fen = ch.fen(), set = { fen, orientation: col(side), lastMove: last ? [last.from, last.to] : undefined, drawable: { autoShapes: [] }, animation: { enabled: false } };
    if (!cg) cg = makeBoard(b, { ...set, viewOnly: true, coordinates: false }); else cg.set(set); const t = g.clk[m.ply - 2]; cap.replaceChildren(h('b', null, g.opp), ` ${when(g.end)}`, t != null ? h('span', { class: 'n' }, `${t.toFixed(t < 10 ? 1 : 0)}s`) : '');
    wait(calm() ? 100 : 900, () => { let a; try { a = ch.move(g.san[m.ply]); } catch (e) { return; } cg.set({ fen: ch.fen(), lastMove: [a.from, a.to], animation: { enabled: true, duration: 190 } }); cap.replaceChildren('You: ', h('b', null, a.san), t != null ? h('span', { class: 'n' }, `${t.toFixed(t < 10 ? 1 : 0)}s`) : '');
      wait(900, () => { const r = g.san[m.ply + 1]; let c = null; if (r) try { c = ch.move(r); } catch (e) { /* the game ended here */ } if (c) cg.set({ fen: ch.fen(), lastMove: [c.from, c.to], drawable: { autoShapes: c.captured ? [{ orig: c.from, dest: c.to, brush: 'red' }] : [] } }); cap.replaceChildren(c ? (c.captured ? `${g.opp} takes the ${PC[c.captured]}` : c.san.endsWith('#') ? `${g.opp}: mate` : `${g.opp}: ${c.san}`) : 'The end'); if (!calm()) wait(2400, one); }); }); };
  one();
}

// ---------- does it work? the habit in your real games ----------
function drawProof(el, A, P, f, goal) {
  const R = road(A, f.k, A.list.length >= 800 ? 50 : 25, 20), x = P.list.find(q => q.k === f.k); if (R.length < 3 || HABITS[f.k].per !== 'a game') { el.hidden = true; return; } const since = A.list.filter(({ g }) => g.end * 1000 > f.start), n = since.length, rate = n ? since.reduce((a, q) => a + q.x.n[Object.keys(HABITS).indexOf(f.k)], 0) / n : 0;
  const W0 = 1000, H0 = 104, mx = Math.max(x.gn * 1.25, ...R.map(r => r.n)) * 1.1, X = i => 30 + i * (W0 - 60) / Math.max(1, R.length - 1), Y = v => H0 - 14 - (H0 - 30) * v / mx, tip = h('span', { class: 'prf-t' }), plain = () => { tip.replaceChildren(n >= 5 ? h('span', null, 'Since you started: ', h('b', { class: 'n ' + (rate < f.was ? 'good' : '') }, r1(rate)), ` a game over ${n} game${n === 1 ? '' : 's'}. Before: `, h('b', { class: 'n' }, r1(f.was)), n < 60 ? '. After about 100 games it is clear.' : '.') : 'Play your normal games. They are read here by themselves, and this line shows whether the training works.'); };
  const pic = s('svg', { viewBox: `0 0 ${W0} ${H0}`, role: 'img', 'aria-label': `${HABITS[f.k].name} per game, oldest to newest: ${R.map(r => r.n.toFixed(2)).join(', ')}` }, s('line', { class: 'g', x1: 0, x2: W0, y1: Y(x.gn), y2: Y(x.gn) }), s('polyline', { class: 'l', points: R.map((r, i) => `${X(i)},${Y(r.n)}`).join(' ') }), ...R.map((r, i) => { const q = s('rect', { class: r.from * 1000 > f.start ? 'd new' : 'd', x: X(i) - 6, y: Y(r.n) - 6, width: 12, height: 12, rx: 1.5 }); const z = s('rect', { class: 'z', x: X(i) - (W0 - 60) / R.length / 2, y: 0, width: (W0 - 60) / R.length, height: H0 }); z.addEventListener('pointerenter', () => { tip.replaceChildren(h('b', { class: 'n' }, r.n.toFixed(2)), ` a game, ${new Date(r.from * 1000).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' })} to ${new Date(r.to * 1000).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' })}`); }); return s('g', null, q, z); }));
  pic.addEventListener('pointerleave', plain); plain(); el.hidden = false; el.replaceChildren(h('div', { class: 't3-h' }, h('h2', null, 'In your real games'), h('span', null, `${HABITS[f.k].name}, per game. The line is a ${goal} player.`)), pic, tip);
}

// ---------- games to win back ----------
function drawBack(el, W, B, id) {
  if (!W.length) return; const won = W.filter(q => B[q.g.id] && B[q.g.id].w).length, L = order(W, B).slice(0, 8); el.hidden = false;
  el.replaceChildren(h('div', { class: 't3-h' }, h('h2', null, 'You were winning these'), h('span', null, won ? [h('b', { class: 'n' }, won), ` of ${W.length} won back`] : 'Take over from the moment it was still yours.')), h('div', { class: 'wb-l' }, ...L.map(q => { const o = B[q.g.id] || {}; return h('a', { class: 'wb-c' + (o.w ? ' won' : ''), href: '/train/back/' + encodeURIComponent(q.g.id) }, photo((isLi(id) ? 'li:' : '') + q.g.opp, '', q.g.opp), h('span', { class: 'wb-n' }, h('b', null, q.g.opp), h('i', null, `${q.g.or || ''}, ${when(q.g.end)}`)), h('span', { class: 'wb-q' }, h('b', { class: 'n' }, Math.min(99, Math.round(q.p * 100)) + '%'), h('i', null, o.w ? 'won back' : o.n ? `${o.n} tr${o.n === 1 ? 'y' : 'ies'}` : 'to win'))); })));
}

// ---------- everything that costs you points, the dearest first ----------
function ladder(el, P, f, goal, root, sp) {
  const L = P.list.filter(x => x.pts >= 3), ok = P.list.filter(x => x.pts < 3), sum = L.reduce((a, x) => a + x.pts, 0), LINK = { into: '/train/minefield', hang: '/train/minefield/hang', mated: '/train/minefield/mated', free: '/train/minefield/free', long: '/train/minefield/long', open: sp < 180 ? '/train/opening' : '', won: sp < 180 ? '/train/winning' : '/train/back', quit: '/train/back' };
  el.hidden = false; el.replaceChildren(h('div', { class: 't3-h' }, h('h2', null, `What keeps you from ${goal}`), h('span', null, L.length ? [`Your last ${P.n} games against players rated ${goal}. Together about `, h('b', { class: 'n' }, sum), ' points.'] : `Nothing here costs you more than it costs a ${goal}.`)),
    h('div', { class: 'la-l' }, ...L.map(x => h('div', { class: 'la-r' + (x.k === f.k ? ' on' : '') }, h('div', { class: 'la-n' }, h('b', null, HABITS[x.k].name), h('span', null, HABITS[x.k].per ? `${r1(x.n)} a game. A ${goal}: ${r1(x.gn)}` : { open: 'Too many seconds on the first eight moves', long: `${r1(x.n)} long thinks a game. A ${goal}: ${r1(x.gn)}`, won: 'A rook up, and the clock still runs out', quit: `${x.times} times in ${P.n} games` }[x.k])), h('div', { class: 'la-q', 'aria-hidden': 'true' }, ...Array.from({ length: Math.min(14, Math.max(1, Math.round(x.pts / 4))) }, () => h('i'))), h('b', { class: 'n la-p' }, x.pts, h('small', null, 'points')), x.k === f.k ? h('span', { class: 'la-t' }, 'This week') : h('button', { class: 'linkish', type: 'button', onclick: async () => { await setFocus(P, sp, x.k); render(root); scrollTo({ top: 0, behavior: calm() ? 'auto' : 'smooth' }); } }, 'Make it this week’s'), LINK[x.k] ? h('a', { class: 'button small' + (x.k === f.k ? '' : ' button-empty'), href: LINK[x.k] }, 'Train') : h('span')))),
    ok.length ? h('p', { class: 'la-ok' }, h('b', null, 'Fine already: '), ok.map(x => HABITS[x.k].name.toLowerCase()).join(', ') + '.') : '');
}

// ---------- nobody's games yet ----------
function stranger(el, root, cx, quiet = false) {
  const art = h('div', { class: 'fo-b' }); el.replaceChildren(art, h('div', { class: 'fo-t' }, h('h2', null, 'Stop giving pieces away.'), h('p', { class: 'fo-s' }, 'Below 2000, players put a piece where it is simply taken in two of every three 30-second games. Measured on 176,000 games.'), h('div', { class: 'row fo-go' }, h('a', { class: 'button big', href: '/train/minefield' }, 'Try the Minefield'), h('span', null, 'One minute, no account')), quiet ? '' : h('div', { class: 'fo-a' }, h('h3', null, 'Or make it from your own games'), whoBox({ big: true, pick: x => { setMyId(x); render(root); } }))));
  fetch('/data/mines.json').then(r => r.json()).then(D => { if (cx.dead) return; const L = D.filter(d => d[4] === 'i'), b = h('div', { class: 'cg-board-el' }), cap = h('p'); art.replaceChildren(h('div', { class: 'fo-bb' }, b), cap); let cg = null, i = Math.floor(Math.random() * L.length); const wait = (ms, fn) => { cx.t = setTimeout(() => { if (!cx.dead && art.isConnected) fn(); }, ms); };
    const one = async () => { const { risk } = await import('../tactics.js'), [f, u, p, r] = L[i++ % L.length], ch = new Chess(f + ' 0 1'); ch.move({ from: u.slice(0, 2), to: u.slice(2, 4), promotion: u[4] || 'q' }); const side = ch.turn(), set = { fen: ch.fen(), orientation: col(side), lastMove: [u.slice(0, 2), u.slice(2, 4)], drawable: { autoShapes: [] }, animation: { enabled: false } }; if (!cg) cg = makeBoard(b, { ...set, viewOnly: true, coordinates: false }); else cg.set(set); cap.textContent = `A player rated ${r}`; const q = risk(ch.fen(), p);
      wait(1000, () => { const m = ch.move({ from: p.slice(0, 2), to: p.slice(2, 4), promotion: p[4] || 'q' }); cg.set({ fen: ch.fen(), lastMove: [m.from, m.to], animation: { enabled: true, duration: 190 } }); cap.replaceChildren('plays ', h('b', null, m.san)); wait(1000, () => { if (q.by) { const c = ch.move({ from: q.by.from, to: q.by.to, promotion: 'q' }); cg.set({ fen: ch.fen(), lastMove: [c.from, c.to], drawable: { autoShapes: [{ orig: c.from, dest: c.to, brush: 'red' }] } }); cap.replaceChildren('and loses the ', h('b', null, PC[c.captured] || 'piece')); } if (!calm()) wait(2200, one); }); }); }; one(); }).catch(() => {});
}
// ---------- the rest: train any part whenever you like ----------
async function extra() {
  const [M, F] = await Promise.all([kv.get('modes', {}), loadField()]), last = F.runs.at(-1), row = (href, t, sub) => h('a', { href }, h('b', null, t), h('span', null, sub));
  return h('section', { class: 'mo2' }, h('div', { class: 't3-h' }, h('h2', null, 'Train anything')), h('div', { class: 'mo2-l' }, row('/train/minefield', 'Minefield', last ? `Last time ${last.safe} of ${last.n} safe` : 'Your own positions, some of them blunders'), row('/blunders', 'Your blunders', 'One by one, until you find the right move'), row('/train/opening', 'Opening sprint', 'Your own first eight moves, fast'), row('/train/minefield/long', 'No thinking', 'The moves you froze on, against a short clock'), row('/train/missed-mates', 'Missed mates', M.mates && M.mates.best ? `Best ${M.mates.best} in a minute` : 'Mate in one, one minute'), row('/train/free-or-trap', 'Free or trap', M.traps && M.traps.best ? `Best ${M.traps.best} in a minute` : 'Take it, or leave it'), row('/train/answers', 'Reactions', 'They take, check or attack: answer at once'), row('/train/winning', 'Winning positions', 'A rook up: finish it on the clock'), row('/train/scramble', 'Time scramble', 'Five seconds left'), row('/puzzles', 'Puzzles', 'Picked for your level'), row('/train/warmup', 'Warm-up', 'Two minutes before your first game'), row('/learn', 'Guides', 'Premoves, flagging, endgames')));
}

// ---------- today's training: three parts, one after another ----------
async function today(root, cx, plan = null) {
  await known(); let S = plan ? { parts: plan, done: 0 } : await loadDay(); if (!plan && !S.parts.length) return go('/train', true); if (cx.dead) return;
  if (!plan && (await kv.get('day', null)) == null && myId()) { try { const G = await loadGames(myId()), sp = speedFor(G), A = await readAll(myId(), G, sp, { stop: () => cx.dead }), now = A.list.length ? A.list[0].g.r : 1500; if (A.list.length >= 20) { const P = price(A, { to: 400, goal: goalOf(now, sp) }), f = await focusOf(P, sp); S = await loadDay(P, f, threwAway(A).length > 0, sp); } } catch (e) { /* the standard plan */ } if (cx.dead) return; }
  if (S.done >= S.parts.length) S = { ...S, done: 0, again: true }; const N = S.parts.length, rank = Rank(N, { done: S.done, cls: 'xl t3-r', icons: S.parts.map(p => icon(PART[p][1])) }); let used = null; cx.stop = () => used && used.cleanup && used.cleanup();
  const part = async () => {
    if (cx.dead) return; if (S.done >= N) return end(); const p = S.parts[S.done]; let gone = false; const next = async () => { if (gone || cx.dead) return; gone = true; S.done++; rank.set(S.done); if (!plan && !S.again) await saveDay(S); markActivity('today').catch(() => {}); part(); }, set = { rank, head: rank, next, n: 1 };
    const m = p.startsWith('mines:') ? await import('./mines.js') : p === 'back' ? await import('./back.js') : p === 'mates' ? await import('./rush.js') : await import('./race.js'); if (cx.dead) return;
    await swap(() => { if (used && used !== m && used.cleanup) used.cleanup(); used = m; const r = p.startsWith('mines:') ? m.render(root, p.slice(6), set) : p === 'back' ? m.render(root, null, set) : p === 'mates' ? m.render(root, 'mates', set) : m.step(root, p.slice(2), set); scrollTo({ top: 0 }); return Promise.race([r, new Promise(f => setTimeout(f, 150))]); });
  };
  const end = async () => {
    if (used && used.cleanup) used.cleanup(); const st = await getStreak(), f = await kv.get('focus', null); if (cx.dead) return; const r = Rank(N, { done: N, cls: 'xl t3-r', icons: S.parts.map(p => icon(PART[p][1])) }), li = isLi(myId());
    await swap(() => root.replaceChildren(h('div', { class: 'tr-end' }, h('h1', null, plan ? 'You are warmed up' : 'That’s today done'), r, h('p', null, plan ? 'Now go and play.' : f && HABITS[f.k] ? h('span', null, 'Now play your games. The Train page reads them and shows whether ', h('b', null, HABITS[f.k].name.toLowerCase()), ' get fewer.') : 'Come back tomorrow.'), st.current > 1 ? h('p', { class: 'muted' }, h('b', { class: 'n' }, st.current), ' days in a row') : '', h('div', { class: 'row' }, myId() ? h('a', { class: 'button big', href: li ? 'https://lichess.org/' : 'https://www.chess.com/play/online', target: '_blank', rel: 'noopener' }, li ? 'Play on Lichess' : 'Play on chess.com') : h('a', { class: 'button big', href: '/' }, 'Play a game'), h('a', { class: 'button big button-empty', href: '/train' }, 'Train')))));
    play('win'); r.wave(); bus.emit('did', 'train');
  };
  part();
}
