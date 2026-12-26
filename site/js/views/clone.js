// hypechess — Play the clone: a bot that plays like one specific person (AGPL-3.0-or-later)
// The clone (their openings, style, care and pace) is built from their own games by brain/persona6.js and kept in this browser;
// brain/clone6.js plays it. The moves come from our human-move engine (brain/hype.js), not from Stockfish.
import { h, fint, toast, rnd, prefs, kv, bus } from '../util.js';
import { S, syncPlayer, playerId, isLi, nameOf } from '../data.js';
import { START } from '../chesslib.js';
import { Live } from '../board.js';
import { Round, confirmBtn, resultText, winnerOf, reasonWord } from '../round.js';
import { api, ME, POOL } from '../account.js';
import { Hype } from '../brain/hype.js';
import { speedCounts, trimForBuild, MIN_GAMES, SPEEDS } from '../brain/persona.js';
import { loadPersona as loadBuilt } from '../brain/persona6.js';
import { famous, famousOf, famousPersona } from '../brain/famous.js';
import { ClonePlayer6 } from '../brain/clone6.js';
import { gameSocket } from '../gamesock.js';
import { backToGame } from './rated.js';
import { saveClone, dropClone, keptClone } from '../running.js';
import { whoBox, lookup, face, photo, myId, setMyId, myName, myRating } from '../who.js';
import { bestOf, oddsOf, saveOdds, evenWin, first, secs } from '../odds.js';
import { Eng } from '../engine.js';
import { moveSound } from '../sound.js';
import { Chess } from '../chesslib.js';
import { roll, land, calm } from '../feel.js';
import { note, chord } from '../sound.js';
import { postGame } from '../postgame.js';
import { men } from './lobby.js';
import { last64, losses, paid, isPaid, payBack } from '../revenge.js';
import { Facts } from '../facts.js';
import { tile, cloneTabs } from '../clones.js';

let game = null;
const loadPersona = async (name, cls) => (await famousPersona(name, cls).catch(() => null)) || loadBuilt(name, cls); // ready-made, or built here
const called = P => P.label || nameOf(P.name);
// the speed a clone is built from: the one asked for, or the closest one they play enough
const ORDER = { bullet: ['bullet', 'blitz', 'rapid'], blitz: ['blitz', 'bullet', 'rapid'], rapid: ['rapid', 'blitz', 'bullet'] }, from = (counts, s) => ORDER[s].find(x => counts[x].n >= MIN_GAMES) || s;
const top = o => Object.entries(o).sort((a, b) => b[1] - a[1]);

// downloads start quietly as soon as a name is typed; one download per name, shared by everything that asks
const dl = new Map();
function gamesOf(name) {
  const k = name.toLowerCase();
  if (!dl.has(k)) {
    const st = { f: 0, n: 0, subs: new Set() };
    st.p = (S.user && S.site !== 'li' && k === (S.site === 'lc' ? 'li:' : '') + S.user.toLowerCase() && S.games.length ? Promise.resolve(S.games)
      : syncPlayer(name, (t, f, n) => { st.f = f; st.n = n; for (const s of st.subs) s(st); }, { months: 13 }))
      .catch(e => { dl.delete(k); throw e; });
    dl.set(k, st);
  }
  return dl.get(k);
}

// ---- the build: one at a time, in its own worker, alive while you visit other pages of the site ----
// Changing player or speed stops the old build at once. If the page is reloaded mid-build, the clone page
// starts it again by itself (cloneJob remembers what was being built).
let job = null, detach = null, liveView = 0; // liveView: only the clone page on screen reacts (an earlier copy of the page may still be waiting)
const cancelled = () => Object.assign(new Error('cancelled'), { cancelled: true });
function buildJob(name, cls, games) {
  const key = name.toLowerCase() + ':' + cls;
  if (job && job.key === key) return job;
  stopJob();
  const w = new Worker(new URL('../brain/clone-build-worker.js', import.meta.url), { type: 'module' });
  const j = { key, name, cls, f: 0, text: 'Starting', subs: new Set() };
  const end = () => { w.terminate(); if (job === j) { job = null; prefs.set('cloneJob', null); } };
  j.p = new Promise((res, rej) => {
    w.onmessage = e => {
      const m = e.data;
      if (m.t === 'progress') { j.f = m.f; j.text = m.text; for (const s of j.subs) s(j); }
      else if (m.t === 'early') { j.early = m.P; for (const s of j.subs) s(j); } // enough to play already: their openings and level
      else if (m.t === 'done') { end(); res(m.P); }
      else if (m.t === 'error') { end(); rej(new Error(m.error)); }
    };
    w.onerror = e => { e.preventDefault(); end(); rej(new Error('The clone builder stopped unexpectedly' + (e.message ? ` (${e.message})` : '') + '. Try again.')); };
    j.stop = () => { w.terminate(); rej(cancelled()); };
  });
  j.p.catch(() => {});
  const tries = prefs.get('cloneJob', null)?.key === key ? (prefs.get('cloneJob').tries || 0) : 0;
  prefs.set('cloneJob', { key, name, cls, tries });
  // one core is left for the page and one for the clone you may already be playing
  w.postMessage({ name, cls, games, workers: Math.max(1, Math.min(4, (navigator.hardwareConcurrency || 2) - 2)) });
  return (job = j);
}
function stopJob() { if (job) { const j = job; job = null; j.stop(); } prefs.set('cloneJob', null); }

const speedOfTc = t => { const [b, i] = t.split('+').map(Number), e = b + 40 * (i || 0); return e < 180 ? 'bullet' : e < 600 ? 'blitz' : 'rapid'; };
const TIMES = ['15', '30', '60', '180', '300', '600'], face2 = tc => { const [b, i] = tc.split('+').map(Number); return i ? [`${b % 60 ? b : b / 60}+${i}`, b % 60 ? 'sec' : 'min'] : b < 60 ? [String(b), 'sec'] : [String(b / 60), 'min']; };
const clockName = tc => { const [n, u] = face2(tc); return n.includes('+') ? n : `${n} ${u}`; };
const SPEED_NAME = { bullet: 'Bullet', blitz: 'Blitz', rapid: 'Rapid' };
// how they open, in words
function opens(P) {
  const w = top(P.stats.firsts.w), n = w.reduce((a, x) => a + x[1], 0), ans = f => { const L = top(P.stats.firsts.b).filter(x => x[0].startsWith(f + ' ')); return L.length ? L[0][0].split(' ')[1] : null; }, e = ans('e4'), d = ans('d4');
  return [w.length ? `Opens ${w[0][0]} ${Math.round(100 * w[0][1] / n)}% of the time.` : '', e || d ? `Answers ${[e && 'e4 with ' + e, d && 'd4 with ' + d].filter(Boolean).join(', ')}.` : ''].filter(Boolean).join(' ');
}

