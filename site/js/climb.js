// Hypechess — the road to your goal: your rating of the last two weeks as steps on a chessboard, a pawn where you are, a queen at your goal (AGPL-3.0-or-later)
import { h, prefs } from './util.js';
import { calm, land, roll } from './feel.js';
import { chord, tap } from './sound.js';

const DAYS = 14, GAP = 1, END = 2, COLS = DAYS + GAP + END, day = t => { const d = new Date(t * 1000); return Math.floor((d.getTime() - d.getTimezoneOffset() * 6e4) / 864e5); };
const man = p => h('i', { class: 'man', style: `background-image:url(/piece/${document.documentElement.dataset.piece || 'cburnett'}/${p}.svg)` });
const signed = v => (v > 0 ? '+' : v < 0 ? '−' : '±') + Math.abs(v), NAME = { bullet: 'bullet', blitz: 'blitz', rapid: 'rapid' };

// games: everything downloaded, any order → what the picture needs, small enough to keep. null: not enough rated games
export function climbOf(games, at = Date.now() / 1000) {
  const now = day(at), L = games.filter(g => g.rated !== false && g.r && NAME[g.cls]).sort((a, b) => a.end - b.end), lately = L.filter(g => day(g.end) > now - DAYS), n = {}; for (const g of lately) n[g.cls] = (n[g.cls] || 0) + 1;
  const cls = Object.keys(n).sort((a, b) => n[b] - n[a])[0]; if (!cls || n[cls] < 5) return null; const G = L.filter(g => g.cls === cls), before = G.filter(g => day(g.end) <= now - DAYS).at(-1);
  const D = Array.from({ length: DAYS }, (_, i) => ({ d: now - DAYS + 1 + i, n: 0, s: 0, r: null })); for (const g of G) { const x = D[day(g.end) - D[0].d]; if (x) { x.n++; x.s += g.s; x.r = g.r; } }
  let r = before ? before.r : D.find(x => x.r).r; for (const x of D) { x.was = r; x.r = r = x.r ?? r; } return { cls, days: D.map(x => [x.d, x.r, x.n, x.s, x.r - x.was]) };
}
const goalOf = (cls, now) => { const g = prefs.get('goal', {})[cls]; return g || Math.ceil((now + 100) / 100) * 100; };

export function climb(el, C, { fresh = false } = {}) {
  if (!C) return el.replaceChildren(); const D = C.days, now = D.at(-1)[1], goal = goalOf(C.cls, now), done = now >= goal, top = Math.max(goal, ...D.map(x => x[1])), low0 = Math.min(...D.map(x => x[1])), low = low0 - Math.max(20, (top - low0) * .2), H = r => (r - low) / (top - low);
  const x = i => 100 * i / COLS, y = r => 100 - 100 * H(r), steps = ['0% 100%']; D.forEach((d, i) => steps.push(`${x(i)}% ${y(d[1])}%`, `${x(i + 1)}% ${y(d[1])}%`)); steps.push(`${x(DAYS)}% 100%`);
  const week = now - D.at(-8)[1], today = D.at(-1), cap = h('div', { class: 'cb-c' }), plain = () => cap.replaceChildren(done ? h('span', null, 'You made it.') : h('span', null, h('b', { class: 'n' }, goal - now), ' to go', C.cls === 'bullet' ? '' : ` in ${NAME[C.cls]}`), h('span', null, h('b', { class: 'n ' + (week > 0 ? 'good' : week < 0 ? 'bad' : '') }, signed(week)), ' in 7 days'), h('span', null, h('b', { class: 'n' }, today[2]), today[2] === 1 ? ' game today' : ' games today', today[2] ? h('b', { class: 'n ' + (today[4] > 0 ? 'good' : today[4] < 0 ? 'bad' : '') }, ' ' + signed(today[4])) : ''));
  const say = d => cap.replaceChildren(h('span', { class: 'on' }, new Date(d[0] * 864e5).toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long', timeZone: 'UTC' }) + ': ', h('b', { class: 'n' }, d[1]), d[2] ? [`, ${d[2]} game${d[2] > 1 ? 's' : ''}, `, h('b', { class: 'n ' + (d[4] > 0 ? 'good' : d[4] < 0 ? 'bad' : '') }, signed(d[4]))] : ', no games'));
  const num = h('b', { class: 'n' }, now), me = h('span', { class: 'cb-me', style: `left:${x(DAYS - .5)}%;bottom:${100 * H(now)}%` }, num, man(done ? 'wQ' : 'wP')), end = h('span', { class: 'cb-q', style: `left:${x(COLS - END / 2)}%;bottom:${100 * H(goal)}%` }, h('b', { class: 'n' }, goal), man('wQ'));
  const pic = h('div', { class: 'cb-v', onmousemove: e => { const b = pic.getBoundingClientRect(), i = Math.floor((e.clientX - b.left) / b.width * COLS); if (D[i]) say(D[i]); else plain(); }, onmouseleave: plain }, h('div', { class: 'cb-b', style: `clip-path:polygon(${steps.join(',')})` }), done ? '' : h('div', { class: 'cb-b end', style: `clip-path:polygon(${x(DAYS + GAP)}% 100%,${x(DAYS + GAP)}% ${y(goal)}%,100% ${y(goal)}%,100% 100%)` }), me, done ? '' : end);
  // the goal is yours to set
  const head = h('div', { class: 'cb-h' }); const title = () => head.replaceChildren(h('h2', null, `Road to ${goal}`), done ? h('button', { class: 'button', type: 'button', onclick: () => set(Math.floor(now / 100) * 100 + 100 + (now % 100 >= 50 ? 100 : 0)) }, 'Next goal') : h('button', { class: 'linkish', type: 'button', onclick: edit }, 'Change'));
  const set = v => { v = Math.max(100, Math.min(4000, Math.round(v))); prefs.set('goal', { ...prefs.get('goal', {}), [C.cls]: v }); tap(1, .3); climb(el, C); };
  const edit = () => { const i = h('input', { type: 'number', inputmode: 'numeric', min: 100, max: 4000, step: 50, value: goal, 'aria-label': 'Your goal rating' }), f = h('form', { class: 'cb-e', onsubmit: e => { e.preventDefault(); if (+i.value > 0) set(+i.value); else title(); } }, h('label', null, 'Goal', i), h('button', { class: 'button' }, 'Save')); head.replaceChildren(f); i.focus(); i.select(); i.addEventListener('keydown', e => { if (e.key === 'Escape') title(); }); };
  title(); plain(); el.replaceChildren(head, pic, cap); if (calm()) return;
  // the pawn walks up the steps to where you are now
  const b = pic.getBoundingClientRect(), from = fresh ? 0 : DAYS - 5, mine = D.slice(from), W = b.width / COLS; if (!b.width) return;
  const F = mine.flatMap((d, k) => { const i = from + k, dx = (i - DAYS + 1) * W, dy = (H(now) - H(d[1])) * b.height; return [{ transform: `translate(${dx - W * .5}px, ${dy - 7}px)`, easing: 'ease-in' }, { transform: `translate(${dx}px, ${dy}px)`, easing: 'ease-out' }]; }); me.animate(F, { duration: 46 * F.length + 120 }); roll(num, now, { from: mine[0][1], ms: 46 * F.length + 120 });
  if (done && fresh) setTimeout(() => el.isConnected && chord(), 46 * F.length + 160); if (fresh) land([head, cap]);
}
