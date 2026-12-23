// hypechess — Play the clone: a bot that plays like one specific person (AGPL-3.0-or-later)
// The clone (their openings, style, care and pace) is built from their own games by brain/persona6.js and kept in this browser;
// brain/clone6.js plays it. The moves come from our human-move engine (brain/hype.js), not from Stockfish.
import { h, fx, fint, toast, rnd, prefs, kv } from '../util.js';
import { info } from '../info.js';
import { S, syncPlayer, playerId, isLi, nameOf, SITE_NAME } from '../data.js';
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

let game = null;
const loadPersona = async (name, cls) => (await loadBuilt(name, cls)) || famousPersona(name, cls).catch(() => null); // built here, or ready-made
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
      else if (m.t === 'done') { end(); res(m.P); }
      else if (m.t === 'error') { end(); rej(new Error(m.error)); }
    };
    w.onerror = e => { e.preventDefault(); end(); rej(new Error('The clone builder stopped unexpectedly' + (e.message ? ` (${e.message})` : '') + '. Try again.')); };
    j.stop = () => { w.terminate(); rej(cancelled()); };
  });
  j.p.catch(() => {});
  const tries = prefs.get('cloneJob', null)?.key === key ? (prefs.get('cloneJob').tries || 0) : 0;
  prefs.set('cloneJob', { key, name, cls, tries });
  // one core is left for the page; the rest share the model work
  w.postMessage({ name, cls, games, workers: Math.max(1, Math.min(4, (navigator.hardwareConcurrency || 2) - 1)) });
  return (job = j);
}
function stopJob() { if (job) { const j = job; job = null; j.stop(); } prefs.set('cloneJob', null); }
const short = t => t.replace(/\s*[:(].*$/, '').replace(/…$/, '');

const CLOCKS = { bullet: ['15', '30', '60', '60+1', '120+1'], blitz: ['180', '180+2', '300', '300+3'], rapid: ['600', '600+5', '900+10'] };
const clockName = tc => { const [b, i] = tc.split('+').map(Number); const m = b >= 60 ? `${b / 60} min` : `${b} sec`; return i ? `${b / 60}+${i}` : m; };
const SPEED_NAME = { bullet: 'Bullet', blitz: 'Blitz', rapid: 'Rapid' };
// plain-language summary of a persona: the real player's habits, then how well the clone matches them
function card(P) {
  const st = P.stats, fw = top(st.firsts.w), fb = top(st.firsts.b), tw = fw.reduce((s, x) => s + x[1], 0), tb = fb.reduce((s, x) => s + x[1], 0), c = P.check, sec = v => v == null ? '—' : fx(v, 1) + 's';
  const tile = (v, k) => h('div', { class: 'cc-tile' }, h('b', null, v), h('span', null, k));
  const ops = (xs, t) => xs.slice(0, 3).map(x => h('div', { class: 'cc-op' }, h('span', null, x[0]), h('i', { style: `width:${Math.round(100 * x[1] / t)}%` }), h('em', null, Math.round(100 * x[1] / t) + '%')));
  return h('div', { class: 'clone-card' },
    h('div', { class: 'cc-head' }, h('span', { class: 'avatar letter cc-av' }), h('div', null, h('b', null, called(P)), h('span', { class: 'muted' }, `${isLi(P.name) ? 'Lichess · ' : ''}${SPEED_NAME[P.cls] || 'Bullet'} · ${fint(P.games)} games`))),
    h('div', { class: 'cc-tiles' }, tile('~' + P.rating, 'Rating'), tile(Math.round(100 * st.won / st.games) + '%', 'Wins'), tile(c && c.positions ? Math.round(c.cloneTop1) + '%' : '—', 'Match'), tile(sec(st.mid), 'Per move')),
    fw.length ? h('div', { class: 'cc-sec' }, h('span', { class: 'cc-k' }, 'As white'), ...ops(fw, tw)) : null,
    fb.length ? h('div', { class: 'cc-sec' }, h('span', { class: 'cc-k' }, 'As black'), ...ops(fb, tb)) : null);
}

// the room this game is reported to (see newCast in worker/src/index.js)
let cast = null, starting = false;
function openCast(id) { const c = cast = { last: null, sock: null }; c.sock = gameSocket(`/api/live/${id}/ws`, { onMsg: () => {}, onUp: () => { if (c.last) c.sock.send(c.last); } }); }
function report(g, me) { if (!cast) return; const t = g.clock.t, w = Math.round(1000 * t.me), b = Math.round(1000 * t.op); cast.last = { t: 'cast', moves: g.ch.history({ verbose: true }).map(m => m.from + m.to + (m.promotion || '')), clocks: me === 'w' ? { w, b } : { w: b, b: w } }; cast.sock.send(cast.last); }
function endCast(winner = null, reason = 'Player left') { if (!cast) return; const c = cast; cast = null; c.sock.send({ t: 'cast-end', winner, reason }, true); setTimeout(() => c.sock.close(), 1500); }

export async function render(root, preset) {
  if (game) game.kill(); if (detach) { detach(); detach = null; }
  const vid = ++liveView;
  const ui = Round(root, { onLive: () => game && game.resync() });
  const cg = ui.cg, clock = ui.clock, side = h('div', { class: 'box clone-setup' });
  ui.metaEl.hidden = true; ui.side.insertBefore(side, ui.post); ui.root.classList.add('clone-round');
  const meP = () => ({ name: ME.user ? ME.user.name : 'You' });
  ui.players({ name: 'Clone', bot: true }, meP()); cg.set({ viewOnly: false, movable: { color: undefined } });
  Hype.load().catch(() => {}); // get the engine ready while they type

  const pending = job ? { name: job.name, cls: job.cls } : prefs.get('cloneJob', null);
  // the player's site: chess.com or Lichess
  const first = preset || (pending && pending.name) || prefs.get('cloneLast', S.user && S.site !== 'li' ? (S.site === 'lc' ? 'li:' : '') + S.user : '');
  let site = first ? (isLi(playerId(first)) ? 'lc' : 'cc') : prefs.get('cloneSite', 'cc');
  const siteBtns = ['cc', 'lc'].map(s => h('button', { type: 'button', onclick: () => { setSite(s); who.focus(); if (who.value.trim()) who.oninput(); } }, s === 'cc' ? 'Chess.com' : 'Lichess'));
  const setSite = s => { site = s; prefs.set('cloneSite', s); siteBtns.forEach((b, i) => b.setAttribute('aria-pressed', String((i ? 'lc' : 'cc') === s))); who.placeholder = `any ${SITE_NAME[s]} username`; };
  const idNow = () => { const id = playerId(who.value, site); if (id && /\/|:/.test(who.value)) { setSite(isLi(id) ? 'lc' : 'cc'); who.value = nameOf(id); } return id; }; // a pasted link picks its site
  const who = h('input', { class: 'input', value: nameOf(playerId(first)), 'aria-label': 'Player to clone', autocomplete: 'off', spellcheck: 'false' });
  const load = h('button', { class: 'button', type: 'submit' }, 'Clone');
  const rebuild = h('button', { class: 'button small button-empty', type: 'button', hidden: true }, 'Rebuild from newest games');
  const msg = h('p', { class: 'muted small clone-msg' }), bar = h('div', { class: 'tbar clone-bar', hidden: true }, h('i')), cardBox = h('div');
  const fb = h('p', { class: 'fb' }), status = h('p', { class: 'muted small' });
  const speeds = h('div', { class: 'seg clone-speeds' }), note = h('p', { class: 'muted small' });
  const tc = h('select', { class: 'select' });
  let colour = prefs.get('cloneColour', 'r');
  const colBtn = (c, t) => h('button', { type: 'button', class: 'ch-col sm ' + t.toLowerCase(), 'aria-pressed': String(c === colour), title: t, onclick: e => { colour = c; prefs.set('cloneColour', c); colours.querySelectorAll('.ch-col').forEach(b => b.setAttribute('aria-pressed', String(b === e.currentTarget))); } }, h('i', { class: 'ch-king' }));
  const colours = h('div', { class: 'ch-cols sm' }, colBtn('b', 'Black'), colBtn('r', 'Random'), colBtn('w', 'White'));
  const go = h('button', { class: 'button big', disabled: true }, 'Play');
  tc.replaceChildren(...SPEEDS.map(s => h('optgroup', { label: SPEED_NAME[s] }, ...CLOCKS[s].map(t => h('option', { value: t }, clockName(t)))))); tc.value = prefs.get('cloneClock', '60');
  side.replaceChildren(h('h2', null, 'Clone', info('Clones', 'Built from their own games, newest counting most.', 'It premoves like they do, so some of its premoves are mistakes too.', 'Match % = exact moves predicted in their newest games.')),
    h('form', { class: 'row clone-form', onsubmit: e => { e.preventDefault(); const v = idNow(); if (v) start(v); else who.focus(); } }, h('div', { class: 'seg clone-site', role: 'group', 'aria-label': 'Site' }, ...siteBtns), who, load), msg, bar, speeds, note,
    h('div', { class: 'clone-play' }, tc, colours, go), fb, status, cardBox, rebuild);
  // ready-made players: one click, nothing to download or build
  const fam = h('div', { class: 'fam' }); side.firstChild.after(fam);
  famous().then(l => { if (l.length && vid === liveView) fam.replaceChildren(...l.map(f => h('button', { type: 'button', class: 'fam-p', onclick: () => { setSite('lc'); who.value = nameOf(f.id); start(f.id); } }, h('b', null, f.title ? h('i', null, f.title) : null, f.name), h('span', null, SPEEDS.filter(s => f.speeds[s]).map(s => SPEED_NAME[s]).join(' · '))))); });
  setSite(site);
  rebuild.onclick = () => select(cls, { force: true });

  // the progress bar only ever moves forward, and glides
  let shown = 0;
  const setBar = f => { f = Math.max(shown, Math.min(1, f)); shown = f; bar.hidden = false; bar.firstChild.style.width = (100 * f).toFixed(1) + '%'; };
  const resetBar = () => { shown = 0; bar.firstChild.style.width = '0%'; };

  // view counts every new request; anything that finishes for an older request is ignored
  let picked = null; // a clock chosen by hand stays chosen
  let P = null, cls = null, name = '', counts = null, games = null, view = 0;
  const now = my => my === view && vid === liveView; // is this request still the one on screen?
  // quietly start downloading while they type
  let typing = null;
  who.oninput = () => { clearTimeout(typing); const v = playerId(who.value, site); if (nameOf(v).length >= 3) typing = setTimeout(() => gamesOf(v).p.catch(() => {}), 900); };

  function setSpeeds() {
    speeds.replaceChildren(...SPEEDS.map(s => {
      const n = counts[s].n, okS = n >= MIN_GAMES, src = from(counts, s);
      return h('button', { type: 'button', 'aria-pressed': String(s === cls), title: okS ? `${fint(n)} ${s} games` : `Few ${s} games: uses their ${src} games`,
        onclick: () => { if (s !== cls) select(s); } }, h('span', null, SPEED_NAME[s]), h('small', null, okS ? (n >= 1000 ? (n / 1000).toFixed(n >= 10000 ? 0 : 1) + 'k' : String(n)) + ' games' : 'from ' + src));
    }));
    note.textContent = '';
  }
  // one clock list for every speed, so bullet is always one click away; speeds they don't play are greyed out
  const speedOfTc = t => { const [b, i] = t.split('+').map(Number), e = b + 40 * (i || 0); return e < 180 ? 'bullet' : e < 600 ? 'blitz' : 'rapid'; };
  function setClocks(keep) {
    const groups = SPEEDS.map(s => {
      const mine = Object.entries(counts[s].tcs).sort((a, b) => b[1] - a[1]).map(x => x[0]), okS = counts[s].n >= MIN_GAMES;
      const list = CLOCKS[s].slice(); for (const t of mine.slice(0, 2)) if (!list.includes(t) && +t.split('+')[0] <= 1800 && speedOfTc(t) === s) list.push(t);
      return h('optgroup', { label: SPEED_NAME[s] },
        ...list.map(t => h('option', { value: t }, clockName(t) + (t === mine[0] && okS ? ' · their favourite' : ''))));
    });
    tc.replaceChildren(...groups);
    const mine = Object.entries(counts[cls].tcs).sort((a, b) => b[1] - a[1]).map(x => x[0]);
    tc.value = keep && speedOfTc(keep) === cls ? keep : [...tc.options].some(o => o.value === mine[0]) && speedOfTc(mine[0]) === cls ? mine[0] : CLOCKS[cls][1] || CLOCKS[cls][0];
  }
  const showClock = () => { if (game && !game.over) return; const T0 = +tc.value.split('+')[0]; clock.stop(); clock.t = { me: T0, op: T0 }; clock.draw(); };
  tc.onchange = () => { prefs.set('cloneClock', tc.value); picked = tc.value; showClock(); if (counts && speedOfTc(tc.value) !== cls) select(speedOfTc(tc.value), { keep: tc.value }); };
  const busy = () => { go.disabled = true; rebuild.hidden = true; cardBox.replaceChildren(); P = null; };
  const fail = e => { msg.textContent = e.message; bar.hidden = true; };

  // a player: download their games (months already downloaded come from this browser), then their main speed
  async function start(nm, want = null) {
    const my = ++view; name = nm; counts = null; games = null; busy(); speeds.replaceChildren(); note.textContent = ''; resetBar();
    if (detach) { detach(); detach = null; }
    if (job && job.name.toLowerCase() !== nm.toLowerCase()) stopJob(); // a different player: drop the old build at once
    try {
      const f = await famousOf(nm); if (!now(my)) return;
      if (f) { counts = Object.fromEntries(SPEEDS.map(s => [s, f.speeds[s] || { n: 0, tcs: {} }])); prefs.set('cloneLast', nm); const s = want ? want : picked ? speedOfTc(picked) : SPEEDS.filter(x => counts[x].n).sort((a, b) => counts[b].n - counts[a].n)[0]; return await select(s, { my, keep: picked }); }
      const st = gamesOf(nm);
      const tickDl = s => { if (now(my)) { setBar(0.3 * s.f); msg.textContent = s.n ? `Downloading games · ${fint(s.n)}` : `Finding ${nameOf(nm)}…`; } };
      st.subs.add(tickDl); tickDl(st);
      try { games = await st.p; } finally { st.subs.delete(tickDl); }
      if (!now(my)) return;
      counts = speedCounts(games);
      const fav = SPEEDS.filter(s => counts[s].n >= MIN_GAMES).sort((a, b) => counts[b].n - counts[a].n)[0];
      if (!fav) throw new Error(`${nameOf(nm)} has fewer than ${MIN_GAMES} games in the last year at any speed, not enough to clone.`);
      prefs.set('cloneLast', nm); kv.set('clonemeta:' + nm.toLowerCase(), counts);
      await select(want && counts[want] ? want : picked ? speedOfTc(picked) : fav, { my, keep: picked });
    } catch (e) { if (now(my) && !e.cancelled) { fail(e); toast(e.message, 'bad');
      if (/not found|closed/i.test(e.message)) { const o = isLi(nm) ? 'cc' : 'lc'; msg.append(' ', h('button', { type: 'button', class: 'button small button-empty', onclick: () => { setSite(o); start(playerId(nameOf(nm), o)); } }, `Look on ${SITE_NAME[o]}`)); } } }
  }
  // a speed: the saved clone if there is one, otherwise build it (stopping a build of another speed)
  async function select(s, { force = false, keep = null, my = ++view } = {}) {
    cls = s; const src = from(counts, s); prefs.set('cloneSpeed', s); setSpeeds(); setClocks(keep); busy();
    if (detach) { detach(); detach = null; }
    try {
      if (!force) { const p = await loadPersona(name, src); if (!now(my)) return; if (p) { if (job && job.name.toLowerCase() === name.toLowerCase() && job.cls !== src) stopJob(); return show(p, keep); } }
      games = games || await gamesOf(name).p; if (!now(my)) return;
      // not many games at this speed this year: read the years before as well
      if (!isLi(name) && counts[src].n < 1000) { msg.textContent = 'Reading older games…'; try { games = await syncPlayer(name, (t, f, n) => { if (now(my)) msg.textContent = `Reading older games · ${fint(n)}`; }, { months: 48 }); } catch (e) { /* this year's are enough */ } if (!now(my)) return; }
      if (shown >= 1) resetBar(); setBar(0.3); msg.textContent = `Building ${SPEED_NAME[s].toLowerCase()} clone…`;
      const j = buildJob(name, src, trimForBuild(games, src));
      const sub = x => { if (now(my)) { setBar(0.3 + 0.7 * x.f); msg.textContent = `Building ${SPEED_NAME[s].toLowerCase()} clone · ${Math.round(100 * x.f)}%`; } };
      const off = () => j.subs.delete(sub);
      j.subs.add(sub); sub(j); detach = off;
      let p; try { p = await j.p; } finally { off(); if (detach === off) detach = null; }
      if (!now(my)) return;
      show(p, keep);
    } catch (e) { if (now(my) && !e.cancelled) fail(e); }
  }
  function show(p, keep) {
    P = p; setBar(1); msg.textContent = ''; setTimeout(() => { if (P === p) bar.hidden = true; }, 500);
    cardBox.replaceChildren(card(P)); rebuild.hidden = false; go.disabled = false;
    if (!game || game.over) { ui.players({ name: `${called(P)} (clone)`, bot: true }, meP()); showClock(); }
    // start on the clock they play now, unless one was chosen by hand
    if (!keep && P.cls === cls && P.tc && [...tc.options].some(o => o.value === P.tc && !o.disabled)) tc.value = P.tc;
  }
  // kept: a game that was running when the page was refreshed or left; it goes on from there
  go.onclick = async (_, kept = null) => {
    if (!P || starting) return; if (game) game.kill(); endCast(); if (!kept) dropClone();
    const mePick = kept ? kept.me : colour === 'r' ? rnd(['w', 'b']) : colour, [T0, inc0] = tc.value.split('+').map(Number); let castId = null;
    if (ME.user) { // one game at a time, and others can watch this one
      starting = true; go.disabled = true;
      try { castId = (await api('/cast/new', { opp: nameOf(P.name), colour: mePick, base: T0, inc: inc0 || 0 })).id; }
      catch (e) { if (e.status === 409) { backToGame(e, () => go.onclick(null, kept)); return; } } // the server being away doesn't stop a clone game
      finally { starting = false; go.disabled = !P; }
      if (vid !== liveView || !P) { if (castId) { openCast(castId); endCast(); } return; }
      if (castId) openCast(castId);
    }
    const me = mePick, T = T0, inc = inc0, tcNow = tc.value;
    const pool = POOL[T];
    const myR = ME.user && ME.user.ratings && pool && ME.user.ratings[pool] ? ME.user.ratings[pool].r : P.rating;
    const bot = new ClonePlayer6(P, { base: T0, borrowed: P.cls !== speedOfTc(tc.value) }); let ended = false;
    const cloneP = { name: `${called(P)} (clone)`, bot: true };
    ui.orient(me); ui.players(cloneP, meP()); ui.reset(START, []); ui.result('', ''); ui.after(); fb.textContent = ''; status.textContent = '';
    ui.metaEl.hidden = false; ui.meta({ tc: clockName(tc.value), kind: SPEED_NAME[speedOfTc(tc.value)], mode: 'Casual', white: me === 'w' ? meP() : cloneP, black: me === 'w' ? cloneP : meP() });
    side.classList.add('playing'); window.scrollTo({ top: 0 }); // phones: the board is above this panel
    const resign = () => game.log.filter(l => l.by === 'me').length < 1 ? confirmBtn('x', 'Abort game', () => game.finish('abort', 'Game aborted.')) : confirmBtn('flag', 'Resign', () => game.finish('loss', 'You resigned.', 'resign'));
    const mine = game = new Live({ cg, clock, fen: START, me, myTime: kept ? kept.t.me : T, opTime: kept ? kept.t.op : T, inc: inc || 0, isPast: () => !ui.live,
      pick: async ch => { let r; try { r = await bot.pick(ch, { left: clock.left('op'), oppLeft: clock.left('me'), base: T, inc: inc || 0, oppElo: myR }); }
        catch (e) { if (!ended) { mine.finish('abort', 'The clone engine stopped. Start a new game.'); toast('The clone engine stopped. Start a new game.', 'bad'); } return new Promise(() => {}); } // never leave a clone sitting on its clock
        if (r.resign) { setTimeout(() => { if (!ended) mine.finish('win', 'They resigned.', 'oppresign'); }, r.ms); return new Promise(() => {}); }
        return r.move; },
      delay: () => bot.last ? bot.last.ms : 300, cost: () => bot.last && bot.last.secs != null ? bot.last.secs : null,
      onMove: g => { const hist = g.ch.history({ verbose: true }), m = hist.at(-1); if (m && hist.length === ui.list.length + 1) ui.push(m.san, g.ch.fen(), [m.from, m.to]); report(g, me);
        saveClone({ name: P.name, cls: P.cls, vs: cloneP.name, tc: tcNow, me, sans: g.ch.history(), t: { ...clock.t }, log: g.log }); if (!g.over && g.ch.turn() === me) bot.ponder(g.ch, { left: clock.t.op, oppLeft: clock.t.me, base: T, inc: inc || 0, oppElo: myR }); if (!g.over) ui.controlsFor(g.log.some(l => l.by === 'me'), () => [resign()]); },
      onEnd: (res, why, g, kind) => {
        ended = true; bot.end(); dropClone();
        const [score, line] = resultText(winnerOf(res, me), res === 'abort' ? '' : reasonWord(kind === 'resign' || kind === 'oppresign' ? ((kind === 'resign') === (me === 'w') ? 'White resigned' : 'Black resigned') : why));
        ui.result(score, line); ui.controls(); side.classList.remove('playing'); report(g, me); endCast(winnerOf(res, me), line.split(' • ')[0]);
        const s = bot.stats; if (res !== 'abort') status.textContent = `${s.book} moves from ${called(P)}'s own openings, ${s.human} in their style. ${s.premoves} premoved.`;
        const histV = g.ch.history(), meN = meP().name;
        ui.after(res !== 'abort' && histV.length > 1 ? h('button', { class: 'button review-btn', onclick: () => import('./review.js').then(m => m.openReview({ white: { name: me === 'w' ? meN : cloneP.name }, black: { name: me === 'w' ? cloneP.name : meN },
            moves: histV, clocks: g.log.map(l => l.left), tc: T, result: res === 'draw' ? '½-½' : (res === 'win') === (me === 'w') ? '1-0' : '0-1', reason: why, orient: me, back: '/clone' })) }, 'Game Review') : null,
          h('button', { class: 'button', onclick: () => { colour = me === 'w' ? 'b' : 'w'; go.onclick(); } }, 'Rematch'), h('button', { class: 'button button-empty', onclick: () => { ui.after(); ui.result('', ''); who.focus(); } }, 'New clone')); } });
    if (kept) { for (const s of kept.sans) { const m = mine.ch.move(s); ui.push(m.san, mine.ch.fen(), [m.from, m.to]); mine.lastMv = m; } mine.log = kept.log || []; mine.moves = mine.log.filter(l => l.by === 'me').length; }
    const last = mine.lastMv; ui.controls(resign());
    game.begin(); if (kept) { clock.t0me = T; mine.sync(last); report(mine, me); }
  };

  const kept = keptClone();
  if (kept && kept.gone) { dropClone(); toast('Your clone game ran out of time while you were away.', 'bad'); }
  else if (kept && (!preset || playerId(preset).toLowerCase() === kept.name.toLowerCase())) {
    const [p, meta] = await Promise.all([loadPersona(kept.name, kept.cls), kv.get('clonemeta:' + kept.name.toLowerCase(), null)]); if (vid !== liveView) return;
    if (p && meta) { setSite(isLi(kept.name) ? 'lc' : 'cc'); who.value = nameOf(kept.name); name = kept.name; counts = meta; cls = speedOfTc(kept.tc); setSpeeds(); setClocks(kept.tc); tc.value = kept.tc; show(p, true); const k = keptClone(); if (k && !k.gone) return go.onclick(null, k); }
    dropClone();
  }
  if (job) return start(job.name, job.cls); // a build still running from before: show it
  if (pending && pending.name && !preset) {
    // the page was reloaded mid-build: carry on by itself (twice at most, in case the build itself is what crashes the tab)
    if ((pending.tries || 0) < 2) { prefs.set('cloneJob', { ...pending, tries: (pending.tries || 0) + 1 }); msg.textContent = `Carrying on with ${nameOf(pending.name)}…`; return start(pending.name, pending.cls); }
    prefs.set('cloneJob', null);
  }
  // opening the page never downloads or rebuilds: it just brings back the last clone, if it was built here before
  if (who.value) {
    const nm = playerId(who.value, site), meta = await kv.get('clonemeta:' + nm.toLowerCase(), null);
    if (meta) {
      name = nm; counts = meta; const want = prefs.get('cloneSpeed', null);
      cls = want && counts[want] ? want : SPEEDS.filter(s => counts[s].n >= MIN_GAMES).sort((a, b) => counts[b].n - counts[a].n)[0];
      const p = cls && await loadPersona(name, from(counts, cls));
      if (p) { setSpeeds(); setClocks(); return show(p); }
    }
    if (preset && vid === liveView) return start(nm); // they asked for this player by name: don't make them press Clone twice
  }
}
// leaving the page stops a game in progress; a build keeps going (it is in its own worker) and is shown again on return
export function cleanup() { if (game) game.kill(); endCast(); liveView++; if (detach) { detach(); detach = null; } }
