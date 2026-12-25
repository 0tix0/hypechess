// Hypechess — what costs you points: your habits next to players of your goal, the dearest first, and how each one went over time (AGPL-3.0-or-later)
import { h, s, prefs, fint } from '../util.js';
import { myId, setMyId, whoBox } from '../who.js';
import { nameOf } from '../data.js';
import { loadGames } from '../blunders.js';
import { HABITS, FAST, SPEEDS, SPEED, ONE, readAll, price, road, goalOf, countSpeeds, speedFor } from '../habits.js';

let cur = null; export function cleanup() { if (cur) cur.dead = true; cur = null; }
const r1 = v => (v >= 10 ? v.toFixed(0) : v >= 1 ? v.toFixed(1) : v.toFixed(2)), date = t => new Date(t * 1000).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' });
const NAME = { into: 'Pieces you put where they get taken', hang: 'Pieces you leave hanging', mated: 'Mates you allow', free: 'Free pieces you miss', open: 'Slow first eight moves', long: 'Long thinks', won: 'Slow play when you are winning', quit: 'Resigning too early' };

export async function render(root) {
  cleanup(); const cx = cur = { dead: false }, id = myId(), sub = h('p', { class: 'cp-s' }, id ? 'Getting your games…' : ''), pick = h('div', { class: 'seg', hidden: true }), body = h('div', { class: 'cp-b' });
  root.replaceChildren(h('div', { class: 'cp' }, h('header', null, h('div', null, h('h1', null, 'What costs you points'), sub), pick), body));
  if (!id) return body.replaceChildren(h('div', { class: 'cp-w' }, whoBox({ big: true, focus: true, hint: 'Free, and no account. Only your name, never a password.', pick: x => { setMyId(x); render(root); } })));
  body.append(h('i', { class: 'wait-spin' })); let A, sp; const fail = (...t) => { sub.textContent = ''; body.replaceChildren(h('p', { class: 'cp-s' }, ...t), h('p', null, h('a', { class: 'button big', href: '/train' }, 'Train anyway'))); };
  try { const G = await loadGames(id, t => { if (!cx.dead) sub.textContent = t; }); if (cx.dead) return; sp = speedFor(G); const n = countSpeeds(G), have = (FAST.includes(sp) ? FAST : SPEEDS).filter(k => n[k] >= 20 || k === sp); if (have.length > 1) { pick.hidden = false; pick.replaceChildren(...have.map(k => h('button', { type: 'button', 'aria-pressed': String(k === sp), onclick: () => { if (k === sp) return; prefs.set('trainAt', k); if (k < 180) prefs.set('raceBase', k); render(root); } }, SPEED[k]))); } A = await readAll(id, G, sp, { stop: () => cx.dead }); } catch (e) { if (!cx.dead) fail('Your games could not be loaded. ' + (e.message || '')); return; } if (cx.dead) return;
  if (A.list.length < 20) return fail(`${nameOf(id)} has ${A.list.length ? 'only ' + A.list.length : 'no'} rated ${ONE[sp]} games in the last months. From 20 on, this page can say something.`);
  const now = Math.round(A.list.slice(0, 12).reduce((a, x) => a + (x.g.r || 0), 0) / Math.min(12, A.list.length)), goal = goalOf(now, sp), P = price(A, { to: 400, goal }), L = P.list.filter(x => x.pts >= 3), ok = P.list.filter(x => x.pts < 3), sum = L.reduce((a, x) => a + x.pts, 0), top = L.length ? L[0].pts : 1;
  sub.replaceChildren(`The last ${fint(P.n)} ${ONE[sp]} games of `, h('b', null, nameOf(id)), `, next to players rated ${goal}.`);
  const LINE = { open: () => `You use more of your clock on them than players rated ${goal}`, won: () => 'A rook up or more, and the clock keeps running', quit: x => `${x.times} times in ${P.n} games you could still have won`, long: x => `${r1(x.n)} a game. Players rated ${goal}: ${r1(x.gn)}` }, chart = h('div', { class: 'cp-c' }), rows = L.map(x => { const b = h('button', { type: 'button', class: 'cp-r', 'aria-pressed': 'false', onclick: () => open(x, b) }, h('b', { class: 'n' }, x.pts), h('span', { class: 'cp-n' }, h('b', null, NAME[x.k]), h('small', null, (LINE[x.k] || (y => `${r1(y.n)} a game. Players rated ${goal}: ${r1(y.gn)}`))(x))), h('i', { class: 'cp-m', 'aria-hidden': 'true' }, h('i', { style: `width:${Math.max(4, 100 * x.pts / top)}%` }))); return b; });
  function open(x, b) { rows.forEach(r => r.setAttribute('aria-pressed', String(r === b))); drawRoad(chart, A, x, goal); }
  body.replaceChildren(L.length ? h('p', { class: 'cp-t' }, h('b', { class: 'n' }, sum), h('span', null, `rating points are in ${L.length === 1 ? 'this' : `these ${['', '', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight'][L.length]}`}`)) : h('p', { class: 'cp-s' }, `Nothing here costs you more than it costs players rated ${goal}.`), h('div', { class: 'cp-l' }, ...rows), chart,
    ok.length && L.length ? h('p', { class: 'cp-s' }, h('b', null, 'Fine already: '), ok.map(x => HABITS[x.k].name.toLowerCase()).join(', ') + '.') : '', h('p', { class: 'cp-go' }, h('a', { class: 'button big', href: '/train' }, 'Train on your own positions'), h('a', { href: '/research/mistakes-by-rating' }, 'What better players do less often')));
  if (L.length) open(L[0], rows[0]);
}
// one habit over your games: each point is a stretch of games, the line is what players of your goal do
function drawRoad(el, A, x, goal) {
  const R = road(A, x.k, A.list.length >= 800 ? 50 : 25, 20); if (R.length < 3 || HABITS[x.k].per !== 'a game') return el.replaceChildren();
  const W = 1000, H = 150, mx = Math.max(x.gn * 1.25, ...R.map(r => r.n)) * 1.12, X = i => 8 + i * (W - 16) / Math.max(1, R.length - 1), Y = v => H - 10 - (H - 24) * v / mx, tip = h('p', { class: 'cp-s' }), plain = () => tip.replaceChildren(`From ${date(R[0].from)} to today, per game. The dashed line is a player rated ${goal}.`);
  const pic = s('svg', { viewBox: `0 0 ${W} ${H}`, role: 'img', 'aria-label': `${NAME[x.k]}, per game, oldest to newest: ${R.map(r => r.n.toFixed(2)).join(', ')}` }, s('line', { class: 'g', x1: 0, x2: W, y1: Y(x.gn), y2: Y(x.gn) }), s('polyline', { class: 'l', points: R.map((r, i) => `${X(i)},${Y(r.n)}`).join(' ') }), ...R.map((r, i) => { const z = s('rect', { class: 'z', x: X(i) - W / R.length / 2, y: 0, width: W / R.length, height: H }); z.addEventListener('pointerenter', () => tip.replaceChildren(h('b', { class: 'n' }, r.n.toFixed(2)), ` a game from ${date(r.from)} to ${date(r.to)}`)); return s('g', null, s('circle', { class: 'd', cx: X(i), cy: Y(r.n), r: 5 }), z); }));
  pic.addEventListener('pointerleave', plain); plain(); el.replaceChildren(pic, tip);
}
