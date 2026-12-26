// Hypechess — clone against clone: say who wins, watch, and take over for your side whenever you like. The winner stays (AGPL-3.0-or-later)
// Both sides are the same computer players as on the Clone page (brain/clone6.js), each with its own openings, speed and mistakes.
import { h, kv, prefs, now, rnd, toast } from '../util.js';
import { START } from '../chesslib.js';
import { col } from '../board.js';
import { Round, resultText } from '../round.js';
import { Hype } from '../brain/hype.js';
import { Look } from '../brain/look.js';
import { ClonePlayer6 } from '../brain/clone6.js';
import { photo, myId, myName, myRating } from '../who.js';
import { Facts } from '../facts.js';
import { calm } from '../feel.js';
import { moveSound, play } from '../sound.js';
import { show } from '../winfx.js';
import { cloneTabs, everybody, persona, crowd, speedOf, of } from '../clones.js';
import { Versus, showClocks, takeOver, other } from '../versus.js';

let cur = null; export function cleanup() { if (cur) { cur.on = false; cur.stop(); } cur = null; }
const TIMES = [['15', '15 sec'], ['30', '30 sec'], ['60', '1 min'], ['180', '3 min']], ZERO = { n: 0, right: 0, run: 0, best: 0 };

// ---------- pieces of the page that the cup uses too ----------
export const seg = (label, list, on, set) => h('div', { class: 'seg', role: 'group', 'aria-label': label }, ...list.map(([k, t]) => h('button', { type: 'button', 'aria-pressed': String(k === on), onclick: e => { set(k); e.currentTarget.parentElement.querySelectorAll('button').forEach(z => z.setAttribute('aria-pressed', String(z === e.currentTarget))); } }, t)));
export const bar = x => ({ name: `${x.short} (clone)`, bot: true, pic: x.pic('bar') });
export const meP = () => ({ name: myName(), pic: myId() ? photo(myId(), 'bar', myName()) : null });
// how it stands on the board and on the clocks: two bars, your side on the left
export function scales() { const rail = name => { const i = h('i'), el = h('div', { class: 'du-b' }, h('span', null, name), h('div', null, i)); el.set = v => { i.style.width = `${Math.max(3, Math.min(97, 100 * v))}%`; }; return el; }, board = rail('Board'), clock = rail('Clock'); return { board, clock, reset(c) { for (const x of [board, clock]) { x.className = 'du-b ' + c; x.set(.5); } } }; }
// who stands better after every move; returns { v: White's chance, slip } — slip: the side that has just thrown something away
export function judge(m, eye) { let wc = .5, seen = 0; return async c => { const n = m.log.length, t = m.ch.turn(), fen = m.ch.fen(), v = [...(await eye.go(fen, 1, 16000)).values()][0]; if (v == null || n < seen || m.gone) return null; seen = n; const w = t === 'w' ? v : 1 - v, a = c === 'w' ? wc : 1 - wc, b = c === 'w' ? w : 1 - w; wc = w; return { v: w, slip: n > 10 && a > .38 && a - b > .28 ? c : null, n }; }; }
export const clockWord = s => (s < 10 ? s.toFixed(1) + ' seconds' : s < 90 ? Math.round(s) + ' seconds' : `${Math.floor(s / 60)}:${String(Math.round(s % 60)).padStart(2, '0')}`), bonusOf = T => Math.max(10, Math.round(T / 4));