const short = n => n.split(' ').at(-1), lineText = L => L.map((m, i) => (i % 2 ? '' : `${i / 2 + 1}.`) + m).join(' ');
// all your games against a clone: { id: { w, l, d } }
async function tally(id, res) { const S0 = await kv.get('clonescore', {}), k = id.toLowerCase(), s = S0[k] ||= { w: 0, l: 0, d: 0 }; if (res) { s[res === 'win' ? 'w' : res === 'loss' ? 'l' : 'd']++; await kv.set('clonescore', S0); } return s; }

// the tricks a clone tried in this game, and which ones worked
function trickList(T, who, ui, cg) {
  const L = T.filter(t => t.reply || t.pet), hit = L.filter(t => t.fell).length; if (!L.length) return '';
  const see = async t => { ui.view(t.ply + 1); const x = ui.list[t.ply]; if (!x) return; const e = await Eng.go(x.fen, { nodes: 120000 }).catch(() => null); if (e && e.best && ui.at === t.ply + 1) cg.set({ drawable: { autoShapes: [{ orig: e.best.slice(0, 2), dest: e.best.slice(2, 4), brush: 'green' }] } }); };
  return h('div', { class: 'cl-tr' }, h('h3', null, `${who} tried ${L.length} trick${L.length > 1 ? 's' : ''}`, h('small', null, hit ? `${hit} worked` : 'none worked')), ...L.map(t => h('button', { type: 'button', class: 'cl-t ' + (t.fell ? 'l' : 'w'), title: 'Show the right answer', onclick: () => see(t) }, h('b', null, `${(t.ply >> 1) + 1}${t.ply % 2 ? '…' : '.'}${t.san}`), h('span', null, t.fell ? `You played ${t.reply}${t.punish ? ` and got ${t.punish}` : ''}` : t.pet && t.fell == null ? `Played it ${t.pet} times this year` : `You answered ${t.reply}`), h('em', null, t.fell ? 'Worked' : 'Stopped'))));
}

// the room this game is reported to (see newCast in worker/src/index.js)
let cast = null, starting = false;
function openCast(id) { const c = cast = { last: null, sock: null }; c.sock = gameSocket(`/api/live/${id}/ws`, { onMsg: () => {}, onUp: () => { if (c.last) c.sock.send(c.last); } }); }
function report(g, me) { if (!cast) return; const t = g.clock.t, w = Math.round(1000 * t.me), b = Math.round(1000 * t.op); cast.last = { t: 'cast', moves: g.ch.history({ verbose: true }).map(m => m.from + m.to + (m.promotion || '')), clocks: me === 'w' ? { w, b } : { w: b, b: w } }; cast.sock.send(cast.last); }
function endCast(winner = null, reason = 'Player left') { if (!cast) return; const c = cast; cast = null; c.sock.send({ t: 'cast-end', winner, reason }, true); setTimeout(() => c.sock.close(), 1500); }

