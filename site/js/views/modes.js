// Hypechess — modes: short games with one rule changed, and your own losses to play again (AGPL-3.0-or-later)
// One clock and Shrinking clock are played against a human-like player of your level; that level moves with your results.
import { h, kv, go, rnd, prefs, toast } from '../util.js';
import { makeBoard, col, Live, clockText } from '../board.js';
import { Round, confirmBtn, resultText, winnerOf, reasonWord } from '../round.js';
import { Chess, START } from '../chesslib.js';
import { Hype } from '../brain/hype.js';
import { plainPlayer } from '../brain/plain.js';
import { myId, myRating, whoBox, setMyId } from '../who.js';
import { nameOf } from '../data.js';
import { loadBox, loadGames, findBlunders, groupOf } from '../blunders.js';
import { postGame } from '../postgame.js';
import { markActivity } from '../streak.js';
import { roll, land } from '../feel.js';
import { RUSH } from './rush.js';
import { men } from './lobby.js';
import { famous } from '../brain/famous.js';
import { skyline } from '../skyline.js';

let live = null, sub = null, seq = 0;
export function cleanup() { seq++; if (live) live.kill(); live = null; if (sub) sub.cleanup(); sub = null; }
const PLAY = {
  one: { path: 'one-clock', name: 'One clock', line: 'You share one clock. Whoever has to move when it runs out loses.', tc: 'One clock, 30 sec' },
  shrink: { path: 'shrinking-clock', name: 'Shrinking clock', line: 'Three seconds for your first move, and a little less for every move after it.', tc: '3 sec a move, shrinking' },
  again: { path: 'second-chance', name: 'Second chance', line: 'Games you lost, from the move that lost them. This time, win.', tc: 'Your own game' },
};
const ALL = { again: PLAY.again, mates: RUSH.mates, traps: RUSH.traps, one: PLAY.one, shrink: PLAY.shrink }, keyOf = p => Object.keys(ALL).find(k => ALL[k].path === p);
const limit = n => (n < 1 ? 8 : Math.max(.5, 3 - .07 * (n - 1))); // seconds for your n-th move
const mini = (fen, side, last, shapes = []) => { const el = h('div', { class: 'cg-board-el' }); requestAnimationFrame(() => el.isConnected && makeBoard(el, { fen, orientation: col(side), lastMove: last, viewOnly: true, coordinates: false, animation: { enabled: false }, drawable: { enabled: false, visible: true, autoShapes: shapes } })); return h('div', { class: 'tb' }, el); };
const store = async () => kv.get('modes', {});

export async function render(root, path) {
  cleanup(); if (!path) return hall(root); const k = keyOf(path); if (!k) return go('/modes', true);
  if (RUSH[k]) { sub = await import('./rush.js'); return sub.render(root, k); } return k === 'again' ? again(root) : ruled(root, k);
}

// the positions worth another try: moves that lost a lost game, biggest first within the newest games
const lossCards = B => { const by = new Map(); for (const c of B.cards) { const g = B.games[c.gid]; if (!g || g.s !== 0 || !c.loss || c.loss < .18 || (c.clk != null && c.clk < 2)) continue; const o = by.get(c.gid); if (!o || c.loss > o.loss) by.set(c.gid, c); } return [...by.values()].sort((a, b) => b.end - a.end); };

