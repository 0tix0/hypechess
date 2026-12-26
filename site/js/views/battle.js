// Hypechess — clone battle: ten games at once between two clones, and a link that always shows the same ten (AGPL-3.0-or-later)
import { h, prefs, toast, go, bus, sleep } from '../util.js';
import { makeBoard, clockText } from '../board.js';
import { whoBox, myId, photo, setMyId } from '../who.js';
import { nameOf, isLi } from '../data.js';
import { of, cloneTabs } from '../clones.js';
import { calm, land } from '../feel.js';
import { play, tap } from '../sound.js';
import { learnFrom, b64, un64 } from '../brain/light.js';
import { Shown, why, winner } from '../showgame.js';
import * as L from '../league.js';

let cur = null; export function cleanup() { if (cur) { cur.on = false; cur.stop(); } cur = null; }
const name = c => L.short(c), half = n => (n % 1 ? `${Math.floor(n) || ''}½` : String(n));
export async function render(root, id = '', key = '') {
  cleanup(); document.title = 'Clone battle · Hypechess'; const me = cur = { on: true, S: [], stop() { for (const s of this.S) s.stop(); this.S = []; } }, alive = () => cur === me && me.on && root.isConnected, page = h('div', { class: 'bat' }); root.replaceChildren(page);
  if (id && id !== 'new') return showIt(id); return setUp(key);

  // ---------- who against whom ----------
  async function setUp(k) {
    const M = await L.myClone(); if (!alive()) return; const mine = M ? M.k : myId(); if (!mine) return page.replaceChildren(h('div', { class: 'panel cl bat-a' }, cloneTabs('/battle'), h('h1', null, 'Clone battle'), h('p', { class: 'cl-p' }, 'Your clone against a friend’s: ten games at once, over in half a minute. First: who are you?'), whoBox({ placeholder: 'Your chess name', focus: true, pick: x => { setMyId(nameOf(x), isLi(x) ? 'lc' : 'cc'); setUp(k); } })));
    if (k) return fight(mine, k); const I = nameOf(mine), quick = [['hikaru', 'Hikaru'], ['magnuscarlsen', 'Magnus'], ['gothamchess', 'Levy']];
    page.replaceChildren(h('div', { class: 'panel cl bat-a' }, cloneTabs('/battle'), h('h1', null, 'Clone battle'), h('p', { class: 'cl-p' }, 'Your clone against a friend’s: ten games at once, over in half a minute. You get a link to send them.'), h('p', { class: 'bat-me' }, photo(mine, 'sm'), h('span', null, 'You are ', h('b', null, I)), h('button', { type: 'button', class: 'linkish', hidden: !!M, onclick: () => { setMyId(''); setUp(''); } }, 'Not you?')), whoBox({ placeholder: 'Your friend’s chess name', focus: true, pick: x => { if (x.toLowerCase() === mine.toLowerCase()) return toast('That is you. Take a friend.'); fight(mine, x); } }), h('div', { class: 'bat-q' }, h('span', null, 'Or against'), ...quick.map(([q, t]) => h('button', { type: 'button', class: 'button button-empty', onclick: () => fight(mine, q) }, t)))));
  }
  // a clone that is in the league already, or one made here and now from their games
  async function side(id, say) { const k = L.keyFor(id); if (/^house:/.test(k)) return { k }; try { await L.look(k); return { k }; } catch (e) { if (e.status !== 404) throw e; } const P = await learnFrom(id, say); return { name: nameOf(id), li: isLi(id), who: b64(P.who) }; }
  async function fight(a, b) {
    const line = x => { const t = h('small', null, 'Waiting'), i = h('i'), el = h('div', { class: 'bat-m' }, /^house:/.test(x) ? h('span', { class: 'face house' }) : photo(x, ''), h('div', null, h('b', null, nameOf(x).replace(/^house:/, '')), t, h('div', { class: 'lea-bar' }, i))); el.say = (s, f) => { t.textContent = s; i.style.width = `${Math.round(100 * f)}%`; }; return el; }, A = line(a), B = line(b); page.replaceChildren(h('div', { class: 'panel cl bat-a' }, h('h1', null, 'Getting both clones ready'), A, B)); window.scrollTo({ top: 0 });
    try { const x = await side(a, A.say); A.say('Ready', 1); if (!alive()) return; const y = await side(b, B.say); B.say('Ready', 1); if (!alive()) return; const r = await L.battle(x, y); if (!alive()) return; bus.emit('did', 'battle'); go('/battle/' + r.id); }
    catch (e) { if (alive()) page.replaceChildren(h('div', { class: 'panel cl bat-a' }, h('h1', null, 'That did not work'), h('p', { class: 'cl-p' }, e.message), h('button', { type: 'button', class: 'button', onclick: () => setUp('') }, 'Back'))); }
  }

  // ---------- the ten games ----------
  async function showIt(id) {
    page.replaceChildren(h('p', { class: 'cl-p' }, h('i', { class: 'wait-spin sm' }), 'Opening the battle')); let j; try { j = await L.battled(id); } catch (e) { if (alive()) page.replaceChildren(h('div', { class: 'panel cl bat-a' }, h('h1', null, 'This battle is gone'), h('p', { class: 'cl-p' }, 'Battles are kept for five months.'), h('a', { class: 'button', href: '/battle' }, 'New battle'))); return; } const M = await L.myClone(); if (!alive()) return;
    const { a, b } = j, I = (M ? M.k : myId() || '').toLowerCase(), iam = I && I === a.k ? 'a' : I && I === b.k ? 'b' : '', who = c => (iam && c === j[iam] ? 'Your clone' : name(c)), u = un64(j.b64); let at = 0; const G = j.g.map(g => { const p = u.slice(at, at + 5 * g.n); at += 5 * g.n; return { ...g, mv: new Uint16Array(p.slice(0, 2 * g.n).buffer), cs: new Uint16Array(p.slice(2 * g.n, 4 * g.n).buffer) }; });
    document.title = `${name(a)} against ${name(b)} · Clone battle`; let sa = 0, sb = 0, left = 10; const nA = h('b', null, '0'), nB = h('b', null, '0'), head = h('div', { class: 'bat-h' }, h('a', { href: a.t === 'g' ? null : `/league/${encodeURIComponent(a.k)}` }, L.pic(a, 'xl'), h('b', null, name(a)), h('small', null, String(a.r))), h('div', { class: 'bat-s' }, nA, h('i', null, '–'), nB), h('a', { href: b.t === 'g' ? null : `/league/${encodeURIComponent(b.k)}` }, L.pic(b, 'xl'), h('b', null, name(b)), h('small', null, String(b.r))));
    const foot = h('div', { class: 'bat-f' }), grid = h('div', { class: 'bat-g' }), speed = 5; page.replaceChildren(h('h1', { class: 'bat-t' }, 'Ten games at once'), head, grid, foot); window.scrollTo({ top: 0 });
    const cards = G.map((g, i) => {
      const el = h('div', { class: 'cg-board-el' }), bd = makeBoard(el, { viewOnly: true, coordinates: false, orientation: g.aw ? 'white' : 'black', animation: { enabled: false } }), up = h('em'), dn = h('em'), c = g.aw ? 'w' : 'b', o = c === 'w' ? 'b' : 'w', tagE = h('span', { class: 'bat-e' }), card = h('button', { type: 'button', class: 'bat-c', title: 'Look at this game', disabled: true, onclick: () => open(i) }, h('span', { class: 'bat-l' }, tagE, up), h('div', { class: 'board-wrap' }, el), dn); grid.append(card);
      const s = new Shown({ g, speed, onMove: (x, v) => { bd.set({ fen: x.ch.fen(), lastMove: [v.from, v.to] }); up.textContent = clockText(x.had[o]); dn.textContent = clockText(x.had[c]); }, onEnd: () => { const w = winner(g), mine = w === c; if (w === 'd') { sa += .5; sb += .5; } else if (mine) sa++; else sb++; nA.textContent = half(sa); nB.textContent = half(sb); const n = w === 'd' ? null : mine ? nA : nB; if (n && !calm()) n.animate([{ transform: 'scale(1.35)' }, { transform: 'scale(1)' }], { duration: 260, easing: 'ease-out' }); card.classList.add(w === 'd' ? 'd' : mine ? 'w' : 'l'); tagE.textContent = w === 'd' ? 'Draw' : name(mine ? a : b); card.disabled = false; if (!fast) tap(mine ? 1.5 : .8, .25); if (!--left) done(); } });
      up.textContent = dn.textContent = clockText(60); me.S.push(s); return s;
    }); let fast = false;
    if (!calm()) land([...grid.children], { from: 14, step: 30 }); foot.replaceChildren(h('button', { type: 'button', class: 'button button-empty', onclick: () => { fast = true; for (const s of cards) if (!s.over) { s.used = 1e9; s.speed(1); } } }, 'Skip to the result')); await sleep(calm() ? 100 : 650); if (!alive()) return; play('start'); for (const s of cards) s.run();
    function open(i) { const g = G[i], s = cards[i], W = g.aw ? a : b, B = g.aw ? b : a; import('./review.js').then(m => m.openReview({ white: { name: `${name(W)} (clone)`, rating: W.r }, black: { name: `${name(B)} (clone)`, rating: B.r }, moves: s.ch.history(), clocks: s.log.map(l => l.left), tc: 60, result: g.res === .5 ? '½-½' : g.res ? '1-0' : '0-1', reason: why(g), orient: g.aw ? 'w' : 'b', back: '/battle/' + id })); }
    function done() {
      if (!alive()) return; const W = sa > sb ? a : sb > sa ? b : null, X = W === a ? b : a, score = `${half(Math.max(sa, sb))}–${half(Math.min(sa, sb))}`, mine = iam && W === j[iam]; play(!W ? 'draw' : iam && !mine ? 'loss' : 'win'); head.classList.add(W === a ? 'wa' : W === b ? 'wb' : 'wd');
      const big = !W ? 'Five all. Nobody is better.' : iam ? (mine ? `Your clone beats ${of(name(X))} clone ${score}` : `${of(name(W))} clone beats yours ${score}`) : `${of(name(W))} clone wins ${score}`, url = `${location.origin}/battle/${id}`, words = iam ? (W ? (mine ? `My clone beat ${of(name(X))} clone ${score}. Ten games at once:` : `${of(name(W))} clone beat mine ${score}. Ten games at once:`) : `My clone and ${of(name(iam === 'a' ? b : a))} clone: five all. Ten games at once:`) : `${of(name(W || a))} clone against ${of(name(W ? X : b))} clone${W ? `: ${score}` : ''}. Ten games at once:`;
      const share = async e => { const t = e.currentTarget; bus.emit('did', 'share'); if (navigator.share && matchMedia('(pointer: coarse)').matches) return navigator.share({ text: words, url }).catch(() => {}); try { await navigator.clipboard.writeText(`${words} ${url}`); t.textContent = 'Copied. Paste it anywhere'; } catch (x) { prompt('Copy the link', url); } }, foe = iam === 'a' ? b : iam === 'b' ? a : null, pair = () => { const k = c => (c.t === 'g' ? (c.k.startsWith('li:') ? 'li:' + c.n : c.n) : c.k); fight(k(a), k(b)); };
      foot.replaceChildren(h('h2', null, big), h('p', { class: 'cl-p' }, 'Every game can be opened: tap a board.'), h('div', { class: 'bat-b' }, h('button', { type: 'button', class: 'button big', onclick: share }, foe && foe.t !== 'h' && foe.t !== 'm' ? `Send it to ${name(foe)}` : 'Share it'), h('button', { type: 'button', class: 'button button-empty', onclick: pair }, iam && !mine && W ? 'Revenge' : 'Ten more'), iam ? h('a', { class: 'button button-empty', href: '/battle' }, 'Somebody else') : h('a', { class: 'button button-empty', href: '/battle' }, 'Battle with your own clone')), M ? '' : h('p', { class: 'cl-from' }, 'Clones also play on their own, day and night, in a league with a table. ', h('a', { href: '/league' }, 'Put yours in the Clone League'))); if (!calm()) land([foot], { from: 12 });
    }
  }
}
void prefs;
