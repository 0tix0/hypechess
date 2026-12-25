// Hypechess — your rating over the last 30 days, and how far your goal is (AGPL-3.0-or-later)
import { h, s, prefs } from './util.js';

const DAYS = 30, V = 2, W = 300, H = 64, day = t => { const d = new Date(t * 1000); return Math.floor((d.getTime() - d.getTimezoneOffset() * 6e4) / 864e5); };
const signed = v => (v > 0 ? '+' : v < 0 ? '−' : '±') + Math.abs(v), tone = v => 'n ' + (v > 0 ? 'good' : v < 0 ? 'bad' : ''), CLS = ['bullet', 'blitz', 'rapid'];

// games: everything downloaded, any order → one number per day, small enough to keep. Without days: not enough rated games
export function climbOf(games, at = Date.now() / 1000) {
  const now = day(at), L = games.filter(g => g.rated !== false && g.r && CLS.includes(g.cls)).sort((a, b) => a.end - b.end), n = {}; for (const g of L) if (day(g.end) > now - DAYS) n[g.cls] = (n[g.cls] || 0) + 1;
  const cls = Object.keys(n).sort((a, b) => n[b] - n[a])[0]; if (!cls || n[cls] < 5) return { v: V }; const G = L.filter(g => g.cls === cls), before = G.filter(g => day(g.end) <= now - DAYS).at(-1);
  const D = Array.from({ length: DAYS }, (_, i) => ({ d: now - DAYS + 1 + i, n: 0, r: null })); for (const g of G) { const x = D[day(g.end) - D[0].d]; if (x) { x.n++; x.r = g.r; } }
  let r = before ? before.r : D.find(x => x.r).r; for (const x of D) { x.was = r; x.r = r = x.r ?? r; } return { v: V, cls, days: D.map(x => [x.d, x.r, x.n, x.r - x.was]) };
}
export const stale = C => !C || C.v !== V;

export function climb(el, C) {
  if (!C || !C.days) return el.replaceChildren(); const D = C.days, now = D.at(-1)[1], goal = prefs.get('goal', {})[C.cls] || Math.ceil((now + 100) / 100) * 100, left = goal - now;
  const hi = Math.max(goal, ...D.map(x => x[1])), lo0 = Math.min(...D.map(x => x[1])), lo = lo0 - Math.max(10, (hi - lo0) * .08), X = i => i * W / (DAYS - 1), Y = r => 4 + (H - 6) * (1 - (r - lo) / (hi - lo)), pts = D.map((d, i) => `${X(i).toFixed(1)},${Y(d[1]).toFixed(1)}`).join(' ');
  const week = now - D.at(-8)[1], today = D.at(-1), line = h('p', { class: 'cb-c' }), num = (v, cls = 'n') => h('b', { class: cls }, v);
  const plain = () => line.replaceChildren(h('span', null, left > 0 ? [num(left), ' to go'] : 'You made it'), h('span', null, num(signed(week), tone(week)), ' in 7 days'), h('span', null, num(today[2]), ' today', today[2] ? [' ', num(signed(today[3]), tone(today[3]))] : ''));
  const say = d => line.replaceChildren(h('span', null, `${new Date(d[0] * 864e5).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', timeZone: 'UTC' })}: `, num(d[1])), h('span', null, d[2] ? [num(d[2]), ` game${d[2] > 1 ? 's' : ''} `, num(signed(d[3]), tone(d[3]))] : 'no games'));
  const pic = s('svg', { viewBox: `0 0 ${W} ${H}`, preserveAspectRatio: 'none', role: 'img', 'aria-label': `Rating over 30 days, now ${now}, goal ${goal}` }, s('polygon', { class: 'a', points: `0,${H} ${pts} ${W},${H}` }), s('line', { class: 'g', x1: 0, x2: W, y1: Y(goal), y2: Y(goal) }), s('polyline', { class: 'm', points: pts }));
  pic.addEventListener('mousemove', e => { const b = pic.getBoundingClientRect(); say(D[Math.max(0, Math.min(DAYS - 1, Math.round((e.clientX - b.left) / b.width * (DAYS - 1))))]); }); pic.addEventListener('mouseleave', plain);
  // the goal is yours to set
  const head = h('div', { class: 'cb-h' }), title = () => head.replaceChildren(h('h2', null, `Goal ${goal}`), h('button', { class: 'linkish', type: 'button', onclick: edit }, 'Change'));
  function edit() { const i = h('input', { type: 'number', inputmode: 'numeric', min: 100, max: 4000, step: 50, value: goal, 'aria-label': 'Your goal rating' }); head.replaceChildren(h('form', { class: 'cb-e', onsubmit: e => { e.preventDefault(); if (+i.value > 0) prefs.set('goal', { ...prefs.get('goal', {}), [C.cls]: Math.max(100, Math.min(4000, Math.round(+i.value))) }); climb(el, C); } }, h('label', null, 'Goal', i), h('button', { class: 'button' }, 'Save'))); i.focus(); i.select(); i.addEventListener('keydown', e => { if (e.key === 'Escape') title(); }); }
  title(); plain(); el.replaceChildren(head, pic, line);
}