// ---------- all of them ----------
async function hall(root) {
  const my = seq, id = myId(), [M, B] = await Promise.all([store(), loadBox(id)]); if (my !== seq) return; const lost = lossCards(B), next = lost.find(c => !c.saved) || lost[0];
  const best = k => { const m = M[k]; if (!m) return ''; return k === 'one' ? `Your level ${m.r}` : k === 'shrink' ? `Best ${m.best} moves` : k === 'again' ? '' : `Best ${m.best}`; };
  const bars = h('div', { class: 'mo-bars', 'aria-hidden': 'true' }, ...Array.from({ length: 12 }, (_, i) => h('i', { style: `height:${100 - i * 7.4}%` })), h('b', { class: 'n' }, '1.8s')), clock = h('div', { class: 'mo-clock', 'aria-hidden': 'true' }, men('wK'), h('b', { class: 'n' }, '0:17'), men('bK'));
  const tile = (k, art, text, btn, extra = '') => h('a', { class: 'tr-big tile mo-t', href: '/modes/' + ALL[k].path }, art, h('div', { class: 'tr-t' }, h('h2', null, ALL[k].name), h('p', null, text), extra, h('span', { class: 'button' }, btn), best(k) ? h('small', null, best(k)) : ''));
  const six = h('a', { class: 'tr-big tile mo-t', href: '/clone' }), g = next && B.games[next.gid], saved = lost.filter(c => c.saved).length;
  root.replaceChildren(h('div', { class: 'train mo' }, h('header', { class: 'tr-top' }, h('div', null, h('h1', null, 'Modes'), h('p', null, 'Short games with a twist. Each one trains something you need in hyperbullet.'))),
    h('div', { class: 'mo-g' },
      tile('again', next ? mini(next.at, next.at.split(' ')[1], next.lead && next.lead.m.length ? [next.lead.m.at(-1).slice(0, 2), next.lead.m.at(-1).slice(2, 4)] : undefined) : mini('r2q1rk1/pp2bppp/2n1bn2/3p4/3N4/2N1B1P1/PP2PPBP/R2Q1RK1 b - - 0 1', 'b'), next ? ['You lost to ', h('b', null, g.opp), '. ', h('b', null, next.san), ' was the move that lost it. Take over from there.'] : PLAY.again.line, 'Play it again', lost.length ? h('small', null, `${lost.length} games waiting${saved ? `, ${saved} turned around` : ''}`) : ''),
      tile('mates', mini('r1n2rk1/pbpn3p/1pBPp1p1/1N2bpq1/8/2N5/PPP3PP/R2Q1RK1 b - - 0 1', 'b', ['d3', 'c4']), 'Mate in one, one minute. A real player had each of these and missed it.', 'Play'),
      tile('traps', mini('r1bqkb1r/pppp1ppp/2n5/4p3/2B1n3/2N2N2/PPPP1PPP/R1BQK2R w KQkq - 0 1', 'w', ['f6', 'e4'], [{ orig: 'c3', dest: 'e4', brush: 'blue' }]), 'A piece looks free. Two seconds to decide: take it, or leave it?', 'Play'),
      tile('one', clock, PLAY.one.line, 'Play'), tile('shrink', bars, PLAY.shrink.line, 'Play'), six)));
  famous().then(L => { const f = L[Math.floor(Date.now() / 864e5) % Math.max(1, L.length)]; if (!f || my !== seq) return six.remove(); const cv = h('canvas', { 'aria-hidden': 'true' }), who = f.name.split(' ')[0]; six.href = '/clone/' + f.id; six.replaceChildren(h('div', { class: 'mo-sky', style: `--c:${f.colour}` }, cv), h('div', { class: 'tr-t' }, h('h2', null, `Beat ${who}`), h('p', null, `A clone of ${f.name}, with a few seconds on the clock against your thirty. Win and ${who} gets more time.`), h('span', { class: 'button' }, 'Play'), h('small', null, 'A different master every day'))); requestAnimationFrame(() => skyline(cv, f.tower, { man: 'w' + f.man, spot: f.spot })); });
  land(root.querySelectorAll('.mo-t'), { step: 40 });
}

// ---------- a game with another clock ----------
async function ruled(root, k) {
  const my = seq, K = PLAY[k], M = await store(), S = M[k] || { r: Math.round(((await myRating('bullet')) || 1200) / 10) * 10, n: 0, best: 0, runs: [] }; if (my !== seq) return;
  const one = k === 'one', me = rnd(['w', 'b']), bot = plainPlayer(S.r, { base: 30 }), start = Date.now();
  await play({ root, my, K, me, bot, foe: `Player ${S.r}`, rating: S.r, time: one ? [30, 30] : [limit(0), limit(0)], opts: one ? { oneClock: true } : { limit }, tune: (r, L) => { if (!one) { const s = r.secs; r.secs = Math.min(s, L * (.45 + .5 * Math.random())); if (L <= .8 && Math.random() < .07 + (.8 - L) * .45) r.secs = L + .05; } return r; }, base: 30,
    done: async (res, moves, box) => {
      if (res === 'abort') return; const was = S.r, step = S.n < 6 ? 60 : 30; S.r = Math.max(400, Math.min(3000, S.r + (res === 'win' ? step : res === 'loss' ? -step : 0))); S.n++; const top = !one && moves > (S.best || 0); if (!one) S.best = Math.max(S.best || 0, moves); S.runs = [...(S.runs || []), { at: Date.now(), v: one ? S.r : moves }].slice(-40); const all = await store(); all[k] = S; await kv.set('modes', all); if (my !== seq) return;
      const n = h('b', { class: 'n' }, String(was)); setTimeout(() => roll(n, S.r, { from: was, ms: 700 }), 350); box.prepend(h('div', { class: 'mo-r' }, one ? '' : h('p', null, h('b', { class: 'n' }, moves), h('span', null, `moves survived${top && S.n > 1 ? '. New best' : S.best > moves ? `. Best ${S.best}` : ''}`)), h('p', null, n, h('span', null, 'your level in this mode'))));
    }, next: () => render(root, K.path), start });
}

