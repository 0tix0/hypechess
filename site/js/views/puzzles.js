// Hypechess — puzzles (AGPL-3.0-or-later)
// Rated puzzles, one after another, and a themes page. Puzzles come from the Lichess puzzle database (CC0), cut into
// small files (tools/build-puzzles.py): /data/pz/c/<rating>/<n>.json = [[id, fen, moves, rating, themeIdx '3.15', openingIdx], ...],
// so one puzzle needs one ~7 KB file, and the next one is fetched while you think.
import { h, prefs, toast, sleep, tick, rnd, bus } from '../util.js';
import { api, ME, known } from '../account.js';
import { makeBoard, col, flipBtn } from '../board.js';
import { Chess, dests } from '../chesslib.js';
import { moveSound, play, note } from '../sound.js';
import { ring, jolt, roll } from '../feel.js';
import { rate } from '../shared/glicko2.js';
import { S } from '../data.js';

// ---------- data ----------
const TAG_THEMES = {
  fork: ['fork'], missedMate: ['mateIn1', 'mateIn2'], missedLongMate: ['mateIn3', 'mateIn4'], walkedIntoMate: ['defensiveMove', 'backRankMate'],
  movedIntoCapture: ['hangingPiece', 'trappedPiece'], leftHanging: ['hangingPiece'], missedCapture: ['hangingPiece', 'capturingDefender'], ignoredThreat: ['defensiveMove', 'pin', 'skewer'],
};
// themes worth practising on their own (the rest are lengths, phases or sources)
const FOCUS = ['fork', 'pin', 'skewer', 'hangingPiece', 'mateIn1', 'mateIn2', 'mateIn3', 'backRankMate', 'discoveredAttack', 'doubleCheck', 'deflection', 'attraction',
  'sacrifice', 'trappedPiece', 'capturingDefender', 'defensiveMove', 'quietMove', 'intermezzo', 'promotion', 'advancedPawn', 'kingsideAttack', 'exposedKing', 'zugzwang',
  'endgame', 'rookEndgame', 'pawnEndgame', 'opening', 'middlegame', 'smotheredMate', 'xRayAttack', 'clearance', 'interference'];
const SKIP_INFO = /^(short|long|veryLong|oneMove|master|masterVsMaster|superGM|crushing|advantage|equality|mate)$/;
export const NICE = t => t.replace(/([A-Z])/g, ' $1').replace(/^./, c => c.toUpperCase()).replace(/In (\d)/, ' in $1').replace(/ +/g, ' ').trim();
const LEVELS = [[-600, 'Easiest'], [-300, 'Easier'], [0, 'Normal'], [300, 'Harder'], [600, 'Hardest']];

// a small file, tried again if the connection hiccups; a failure is never remembered
const FILES = new Map();
export function pzFile(path) {
  if (!FILES.has(path)) {
    const go = async n => { try { const r = await fetch('/data/pz/' + path, { signal: AbortSignal.timeout ? AbortSignal.timeout(8000) : undefined }); if (r.ok) return await r.json(); if (r.status === 404) return []; throw new Error('busy'); } catch (e) { if (n >= 3) throw new Error('Could not load puzzles. Check your connection.'); await sleep(300 * 2 ** n); return go(n + 1); } };
    const p = go(0); p.catch(() => FILES.delete(path)); FILES.set(path, p); if (FILES.size > 60) FILES.delete([...FILES.keys()].find(k => k !== 'map.json' && k !== path));
  }
  return FILES.get(path);
}
export const pzMap = () => pzFile('map.json');
export const unpack = (p, I, at = null) => ({ id: p[0], fen: p[1], moves: p[2].split(' '), rating: p[3], themes: p[4].split('.').map(i => I.themes[+i]).filter(Boolean), opening: p[5] >= 0 ? I.openings[p[5]] : null, at: p[6] || at });

