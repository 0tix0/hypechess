// Hypechess — who is winning? Material against time, from 680,000 real games (AGPL-3.0-or-later). Used in research/knight-in-seconds
import { h } from './util.js';
import { loadHabits, chance } from './habits.js';

const SPEEDS = [[30, '30 seconds'], [60, '1 minute'], [180, '3 minutes'], [600, '10 minutes']], MEN = [[-9, 'Queen down'], [-5, 'Rook down'], [-3, 'Knight down'], [-1, 'Pawn down'], [0, 'Even'], [1, 'Pawn up'], [3, 'Knight up'], [5, 'Rook up'], [9, 'Queen up']];
const clock = s => (s < 10 ? s.toFixed(1) : s < 60 ? String(Math.round(s)) : `${Math.floor(s / 60)}:${String(Math.round(s % 60)).padStart(2, '0')}`);
(async () => {
  const el = document.getElementById('calc'); if (!el) return; let H; try { H = await loadHabits(); } catch (e) { el.replaceChildren(h('p', null, 'The numbers could not be loaded.')); return; }
  let base = 30, m = 3, me = 15, op = 15; const big = h('b', { class: 'n' }), line = h('p'), bar = h('i'), keys = (L, on, pick) => { const box = h('div', { class: 'cc-p', role: 'group' }, ...L.map(([v, t]) => h('button', { type: 'button', 'aria-pressed': String(v === on()), onclick: () => { pick(v); box.querySelectorAll('button').forEach((b, i) => b.setAttribute('aria-pressed', String(L[i][0] === on()))); draw(); } }, t))); return box; };
  const slide = (t, get, set) => { const v = h('b', { class: 'n' }), i = h('input', { type: 'range', min: 0, max: 100, 'aria-label': t, oninput: () => { set(Math.max(.5, base * (i.value / 100) ** 1.6)); draw(); } }), row = h('div', { class: 'cc-s' }, h('span', null, t), i, v); row.show = () => { i.value = 100 * (get() / base) ** (1 / 1.6); v.textContent = clock(get()); }; return row; };
  const A = slide('Your clock', () => me, v => { me = v; }), B = slide('Their clock', () => op, v => { op = v; });
  function draw() {
    A.show(); B.show(); const p = chance(H, base, base, m, me, op), n = Math.round(100 * p); big.textContent = n; bar.style.width = n + '%'; const up = MEN.find(x => x[0] === m)[1].toLowerCase(); let say = '';
    if (m) { const a = Math.abs(m), base0 = m > 0 ? p : chance(H, base, base, a, op, me), mine = m > 0 ? me : op, theirs = m > 0 ? op : me; let t = mine; while (t < base && chance(H, base, base, 0, t, theirs) < base0) t += base / 600; const what = { 1: 'pawn', 3: 'knight', 5: 'rook', 9: 'queen' }[a]; say = t < base ? ` Here that ${what} is worth ${(t - mine).toFixed(t - mine < 10 ? 1 : 0)} seconds.` : ` No amount of time makes up for that ${what} here.`; }
    line.replaceChildren(h('b', null, 'points in 100 games'), ` for you, ${m ? up : 'with even material'}, ${clock(me)} against ${clock(op)}, and it is your move.${say}`);
  }
  el.replaceChildren(h('h2', null, 'Who is winning?'), keys(SPEEDS, () => base, v => { me = me / base * v; op = op / base * v; base = v; }), keys(MEN, () => m, v => { m = v; }), A, B, h('div', { class: 'cc-r' }, big, line, h('div', { class: 'cc-b', 'aria-hidden': 'true' }, bar))); draw();
})();
