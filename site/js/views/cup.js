// Hypechess — the clone cup: eight clones, three rounds, and one of them is yours. All games of a round are played at the same time (AGPL-3.0-or-later)
import { h, kv, prefs, rnd, shuffle, toast, sleep } from '../util.js';
import { START } from '../chesslib.js';
import { col, makeBoard, clockText } from '../board.js';
import { Round, resultText } from '../round.js';
import { Hype } from '../brain/hype.js';
import { Look } from '../brain/look.js';
import { ClonePlayer6 } from '../brain/clone6.js';
import { myRating } from '../who.js';
import { moveSound, play, chord } from '../sound.js';
import { show } from '../winfx.js';
import { cloneTabs, everybody, persona, crowd, speedOf, of } from '../clones.js';
import { Versus, showClocks, takeOver, other } from '../versus.js';
import { seg, bar, meP, scales, judge, bonusOf } from './duel.js';

let cur = null; export function cleanup() { if (cur) { cur.on = false; cur.stop(); } cur = null; }
const ROUND = ['Quarter-finals', 'Semi-finals', 'Final'];
const CUP = '<svg viewBox="0 0 64 64" aria-hidden="true"><path d="M18 8h28v14c0 10-6 17-14 17S18 32 18 22z" fill="#e8b94a"/><path d="M18 12H8v5c0 7 5 11 11 12M46 12h10v5c0 7-5 11-11 12" fill="none" stroke="#e8b94a" stroke-width="4"/><path d="M28 38h8v8h-8z" fill="#c8942c"/><path d="M20 46h24v5H20zM16 51h32v6H16z" fill="#e8b94a"/><path d="M23 12v10c0 6 2 10 5 12" fill="none" stroke="#fff" stroke-opacity=".55" stroke-width="3" stroke-linecap="round"/></svg>', cup = (cls = '') => { const e = h('span', { class: 'cu-cup ' + cls }); e.innerHTML = CUP; return e; };