export async function render(root, preset) {
  if (game) game.kill(); if (detach) { detach(); detach = null; }
  const vid = ++liveView, ui = Round(root, { onLive: () => game && game.resync() }), cg = ui.cg, clock = ui.clock, side = h('section', { class: 'panel cl' });
  ui.metaEl.hidden = true; ui.side.insertBefore(side, ui.post); ui.root.classList.add('clone-round');
  const meP = () => ({ name: myName(), pic: myId() ? photo(myId(), 'bar', myName()) : null }), faceOf = () => (fam ? tile(fam, 'bar') : P && P.name ? photo(P.name, 'bar') : null); // a master is shown as a piece: a photo next to a computer player would say they are part of this
  ui.players({ name: 'Clone', bot: true }, meP()); cg.set({ viewOnly: false, fen: START, movable: { color: undefined } });
  Hype.load().catch(() => {}); // get the engine ready while they type

  // view counts every new request; anything that finishes for an older request is ignored
  let P = null, cls = null, name = '', player = null, fam = null, mineR = null, odds = null, oddsOn = true, counts = null, games = null, view = 0, bot = null, colour = prefs.get('cloneColour', 'r');
  let picked = new URLSearchParams(location.search).get('tc') || null; if (picked && !/^\d+(\+\d+)?$/.test(picked)) picked = null; // a clock chosen by hand stays chosen
  let tc = picked || prefs.get('cloneClock', '60');
  const now = my => my === view && vid === liveView; // is this request still the one on screen?
  const running = () => game && !game.over, useOdds = () => !!(odds && oddsOn && odds.t < +tc.split('+')[0]), showClock = () => { if (running()) return; const T0 = +tc.split('+')[0]; clock.stop(); clock.t = { me: T0, op: useOdds() ? odds.t : T0 }; clock.draw(); };

  // ---------- nobody chosen yet: a name, or someone who beat you ----------
  async function ask() {
    view++; if (detach) { detach(); detach = null; } P = null; name = ''; fam = null; side.className = 'panel cl'; ui.root.classList.remove('on', 'over'); ui.after(); ui.result('', ''); ui.post.replaceChildren(); ui.reset(START, []); cg.set({ fen: START, lastMove: undefined, check: false, drawable: { autoShapes: [] } }); ui.players({ name: 'Clone', bot: true }, meP()); showClock();
    const my = view, id = myId(), here = () => my === view && vid === liveView, rev = h('section', { class: 'cl-rv' }), lists = h('div', { class: 'cl-ls' }); if (/^\/clone\/./.test(location.pathname)) history.replaceState(history.state, '', '/clone');
    const anyone = focus => whoBox({ big: true, focus, placeholder: 'Who do you want to play?', pick: (x, p) => { player = p; start(x); } }), mineBox = () => whoBox({ big: true, placeholder: 'Your chess name', hint: 'Only your name, never a password.', pick: x => { setMyId(x); bus.emit('user'); ask(); } });
    if (id) { side.replaceChildren(cloneTabs('/clone'), rev, h('section', { class: 'cl-l' }, h('h2', null, 'Or play anyone'), anyone(false)), lists); revenge(); }
    else { const top1 = h('section', { class: 'cl-rv' }), turn = mine => top1.replaceChildren(h('h1', null, mine ? 'Who beat you last?' : 'Play anyone'), h('p', { class: 'cl-p' }, mine ? 'Type your chess name. The people who beat you are waiting as clones, with their openings, their speed and their mistakes.' : 'Type any name from chess.com or Lichess. You get a computer player with their openings, their speed and their mistakes.'), mine ? mineBox() : anyone(true), h('button', { type: 'button', class: 'linkish cl-sw', onclick: () => turn(!mine) }, mine ? 'Or play a clone of anyone else' : 'Back to who beat you last')); turn(true); side.replaceChildren(cloneTabs('/clone'), top1, lists); }
    // the people who beat you: the last one big, and what you have paid back
    async function revenge() {
      rev.replaceChildren(h('h1', null, 'Who beat you last?'), h('p', { class: 'cl-p' }, h('i', { class: 'wait-spin sm' }), 'Looking at your last games')); let L; try { L = losses(await last64(id), id); } catch (e) { if (here()) rev.replaceChildren(h('h1', null, 'Who beat you last?'), h('p', { class: 'cl-p' }, e.message, ' ', h('button', { type: 'button', class: 'linkish', onclick: revenge }, 'Try again'))); return; } if (!here()) return;
      const Pd = await paid(), open = L.filter(x => !isPaid(Pd, x)), top1 = open[0]; if (!here()) return; const play1 = x => { picked = tc = /^\d+(\+\d+)?$/.test(x.tc) ? x.tc : tc; player = null; start(x.id); };
      if (!L.length) return rev.replaceChildren(h('h1', null, 'Play a clone'), h('p', { class: 'cl-p' }, 'Nobody has beaten you lately. Pick somebody yourself.'));
      rev.replaceChildren(h('h1', null, top1 ? 'Who beat you last?' : 'All paid back'), top1 ? h('button', { type: 'button', class: 'cl-b1 key', onclick: () => play1(top1) }, photo(top1.id, 'lg'), h('span', null, h('b', null, top1.opp, top1.or ? h('i', null, String(top1.or)) : ''), h('small', null, `${top1.text}, ${clockName(top1.tc)}`)), h('em', null, 'Beat them back')) : h('p', { class: 'cl-p' }, 'Nobody is left who beat you in your last games.'),
        h('div', { class: 'cl-b2' }, ...L.filter(x => x !== top1).map(x => h('button', { type: 'button', class: isPaid(Pd, x) ? 'ok' : '', onclick: () => play1(x) }, photo(x.id, 'xs'), h('b', null, x.opp), h('small', null, isPaid(Pd, x) ? 'Paid back' : x.text.replace(/^Beat you /, '').replace(/,.*/, ''))))), L.length > 1 ? h('p', { class: 'cl-b3' }, h('span', { 'aria-hidden': 'true' }, ...L.map(x => h('i', { class: isPaid(Pd, x) ? 'ok' : '' }))), `${L.length - open.length} of ${L.length} paid back`) : '');
    }
    const [old, masters, S, O] = await Promise.all([kv.get('clones', []), famous().catch(() => []), kv.get('clonescore', {}), kv.get('odds', {})]); if (!here()) return;
    const seen = new Set([...(id ? [nameOf(id).toLowerCase()] : []), ...masters.map(f => f.id)]), row = (oid, small) => h('button', { class: 'yc-p key cl-fm', type: 'button', title: nameOf(oid), onclick: () => { player = null; start(oid); } }, photo(oid), h('span', null, h('b', null, nameOf(oid)), h('small', null, small)));
    const had = [...(id ? [row(id, 'Play yourself')] : []), ...old.filter(x => !seen.has(nameOf(x.id).toLowerCase())).slice(0, 3).map(x => row(x.id, x.r ? `about ${x.r}` : isLi(x.id) ? 'Lichess' : 'chess.com'))];
    // a master: their piece, name and rating; what you did against them once you have played
    const master = f => { const b = bestOf(O, f.id), s = S[f.id], n = s ? s.w + s.l + s.d : 0; return h('button', { class: 'yc-p key cl-fm', type: 'button', title: f.name, onclick: () => { player = null; start(f.id); } }, tile(f), h('span', null, h('b', null, f.name), h('small', { class: b ? 'good' : '' }, b ? (b.t >= b.base ? 'Beaten, same clock' : `Beaten with ${secs(b.t)}`) : n ? `You ${s.w}, they ${s.l}` : `${f.title} ${f.r}`))); };
    const part = (t, L, more = '') => (L.length ? h('div', { class: 'cl-l' }, h('h2', null, t, more ? h('small', null, more) : ''), h('div', { class: 'cl-ms' }, ...L)) : ''), nb = masters.filter(f => bestOf(O, f.id)).length;
    lists.replaceChildren(part('Masters', masters.map(master), nb ? `${nb} of ${masters.length} beaten` : ''), part(had.length > 1 ? 'Played before' : 'Yourself', had));
  }

  // ---------- the person ----------
  const headEl = h('div', { class: 'yc-t cl-h' }), grid = h('div', { class: 'sx', 'aria-hidden': 'true' }, ...Array.from({ length: 64 }, () => h('i', { class: 'e' }))), say = h('div', { class: 'cl-say', 'aria-live': 'polite' }), line = h('p', { class: 'cl-p' }), tcs = h('div', { class: 'keys tcs cl-tc', role: 'group', 'aria-label': 'Time' }), from1 = h('p', { class: 'cl-from' });
  const sides = h('div', { class: 'keys sides', role: 'group', 'aria-label': 'Side' }, ...[['w', 'White'], ['r', 'Random'], ['b', 'Black']].map(([c, t]) => h('button', { type: 'button', class: 'key s-' + c, title: t, 'aria-label': t, 'aria-pressed': String(c === colour), onclick: e => { colour = c; prefs.set('cloneColour', c); sides.querySelectorAll('button').forEach(b => b.setAttribute('aria-pressed', String(b === e.currentTarget))); if (!running()) cg.set({ orientation: c === 'b' ? 'black' : 'white' }); } }, ...(c === 'r' ? [h('span', { class: 'half' }, men('wK'), men('bK'))] : [men(c + 'K')]))));
  const go = h('button', { class: 'button big go', disabled: true, onclick: () => play() }, 'Play'), dock = h('div', { class: 'cl-dock' }, go), more = h('div', { class: 'cl-more' });
  function drawHead() {
    if (fam) return headEl.replaceChildren(tile(fam, 'lg'), h('div', { class: 'yc-n' }, h('b', null, h('i', null, fam.title), fam.name), h('span', { class: 'yc-r' }, h('span', null, h('b', { class: 'n' }, fam.r), ' ' + fam.cls))), h('button', { class: 'linkish yc-x', type: 'button', onclick: ask }, 'Change'));
    const p = player, best = p && p.r ? Object.entries(p.r).filter(x => x[1]) : [];
    headEl.replaceChildren(face(p || { name: nameOf(name) }, 'lg'), h('div', { class: 'yc-n' }, h('b', null, p && p.title ? h('i', null, p.title) : null, p ? p.name : nameOf(name)), h('span', { class: 'yc-r' }, ...best.map(([k, v]) => h('span', null, h('b', { class: 'n' }, v), ' ' + k)))), h('button', { class: 'linkish yc-x', type: 'button', onclick: ask }, 'Change'));
  }
  const oddsEl = h('div', { class: 'cl-od' });
  // while you play: what their games say about the move just played
  const factEl = h('p', { class: 'cl-fa', 'aria-live': 'off' }); let fact = null;
  const facts = ch => { const t = fact && fact(ch); if (!t) return; factEl.textContent = t; if (!calm()) factEl.animate([{ opacity: .2 }, { opacity: 1 }], { duration: 260 }); };
  // during the game: one square for every trick you have answered, green when you stopped it
  const trk = h('div', { class: 'mh-t' }), drawTr = T => { const L = T.filter(t => t.fell != null); if (!L.length) return trk.replaceChildren(); if (trk.childElementCount - 1 >= L.length) return; const sq = h('i', { class: L.at(-1).fell ? 'l' : 'w' }); if (!trk.firstChild) trk.append(h('span', null, 'Tricks')); trk.append(sq); if (!calm()) sq.animate([{ transform: 'scale(2.4)', opacity: .2 }, { transform: 'none', opacity: 1 }], { duration: 320, easing: 'cubic-bezier(.2,.9,.3,1.2)' }); };
  function person() {
    more.replaceChildren(); line.textContent = ''; oddsEl.replaceChildren();
    if (!fam) { side.className = 'panel cl has'; side.replaceChildren(headEl, factEl, trk, h('div', { class: 'cl-m' }, grid, say), line, tcs, oddsEl, from1, sides, dock, more); return drawHead(); }
    const f = fam, num = (v, t) => h('span', null, h('b', { class: 'n' }, v), t), wk = c => f.weak[c].top.filter(x => x[1] >= 8).slice(0, 3).map(([m, pc]) => h('span', null, h('b', null, (c === 'w' ? '1.' : '…') + m), ` ${pc}%`)); side.className = 'panel cl has mst';
    last = f.last || ''; resetBar(); say.replaceChildren(h('div', { class: 'cl-n' }, num(f.r, 'rating'), num(f.won + '%', 'wins'), num(f.premove + '%', 'premoves'), num(f.mid.toFixed(1) + 's', 'a move')));
    side.replaceChildren(headEl, factEl, trk, h('div', { class: 'cl-m' }, grid, say), h('dl', { class: 'mh-o' }, h('dt', null, 'White vs you'), h('dd', null, ...wk('w')), h('dt', null, 'Black vs you'), h('dd', null, ...wk('b'))),
      f.trick ? h('button', { class: 'mh-k', type: 'button', onclick: () => showTrick(f) }, h('b', null, 'Favourite trick'), h('span', null, lineText(f.trick.line)), h('small', null, `${f.trick.n} times this year, scored ${f.trick.score}%. Tap to watch it.`)) : '', tcs, oddsEl, sides, dock, h('p', { class: 'cl-from' }, `A computer player made from public games. ${first(f.name)} is not involved.`)); drawHead();
  }
  // their favourite trick, played out on the board
  let showing = 0;
  async function showTrick(f) { if (running()) return; const my = ++showing, ch = new Chess(), white = f.trick.line.length % 2 === 1; cg.set({ fen: START, lastMove: undefined, check: false, orientation: white ? 'white' : 'black', movable: { color: undefined }, drawable: { autoShapes: [] } });
    for (const [i, san] of f.trick.line.entries()) { await new Promise(r => setTimeout(r, i === f.trick.line.length - 1 ? 620 : 300)); if (my !== showing || running() || vid !== liveView || fam !== f) return; const m = ch.move(san); cg.set({ fen: ch.fen(), lastMove: [m.from, m.to], check: ch.inCheck() ? (ch.turn() === 'w' ? 'white' : 'black') : false, drawable: { autoShapes: i === f.trick.line.length - 1 ? [{ orig: m.from, dest: m.to, brush: 'green' }] : [] } }); moveSound(m); } }
  // against anyone clearly stronger than you: the same clock, or less for them
  const strong = () => (fam ? { id: fam.id, r: fam.r, who: first(fam.name) } : P && P.rating ? { id: name.toLowerCase(), r: P.rating, who: called(P) } : null);
  async function drawOdds() {
    const f = strong(), my = view, base = +tc.split('+')[0], gap = f ? f.r - (mineR || (fam ? 1500 : f.r)) : 0; if (gap < 200) { odds = null; return oddsEl.replaceChildren(); } const o = await oddsOf(f.id, tc, f.r, mineR); if (my !== view || running()) return; odds = o;
    oddsOn = prefs.get('cloneOdds', gap >= 300); const pickO = v => { oddsOn = v; prefs.set('cloneOdds', v); drawOdds(); }, who = f.who, b = (v, big, small) => h('button', { type: 'button', class: 'key', 'aria-pressed': String(oddsOn === v), onclick: () => pickO(v) }, h('b', { class: 'n' }, big), h('span', null, small));
    oddsEl.replaceChildren(h('div', { class: 'keys' }, b(true, secs(odds.t), `for ${who}, ${secs(base)} for you`), b(false, 'Same', 'clock for both')), h('p', null, !oddsOn ? '' : odds.w + odds.l ? `Beat him and he gets more. ${odds.best ? `Your best win: against ${secs(odds.best)}.` : 'No win yet.'}`.replace(/\bhim\b/, who).replace(/\bhe\b/, 'they') : `Time odds. Every win gives ${who} more time, every loss less.`)); showClock();
  }
  // back from a finished game to the same person: another time or side
  function setup() { ui.root.classList.remove('on', 'over'); side.classList.remove('playing'); trk.replaceChildren(); ui.after(); ui.result('', ''); ui.post.replaceChildren(); ui.reset(START, []); cg.set({ fen: START, lastMove: undefined, check: false, drawable: { autoShapes: [] }, orientation: colour === 'b' ? 'black' : 'white' }); showClock(); }
  // the clone is put together square by square; each square is one of their last 64 games
  let shown = 0, last = '';
  const paint = () => [...grid.children].forEach((c, i) => { const r = last[i - (64 - last.length)]; c.className = i >= shown ? 'e' : r || ((i + (i >> 3)) % 2 ? 'l' : 'w'); });
  function setBar(f, quiet = false) {
    const n = Math.max(shown, Math.min(64, Math.floor(64 * f + .001))); if (n === shown) return; const was = shown; shown = n; paint(); if (quiet || calm()) return;
    for (let i = was; i < n; i++) grid.children[i].animate([{ opacity: .2, transform: 'scale(1.7)' }, { opacity: 1, transform: 'none' }], { duration: 260, delay: (i - was) * 12, fill: 'backwards', easing: 'cubic-bezier(.2,.9,.3,1.1)' });
    if (n === 64) chord(); else if (n >> 3 > was >> 3) note((n >> 3) - 1, { gain: .5, long: .2 });
  }
  const resetBar = () => { shown = 0; paint(); };
  const tell = (big, small = '') => say.replaceChildren(h('b', null, big), small ? h('span', null, small) : '');
  function setTimes() {
    const fav = Object.assign({}, ...SPEEDS.map(s => counts[s].tcs)), mine = top(fav).map(x => x[0]).filter(t => +t.split('+')[0] <= 1800), L = fam ? ['15', '30', '60', '180'] : TIMES.slice(); for (const t of fam ? [tc] : [tc, ...mine.slice(0, 3)]) if (!L.includes(t)) L.push(t); L.sort((a, b) => { const [x, i = 0] = a.split('+').map(Number), [y, j = 0] = b.split('+').map(Number); return x + 40 * i - y - 40 * j; });
    tcs.replaceChildren(...L.map(t => { const [n, u] = face2(t); return h('button', { type: 'button', class: 'key', 'aria-pressed': String(t === tc), title: t === mine[0] ? 'What they play most' : '', onclick: () => { if (running()) return; tc = picked = t; prefs.set('cloneClock', t); drawOdds(); [...tcs.children].forEach(b => b.setAttribute('aria-pressed', String(b.dataset.t === t))); showClock(); drawFrom(); if (speedOfTc(t) !== cls) select(speedOfTc(t), { keep: t }); }, 'data-t': t }, h('b', { class: 'n' + (n.length > 4 ? ' sm' : '') }, n), h('span', null, u), t === mine[0] ? h('em', null, 'theirs') : null); })); drawFrom(); drawOdds();
  }
  function drawFrom() { const s = speedOfTc(tc), src = from(counts, s), n = fint(counts[src].n); from1.textContent = src === s ? `From ${n} of their ${src} games this year.` : `They hardly play ${s}, so this comes from ${n} ${src} games.`; }
  const busy = () => { go.disabled = true; P = null; more.replaceChildren(); line.textContent = ''; };
  const fail = e => { tell('That didn\'t work', e.message); };
  const remember = async () => { if (fam) return; const L = (await kv.get('clones', [])).filter(x => x.id.toLowerCase() !== name.toLowerCase()); L.unshift({ id: name, r: P && P.rating }); kv.set('clones', L.slice(0, 12)); };

  // a player: download their games (months already downloaded come from this browser), then their main speed
  async function start(nm, want = null, fresh = false) {
    const my = ++view, same = nm.toLowerCase() === name.toLowerCase(); name = nm; if (!same && player && player.id.toLowerCase() !== nm.toLowerCase()) player = null; counts = null; games = null; last = ''; resetBar(); tcs.replaceChildren(); from1.textContent = ''; busy(); person();
    fam = null; mineR = null; myRating('bullet').then(r => { if (now(my)) { mineR = r; drawOdds(); } }); showing++;
    if (!player) lookup(nm).then(p => { if (p && now(my)) { player = p; drawHead(); } }).catch(() => {});
    if (detach) { detach(); detach = null; }
    if (job && job.name.toLowerCase() !== nm.toLowerCase()) stopJob(); // a different player: drop the old build at once
    const main = c => want && c[want] ? want : picked ? speedOfTc(picked) : SPEEDS.filter(s => c[s].n >= MIN_GAMES).sort((a, b) => c[b].n - c[a].n)[0];
    try {
      const f = await famousOf(nm); if (!now(my)) return;
      if (f) { fam = f; mineR = await myRating('bullet'); if (!now(my)) return; person(); if (!picked) { tc = prefs.get('cloneClock', '30'); picked = tc; } counts = Object.fromEntries(SPEEDS.map(s => [s, f.speeds[s] || { n: 0, tcs: {} }])); return await select(main(counts) || SPEEDS.find(s => counts[s].n), { my, keep: picked }); }
      const meta = fresh ? null : await kv.get('clonemeta:' + nm.toLowerCase(), null); if (!now(my)) return; // cloned here before: ready at once
      if (meta) { const s = main(meta), p = s && await loadBuilt(nm, from(meta, s)); if (!now(my)) return; if (p) { counts = meta; last = meta.last || ''; return await select(s, { my, keep: picked }); } }
      const st = gamesOf(nm), tickDl = s => { if (now(my)) { setBar(.3 * s.f); tell(s.n ? fint(s.n) : 'Looking', s.n ? 'games so far' : `for ${nameOf(nm)}'s games`); } };
      st.subs.add(tickDl); tickDl(st);
      try { games = await st.p; } finally { st.subs.delete(tickDl); }
      if (!now(my)) return;
      counts = speedCounts(games); const fav = main(counts);
      if (!SPEEDS.some(s => counts[s].n >= MIN_GAMES)) throw new Error(`${nameOf(nm)} has fewer than ${MIN_GAMES} games in the last year at any speed, which isn't enough to clone.`);
      last = games.slice().sort((a, b) => a.end - b.end).slice(-64).map(g => (g.s === 1 ? 'w' : g.s === 0 ? 'l' : 'd')).join(''); paint();
      prefs.set('cloneLast', nm); kv.set('clonemeta:' + nm.toLowerCase(), { ...counts, last });
      await select(fav, { my, keep: picked, force: fresh });
    } catch (e) { if (now(my) && !e.cancelled) fail(/not found|closed/i.test(e.message) ? new Error(`Nobody is called ${nameOf(nm)} on ${isLi(nm) ? 'Lichess' : 'chess.com'}.`) : e); }
  }
  // a speed: the saved clone if there is one, otherwise build it (stopping a build of another speed)
  async function select(s, { force = false, keep = null, my = ++view } = {}) {
    cls = s; const src = from(counts, s); prefs.set('cloneSpeed', s); busy();
    const most = top(counts[s].tcs).map(x => x[0]).find(t => speedOfTc(t) === s && +t.split('+')[0] <= 1800); if (!(keep && speedOfTc(keep) === s)) tc = most || (s === 'bullet' ? '60' : s === 'blitz' ? '180' : '600'); setTimes(); showClock();
    if (detach) { detach(); detach = null; }
    try {
      if (!force) { const p = await loadPersona(name, src); if (!now(my)) return; if (p) { if (job && job.name.toLowerCase() === name.toLowerCase() && job.cls !== src) stopJob(); return show(p, !fam); } }
      games = games || await gamesOf(name).p; if (!now(my)) return;
      // not many games at this speed this year: read the years before as well
      if (!isLi(name) && counts[src].n < 1000) { tell('Older games', 'there are few from this year'); try { games = await syncPlayer(name, (t, f, n) => { if (now(my)) tell(fint(n), 'games so far'); }, { months: 48 }); } catch (e) { /* this year's are enough */ } if (!now(my)) return; }
      if (shown >= 64) resetBar(); setBar(.3);
      const j = buildJob(name, src, trimForBuild(games, src));
      const sub = x => { if (!now(my)) return; setBar(.3 + .69 * x.f); const pc = Math.round(100 * x.f) + '%'; if (x.early && !P) { P = x.early; kv.set('cloneEarly', P); /* so a game against it survives a refresh */ go.disabled = false; line.textContent = opens(P); newName(); drawOdds(); } tell(pc, P ? 'It keeps learning while you play.' : 'learning how they play'); };
      const off = () => j.subs.delete(sub);
      j.subs.add(sub); sub(j); detach = off;
      let p; try { p = await j.p; } finally { off(); if (detach === off) detach = null; }
      if (!now(my)) return;
      show(p);
    } catch (e) { if (now(my) && !e.cancelled) fail(e); }
  }
  const newName = () => { if (!ui.root.classList.contains('on')) { if (fam) showing || cg.set({ orientation: colour === 'b' ? 'black' : 'white' }); ui.players({ name: `${fam ? first(fam.name) : called(P)} (clone)`, bot: true, pic: faceOf() }, meP()); showClock(); } };
  function show(p, quiet = false) {
    P = p; setBar(1, quiet); go.disabled = false; line.textContent = opens(P); newName(); remember(); drawOdds(); if (running() && bot && bot.learn) bot.learn(p); // a game that started early: from now on it plays with everything it learned
    if (fam) return; const c = P.check, n = (v, t, suf = '') => { const b = h('b', { class: 'n' }, v + suf); if (!quiet) roll(b, v, { from: 0, ms: 700, text: x => Math.round(x) + suf }); return h('span', null, b, t); };
    say.replaceChildren(h('div', { class: 'cl-n' }, n(P.rating, 'rating'), n(Math.round(100 * P.stats.won / P.stats.games), 'wins', '%'), c && c.positions ? n(Math.round(c.cloneTop1), 'of their moves guessed exactly', '%') : null));
    if (Date.now() - (P.built || 0) > 2 * 864e5) more.replaceChildren(h('button', { class: 'linkish', type: 'button', onclick: () => { dl.delete(name.toLowerCase()); start(name, cls, true); } }, 'Update with their newest games'));
  }
  // kept: a game that was running when the page was refreshed or left; it goes on from there
  async function play(kept = null) {
    if (!P || starting) return; if (game) game.kill(); endCast(); if (!kept) dropClone();
    const mePick = kept ? kept.me : colour === 'r' ? rnd(['w', 'b']) : colour, [T0, inc0] = tc.split('+').map(Number); let castId = null;
    if (ME.user) { // one game at a time, and others can watch this one
      starting = true; go.disabled = true;
      try { castId = (await api('/cast/new', { opp: nameOf(P.name), colour: mePick, base: T0, inc: inc0 || 0 })).id; }
      catch (e) { if (e.status === 409) { backToGame(e, () => play(kept)); return; } } // the server being away doesn't stop a clone game
      finally { starting = false; go.disabled = !P; }
      if (vid !== liveView || !P) { if (castId) { openCast(castId); endCast(); } return; }
      if (castId) openCast(castId);
    }
    bus.emit('did', 'clone'); const began = Date.now(), me = mePick, T = T0, inc = inc0, tcNow = tc;
    const pool = POOL[T];
    // who sits opposite decides how they play: your own rating at this speed, else your rating here, else an average player (a master) or an equal
    const siteR = ME.user && ME.user.ratings && pool && ME.user.ratings[pool] && ME.user.ratings[pool].games > 4 ? ME.user.ratings[pool].r : null, myR = (await myRating(speedOfTc(tc))) ?? siteR ?? (fam ? 1500 : P.rating), O1 = useOdds() ? odds : null, master = fam, foe = strong();
    const B = bot = new ClonePlayer6(P, { base: T0, borrowed: P.cls !== speedOfTc(tc), pace: O1 ? Math.max(.62, Math.min(1, .55 + .45 * O1.t / T0)) : 1 }); let ended = false;
    const cloneP = { name: `${called(P)} (clone)`, bot: true };
    ui.orient(me); ui.players({ ...cloneP, ...(fam ? { name: `${first(fam.name)} (clone)` } : {}), pic: faceOf() }, meP()); ui.reset(START, []); ui.result('', ''); ui.after(); ui.post.replaceChildren(); ui.root.classList.add('on'); ui.root.classList.remove('over'); trk.replaceChildren(); factEl.textContent = ''; fact = Facts(P, fam ? first(fam.name) : '');
    ui.metaEl.hidden = false; ui.meta({ tc: clockName(tc), kind: SPEED_NAME[speedOfTc(tc)], mode: 'Casual', white: me === 'w' ? meP() : cloneP, black: me === 'w' ? cloneP : meP() });
    side.classList.add('playing'); window.scrollTo({ top: 0 });
    const resign = () => game.log.filter(l => l.by === 'me').length < 1 ? confirmBtn('x', 'Abort game', () => game.finish('abort', 'Game aborted.')) : confirmBtn('flag', 'Resign', () => game.finish('loss', 'You resigned.', 'resign'));
    const mine = game = new Live({ cg, clock, fen: START, me, myTime: kept ? kept.t.me : T, opTime: kept ? kept.t.op : O1 ? O1.t : T, inc: inc || 0, isPast: () => !ui.live,
      pick: async ch => { let r; try { r = await B.pick(ch, { left: clock.left('op'), oppLeft: clock.left('me'), base: T, inc: inc || 0, oppElo: myR }); }
        catch (e) { if (!ended) { mine.finish('abort', 'The clone engine stopped. Start a new game.'); toast('The clone engine stopped. Start a new game.', 'bad'); } return new Promise(() => {}); } // never leave a clone sitting on its clock
        if (r.resign) { setTimeout(() => { if (!ended) mine.finish('win', 'They resigned.', 'oppresign'); }, r.ms); return new Promise(() => {}); }
        return r.move; },
      delay: () => B.last ? B.last.ms : 300, cost: () => B.last && B.last.secs != null ? B.last.secs : null,
      onMove: g => { const hist = g.ch.history({ verbose: true }), m = hist.at(-1); if (m && hist.length === ui.list.length + 1) ui.push(m.san, g.ch.fen(), [m.from, m.to]); report(g, me);
        saveClone({ name: P.name, cls: P.cls, vs: cloneP.name, tc: tcNow, me, sans: g.ch.history(), t: { ...clock.t }, log: g.log }); if (!g.over && g.ch.turn() === me) B.ponder(g.ch, { left: clock.t.op, oppLeft: clock.t.me, base: T, inc: inc || 0, oppElo: myR }); drawTr(B.tricks); if (g.log.length && g.log.at(-1).by === 'op') facts(g.ch); if (!g.over) ui.controlsFor(g.log.some(l => l.by === 'me'), () => [resign()]); },
      onEnd: (res, why, g, kind) => {
        ended = true; B.end(); dropClone();
        const [score, line] = resultText(winnerOf(res, me), res === 'abort' ? '' : reasonWord(kind === 'resign' || kind === 'oppresign' ? ((kind === 'resign') === (me === 'w') ? 'White resigned' : 'Black resigned') : why));
        ui.result(score, line); ui.controls(); side.classList.remove('playing'); ui.root.classList.add('over'); report(g, me); endCast(winnerOf(res, me), line.split(' • ')[0]);
        const V = g.ch.history({ verbose: true }), histV = V.map(m => m.san), meN = meP().name, won = res === 'win';
        ui.after(h('button', { class: 'button', onclick: () => { colour = me === 'w' ? 'b' : 'w'; play(); } }, 'Rematch'), h('button', { class: 'button button-empty', onclick: setup }, 'New game'),
          res !== 'abort' && histV.length > 1 ? h('button', { class: 'button button-empty review-btn', onclick: () => import('./review.js').then(m => m.openReview({ white: { name: me === 'w' ? meN : cloneP.name }, black: { name: me === 'w' ? cloneP.name : meN },
            moves: histV, clocks: g.log.map(l => l.left), tc: T, result: res === 'draw' ? '½-½' : won === (me === 'w') ? '1-0' : '0-1', reason: why, orient: me, back: '/clone' })) }, 'Game Review') : null);
        if (res === 'abort') return;
        const whoN = master ? first(master.name) : called(P || { name }); tally(P.name, res).catch(() => {}); if (won && !master && myId()) settle(P.name);
        if (master && !O1 && won) oddsOf(master.id, tcNow, master.r, myR).then(o => evenWin(master.id, tcNow, o)).then(() => { if (ui.post.isConnected) ui.post.prepend(h('p', { class: 'cl-next' }, h('b', null, `You beat ${whoN} with the same clock.`))); chord(); });
        if (O1) saveOdds(foe.id, tcNow, O1, res).then(n => { odds = n; if (ui.post.isConnected) ui.post.prepend(h('p', { class: 'cl-next' }, h('b', null, won ? `You beat ${whoN} with ${secs(O1.t)} on their clock.` : res === 'draw' ? `A draw against ${secs(O1.t)}.` : `${whoN} needed only ${secs(O1.t)}.`), ` Next time: ${secs(n.t)}.`)); });
        ui.post.append(trickList(B.tricks, whoN, ui, cg));
        { const { book: bk, premoves: pm } = B.stats, own = `came from ${called(P || { name })}'s own openings`; if (!master && bk + pm) ui.post.append(h('p', { class: 'pg-o' }, bk ? `${bk} of its moves ${own}${pm ? `, ${pm} were premoves` : ''}.` : `${pm} of its moves were premoves.`)); }
        if (ME.user && ME.user.role === 'admin') import('../reel.js').then(async R => { const at = await R.keepClone(V, { hero: me, names: { [me]: meN, [me === 'w' ? 'b' : 'w']: whoN, op: whoN }, over: /mate/i.test(why) ? 'mate' : kind || '', win: won ? me : res === 'draw' ? null : me === 'w' ? 'b' : 'w', title: `Clone of ${whoN}` }); if (at && game === mine && vid === liveView) ui.more(R.button(at)); }).catch(() => {});
        if (histV.length < 6) return; const G1 = { id: 'clone:' + began, site: 'bot', c: me, tc: tcNow, san: histV, clk: V.map((m, i) => g.log[i] ? +g.log[i].left.toFixed(2) : null), s: won ? 1 : res === 'draw' ? .5 : 0, how: kind === 'resign' ? 'resigned' : /mate/i.test(why) ? 'checkmated' : /time|flag/i.test(why) ? 'timeout' : 'other', opp: cloneP.name, end: Math.floor(Date.now() / 1000) };
        import('../blunders.js').then(m => m.keepGame(G1)).catch(() => {}); import('../streak.js').then(m => m.markActivity('game')).catch(() => {});
        postGame(ui, G1, { dead: () => game !== mine || vid !== liveView, them: 'the clone' }).catch(e => console.error(e)); } });
    if (kept) { for (const s of kept.sans) { const m = mine.ch.move(s); ui.push(m.san, mine.ch.fen(), [m.from, m.to]); mine.lastMv = m; } mine.log = kept.log || []; mine.moves = mine.log.filter(l => l.by === 'me').length; }
    const last = mine.lastMv; ui.controls(resign());
    game.begin(); if (kept) { clock.t0me = T; mine.sync(last); report(mine, me); }
  }

  // you beat somebody who had beaten you: that is paid back, and here is the next one
  async function settle(who) {
    const id = myId(), L = losses(await last64(id).catch(() => []), id), R0 = await paid(), was = L.find(x => x.id.toLowerCase() === who.toLowerCase()), due = was && !isPaid(R0, was); await payBack(who); if (!was || vid !== liveView || !ui.root.classList.contains('over')) return; const R1 = await paid(), n = L.filter(x => isPaid(R1, x)).length, nx = L.find(x => !isPaid(R1, x));
    if (due && ui.post.isConnected) { ui.post.prepend(h('p', { class: 'cl-next' }, h('b', null, 'Paid back.'), ` ${n} of the last ${L.length} who beat you.`)); chord(); }
    if (nx) { const f = ui.root.querySelector('.r-follow'); f.prepend(h('button', { type: 'button', class: 'button big nx', onclick: () => { picked = tc = nx.tc; player = null; setup(); start(nx.id); } }, photo(nx.id, 'nx-f'), h('span', null, h('small', null, 'Next'), h('b', null, nx.opp)))); f.querySelector('.button:not(.nx, .button-empty)').classList.add('button-empty'); }
  }

  const kept = keptClone();
  if (kept && kept.gone) { dropClone(); toast('Your clone game ran out of time while you were away.', 'bad'); }
  else if (kept && (!preset || playerId(preset).toLowerCase() === kept.name.toLowerCase())) {
    const fk = await famousOf(kept.name), [p0, meta, soon] = await Promise.all([loadPersona(kept.name, kept.cls), fk ? Object.fromEntries(SPEEDS.map(s => [s, fk.speeds[s] || { n: 0, tcs: {} }])) : kv.get('clonemeta:' + kept.name.toLowerCase(), null), kv.get('cloneEarly', null)]), p = p0 || (soon && soon.name.toLowerCase() === kept.name.toLowerCase() && soon.cls === kept.cls ? soon : null); if (vid !== liveView) return;
    if (p && meta) { name = kept.name; fam = fk; mineR = await myRating('bullet'); counts = meta; last = meta.last || ''; cls = speedOfTc(kept.tc); tc = kept.tc; person(); lookup(name).then(x => { if (x && vid === liveView) { player = x; drawHead(); } }).catch(() => {}); setTimes(); show(p, true); const k = keptClone(); if (k && !k.gone) return play(k); }
    dropClone();
  }
  if (preset) return start(playerId(preset)); // they asked for this player by name
  if (job) return start(job.name, job.cls); // a build still running from before: show it
  const pending = prefs.get('cloneJob', null);
  if (pending && pending.name) {
    // the page was reloaded mid-build: carry on by itself (twice at most, in case the build itself is what crashes the tab)
    if ((pending.tries || 0) < 2) { prefs.set('cloneJob', { ...pending, tries: (pending.tries || 0) + 1 }); return start(pending.name, pending.cls); }
    prefs.set('cloneJob', null);
  }
  // opening the page never downloads or builds: it brings back the last clone if it was built here, or asks for a name
  const was = prefs.get('cloneLast', ''); if (was && (await kv.get('clonemeta:' + was.toLowerCase(), null)) && vid === liveView) { const m = await kv.get('clonemeta:' + was.toLowerCase()), s = SPEEDS.filter(x => m[x].n >= MIN_GAMES).sort((a, b) => m[b].n - m[a].n)[0]; if (s && await loadBuilt(was, s) && vid === liveView) return start(was, s); }
  if (vid === liveView) ask();
}
// leaving the page stops a game in progress; a build keeps going (it is in its own worker) and is shown again on return
export function cleanup() { if (game) game.kill(); endCast(); liveView++; if (detach) { detach(); detach = null; } }