// a puzzle near a target rating you haven't had; theme: one theme, or spots: your weak ones (7 times in 10)
async function pickPuzzle(I, target, { seen, theme = null, spots = null } = {}) {
  target = Math.max(620, Math.min(2650, target));
  const near = rows => { rows = rows.filter(p => !seen.has(p[0])); rows.sort((a, b) => Math.abs(a[3] - target) - Math.abs(b[3] - target)); return rows.length ? rows[Math.floor(Math.random() * Math.min(rows.length, 20))] : null; };
  const t = theme || (spots && spots.themes.length && Math.random() < 0.7 ? rnd(spots.themes) : null);
  if (t && I.t[t]) {
    for (const b of I.t[t].slice().sort((a, b) => Math.abs(a + 50 - target) - Math.abs(b + 50 - target)).slice(0, theme ? 8 : 1)) { const p = near(await pzFile(`t/${t}/${b}.json`)); if (p) return unpack(p, I); }
    if (theme) return null;
  }
  const keys = Object.keys(I.c).map(Number).sort((a, b) => Math.abs(a + 25 - target) - Math.abs(b + 25 - target));
  for (const k of keys.slice(0, 6)) for (let n = 0; n < 2; n++) { const at = `${k}/${Math.floor(Math.random() * I.c[k])}`, p = near(await pzFile(`c/${at}.json`)); if (p) return unpack(p, I, at); }
  return null;
}

// your weak spots, from analysed games: themes behind your blunders and the openings you lose in
async function weakSpots(I) {
  const key = 'pzprof:' + S.site + ':' + (S.user || ''), cached = prefs.get(key, null);
  if (cached && Date.now() - cached.at < 864e5) return cached;
  const out = { themes: [], openings: [], at: Date.now() };
  if (!S.user || !S.games || !S.games.length) return out;
  try {
    const { pairs, analysedCount } = await import('../ctx.js');
    if (analysedCount() >= 10) {
      const n = {};
      let k = 0; for (const [, a] of await pairs()) { if (++k % 8 === 0) await tick(); for (const m of a.moves) if (m.loss >= 0.2) for (const t of m.tags || []) for (const th of TAG_THEMES[t] || []) n[th] = (n[th] || 0) + 1; }
      out.themes = Object.entries(n).sort((x, y) => y[1] - x[1]).slice(0, 4).map(x => x[0]).filter(t => I.themes.includes(t));
    }
  } catch (e) { /* no analysis yet */ }
  prefs.set(key, out); return out;
}

let STATE = null; // server data for this visit: done ids, rating, history, theme stats, bests
async function loadState(force) {
  if (STATE && !force) return STATE;
  STATE = { ids: new Set(prefs.get('pzSeen', [])), rating: { r: 1500, rd: 500, vol: 0.09, n: 0 }, history: [], themes: {}, best: {} };
  try { const j = await api('/puzzle/seen'); j.ids.forEach(x => STATE.ids.add(x)); Object.assign(STATE, { rating: j.rating, history: j.history, themes: j.themes, best: j.best }); } catch (e) { /* signed out or offline */ }
  return STATE;
}