export async function render(root) {
  cleanup(); document.title = 'Clone cup · Hypechess'; const me = cur = { on: true, stop() { halt(); } }, alive = () => cur === me && me.on && root.isConnected;
  const ui = Round(root, { still: true, onLive: () => { if (G && G.live) G.live.resync(); else if (G) put(G); } }), { cg, clock } = ui, side = h('section', { class: 'panel cl du cu' }); ui.metaEl.hidden = true; ui.side.insertBefore(side, ui.post); ui.root.classList.add('clone-round', 'duel');
  let C = null, G = null, gen = 0, raf = 0, speed = prefs.get('duelSpeed', 1), myR = 1500, minis = []; myRating('bullet').then(r => { if (r) myR = r; });
  side.replaceChildren(cloneTabs('/cup'), h('h1', null, 'Clone cup')); cg.set({ fen: START, viewOnly: true, movable: { color: undefined } }); Hype.load().catch(() => {});
  const E = await everybody(); if (!alive()) return; if (E.M.length < 8) return side.replaceChildren(h('h1', null, 'Clone cup'), h('p', { class: 'cl-p' }, 'The players could not be loaded.'), h('button', { class: 'button', onclick: () => render(root) }, 'Try again'));

  function halt() { gen++; cancelAnimationFrame(raf); if (G) { G.gone = true; if (G.live) G.live.kill(); else G.m.stop(); } G = null; for (const x of minis) x.m.stop(); minis = []; if (C) { if (C.eye) C.eye.end(); C.gone = true; } C = null; }
  const noOffer = () => ui.root.querySelectorAll('.du-t').forEach(e => e.remove()), empty = () => { ui.root.classList.remove('on', 'over'); ui.after(); ui.result('', ''); ui.controls(); ui.post.replaceChildren(); ui.reset(START, []); cg.set({ fen: START, viewOnly: true, lastMove: undefined, check: false, drawable: { autoShapes: [] }, movable: { color: undefined } }); noOffer(); clock.setup(30, 30); };
  const put = g => { const m = g.m, x = m.last; cg.set({ fen: m.ch.fen(), turnColor: col(m.ch.turn()), lastMove: x ? [x.from, x.to] : undefined, check: m.ch.inCheck() ? col(m.ch.turn()) : false, movable: { color: undefined, dests: new Map() } }); };

  // ---------- whose clone is yours ----------
  async function pick() {
    halt(); empty(); ui.players({ name: 'Clone', bot: true }, { name: 'Your clone', bot: true }); const won = await kv.get('cups', {}); if (!alive()) return; const n = Object.keys(won).length;
    side.replaceChildren(cloneTabs('/cup'), h('h1', null, 'Clone cup'), h('p', { class: 'cl-p' }, 'Eight clones, three rounds, one cup. Which one is yours? If it gets into trouble, you take over.'), crowd(E, x => h('button', { type: 'button', class: 'yc-p key cl-fm', title: x.name, onclick: e => { e.currentTarget.disabled = true; field(x); } }, x.pic(''), h('span', null, h('b', null, x.name), h('small', { class: won[x.id] ? 'good' : '' }, won[x.id] ? `${won[x.id]} cup${won[x.id] > 1 ? 's' : ''} won` : x.sub)))), n ? h('p', { class: 'du-s' }, h('b', null, `Cups with ${n} of ${E.M.length + E.C.length} clones`)) : '', h('p', { class: 'cl-from' }, 'Computer players made from public games. The people themselves are not involved.'));
  }
  async function field(mine) {
    const my = ++gen; let F = shuffle(E.M.filter(x => x !== mine)).slice(0, 7), Ps; side.replaceChildren(h('h1', null, 'Clone cup'), h('p', { class: 'cl-p' }, h('i', { class: 'wait-spin sm' }), 'The eight clones are getting ready'));
    try { Ps = new Map(await Promise.all([mine, ...F].map(async x => [x, await persona(x, '30')]))); await Hype.load(); } catch (e) { if (alive() && my === gen) { toast(e.message, 'bad'); pick(); } return; } if (!alive() || my !== gen) return;
    C = { mine, P: Ps, T: 30, r: 0, rounds: [shuffle([mine, ...F])], eye: new Look((navigator.hardwareConcurrency || 2) > 5 ? 2 : 1), took: 0, gone: false }; before();
  }
  // the tree, from the eight at the bottom to the cup at the top
  function tree() {
    const lost = (r, x) => { const y = C.rounds[r + 1] && C.rounds[r + 1][C.rounds[r].indexOf(x) >> 1]; return !!y && y !== x; }, row = (r, n) => h('div', { class: 'cu-r r' + r }, ...Array.from({ length: n / 2 }, (_, i) => h('span', null, ...[0, 1].map(k => { const x = C.rounds[r] && C.rounds[r][2 * i + k]; return x ? h('i', { class: (x === C.mine ? 'me ' : '') + (lost(r, x) ? 'out' : ''), title: x.name }, x.pic('sm')) : h('i', { class: 'no' }); }))));
    const w = C.rounds[3] && C.rounds[3][0]; return h('div', { class: 'cu-b', role: 'img', 'aria-label': 'The cup so far' }, h('div', { class: 'cu-t' }, cup(w ? '' : 'dim'), w ? w.pic('sm') : ''), row(2, 2), row(1, 4), row(0, 8));
  }
  const speeds = () => h('div', { class: 'du-o' }, h('span', null, 'Speed'), seg('Speed', [[1, 'Real'], [2, '2×'], [4, '4×']], speed, k => { speed = k; prefs.set('duelSpeed', k); }));
  function before() {
    empty(); const L = C.rounds[C.r], i = L.indexOf(C.mine), foe = L[i ^ 1]; ui.players(bar(foe), bar(C.mine)); clock.setup(C.T, C.T);
    side.replaceChildren(h('h1', null, ROUND[C.r]), h('p', { class: 'cl-p' }, h('b', null, C.mine.short), ' against ', h('b', null, foe.short), C.r === 2 ? ' for the cup.' : '. The other games run at the same time.'), tree(), h('button', { type: 'button', class: 'button big', onclick: go }, 'Start'), speeds()); window.scrollTo({ top: 0 });
  }

  // ---------- a round ----------
  // your game comes first; the others wait whenever it has a question for the engine
  const VIP = { n: 0, load: () => Hype.load(), run: async (i, t) => { VIP.n++; try { return await Hype.run(i, t); } finally { VIP.n--; } } }, REST = { load: () => Hype.load(), run: async (i, t) => { while (VIP.n > 0) await sleep(8); return Hype.run(i, t); } };
  const eyes = { go: (...x) => C.eye.go(...x), cost: (...x) => C.eye.cost(...x), end() {} }, bot = (x, M) => { const P = C.P.get(x); return new ClonePlayer6(P, { M, base: C.T, borrowed: P.cls !== speedOf(C.T), look: eyes }); };
  const duo = (x, y) => (Math.random() < .5 ? { w: x, b: y } : { w: y, b: x }), through = (pl, w) => (w === 'd' ? pl.b : pl[w]); // a draw counts for Black
  function go() {
    const my = ++gen, c0 = C, L = C.rounds[C.r], i = L.indexOf(C.mine), foe = L[i ^ 1], next = C.rounds[C.r + 1] = Array(L.length / 2).fill(null), T = C.T; ui.root.classList.add('on'); ui.root.classList.remove('over'); let skip = false;
    const pl = duo(C.mine, foe), c = pl.w === C.mine ? 'w' : 'b', S2 = scales(), hint = h('p', { class: 'cl-fa', 'aria-live': 'off' }), treeEl = h('div'), foot = h('div', { class: 'cu-f' }), redraw = () => treeEl.replaceChildren(tree()); redraw(); const g = G = { pl, c, foe, live: null, gone: false };
    const settle = (k, x) => { if (C !== c0 || my !== gen) return; next[k] = x; redraw(); if (next.every(Boolean)) all(); else if (g.fin && !g.lost) wait(); };
    // the other games, small
    minis = []; const box = h('div', { class: 'cu-m n' + (L.length / 2 - 1) }); for (let k = 0; k < L.length / 2; k++) { if (k === i >> 1) continue; const p2 = duo(L[2 * k], L[2 * k + 1]), el = h('div', { class: 'cg-board-el' }), b2 = makeBoard(el, { viewOnly: true, coordinates: false, animation: { enabled: false } }), nm = q => h('span', null, p2[q].short, ' '), tt = { w: h('em'), b: h('em') }, line = q => h('div', { class: 'cu-n' }, nm(q), tt[q]), card = h('div', { class: 'cu-g' }, line('b'), h('div', { class: 'board-wrap' }, el), line('w'));
      const m = new Versus({ bots: { w: bot(p2.w, REST), b: bot(p2.b, REST) }, r: { w: p2.w.r, b: p2.b.r }, T, speed: () => (skip ? 0 : speed), onMove: (x, mv) => { if (!skip || x.log.length % 6 === 0) { b2.set({ fen: x.ch.fen(), lastMove: [mv.from, mv.to] }); tt.w.textContent = clockText(x.t.w); tt.b.textContent = clockText(x.t.b); } }, onStop: () => settle(k, rnd([p2.w, p2.b])), onEnd: (x, w) => { if (C !== c0) return; b2.set({ fen: x.ch.fen() }); const win = through(p2, w); card.classList.add('fin', win === p2.w ? 'ww' : 'wb'); settle(k, win); } }); tt.w.textContent = tt.b.textContent = clockText(T); minis.push({ m }); box.append(card); }
    // yours, big
    const m = g.m = new Versus({ bots: { [c]: bot(C.mine, VIP), [other(c)]: bot(foe, VIP) }, r: { [c]: C.mine.r, [other(c)]: foe.r }, T, speed: () => speed, onStop: () => { toast('The clone engine stopped. Try again.', 'bad'); pick(); },
      onMove: async (x, mv) => { ui.push(mv.san, x.ch.fen(), [mv.from, mv.to]); if (ui.live) put(g); moveSound(mv); const j = await look(mv.color); if (!j || G !== g || g.live || x.over) return; const mine = c === 'w' ? j.v : 1 - j.v; S2.board.set(mine); btn.classList.toggle('hot', mine < .24 || mine > .93); hint.textContent = mine < .24 ? `${C.mine.short} is in trouble. Take over?` : mine > .93 ? 'Nearly won. Finish it yourself?' : ''; },
      onEnd: (x, w, why) => over(w, why) }), look = judge(m, C.eye);
    const btn = h('button', { type: 'button', class: 'du-t', title: `Play on for ${C.mine.short} yourself`, onclick: () => { if (G !== g || g.live || m.over) return; cancelAnimationFrame(raf); noOffer(); C.took++; hint.textContent = `You play on for ${C.mine.short}, with ${bonusOf(T)} extra seconds.`; ui.players(bar(foe), meP()); g.live = takeOver({ ui, m, side: c, elo: myR, bonus: bonusOf(T), onEnd: (res, w, why) => { if (res === 'abort') return pick(); over(w, why, true); } }).g; } }, 'Take over'); noOffer(); ui.root.querySelector('.r-bot .r-user').append(btn);
    ui.orient(c); ui.players(bar(foe), bar(C.mine)); ui.reset(START, []); ui.result('', ''); ui.after(); clock.setup(T, T); cg.set({ viewOnly: false }); put(g); S2.reset(c); side.replaceChildren(h('h1', null, ROUND[C.r]), S2.board, S2.clock, hint, box, treeEl, foot, h('p', { class: 'cl-from' }, 'A draw counts as a win for Black.'), speeds()); play('start'); window.scrollTo({ top: 0 }); m.run(); for (const x of minis) x.m.run();
    const tick = () => { if (G !== g || g.live || m.over || !alive()) return; m.step(); showClocks(ui, m, c); const x = Math.max(.05, clock.t.me), y = Math.max(.05, clock.t.op); S2.clock.set(x / (x + y)); raf = requestAnimationFrame(tick); }; tick();
    // your game is over
    function over(w, why, self = false) {
      if (G !== g || g.fin) return; g.fin = true; cancelAnimationFrame(raf); noOffer(); if (!self) showClocks(ui, m, c); const win = through(pl, w), mine = win === C.mine, [score, l2] = resultText(w, why); g.lost = !mine; ui.result(score, w === 'd' ? `${why} • Black goes through` : l2); ui.controls(); ui.root.classList.add('over'); hint.textContent = ''; for (const e of [S2.board, S2.clock]) e.remove();
      if (!self) { if (mine) { play('win'); if (C.r < 2) show(cg, { title: `${C.mine.short} goes through`, loser: w === 'd' ? null : col(other(w)), small: false }); } else { if (w !== 'd') cg.topple(col(other(w))); play('loss'); } }
      const k = i >> 1; if (mine && next.filter(Boolean).length < next.length - 1) wait(); settle(k, win); if (!mine) { skip = true; foot.replaceChildren(h('p', { class: 'cl-p' }, h('b', null, `${C.mine.short} is out.`), ' The others play on.')); }
    }
    function wait() { if (foot.dataset.w || skip) return; foot.dataset.w = '1'; foot.replaceChildren(h('button', { type: 'button', class: 'button button-empty', onclick: e => { skip = true; e.currentTarget.disabled = true; e.currentTarget.textContent = 'Finishing the other games…'; } }, 'Skip the other games')); }
    // everybody is done
    function all() {
      if (g.lost) return rest(); if (C.r === 2) return won(); C.r++; const x = C.rounds[C.r], f2 = x[x.indexOf(C.mine) ^ 1]; foot.replaceChildren(h('button', { type: 'button', class: 'button big', onclick: before }, `${ROUND[C.r]}: ${f2.short}`)); if (!g.live) chord();
    }
    // you are out: the rest is played quickly, so you know who wins it
    async function rest() {
      const out = C.r; while (C.r < 2) { C.r++; const A = C.rounds[C.r], N = C.rounds[C.r + 1] = Array(A.length / 2).fill(null); for (let k = 0; k < A.length / 2; k++) { const p2 = duo(A[2 * k], A[2 * k + 1]); N[k] = await new Promise(res => { const v = new Versus({ bots: { w: bot(p2.w, Hype), b: bot(p2.b, Hype) }, r: { w: p2.w.r, b: p2.b.r }, T, speed: () => 0, onStop: () => res(p2.b), onEnd: (x, w) => res(through(p2, w)) }); minis.push({ m: v }); v.run(); }); if (C !== c0 || my !== gen || !alive()) return; redraw(); } }
      const w = C.rounds[3][0]; side.replaceChildren(h('div', { class: 'du-e' }, C.mine.pic('xl'), h('h1', null, `Out in the ${ROUND[out].toLowerCase().replace(/s$/, '')}`), h('p', { class: 'cl-p' }, out === 2 ? `${of(foe.short)} clone takes the cup.` : `Beaten by ${of(foe.short)} clone. ${w === foe ? 'It went on to win the cup.' : `The cup goes to ${w.short}.`}`)), treeEl, h('button', { type: 'button', class: 'button big', onclick: () => field(C.mine) }, 'Try again'), h('div', { class: 'du-2' }, h('button', { type: 'button', class: 'button button-empty', onclick: pick }, 'Another clone'), h('a', { class: 'button button-empty', href: `/clone/${encodeURIComponent(foe.id)}?tc=30` }, `Play ${foe.short}`)));
    }
    async function won() {
      const K = await kv.get('cups', {}); K[C.mine.id] = (K[C.mine.id] || 0) + 1; await kv.set('cups', K); if (C !== c0 || !alive()) return; const n = Object.keys(K).length, took = C.took; show(cg, { title: 'The cup is yours', note: `With ${C.mine.short}` }); if (g.live) play('win');
      side.replaceChildren(h('div', { class: 'du-e cu-w' }, cup('big'), h('h1', null, `${C.mine.short} wins the cup`), h('p', { class: 'cl-p' }, `${took ? `You took over ${took === 1 ? 'once' : took + ' times'}.` : 'Without your help.'} ${n === 1 ? 'Your first cup.' : `Cups with ${n} of ${E.M.length + E.C.length} clones.`}`)), treeEl, h('button', { type: 'button', class: 'button big', onclick: pick }, 'Next cup'));
    }
  }
  pick();
}