export async function render(root, a = '', b = '') {
  cleanup(); document.title = 'Clone duel · Hypechess'; const me = cur = { on: true, stop() { halt(); } }, alive = () => cur === me && me.on && root.isConnected;
  const ui = Round(root, { still: true, onLive: () => { if (G && G.live) G.live.resync(); else if (G) put(G); } }), { cg, clock } = ui, side = h('section', { class: 'panel cl du' }); ui.metaEl.hidden = true; ui.side.insertBefore(side, ui.post); ui.root.classList.add('clone-round', 'duel');
  const q = new URLSearchParams(location.search).get('tc'); let tc = TIMES.some(t => t[0] === q) ? q : prefs.get('duelTime', '30'), speed = prefs.get('duelSpeed', 1), G = null, gen = 0, raf = 0, myR = 1500; myRating(speedOf(tc)).then(r => { if (r) myR = r; });
  side.replaceChildren(cloneTabs('/duel'), h('h1', null, 'Who wins?')); cg.set({ fen: START, viewOnly: true, movable: { color: undefined } }); Hype.load().catch(() => {});
  const E = await everybody(), all = [...E.M, ...E.C], find = id => all.find(x => x.id.toLowerCase() === String(id || '').toLowerCase()); if (!alive()) return;
  if (all.length < 2) return side.replaceChildren(h('h1', null, 'Clone duel'), h('p', { class: 'cl-p' }, 'The players could not be loaded.'), h('button', { class: 'button', onclick: () => render(root, a, b) }, 'Try again'));
  let L = find(a) || all[0], R = find(b) || all.find(x => x !== L), champ = null, had = 0; if (L === R) R = all.find(x => x !== L); const seen = new Set();
  const someone = (...not) => { const P = E.M.length > 3 ? E.M : all; let F = P.filter(x => !not.includes(x) && !seen.has(x.id)); if (!F.length) { seen.clear(); F = P.filter(x => !not.includes(x)); } const x = rnd(F); seen.add(x.id); return x; };

  // ---------- before the game: two players, and one question ----------
  function halt() { gen++; cancelAnimationFrame(raf); if (!G) return; const g = G; G = null; g.gone = true; if (g.live) g.live.kill(); else g.m.stop(); g.eye.end(); }
  const speeds = () => h('div', { class: 'du-o' }, h('span', null, 'Speed'), seg('Speed', [[1, 'Real'], [2, '2×'], [4, '4×']], speed, k => { speed = k; prefs.set('duelSpeed', k); }));
  async function pick() {
    halt(); const my = gen; ui.root.classList.remove('on', 'over'); ui.after(); ui.result('', ''); ui.controls(); ui.post.replaceChildren(); ui.orient('w'); ui.reset(START, []); cg.set({ fen: START, viewOnly: true, lastMove: undefined, check: false, drawable: { autoShapes: [] }, movable: { color: undefined } }); noOffer();
    const S = await kv.get('duel', ZERO); if (!alive() || my !== gen) return; clock.setup(+tc, +tc); ui.players(bar(R), bar(L)); history.replaceState(history.state, '', `/duel/${encodeURIComponent(L.id)}/${encodeURIComponent(R.id)}?tc=${tc}`);
    const card = (x, k) => h('div', { class: 'du-c' }, h('button', { type: 'button', class: 'du-w key', onclick: () => start(x) }, x.pic('xl'), h('b', null, x.short), h('small', null, x === champ && had > 1 ? `won ${had} in a row` : x.sub), h('em', null, `${x.short} wins`)), h('button', { type: 'button', class: 'linkish', onclick: () => choose(k) }, 'Somebody else'));
    side.replaceChildren(cloneTabs('/duel'), h('h1', null, 'Who wins?'), h('p', { class: 'cl-p' }, 'Pick your side and watch. You can take over for it at any moment.'), h('div', { class: 'du-p' }, card(L, 'L'), h('span', { class: 'du-v', 'aria-hidden': 'true' }, 'vs'), card(R, 'R')),
      h('div', { class: 'du-o' }, h('span', null, 'Clock'), seg('Clock', TIMES, tc, k => { tc = k; prefs.set('duelTime', k); clock.setup(+k, +k); })), speeds(), S.best > 1 ? h('p', { class: 'du-s' }, h('b', null, `${S.run} in a row`), `Your best is ${S.best}`) : '', h('p', { class: 'cl-from' }, 'Computer players made from public games. The people themselves are not involved.'));
  }
  function choose(k) {
    const here = k === 'L' ? L : R, not = k === 'L' ? R : L, one = x => h('button', { type: 'button', class: 'yc-p key cl-fm', disabled: x === not, 'aria-pressed': String(x === here), onclick: () => { if (k === 'L') L = x; else R = x; champ = null; pick(); } }, x.pic(''), h('span', null, h('b', null, x.name), h('small', null, x === not ? 'Plays already' : x.sub)));
    side.replaceChildren(h('div', { class: 'du-h' }, h('h1', null, 'Who plays?'), h('button', { type: 'button', class: 'linkish', onclick: pick }, 'Back')), crowd(E, one), h('p', { class: 'cl-from' }, 'Somebody missing? ', h('a', { href: '/clone' }, 'Make a clone of them'), ' first, yourself included.')); window.scrollTo({ top: 0 });
  }

  // ---------- the game ----------
  const facts = h('p', { class: 'cl-fa', 'aria-live': 'off' }), S2 = scales(); let said = 0; const tell = (t, strong = false) => { if (!t || (!strong && now() - said < 2400)) return; said = now(); facts.textContent = t; facts.classList.toggle('hot', strong); if (!calm()) facts.animate([{ opacity: .2 }, { opacity: 1 }], { duration: 240 }); };
  const noOffer = () => ui.root.querySelectorAll('.du-t').forEach(e => e.remove());
  const put = g => { const m = g.m, x = m.last; cg.set({ fen: m.ch.fen(), turnColor: col(m.ch.turn()), lastMove: x ? [x.from, x.to] : undefined, check: m.ch.inCheck() ? col(m.ch.turn()) : false, movable: { color: undefined, dests: new Map() } }); };
  async function start(guess) {
    halt(); const my = gen, T = +tc, w = side.querySelectorAll('.du-w'), foe = guess === L ? R : L, hit = [...w][guess === L ? 0 : 1]; w.forEach(x => { x.disabled = true; }); hit.classList.add('on'); hit.querySelector('em').textContent = 'Getting ready…'; let A, Z;
    try { [A, Z] = await Promise.all([persona(guess, tc), persona(foe, tc), Hype.load()]); } catch (e) { if (alive() && my === gen) { toast(e.message, 'bad'); pick(); } return; } if (!alive() || my !== gen) return;
    // your side sits at the bottom, with either colour
    const c = rnd(['w', 'b']), eye = new Look(1), eyes = { go: (...x) => eye.go(...x), cost: (...x) => eye.cost(...x), end() {} }, bot = P => new ClonePlayer6(P, { base: T, borrowed: P.cls !== speedOf(tc), look: eyes }), pl = { [c]: guess, [other(c)]: foe }, say = { [c]: Facts(A, guess.short), [other(c)]: Facts(Z, foe.short) };
    const g = G = { guess, foe, c, pl, eye, T, live: null, gone: false }, m = g.m = new Versus({ bots: { [c]: bot(A), [other(c)]: bot(Z) }, r: { [c]: guess.r, [other(c)]: foe.r }, T, speed: () => speed, onStop: () => { toast('The clone engine stopped. Try again.', 'bad'); pick(); },
      onMove: async (x, mv) => { ui.push(mv.san, x.ch.fen(), [mv.from, mv.to]); if (ui.live) put(g); moveSound(mv); tell(say[mv.color](x.ch)); const j = await look(mv.color); if (!j || G !== g || g.live || x.over) return; const mine = c === 'w' ? j.v : 1 - j.v; S2.board.set(mine); btn.classList.toggle('hot', mine < .24 || mine > .93); if (j.slip) tell(`${x.log[j.n - 1].san}: a slip by ${of(pl[j.slip].short)} clone.`, true); },
      onEnd: (x, res, why) => end(g, res, why) }), look = judge(m, eye); m.gone = false;
    const btn = h('button', { type: 'button', class: 'du-t', title: `Play on for ${guess.short} yourself`, onclick: () => take(g) }, 'Take over'); noOffer(); ui.root.querySelector('.r-bot .r-user').append(btn);
    ui.root.classList.add('on'); ui.orient(c); ui.players(bar(foe), bar(guess)); ui.reset(START, []); clock.setup(T, T); cg.set({ viewOnly: false }); put(g); S2.reset(c); facts.textContent = ''; said = 0; const who = k => h('span', null, pl[k].pic('bar'), h('b', null, pl[k].short), h('i', { class: 'du-k ' + k }));
    side.replaceChildren(h('p', { class: 'du-g' }, 'Your side: ', h('b', null, guess.short)), h('div', { class: 'du-n' }, who(c), who(other(c))), S2.board, S2.clock, facts, speeds()); play('start'); window.scrollTo({ top: 0 }); m.run();
    const tick = () => { if (G !== g || g.live || m.over || !alive()) return; m.step(); showClocks(ui, m, c); const x = Math.max(.05, clock.t.me), y = Math.max(.05, clock.t.op); S2.clock.set(x / (x + y)); raf = requestAnimationFrame(tick); }; tick();
  }
  // you take over for your side
  function take(g) {
    if (G !== g || g.live || g.m.over) return; cancelAnimationFrame(raf); noOffer(); const plus = bonusOf(g.T); ui.players(bar(g.foe), meP()); facts.textContent = '';
    const { g: live, left } = takeOver({ ui, m: g.m, side: g.c, elo: myR, bonus: plus, onEnd: (res, w, why, x) => { g.log = x.log; g.end = x.ch; const n = Math.max(0, Math.ceil((x.log.length - x.from) / 2)); done(g, w, why, res === 'win', res === 'abort' ? ['Stopped', ''] : res === 'win' ? ['You did it yourself', `You beat ${of(g.foe.short)} clone in ${n} move${n === 1 ? '' : 's'}.`] : res === 'draw' ? ['A draw', 'That doesn’t count.'] : [`${of(g.foe.short)} clone won`, `You played the last ${n} move${n === 1 ? '' : 's'} yourself.`], res); } }); g.live = live;
    side.replaceChildren(h('p', { class: 'du-g' }, 'You play on for ', h('b', null, g.guess.short), '.'), h('p', { class: 'cl-p' }, `${plus} extra seconds for you: ${clockWord(left[g.c])} against ${clockWord(left[other(g.c)])}.`));
  }

  // ---------- the end ----------
  function end(g, w, why) { if (G !== g) return; cancelAnimationFrame(raf); noOffer(); showClocks(ui, g.m, g.c); g.log = g.m.log; g.end = g.m.ch; const right = w === g.c; if (w === 'd') play('draw'); else if (right) { play('win'); show(cg, { title: `${g.guess.short} wins`, note: 'Your side', loser: col(other(w)) }); } else { cg.topple(col(other(w))); play('loss'); }
    done(g, w, why, right, w === 'd' ? ['A draw', 'That doesn’t count.'] : right ? [`${g.guess.short} wins`, ''] : [`${g.foe.short} wins`, ''], right ? 'win' : w === 'd' ? 'draw' : 'loss'); }
  async function done(g, w, why, right, [big, small], res) {
    const S = await kv.get('duel', ZERO); let was = S.run; if (res === 'win' || res === 'loss') { S.n++; if (right) { S.right++; S.run++; S.best = Math.max(S.best, S.run); } else S.run = 0; await kv.set('duel', S); } if (!alive() || G !== g) return;
    const x = w === g.c ? g.guess : g.foe; if (w && w !== 'd' && !(g.live && w === g.c)) { had = champ === x ? had + 1 : 1; champ = x; } const line = [small, res === 'win' ? (S.run > 1 ? `${S.run} right in a row${S.run === S.best ? ', your best' : ''}.` : 'You were right.') : res === 'loss' ? (was > 1 ? `Your run ends at ${was}.` : 'Wrong side this time.') : ''].filter(Boolean).join(' ');
    const [score, l2] = resultText(w, why); ui.result(score, l2); ui.controls(); ui.root.classList.add('over'); const stay = w && w !== 'd' ? x : g.guess, V = g.end.history(), nm = c => (g.live && c === g.c ? myName() : `${g.pl[c].short} (clone)`);
    side.replaceChildren(h('div', { class: 'du-e' }, (w && w !== 'd' ? x : g.guess).pic('xl'), h('h1', null, big), line ? h('p', { class: 'cl-p' }, line) : ''), h('button', { type: 'button', class: 'button big', onclick: () => { const n = someone(stay); [L, R] = Math.random() < .5 ? [stay, n] : [n, stay]; pick(); } }, `Who can beat ${stay.short}?`), h('div', { class: 'du-2' }, h('button', { type: 'button', class: 'button button-empty', onclick: () => pick() }, 'Same two again'), h('a', { class: 'button button-empty', href: `/clone/${encodeURIComponent(stay.id)}?tc=${tc}` }, `Play ${stay.short}`)));
    ui.after(V.length > 1 ? h('button', { type: 'button', class: 'button button-empty review-btn', onclick: () => import('./review.js').then(m => m.openReview({ white: { name: nm('w'), rating: g.pl.w.r }, black: { name: nm('b'), rating: g.pl.b.r }, moves: V, clocks: g.log.map(l => l.left), tc: g.T, result: w === 'd' ? '½-½' : w === 'w' ? '1-0' : '0-1', reason: why, orient: g.c, back: '/duel' })) }, 'Game review') : null);
  }
  pick();
}