// ---------- the board: plays one puzzle ----------
// opts: { strict (a wrong move ends it), replyMs, onWrong, onSolved, onStatus }
class PuzzleBoard {
  constructor(el) { this.cg = makeBoard(el, { movable: { free: false, showDests: true, events: { after: (o, d) => this.user(o, d) } }, premovable: { enabled: false }, drawable: { enabled: true } }); }
  load(p, opts) {
    clearTimeout(this.t); if (this.gone) return; this.p = p; this.o = opts; this.ch = new Chess(p.fen); this.step = 0; this.done = false; this.hints = 0; this.line = []; this.last = undefined;
    this.side = this.ch.turn() === 'w' ? 'b' : 'w';
    this.cg.set({ fen: p.fen, orientation: col(this.side), lastMove: undefined, check: false, turnColor: col(this.ch.turn()), movable: { color: undefined, dests: new Map() }, drawable: { autoShapes: [] } });
    this.t = setTimeout(() => { this.reply(); this.start = performance.now(); }, opts.firstMs ?? 420);
  }
  apply(u) {
    const m = this.ch.move({ from: u.slice(0, 2), to: u.slice(2, 4), promotion: u[4] || 'q' }); if (!m) return null;
    this.last = [m.from, m.to];
    this.cg.set({ fen: this.ch.fen(), lastMove: this.last, turnColor: col(this.ch.turn()), check: this.ch.inCheck() ? col(this.ch.turn()) : false, drawable: { autoShapes: [] } });
    moveSound(m); return m;
  }
  reply() {
    if (this.done || this.step >= this.p.moves.length) return;
    this.apply(this.p.moves[this.step++]);
    if (this.step >= this.p.moves.length) return this.finish();
    this.cg.set({ movable: { color: col(this.ch.turn()), dests: dests(this.ch) } });
  }
  user(o, d) {
    if (this.done) return;
    const want = this.p.moves[this.step], piece = this.ch.get(o);
    const promo = piece && piece.type === 'p' && (d[1] === '8' || d[1] === '1') ? (want && want.slice(0, 4) === o + d && want[4] ? want[4] : 'q') : '';
    const u = o + d + promo, test = new Chess(this.ch.fen()); let m = null; try { m = test.move({ from: o, to: d, promotion: promo || 'q' }); } catch (e) {}
    if (u === want || (m && test.isCheckmate())) {
      this.apply(u); this.step++; this.line.push(u); // the server checks these moves before a solve counts
      if (this.step >= this.p.moves.length || this.ch.isCheckmate()) return this.finish();
      this.o.onStatus && this.o.onStatus('Best move! Keep going…', 'good');
      this.cg.set({ movable: { color: undefined, dests: new Map() } });
      this.t = setTimeout(() => this.reply(), this.o.replyMs ?? 360);
    } else {
      // Lichess-style: flash the wrong move, then put the position back. The board flips its own turn after
      // a user move, so turnColor must be reset too, or the next move is silently refused.
      play('error');
      this.cg.set({ movable: { color: undefined, dests: new Map() }, drawable: { autoShapes: [{ orig: d, brush: 'red' }] } });
      const gen = this.p;
      clearTimeout(this.t);
      this.t = setTimeout(() => {
        if (this.p !== gen) return;
        this.cg.set({ fen: this.ch.fen(), lastMove: this.last, turnColor: col(this.ch.turn()), check: this.ch.inCheck() ? col(this.ch.turn()) : false, drawable: { autoShapes: [] },
          movable: this.o.strict || this.done ? { color: undefined, dests: new Map() } : { color: col(this.ch.turn()), dests: dests(this.ch) } });
      }, this.o.strict ? 120 : 380);
      if (this.o.strict) this.done = true;
      this.o.onWrong && this.o.onWrong();
    }
  }
  finish() { this.done = true; this.cg.set({ movable: { color: undefined, dests: new Map() } }); this.o.onSolved && this.o.onSolved((performance.now() - this.start) / 1000); }
  hint() { // first: the piece to move; second: the move itself
    if (this.done) return; const u = this.p.moves[this.step]; if (!u) return; this.hints++;
    this.cg.set({ drawable: { autoShapes: this.hints === 1 ? [{ orig: u.slice(0, 2), brush: 'green' }] : [{ orig: u.slice(0, 2), dest: u.slice(2, 4), brush: 'green' }] } });
  }
  reveal(done) { // play out the rest of the line
    clearTimeout(this.t); this.done = true; this.cg.set({ movable: { color: undefined, dests: new Map() } });
    const run = () => { if (this.step >= this.p.moves.length) return done && done(); this.apply(this.p.moves[this.step++]); this.t = setTimeout(run, 520); };
    run();
  }
  stop() { clearTimeout(this.t); this.done = true; }
  leave() { this.stop(); this.gone = true; } // the page is closed: nothing may move or sound any more
}

let ACTIVE = []; // timers and listeners to clear when leaving
export function cleanup() { VISIT++; ACTIVE.forEach(f => f()); ACTIVE = []; }
const onKey = f => { addEventListener('keydown', f); ACTIVE.push(() => removeEventListener('keydown', f)); };

