// Hypechess — the column beside the Play board: you, your last 64 games, today's training, and who beat you (AGPL-3.0-or-later)
import { h, kv, go } from './util.js';
import { recentGames, isLi, nameOf, reviewLink } from './data.js';
import { myId, setMyId, whoBox, lookup, face } from './who.js';
import { Sixty } from './sixty.js';
import { Rank, roll, land } from './feel.js';
import { loadDay, SQUARES } from './day.js';
import { getStreak } from './streak.js';
import { climb, climbOf } from './climb.js';

const slim = g => ({ id: g.id, s: g.s, opp: g.opp, or: g.or, r: g.r, end: g.end, how: g.how, tc: g.tc, site: g.site });
const tcWord = tc => { const [b, i] = String(tc).split('+').map(Number); return i ? `${b / 60}|${i}` : b < 60 ? b + ' sec' : b / 60 + ' min'; };
let ask = 0;
export async function youCard(el, { fresh = false } = {}) {
  const my = ++ask, id = myId(), road = h('section', { class: 'climb', 'aria-label': 'Your rating' });
  if (!id) return nameless(el);
  const games = h('div', { class: 'yc-g' }), lost = h('div', { class: 'yc-l' }), top = h('div', { class: 'yc-t' }), day = h('div', { class: 'yc-d' });
  el.replaceChildren(top, road, games, day, lost); drawTop(null); drawDay(day);
  function drawTop(p) {
    const best = p && p.r ? Object.entries(p.r).filter(x => x[1]) : [];
    top.replaceChildren(face(p || { name: nameOf(id) }, 'lg'), h('div', { class: 'yc-n' }, h('b', null, p && p.title ? h('i', null, p.title) : null, p ? p.name : nameOf(id)), h('span', { class: 'yc-r' }, ...best.map(([k, v]) => { const b = h('b', { class: 'n' }, fresh ? '0' : String(v)); if (fresh) roll(b, v, { from: Math.max(100, v - 300), ms: 900 }); return h('span', null, b, ' ' + k); }))),
      h('button', { class: 'linkish yc-x', title: 'Use another name', onclick: () => nameless(el, true) }, 'Change'));
  }
  lookup(id).then(p => { if (p && my === ask && el.isConnected) drawTop(p); }).catch(() => {});
  const grid = Sixty([], { open: g => go(reviewLink(id, g.id)) }), say = h('p', { class: 'yc-s' }); games.append(grid, say);
  const key = 'sixty:' + id.toLowerCase(), old = await kv.get(key); if (my !== ask || !el.isConnected) return;
  const show = (L, pour) => { grid.set(L, { pour }); say.textContent = L.length ? '' : 'No games in the last months.'; beaten(L); };
  const walk = (C, how = fresh) => { if (road.isConnected) climb(road, C, { fresh: how }); };
  if (old && !fresh) { show(old.L, false); walk(old.C, false); } else say.textContent = 'Getting your games…';
  if (!old || fresh || old.C === undefined || Date.now() - old.at > 90e3) {
    try {
      const all = (await recentGames(id, n => { if (my === ask && (!old || fresh)) say.textContent = `${n} games`; })).filter(g => g.s != null), L = all.slice().sort((a, b) => a.end - b.end).slice(-64).map(slim), C = climbOf(all);
      await kv.set(key, { at: Date.now(), L, C }); if (my !== ask || !el.isConnected) return; if (!old || fresh || JSON.stringify(old.C) !== JSON.stringify(C)) walk(C, true);
      if (!old || fresh || !old.L.length || old.L.at(-1).id !== (L.at(-1) || {}).id) show(L, true);
    } catch (e) { if (my === ask && el.isConnected && !old) say.replaceChildren(e.message, ' ', h('button', { class: 'linkish', onclick: () => youCard(el, { fresh }) }, 'Try again')); }
  }
  // the last people who beat you, each one click from a game against their clone
  function beaten(L) {
    const seen = new Set([nameOf(id).toLowerCase()]), P = []; for (const g of L.slice().reverse()) { const k = (g.opp || '').toLowerCase(); if (g.s !== 0 || !k || seen.has(k) || /^(anonymous|stockfish level)/.test(k)) continue; seen.add(k); P.push(g); if (P.length === 3) break; }
    if (!P.length) return lost.replaceChildren();
    const rows = P.map(g => { const oid = (isLi(id) ? 'li:' : '') + g.opp, pic = face({ name: g.opp }); lookup(oid).then(p => { if (p && p.pic && pic.isConnected) pic.replaceWith(face(p)); }).catch(() => {});
      return h('a', { class: 'yc-p key', href: `/clone/${encodeURIComponent(oid)}?tc=${encodeURIComponent(g.tc)}`, title: `Play a clone of ${g.opp}` }, pic, h('span', null, h('b', null, g.opp), h('small', null, [g.or, tcWord(g.tc)].filter(Boolean).join(', '))), h('em', null, 'Play clone')); });
    lost.replaceChildren(h('h2', null, 'They beat you'), ...rows); if (fresh) land(rows, { step: 60 });
  }
}
async function drawDay(el) {
  const [d, st] = await Promise.all([loadDay(), getStreak()]); if (!el.isConnected) return; const r = Rank(SQUARES, { done: d.done });
  el.replaceChildren(h('h2', null, 'Hyperbullet training', st.current > 1 ? h('small', null, `${st.current} days in a row`) : ''), r, h('div', { class: 'yc-b' }, h('a', { class: 'button button-empty', href: '/train/today' }, d.done >= SQUARES ? 'Go again' : d.done ? 'Carry on' : 'Start training'), h('a', { class: 'button button-empty', href: '/train/warmup', title: 'Two minutes before your first game' }, 'Warm up')));
}
function nameless(el, change = false) {
  const day = h('div', { class: 'yc-d' }), box = whoBox({ big: true, focus: change, pick: id => { setMyId(id); youCard(el, { fresh: true }); } });
  el.replaceChildren(h('div', { class: 'yc-w' }, h('h2', null, change ? 'Who are you?' : 'Bring your games'), h('p', { class: 'muted' }, change ? '' : 'Train on your own mistakes and play clones of the people who beat you.'), box, change ? h('button', { class: 'linkish', onclick: () => youCard(el) }, 'Keep ' + nameOf(myId())) : ''), day);
  if (!change) { drawDay(day); masters(el); }
}
// somebody new: three famous players to try first
async function masters(el) {
  try {
    const [{ famous }, { masterCard }, O] = await Promise.all([import('./brain/famous.js'), import('./mastercard.js'), kv.get('odds', {})]), all = await famous(), L = ['hikaru', 'magnuscarlsen', 'penguingm1'].map(id => all.find(f => f.id === id)).filter(Boolean); if (!L.length || !el.isConnected || myId()) return;
    const cards = L.map(f => masterCard(f, { O, href: '/clone/' + f.id, mini: true })); el.append(h('div', { class: 'yc-l yc-m' }, h('h2', null, 'Play a clone', h('a', { href: '/clone' }, 'All players')), h('div', { class: 'mcs three' }, ...cards))); land(cards, { step: 60 }); cards.forEach((c, i) => setTimeout(() => c.isConnected && c.build(), 80 + i * 90));
  } catch (e) { /* the page works without them */ }
}
