// hypechess — the training log: does training show up in your real games? Nothing links here from the trainer on purpose (AGPL-3.0-or-later)
// Each skill is an event that happens so many times a game. Before you started and since then are compared with a sequential test (Poisson SPRT):
// it says "better" only when a quarter fewer events explain your games 16 times better than no change. One skill is never trained, for comparison.
import { h } from '../util.js';
import { myId, nameBox, setMyId } from '../who.js';
import { nameOf } from '../data.js';
import { ready, last } from '../train/games.js';
import { price } from '../habits.js';
import { SKILLS } from '../train/diagnose.js';

let life = 0; export const cleanup = () => { life++; };
const UP = Math.log(.8 / .05), DOWN = Math.log(.2 / .95); // wrong once in twenty, found four times in five
// before: k0 events in n0 games; since: k in n. Is the rate down by a quarter, or the same?
export function sprt(k0, n0, k, n, less = .75) { const r = (k0 + .5) / n0, x = k * Math.log(less) + n * r * (1 - less); return { llr: x, say: n < 30 ? 'Too early' : x >= UP ? 'Better' : x <= DOWN ? 'No change' : 'Not clear yet' }; }
const day = t => new Date(t).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' });

export async function render(root) {
  const mine = ++life, gone = () => mine !== life, id = myId(), box = h('section', { class: 'box text' }, h('h1', null, 'Training log')); root.append(h('div', { class: 'stack' }, box));
  if (!id) return box.append(nameBox({ pick: x => { setMyId(x); box.remove(); render(root); } }));
  const wait = h('p', { class: 'dim' }, 'Reading your games'); box.append(wait); let R; try { R = last(id) || await ready(id, { stop: gone, onText: t => { wait.textContent = t; } }); } catch (e) { wait.className = 'err'; wait.textContent = e.message; return; } if (gone() || !R) return;
  if (!R.D.n) { wait.textContent = `${nameOf(id)} has no games with clocks to read.`; return; }
  const { T, D } = R, L = D.A.list, n = L.filter(({ g }) => g.end * 1000 > T.since).length, was = price(D.A, { from: n, to: n + 400, goal: 1500 }), now = n ? price(D.A, { from: 0, to: n, goal: 1500 }) : null, find = (p, k) => (p ? p.list.find(x => x.k === k) : null);
  wait.textContent = T.runs.length ? `Training since ${day(T.since)}: ${T.runs.length} ${T.runs.length === 1 ? 'session' : 'sessions'}, ${n} real games.` : 'You have not trained yet.';
  if (was) box.append(h('div', { class: 'wide' }, h('table', null, h('thead', null, h('tr', null, h('th', null, 'Per 100 games'), h('th', { class: 'r' }, 'Before'), n ? h('th', { class: 'r' }, 'Since') : null, n ? h('th', { class: 'r' }, '') : null)), h('tbody', null, ...Object.entries(SKILLS).map(([k, name]) => { const a = find(was, k), b = find(now, k); if (!a) return null; const v = b ? sprt(a.times, was.n, b.times, now.n) : null; return h('tr', null, h('td', null, name, T.control && T.control.k === k ? h('span', { class: 'dim' }, ' not trained, for comparison') : null), h('td', { class: 'r' }, (100 * a.times / was.n).toFixed(0)), v ? h('td', { class: 'r' }, (100 * b.times / now.n).toFixed(0)) : null, v ? h('td', { class: 'r ' + (v.say === 'Better' ? 'good' : 'dim') }, v.say) : null); })))));
  if (T.runs.length) root.firstChild.append(h('section', { class: 'box text' }, h('h2', null, 'Sessions'), h('div', { class: 'wide' }, h('table', null, h('thead', null, h('tr', null, h('th', null, 'Day'), h('th', { class: 'r' }, 'Safety checks right'), h('th', { class: 'r' }, 'Positions right'), h('th', { class: 'r' }, 'Real-game safety'))), h('tbody', null, ...T.runs.slice(-60).reverse().map(r => h('tr', null, h('td', null, day(r.at)), h('td', { class: 'r' }, r.sn ? `${r.sok} of ${r.sn}` : '–'), h('td', { class: 'r' }, r.pn ? `${r.pok} of ${r.pn}` : '–'), h('td', { class: 'r' }, r.score == null ? '–' : String(r.score).replace('-', '−')))))))));
}