// ---------- rating sparkline ----------
function spark(hist, w = 260, hgt = 44) {
  const pts = hist.filter(x => x[1]).map(x => x[1]); if (pts.length < 2) return h('div', { class: 'pz-spark empty' });
  const lo = Math.min(...pts), hi = Math.max(...pts), span = Math.max(1, hi - lo);
  const d = pts.map((v, i) => `${i ? 'L' : 'M'}${(i / (pts.length - 1) * w).toFixed(1)},${(hgt - 3 - (v - lo) / span * (hgt - 6)).toFixed(1)}`).join(' ');
  const el = h('div', { class: 'pz-spark', title: `Last ${pts.length} puzzles: ${lo}–${hi}` });
  el.innerHTML = `<svg viewBox="0 0 ${w} ${hgt}" preserveAspectRatio="none"><path d="${d}" fill="none" stroke="currentColor" stroke-width="1.6" vector-effect="non-scaling-stroke"/></svg>`;
  return el;
}
const stakes = (me, pr) => { const w = rate(me, { r: pr, rd: 75 }, 1), l = rate(me, { r: pr, rd: 75 }, 0); return [Math.round(w.r - me.r), Math.round(l.r - me.r)]; };

// ---------- pages ----------
let VISIT = 0;
// set: part of today's training: { rank, next() }; one puzzle, tried until it is solved
export async function render(root, mode = 'rated', set = null) {
  cleanup(); await known();
  const my = ++VISIT; root.replaceChildren(h('div', { class: 'box loading' }, h('p', null, 'Loading…')));
  let I; try { I = await pzMap(); } catch (e) { root.replaceChildren(h('div', { class: 'box empty' }, h('h2', null, 'Puzzles did not load'), h('p', { class: 'muted' }, e.message), h('button', { class: 'button', onclick: () => render(root, mode) }, 'Try again'))); return; }
  // your rating and history come from the server; a slow answer never holds the first puzzle back
  const st = await Promise.race([loadState(), sleep(1500).then(() => STATE)]); if (my !== VISIT) return;
  if (mode === 'themes') return themesPage(root, I, st);
  return rated(root, I, st, set);
}

// the puzzle shown on the Play page is the one you get when you open Puzzles
let HANDED = null;
export async function peekPuzzle() {
  if (!HANDED) { const I = await pzMap(), st = await Promise.race([loadState(), sleep(1500).then(() => STATE)]); HANDED = await pickPuzzle(I, st.rating.r + prefs.get('pzLevel', 0), { seen: st.ids }); }
  if (!HANDED) return null; const ch = new Chess(HANDED.fen), u = HANDED.moves[0]; ch.move({ from: u.slice(0, 2), to: u.slice(2, 4), promotion: u[4] || 'q' });
  return { fen: ch.fen(), last: [u.slice(0, 2), u.slice(2, 4)], side: ch.turn(), rating: HANDED.rating, mine: Math.round(STATE.rating.r) };
}

function frame(root, side) {
  const boardEl = h('div', { class: 'cg-board-el' });
  root.replaceChildren(h('div', { class: 'play-grid puzzles' }, h('div', { class: 'board-col' }, h('div', { class: 'board-wrap' }, boardEl)), side));
  const pb = new PuzzleBoard(boardEl); boardEl.parentNode.after(flipBtn(pb.cg)); ACTIVE.push(() => pb.leave()); return pb;
}