// ---------- your losses, from the move that lost them ----------
async function again(root) {
  const my = seq, id = myId(), box = t => root.replaceChildren(h('div', { class: 'box st3 mo-w' }, h('h1', null, PLAY.again.name), ...[].concat(t)));
  if (!id) return box([h('p', null, PLAY.again.line), whoBox({ big: true, focus: true, pick: x => { setMyId(x); render(root, PLAY.again.path); } })]);
  let B = await loadBox(id), L = lossCards(B), fresh = L.filter(c => !c.saved); if (my !== seq) return;
  if (fresh.length < 2) { const say = h('p', null, 'Looking through your newest losses…'); if (!L.length) box([say, h('i', { class: 'wait-spin' })]);
    const more = (async () => { const games = await loadGames(id); if (my !== seq) return; const n = {}; for (const g of games) { const q = groupOf(g.tc); n[q] = (n[q] || 0) + 1; } const gr = Object.keys(n).sort((a, b) => n[b] - n[a])[0]; await findBlunders(id, B, games.filter(g => g.s === 0), gr, { want: 400, maxGames: L.length ? 12 : 30, stop: () => my !== seq || (!L.length && lossCards(B).length >= 2), onStatus: (i, m) => { say.textContent = `Looking through your newest losses, ${i} of ${m}`; } }); })().catch(e => { if (my === seq && !L.length) say.textContent = e.message; });
    if (!L.length) { await more; if (my !== seq) return; L = lossCards(B); fresh = L.filter(c => !c.saved); if (!L.length) return box([h('p', null, 'No clear turning point in your newest losses. Play a few more games and come back.'), h('a', { class: 'button', href: '/modes' }, 'Modes')]); } }
  const last = prefs.get('againLast', ''), c = fresh.find(x => x.id !== last) || fresh[0] || L.find(x => x.id !== last) || L[0]; prefs.set('againLast', c.id); const g = B.games[c.gid], me = c.at.split(' ')[1], base = parseInt(g.tc, 10) || 60, had = [c.clk ?? base / 2, (g.clk && g.clk[c.ply - 1]) ?? base / 2], up = Math.max(0, 5 - Math.min(...had)), t = had.map(x => +(x + up).toFixed(1));
  const bot = plainPlayer(g.or || 1500, { base, off: c.ply });
  await play({ root, my, K: PLAY.again, me, bot, foe: g.opp, rating: g.or || 1500, fen: c.at, time: t, opts: {}, tune: r => r, base, off: c.ply, intro: [h('b', null, `You played ${c.san} here and lost.`), ` ${clockText(t[0])} for you, ${clockText(t[1])} for ${g.opp}.`], arrow: null,
    done: async (res, moves, el) => { if (res === 'abort') return; const B2 = await loadBox(id), x = B2.cards.find(q => q.id === c.id); if (x && res === 'win') { x.saved = 1; await kv.set('blunders2:' + id.toLowerCase(), B2); } if (my !== seq) return; const all = lossCards(B2), s = all.filter(q => q.saved).length; el.prepend(h('p', { class: 'cl-next' }, h('b', null, res === 'win' ? 'You turned it around.' : res === 'draw' ? 'Saved half a point.' : 'Lost again.'), ` ${s} of ${all.length} turned around so far.`)); }, next: () => render(root, PLAY.again.path) });
}

