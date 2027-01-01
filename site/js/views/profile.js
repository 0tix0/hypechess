// hypechess — a player: ratings, how the rating went, the last games (AGPL-3.0-or-later)
import { h, go } from '../util.js';
import { myId, setMyId, nameBox, lookup, isMe, open } from '../who.js';
import { S, loadUser, playerId, isLi, nameOf } from '../data.js';
import { gameTable } from '../gamelist.js';
import { line } from '../chart.js';
import { load } from '../train/store.js';

let life = 0; export const cleanup = () => { life++; };
const NAME = { bullet: 'Bullet', blitz: 'Blitz', rapid: 'Rapid' };

export async function render(root, a = '') {
  const mine = ++life, gone = () => mine !== life, id = playerId(a) || myId(), stack = h('div', { class: 'stack' }); root.append(stack);
  if (!id) return stack.append(h('section', { class: 'box narrow' }, h('h1', null, 'Your profile'), nameBox({ button: 'Show', focus: true, pick: x => { setMyId(x); go('/profile', true); } })));
  const me = isMe(id), rates = h('div', { class: 'rates' }), face = h('div', { class: 'row' }, h('h1', { style: 'margin:0' }, nameOf(id))), head = h('section', { class: 'box stack' }, h('div', { class: 'head' }, face, h('div', { class: 'row end' }, h('a', { class: 'btn plain', href: '/clone/' + encodeURIComponent(id) }, me ? 'Play yourself' : 'Play their clone'), me ? h('button', { class: 'btn plain', onclick: () => { setMyId(''); go('/profile', true); } }, 'Change name') : null)), rates);
  const road = h('section', { class: 'box', hidden: true }), list = h('section', { class: 'box' }, h('h2', null, 'Games'), h('p', { class: 'dim' }, 'Getting the games')); stack.append(head, road, list);
  const rate = (k, v) => h('div', null, h('strong', null, v), h('span', { class: 'dim' }, k));
  lookup(id).then(async p => {
    if (gone()) return; if (!p) { face.replaceChildren(h('h1', { style: 'margin:0' }, `Nobody is called ${nameOf(id)} on ${isLi(id) ? 'Lichess' : 'chess.com'}`)); road.remove(); list.remove(); return; }
    if (/^https:\/\/images\.chesscomfiles\.com\//.test(p.pic)) face.prepend(h('img', { class: 'photo', src: p.pic, alt: '', width: 56, height: 56, referrerpolicy: 'no-referrer' }));
    face.querySelector('h1').replaceChildren(...(p.title ? [h('span', { class: 'bad' }, p.title), ' '] : []), p.name); face.append(h('a', { class: 'dim', href: isLi(id) ? 'https://lichess.org/@/' + encodeURIComponent(p.name) : 'https://www.chess.com/member/' + encodeURIComponent(p.name), target: '_blank', rel: 'noopener' }, isLi(id) ? 'Lichess' : 'chess.com'));
    rates.prepend(...Object.entries(NAME).filter(([k]) => p.r[k]).map(([k, t]) => rate(t, p.r[k])));
  }).catch(() => {});
  if (me) load(id).then(T => { if (!gone() && T.score != null) rates.append(rate('Real-game safety', (T.score > 0 ? '+' : '') + String(T.score).replace('-', '−'))); }).catch(() => {});
  open(id); try { await loadUser({ sync: true, months: me ? 0 : 6, onProgress: t => { const p = list.querySelector('p'); if (p && !gone()) p.textContent = t; } }); } catch (e) { if (gone()) return; if (!S.games.length) { const p = list.querySelector('p'); if (p) { p.className = 'err'; p.textContent = e.message; } return; } } if (gone()) return;
  const games = S.games, n = k => games.filter(g => g.cls === k && g.r).length, speeds = Object.keys(NAME).filter(k => n(k) > 5).sort((x, y) => n(y) - n(x));
  if (speeds.length) {
    let now = speeds[0]; const plot = h('div'), pick = h('div', { class: 'pick end', role: 'group', 'aria-label': 'Speed' }), paint = () => {
      pick.replaceChildren(...speeds.map(k => h('button', { type: 'button', 'aria-pressed': String(k === now), onclick: () => { now = k; paint(); } }, NAME[k])));
      const days = new Map(); for (const g of games) if (g.cls === now && g.r) days.set(Math.floor(g.end / 86400), { t: g.end * 1000, v: g.r }); let L = [...days.values()].sort((x, y) => x.t - y.t); if (L.length < 2) L = games.filter(g => g.cls === now && g.r).map(g => ({ t: g.end * 1000, v: g.r })); plot.replaceChildren(line(L, { label: NAME[now] + ' rating' }));
    }; road.append(h('div', { class: 'head' }, h('h2', null, 'Rating'), pick), plot); road.hidden = false; paint();
  }
  list.replaceChildren(h('div', { class: 'head' }, h('h2', null, 'Games'), h('a', { class: 'end', href: '/analysis' + (me ? '' : '/' + encodeURIComponent(id)) }, 'All games')), games.length ? gameTable(id, games.slice(-15).reverse()) : h('p', { class: 'dim' }, 'No games found.'));
}
