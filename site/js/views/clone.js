// hypechess — play a clone: a computer player that plays like one particular person (AGPL-3.0-or-later)
// Their openings, style, care and speed are learned from their own games by brain/persona6.js and kept in this browser; brain/clone6.js plays them.
import { h, go, rnd, prefs, kv, bus, toast, fint } from '../util.js';
import { syncPlayer, playerId, isLi, nameOf, baseOf } from '../data.js';
import { START } from '../chesslib.js';
import { makeBoard, playerBar, Clock, Live, col } from '../board.js';
import { play as sound } from '../sound.js';
import { Hype } from '../brain/hype.js';
import { ClonePlayer6 } from '../brain/clone6.js';
import { loadPersona } from '../brain/persona6.js';
import { famousOf, famousPersona } from '../brain/famous.js';
import { SPEEDS, MIN_GAMES, speedCounts, trimForBuild } from '../brain/speeds.js';
import { myId, nameBox, lookup, isMe, picOf } from '../who.js';
import { CFG, ready as settings } from '../config.js';

let life = 0, undo = [];
export function cleanup() { life++; undo.splice(0).forEach(f => f()); }

const speedOfTc = tc => { const [b, i = 0] = String(tc).split('+').map(Number), t = b + 40 * i; return t < 180 ? 'bullet' : t < 600 ? 'blitz' : 'rapid'; };
const TIMES = ['15', '30', '60', '180', '300', '600'], clockName = tc => { const b = baseOf(tc), i = +String(tc).split('+')[1] || 0; return (b < 60 ? b + ' sec' : +(b / 60).toFixed(1) + ' min') + (i ? ' +' + i : ''); };
// the speed a clone learns from: the one asked for, or the nearest one they play enough
const NEAR = { bullet: ['bullet', 'blitz', 'rapid'], blitz: ['blitz', 'bullet', 'rapid'], rapid: ['rapid', 'blitz', 'bullet'] }, sourceOf = (counts, s) => NEAR[s].find(x => counts[x].n >= MIN_GAMES) || null;
const favourite = counts => Object.entries(Object.assign({}, ...SPEEDS.map(s => counts[s].tcs))).filter(([t]) => baseOf(t) <= 1800).sort((a, b) => b[1] - a[1]).map(x => x[0])[0];

// ---------- learning: one clone at a time, in its own worker. It goes on while you look at other pages of the site ----------
let job = null;
function learn(id, cls, games) {
  const key = id.toLowerCase() + ':' + cls; if (job && job.key === key) return job; if (job) job.stop();
  const w = new Worker(new URL('../brain/clone-build-worker.js', import.meta.url), { type: 'module' }), j = { key, f: 0, early: null, tell: () => {} }, end = () => { w.terminate(); if (job === j) job = null; };
  j.done = new Promise((res, rej) => {
    w.onmessage = e => { const m = e.data; if (m.t === 'progress') { j.f = m.f; j.tell(); } else if (m.t === 'early') { j.early = m.P; j.tell(); } else if (m.t === 'done') { end(); res(m.P); } else if (m.t === 'error') { end(); rej(new Error(m.error)); } };
    w.onerror = e => { e.preventDefault(); end(); rej(new Error('Learning from the games stopped. Try again.')); }; j.stop = () => { end(); rej(Object.assign(new Error('stopped'), { stopped: true })); };
  }); j.done.catch(() => {});
  w.postMessage({ name: id, cls, games: trimForBuild(games, cls), workers: Math.max(1, Math.min(4, (navigator.hardwareConcurrency || 2) - 2)) }); // one core stays free for the page, one for the clone you may already be playing
  return (job = j);
}