// ---------- the game itself ----------
async function play({ root, my, K, me, bot, foe, rating, fen = START, time, opts, tune, base, off = 0, intro = null, done, next }) {
  const ui = Round(root, { orientation: me, onLive: () => live && live.resync() }), { cg, clock } = ui, meP = { name: nameOf(myId()) || 'You' }, foeP = { name: foe, rating: /^Player/.test(foe) ? '' : rating, bot: true }; ui.orient(me); ui.players(foeP, meP); ui.metaEl.hidden = true; ui.reset(fen, []);
  const start = Date.now(), side = h('section', { class: 'panel mo-p' }, h('a', { class: 'linkish', href: '/modes' }, 'Modes'), h('h1', null, K.name), h('p', null, ...(intro || [K.line]))); ui.side.insertBefore(side, ui.post); ui.root.classList.add('mo-round');
  cg.set({ fen, orientation: col(me), movable: { color: undefined } }); clock.setup(time[0], time[1], !!opts.oneClock); if (opts.limit) clock.t0me = time[0];
  const veil = h('div', { class: 'bl-cover' }, h('b', null, 'Waking your opponent…')); ui.boardEl.parentNode.append(veil); try { await Hype.load(); } catch (e) { veil.replaceChildren(h('b', null, 'The engine did not load.'), h('button', { class: 'button', onclick: next }, 'Try again')); return; } if (my !== seq) return;
  veil.replaceChildren(h('b', null, K.name), h('span', null, ...(intro || [K.line])), h('button', { class: 'button big', onclick: () => begin() }, 'Start')); const key = e => { if (e.key === 'Enter' && veil.isConnected) { e.preventDefault(); removeEventListener('keydown', key); begin(); } }; addEventListener('keydown', key);
  let made = 0, ended = false;
  function begin() {
    removeEventListener('keydown', key); if (!veil.isConnected || my !== seq) return; veil.remove();
    const leave = () => (live.log.some(l => l.by === 'me') ? confirmBtn('flag', 'Resign', () => live.finish('loss', 'You resigned.', 'resign')) : confirmBtn('x', 'Abort game', () => live.finish('abort', 'Game aborted.')));
    const mine = live = new Live({ cg, clock, fen, me, myTime: time[0], opTime: time[1], ...opts, isPast: () => !ui.live,
      pick: async ch => { const L = clock.left('op'), o = opts.limit ? { left: Math.max(.3, L * 4), oppLeft: Math.max(.3, L * 4) } : { left: clock.left('op'), oppLeft: clock.left('me') }; let r; try { r = await bot.pick(ch, { ...o, base, inc: 0, oppElo: rating }); } catch (e) { if (!ended) mine.finish('abort', 'The engine stopped. Start again.'); return new Promise(() => {}); } if (r.resign) { r = { move: ch.moves({ verbose: true })[0], secs: .4, ms: 400 }; } mine.last = tune({ ...r }, opts.limit ? opts.limit(mine.log.filter(l => l.by === 'op').length) : 0); return r.move; },
      delay: () => (mine.last ? mine.last.secs * 1000 : 300), cost: () => (mine.last ? mine.last.secs : null),
      onMove: gm => { const H = gm.ch.history({ verbose: true }), m = H.at(-1); if (m && H.length === ui.list.length + 1) ui.push(m.san, gm.ch.fen(), [m.from, m.to], { by: m.color }); made = gm.log.filter(l => l.by === 'me').length; if (!gm.over && gm.ch.turn() === me && !opts.limit) bot.ponder(gm.ch, { left: clock.t.op, oppLeft: clock.t.me, base, inc: 0, oppElo: rating }); if (!gm.over) ui.controlsFor(made > 0, () => [leave()]); },
      onEnd: async (res, why, gm, kind) => {
        ended = true; bot.end(); const [score, line] = resultText(winnerOf(res, me), res === 'abort' ? '' : reasonWord(kind === 'resign' ? (me === 'w' ? 'White resigned' : 'Black resigned') : why)); ui.result(score, line); ui.controls();
        ui.after(h('button', { class: 'button', onclick: next }, K === PLAY.again && res === 'win' ? 'Next game' : 'Again'), h('a', { class: 'button button-empty', href: '/modes' }, 'Modes')); await done(res, made, ui.post); if (res === 'abort') return; markActivity('mode').catch(() => {});
        const V = gm.ch.history({ verbose: true }); if (V.length < 8 || off) return; const G = { id: 'mode:' + start, site: 'bot', c: me, tc: '30', san: V.map(m => m.san), clk: V.map((m, i) => (gm.log[i] ? +gm.log[i].left.toFixed(2) : null)), s: res === 'win' ? 1 : res === 'draw' ? .5 : 0, how: /mate/i.test(why) ? 'checkmated' : /flag/i.test(why) ? 'timeout' : 'other', opp: foe, end: Math.floor(Date.now() / 1000) }; postGame(ui, G, { dead: () => live !== mine, them: 'them' }).catch(() => {});
      } }); ui.controls(leave()); live.begin();
  }
}
