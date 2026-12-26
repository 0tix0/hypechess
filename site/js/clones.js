// Hypechess — who the clones are: the ready-made ones and everyone cloned in this browser, for the pages where they play each other (AGPL-3.0-or-later)
import { h, kv } from './util.js';
import { nameOf, isLi } from './data.js';
import { photo } from './who.js';
import { first } from './odds.js';
import { famous, famousPersona } from './brain/famous.js';
import { loadPersona } from './brain/persona6.js';
const man = p => h('i', { class: 'man ' + p, style: `background-image:url(/piece/${document.documentElement.dataset.piece || 'cburnett'}/${p}.svg)` });
// a master is shown the way you are: their last 64 games as a board, light for a win, dark for a loss, with the piece they move most
export function tile(f, cls = '') {
  const L = f.last || '', at = i => [i % 8, i >> 3], d = { w: '', d: '' }; [...L.padStart(64, 'w')].forEach((r, i) => { const [x, y] = at(i); if (r === 'w') d.w += `M${x} ${y}h1v1h-1z`; else if (r === 'd') d.d += `M${x} ${y}h1l-1 1z`; });
  const s = document.createElementNS('http://www.w3.org/2000/svg', 'svg'); s.setAttribute('viewBox', '0 0 8 8'); s.setAttribute('aria-hidden', 'true'); s.innerHTML = `<path d="${d.w}${d.d}"/>`; return h('span', { class: 'face pt ' + cls }, s, man('w' + f.man));
}
// the three things to do with clones
export const cloneTabs = here => h('nav', { class: 'seg cl-tabs', 'aria-label': 'Clones' }, ...[['/clone', 'Play one'], ['/battle', 'Battle'], ['/duel', 'Duel'], ['/cup', 'Cup']].map(([u, t]) => h('a', { href: u, 'aria-current': u === here ? 'page' : null }, t)));
const CLS = ['bullet', 'blitz', 'rapid']; export const speedOf = tc => (+tc < 180 ? 'bullet' : 'blitz'), of = n => (/s$/i.test(n) ? n + '’' : n + '’s');
const master = f => ({ id: f.id, name: f.name, short: first(f.name), sub: `${f.title} ${f.r}`, r: f.r, has: Object.keys(f.speeds), pic: c => tile(f, c), get: cls => famousPersona(f.id, cls), fam: true });
const mine = x => ({ id: x.id, name: nameOf(x.id), short: nameOf(x.id), sub: x.r ? String(x.r) : isLi(x.id) ? 'Lichess' : 'chess.com', r: x.r || 1500, has: CLS, pic: c => photo(x.id, c), get: cls => loadPersona(x.id, cls) });
// { M: the masters, C: your own clones }
export async function everybody() { const [F, C] = await Promise.all([famous().catch(() => []), kv.get('clones', [])]), M = F.map(master), have = new Set(M.map(x => x.id.toLowerCase())); return { M, C: C.filter(x => x.r && !have.has(x.id.toLowerCase())).slice(0, 12).map(mine) }; }
// the way they play at this speed, or at the closest speed that is known
export async function persona(x, tc) { const s = speedOf(tc); for (const cls of [s, ...CLS.filter(c => c !== s)]) { if (!x.has.includes(cls)) continue; const P = await x.get(cls).catch(() => null); if (P) return P; } throw new Error(`${x.short} could not be loaded. Try again.`); }
// everyone to choose from, as buttons
export const crowd = ({ M, C }, one) => h('div', { class: 'cl-ls' }, C.length ? h('div', { class: 'cl-l' }, h('h2', null, 'Your clones'), h('div', { class: 'cl-ms' }, ...C.map(one))) : '', h('div', { class: 'cl-l' }, C.length ? h('h2', null, 'Masters') : '', h('div', { class: 'cl-ms' }, ...M.map(one))));