async function rated(root, I, st, set = null) {
  const me = st.rating, spots = { themes: [], openings: [] }; // your weak spots are worked out while you solve; the first puzzle never waits for them
  const spotting = weakSpots(I).then(v => { Object.assign(spots, v); if (picked.isConnected) drawPicked(); }).catch(() => {}); await Promise.race([spotting, sleep(60)]);
  const qTheme = new URLSearchParams(location.search).get('theme');
  let offset = prefs.get('pzLevel', 0), focus = qTheme && I.themes.includes(qTheme) ? qTheme : prefs.get('pzFocus', 'you'), cur = null, failed = false, autoNext = !set && prefs.get('pzAuto', true);
  const session = []; let run = 0;
  const rating = h('strong', null, me.r), delta = h('em', { class: 'pz-delta' }), sparkBox = h('div', null, spark(st.history));
  const stake = h('p', { class: 'pz-stakes' });
  const status = h('p', { class: 'fb' }), info = h('div', { class: 'pz-info muted small' }), ctl = h('div', { class: 'row pz-ctl' }), strip = h('div', { class: 'pz-session' });
  const levelChips = h('div', { class: 'bots' });
  const drawLevels = () => levelChips.replaceChildren(...LEVELS.map(([v, t]) => h('button', { class: 'chip', 'aria-pressed': String(v === offset), title: `Puzzles around ${Math.max(600, me.r + v)}`, onclick: () => { offset = v; ready = null; prefs.set('pzLevel', v); drawLevels(); next(); } },
    t, h('span', { class: 'chip-sub' }, ' ' + Math.max(600, Math.min(2850, me.r + v))))));
  drawLevels();
  const focusSel = h('select', { class: 'select', 'aria-label': 'Puzzle focus' },
    h('option', { value: 'you' }, 'Picked for you'), h('option', { value: 'mixed' }, 'Mixed'),
    h('optgroup', { label: 'One theme' }, ...FOCUS.filter(t => I.themes.includes(t)).map(t => h('option', { value: t }, NICE(t)))));
  focusSel.value = focus; focusSel.onchange = () => { focus = focusSel.value; ready = null; prefs.set('pzFocus', focus); drawPicked(); next(); };
  const picked = h('p', { class: 'small' }); let ready = null; // the next puzzle, fetched while this one is on the board
  const drawPicked = () => picked.replaceChildren(focus !== 'you' ? '' : spots.themes.length
    ? h('span', null, h('span', { class: 'muted' }, 'Your weak spots: '), spots.themes.map(NICE).join(' · '))
    : h('span', { class: 'muted' }, 'Load your games in ', h('a', { href: '/analysis' }, 'Analysis'), ' and analyse some: puzzles will then aim at your mistakes.'));
  drawPicked();
  const auto = h('label', { class: 'chk muted small' }, h('input', { type: 'checkbox', checked: autoNext, onchange: e => { autoNext = e.target.checked; prefs.set('pzAuto', autoNext); } }), ' Next one automatically');
  const side = h('div', { class: 'box side pz-side' },
    set ? h('div', { class: 'dl-h' }, set.rank) : null, h('div', { class: 'pz-head' }, h('div', { class: 'pz-rating' }, rating, delta, h('span', null, me.n ? `Puzzle rating, ${me.n} done` : 'Puzzle rating. Your first puzzles move it a lot')), sparkBox),
    status, ctl, info, strip, h('details', { class: 'pz-set' }, h('summary', null, 'Difficulty and theme'), stake, levelChips, focusSel, picked), auto, h('a', { class: 'linkish', href: '/puzzles/themes' }, 'How you do by theme'));
  if (set) side.querySelectorAll('.pz-set, .chk, .linkish').forEach(e => e.remove());
  const board = frame(root, side);

  async function report(win) {
    const cur0 = cur; // the player may already be on the next puzzle when the answer arrives
    st.ids.add(cur.id); prefs.set('pzSeen', [...st.ids].slice(-3000));
    try {
      bus.emit('did', 'puzzle'); const r = await api('/puzzle/result', { id: cur.id, rating: cur.rating, at: cur.at, win, line: win ? board.line : [] });
      if (!r.repeat) {
        Object.assign(me, { r: r.r, rd: r.rd, vol: r.vol ?? me.vol, n: (me.n || 0) + 1, wins: (me.wins || 0) + (win ? 1 : 0) }); roll(rating, r.r);
        delta.textContent = (r.delta >= 0 ? '+' : '') + r.delta; delta.className = 'pz-delta ' + (r.delta >= 0 ? 'good' : 'bad');
        st.history.push([Date.now(), r.r, win ? 1 : 0]); sparkBox.replaceChildren(spark(st.history)); drawLevels();
        for (const t of cur0.themes) { const o = st.themes[t] || (st.themes[t] = [0, 0]); o[0]++; if (win) o[1]++; }
      }
    } catch (e) { toast(e.message, 'bad'); }
  }
  const addStrip = (win, p) => { session.push([p, win]); strip.replaceChildren(...session.slice(-24).map(([q, w]) => h('button', { class: 'pz-dot ' + (w ? 'good' : 'bad'), title: `${q.rating} · ${w ? 'solved' : 'missed'} · replay`, onclick: () => replay(q) }))); };
  const showInfo = () => info.replaceChildren(
    h('p', null, h('b', null, `Puzzle rated ${cur.rating}`), ` · `, h('a', { href: `https://lichess.org/training/${cur.id}`, target: '_blank', rel: 'noopener' }, 'on Lichess')),
    h('p', null, cur.themes.filter(t => !SKIP_INFO.test(t)).map(NICE).join(' · ')), cur.opening ? h('p', null, cur.opening.replace(/_/g, ' ')) : '');
  const btn = (t, f, cls = 'button button-empty') => h('button', { class: cls, onclick: f }, t);

  let timer = 0; const later = (f, ms) => { clearTimeout(timer); timer = setTimeout(f, ms); }; ACTIVE.push(() => clearTimeout(timer));
  const choose = () => pickPuzzle(I, me.r + offset, { seen: st.ids, theme: focus !== 'you' && focus !== 'mixed' ? focus : null, spots: focus === 'you' ? spots : null });
  function play1(p, isReplay = false) {
    clearTimeout(timer);
    cur = p; failed = isReplay;
    const [w, l] = stakes(me, p.rating);
    stake.replaceChildren(isReplay ? h('span', { class: 'muted' }, 'Replay: this one does not change your rating.') : h('span', null, h('span', { class: 'muted' }, 'At stake: '), h('b', { class: 'good' }, `+${w}`), h('span', { class: 'muted' }, ' if you solve it, '), h('b', { class: 'bad' }, `${l}`), h('span', { class: 'muted' }, ' if you miss')));
    status.className = 'fb'; info.replaceChildren(); delta.textContent = '';
    board.load(p, {
      onStatus: (t, c) => { status.className = 'fb ' + c; status.textContent = t; },
      onWrong: () => {
        status.className = 'fb bad'; if (!failed) { failed = true; report(false); addStrip(false, cur); }
        jolt(board.cg.el.parentNode); run = 0; if (set) set.rank.miss();
        if (!autoNext || isReplay) { status.textContent = "That's not it. Try something else."; return; }
        // automatic: show how it goes, then the next one
        status.textContent = 'Not that one. Watch:'; board.done = true; ctl.replaceChildren(btn('Next', next, 'button'), btn('Retry', () => play1(p, true)));
        later(() => { if (cur === p) board.reveal(() => later(() => { if (cur === p) next(); }, 900)); }, 420);
      },
      onSolved: async secs => {
        status.className = 'fb ' + (failed ? '' : 'good'); status.textContent = failed ? 'Puzzle complete!' : `Success! ${secs.toFixed(1)}s`;
        if (!failed) { report(true); addStrip(true, cur); }
        showInfo(); ctl.replaceChildren(btn('Next', next, 'button'), btn('Retry', () => play1(cur, true)));
        ring(board.cg, board.last && board.last[1]); if (set) { set.rank.fill(); ctl.replaceChildren(); return later(set.next, 700); } if (!failed) note(Math.min(++run, 12)); else run = 0;
        if (autoNext && !isReplay) later(() => { if (cur === p) next(); }, failed ? 900 : 380);
      },
    });
    status.textContent = `Best move for ${board.side === 'w' ? 'white' : 'black'}?`;
    ctl.replaceChildren(btn('Hint', () => { if (!failed) { failed = true; report(false); addStrip(false, cur); } board.hint(); status.className = 'fb'; status.textContent = board.hints === 1 ? 'Move this piece. (Counts as a miss.)' : 'Play the arrow.'; }),
      btn('Solution', () => { if (!failed) { failed = true; report(false); addStrip(false, cur); } status.className = 'fb'; status.textContent = 'Solution:'; board.reveal(() => { showInfo(); ctl.replaceChildren(btn('Next', next, 'button'), btn('Retry', () => play1(cur, true))); }); }),
      btn('Skip', () => { if (!failed) { report(false); addStrip(false, cur); } next(); }));
  }
  function replay(p) { play1(p, true); }
  if (HANDED && !qTheme) { ready = Promise.resolve(HANDED); } HANDED = null;
  let turn = 0;
  async function next() {
    clearTimeout(timer); board.stop(); const my = ++turn; status.className = 'fb';
    let p = null; try { p = await (ready || (status.textContent = 'Loading…', choose())); if (p && st.ids.has(p.id)) p = await choose(); }
    catch (e) { if (my === turn) { status.textContent = e.message; ctl.replaceChildren(btn('Try again', next, 'button')); } ready = null; return; }
    if (my !== turn || board.gone) return;
    if (!p) { status.textContent = 'No new puzzles here. Try another difficulty or focus.'; return; }
    st.ids.add(p.id); ready = choose(); ready.catch(() => { ready = null; });
    play1(p);
  }
  onKey(e => { if (e.target.closest && e.target.closest('input, select, textarea')) return; if ((e.key === 'Enter' || e.key === ' ') && board.done) { e.preventDefault(); next(); } else if (e.key.toLowerCase() === 'h' && !board.done) ctl.querySelector('button')?.click(); });
  next();
}