export async function render(root, a = '') {
  const mine = ++life, gone = () => mine !== life, id = playerId(a), top = playerBar('', 'b'), bottom = playerBar(nameOf(myId()) || 'You', 'w'), boardEl = h('div', { class: 'board' }), side = h('div', { class: 'side' });
  root.append(h('div', { class: 'play' }, h('div', null, top.el, boardEl, bottom.el), side));
  const cg = makeBoard(boardEl, { fen: START, viewOnly: true }), clock = new Clock(bottom.clock, top.clock); let game = null, bot = null; undo.push(() => { if (game) game.kill(); if (bot) bot.end(); cg.destroy(); }); Hype.load().catch(() => {}); // the engine gets ready while they type
  if (!id) return choose(); top.name('Clone of ' + nameOf(id));
  for (const [b, x] of [[top, id], [bottom, myId()]]) { b.pic(''); picOf(x).then(u => { if (u && !gone()) b.pic(u); }); }

  // ---------- who? ----------
  async function choose() {
    top.el.hidden = bottom.el.hidden = true; side.classList.add('first'); const me = myId(), names = h('div', { class: 'names', hidden: true });
    side.append(h('section', { class: 'box' }, h('h1', null, 'Play a clone'), h('p', null, 'Type a chess.com or Lichess name and play a computer with their openings, their style and their speed.'), nameBox({ button: 'Clone', pick: x => go('/clone/' + encodeURIComponent(x)), label: 'Name of a player', focus: true }), names));
    const had = (await kv.get('clones', [])).filter(x => x.id.toLowerCase() !== me.toLowerCase()); if (gone()) return;
    const row = (x, small) => h('button', { type: 'button', onclick: () => go('/clone/' + encodeURIComponent(x)) }, nameOf(x), h('span', null, small)); names.append(...(me ? [row(me, 'Yourself')] : []), ...had.slice(0, 7).map(x => row(x.id, x.r || (isLi(x.id) ? 'Lichess' : 'chess.com')))); names.hidden = !names.children.length;
  }

  // ---------- one player ----------
  let P = null, counts = null, games = null, turn = 0, tc = prefs.get('cloneClock', ''), colour = prefs.get('cloneColour', 'r'), myR = null; const fam = await famousOf(id).catch(() => null); await settings; if (gone()) return;
  const line = h('p', { class: 'dim', 'aria-live': 'polite' }), fill = h('i'), bar = h('div', { class: 'bar', hidden: true }, fill), times = h('div', { class: 'pick fit', role: 'group', 'aria-label': 'Clock' }), sides = h('div', { class: 'pick fit', role: 'group', 'aria-label': 'Your colour' }), start = h('button', { class: 'btn big', disabled: true, onclick: () => begin() }, 'Play'), tally = h('p', { class: 'dim' }), more = h('div', { class: 'row' });
  const setup = h('section', { class: 'box stack' }, h('div', { class: 'head' }, h('h1', null, 'Clone of ' + nameOf(id)), h('a', { class: 'end', href: '/' }, 'Someone else')), line, bar, times, sides, start, tally, more, h('p', { class: 'dim small' }, isMe(id) ? 'A computer player made from your public games.' : `A computer player made from public games. ${nameOf(id)} has nothing to do with it.`)), after = h('section', { class: 'box stack', hidden: true });
  side.append(after, setup);
  if (CFG.v.clones.off.includes(id.toLowerCase())) { line.textContent = `${nameOf(id)} does not want to be cloned.`; times.hidden = sides.hidden = start.hidden = true; return; }
  const paintSides = () => sides.replaceChildren(...[['w', 'White'], ['r', 'Random'], ['b', 'Black']].map(([c, t]) => h('button', { type: 'button', 'aria-pressed': String(c === colour), onclick: () => { colour = c; prefs.set('cloneColour', c); paintSides(); if (!playing()) cg.set({ orientation: c === 'b' ? 'black' : 'white' }); } }, t)));
  const playing = () => game && !game.over, showClock = () => { if (!playing()) { clock.setup(baseOf(tc), baseOf(tc)); } };
  function paintTimes() {
    const fav = counts && favourite(counts), L = [...new Set([...TIMES, fav, tc].filter(Boolean))].sort((x, y) => baseOf(x) + 40 * (+x.split('+')[1] || 0) - baseOf(y) - 40 * (+y.split('+')[1] || 0));
    times.replaceChildren(...L.map(t => h('button', { type: 'button', 'aria-pressed': String(t === tc), title: t === fav ? 'What they play most' : null, onclick: () => { const was = speedOfTc(tc); tc = t; prefs.set('cloneClock', t); paintTimes(); showClock(); if (speedOfTc(t) !== was) get(); } }, clockName(t))));
  }
  const ready = p => { P = p; start.disabled = false; if (playing() && bot) bot.learn(p); }, fail = e => { if (gone() || e.stopped) return; bar.hidden = true; line.className = 'err'; line.textContent = /not found|closed/i.test(e.message) ? `There is no open account called ${nameOf(id)} on ${isLi(id) ? 'Lichess' : 'chess.com'}.` : e.message; };
  const facts = (p, src) => { const n = `${fint(p.stats ? p.stats.games : p.games)} ${src} games`; return (p.rating ? `Rated ${p.rating}. ` : '') + (src === speedOfTc(tc) ? `Learned from ${n}.` : `They hardly play ${speedOfTc(tc)}, so this is learned from ${n}.`); };
  async function load(months, fresh) { games = await syncPlayer(id, (t, f, n) => { if (!gone() && turn === fresh) { bar.hidden = false; fill.style.width = 30 * f + '%'; line.textContent = n ? `${fint(n)} games found` : 'Looking for their games'; } }, { months }); return games; }
  // the clone for the chosen speed: kept here from before, ready-made, or learned now
  async function get({ again = false } = {}) {
    const my = ++turn, here = () => !gone() && my === turn; P = null; start.disabled = true; line.className = 'dim'; more.replaceChildren(); bar.hidden = true;
    try {
      if (!counts) { counts = fam ? Object.fromEntries(SPEEDS.map(s => [s, fam.speeds[s] || { n: 0, tcs: {} }])) : await kv.get('clonemeta:' + id.toLowerCase(), null); if (!here()) return; }
      if (!counts || again) { line.textContent = 'Looking for their games'; await load(13, my); if (!here()) return; counts = speedCounts(games); kv.set('clonemeta:' + id.toLowerCase(), counts); }
      if (!tc) tc = favourite(counts) || '60'; paintTimes(); showClock(); const src = sourceOf(counts, speedOfTc(tc)); if (!src) throw new Error(`${nameOf(id)} has fewer than ${MIN_GAMES} games in the last year. That is too few to learn from.`);
      if (!again) { const p = (fam && await famousPersona(id, src).catch(() => null)) || await loadPersona(id, src); if (!here()) return; if (p) { ready(p); line.textContent = facts(p, src); remember(); if (!fam && Date.now() - p.built > 3 * 864e5) more.replaceChildren(h('button', { type: 'button', class: 'link', onclick: () => get({ again: true }) }, 'Learn from their newest games')); return; } }
      if (!games) await load(13, my); if (!here()) return; if (!isLi(id) && counts[src].n < 1000) { await load(48, my).catch(() => {}); if (!here()) return; } // few games this year: the years before count as well
      const j = learn(id, src, games), tell = () => { if (!here()) return; bar.hidden = false; fill.style.width = 30 + 70 * j.f + '%'; if (j.early && !P) ready(j.early); line.textContent = P ? 'You can play now. It gets closer to them while it learns.' : 'Learning how they play'; }; j.tell = tell; tell();
      const p = await j.done; if (!here()) return; bar.hidden = true; ready(p); line.textContent = facts(p, src); remember();
    } catch (e) { if (here()) fail(e); }
  }
  async function remember() { const L = (await kv.get('clones', [])).filter(x => x.id.toLowerCase() !== id.toLowerCase()); L.unshift({ id, r: P && P.rating }); kv.set('clones', L.slice(0, 12)); }
  async function score(res) { const all = await kv.get('clonescore', {}), s = all[id.toLowerCase()] ||= { w: 0, l: 0, d: 0 }; if (res) { s[res === 'win' ? 'w' : res === 'loss' ? 'l' : 'd']++; await kv.set('clonescore', all); } const n = s.w + s.l + s.d; tally.textContent = n ? `Against this clone you won ${s.w}, lost ${s.l}${s.d ? `, drew ${s.d}` : ''}.` : ''; }
  paintTimes(); paintSides(); cg.set({ orientation: colour === 'b' ? 'black' : 'white' }); score(); get(); if (myId()) lookup(myId()).then(p => { myR = p && p.r; }).catch(() => {});

  // ---------- the game ----------
  function begin() {
    if (!P || playing()) return; if (bot) bot.end(); const me = colour === 'r' ? rnd(['w', 'b']) : colour, [base, inc = 0] = tc.split('+').map(Number), cls = speedOfTc(tc), mineR = (myR && myR[cls]) || P.rating, began = Date.now(), now = tc; bus.emit('did', 'clone');
    const B = bot = new ClonePlayer6(P, { base, borrowed: P.cls !== cls }), ctx = () => ({ left: clock.left('op'), oppLeft: clock.left('me'), base, inc, oppElo: mineR }); setup.hidden = true; after.hidden = false; top.side = me === 'w' ? 'b' : 'w'; bottom.side = me; for (const b of [top, bottom]) b.material(START);
    const resign = h('button', { class: 'btn plain', onclick: () => { if (!G.log.some(l => l.by === 'me')) { G.kill(); close(); } else if (resign.dataset.sure) G.finish('loss', 'You resigned.', 'resign'); else { resign.dataset.sure = '1'; resign.textContent = 'Really resign?'; setTimeout(() => { delete resign.dataset.sure; resign.textContent = 'Resign'; }, 3000); } } }, 'Resign'), close = () => { after.hidden = true; setup.hidden = false; cg.set({ fen: START, lastMove: undefined, check: false, viewOnly: true }); showClock(); };
    after.replaceChildren(h('p', { class: 'dim' }, `${clockName(now)} against the clone of ${nameOf(id)}`), h('div', { class: 'row' }, resign)); boardEl.scrollIntoView({ block: 'nearest' });
    const G = game = new Live({ cg, clock, fen: START, me, myTime: base, opTime: base, inc,
      pick: async ch => { let r; try { r = await B.pick(ch, ctx()); } catch (e) { console.error(e); if (!G.over) { G.kill(); close(); toast('The clone stopped. Start a new game.', 'bad'); } return new Promise(() => {}); } return r.resign ? { resign: true, ms: r.ms } : r.move; }, // it never sits there and lets its clock run out
      delay: () => (B.last ? B.last.ms : 300), cost: () => (B.last && B.last.secs != null ? B.last.secs : null),
      onMove: (g, m, by) => { for (const b of [top, bottom]) b.material(g.ch.fen()); if (by === 'op' && !g.over) B.ponder(g.ch, ctx()); },
      onEnd: (res, why, g, kind) => {
        B.end(); sound(res); score(res); const V = g.ch.history(), rec = { id: 'clone-' + began, site: 'clone', cls, c: me, tc: now, san: V, clk: V.map((m, i) => (g.log[i] ? +g.log[i].left.toFixed(1) : null)), s: res === 'win' ? 1 : res === 'draw' ? .5 : 0, how: { resign: 'resigned', time: 'timeout', mate: 'checkmated', stalemate: 'stalemate' }[kind] || 'agreed', opp: 'Clone of ' + nameOf(id), or: P.rating, r: (myR && myR[cls]) || null, me: nameOf(myId()) || 'You', end: Math.floor(Date.now() / 1000) };
        after.replaceChildren(h('p', { class: 'result' }, res === 'win' ? 'You won' : res === 'loss' ? 'You lost' : 'Draw'), h('p', { class: 'dim' }, why), h('div', { class: 'row' }, h('button', { class: 'btn', onclick: () => { if (colour !== 'r') { colour = me === 'w' ? 'b' : 'w'; paintSides(); } begin(); } }, 'Rematch'), V.length > 3 ? h('button', { class: 'btn plain', onclick: () => import('./analysis.js').then(m => { m.give(rec); go('/analysis/board'); }) }, 'Analyse') : null, h('button', { class: 'btn plain', onclick: close }, 'Change clock')));
      } });
    G.begin();
  }
}