// ---------- Themes: how you do on each theme ----------
async function themesPage(root, I, st) {
  const rows = Object.entries(st.themes).filter(([t]) => FOCUS.includes(t)).map(([t, [n, w]]) => ({ t, n, w, p: w / n })).sort((a, b) => b.n - a.n);
  const weak = rows.filter(r => r.n >= 5).sort((a, b) => a.p - b.p).slice(0, 3);
  const r = st.rating, total = Object.values(st.themes).length ? st.rating.n : 0;
  root.replaceChildren(h('div', { class: 'page' },
    h('div', { class: 'box' }, h('h2', null, 'Your puzzles'),
      h('div', { class: 'kpis' },
        h('div', { class: 'kpi' }, h('strong', null, r.r), h('span', null, 'Puzzle rating')),
        h('div', { class: 'kpi' }, h('strong', null, total), h('span', null, 'Rated puzzles')),
        h('div', { class: 'kpi' }, h('strong', null, total ? Math.round(100 * r.wins / total) + '%' : '—'), h('span', null, 'Solved first try'))),
      spark(st.history, 600, 60)),
    weak.length ? h('div', { class: 'box' }, h('h2', null, 'Practise these'), h('div', { class: 'row' }, ...weak.map(x => h('a', { class: 'button button-empty', href: '/puzzles?theme=' + x.t }, `${NICE(x.t)} · ${Math.round(100 * x.p)}%`)))) : null,
    h('div', { class: 'box' }, h('h2', null, 'By theme'),
      rows.length ? h('div', { class: 'tbl' }, h('table', { class: 'slist' },
        h('thead', null, h('tr', null, h('th', null, 'Theme'), h('th', { class: 'num' }, 'Puzzles'), h('th', null, 'Solved first try'), h('th', null, ''))),
        h('tbody', null, ...rows.map(x => h('tr', null, h('td', null, NICE(x.t)), h('td', { class: 'num' }, x.n),
          h('td', null, h('div', { class: 'row', style: 'margin:0;flex-wrap:nowrap' }, h('div', { class: 'wbar' }, h('i', { style: `width:${Math.round(100 * x.p)}%;background:${x.p >= 0.7 ? 'var(--good)' : x.p >= 0.5 ? 'var(--warn)' : 'var(--bad)'}` })), h('span', { class: 'small' }, Math.round(100 * x.p) + '%'))),
          h('td', null, h('a', { class: 'small', href: '/puzzles?theme=' + x.t }, 'Practise'))))))) : h('p', { class: 'muted' }, 'Solve some rated puzzles and your results by theme show up here.'))));
}
