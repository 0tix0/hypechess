// Hypechess — puzzles (AGPL-3.0-or-later)
// Rated puzzles with the rating at stake shown before you move, Storm (3 minutes, as many as you can),
// Streak (rising difficulty, one mistake ends it) and a themes dashboard. Puzzles come from the Lichess
// puzzle database (CC0): /data/pz/r<rating>.json = [[id, fen, moves, rating, themeIdx '3.15', openingIdx], ...].
import { h, prefs, toast, go } from '../util.js';
import { api, ME, loadMe } from '../account.js';
import { makeBoard, col, flipBtn } from '../board.js';
import { Chess, dests } from '../chesslib.js';
import { moveSound, play } from '../sound.js';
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

let IDX = null; const SHARDS = new Map();
export { getIndex, shard, unpack };
const getIndex = () => IDX || (IDX = fetch('/data/pz/index.json').then(r => r.json()));
function shard(k) { if (!SHARDS.has(k)) SHARDS.set(k, fetch(`/data/pz/r${k}.json`).then(r => r.ok ? r.json() : []).catch(() => [])); return SHARDS.get(k); }
const unpack = (p, I) => ({ id: p[0], fen: p[1], moves: p[2].split(' '), rating: p[3], themes: p[4].split('.').map(i => I.themes[+i]).filter(Boolean), opening: p[5] >= 0 ? I.openings[p[5]] : null });

// a puzzle near a target rating; filter: a theme name, 'you' (your weak spots, 70%), or null (anything)
async function pickPuzzle(I, target, { seen, theme = null, spots = null } = {}) {
  const base = Math.floor(Math.max(600, Math.min(2850, target)) / 50) * 50;
  for (const spread of [1, 3, 6]) {
    const keys = []; for (let k = base - 50 * spread; k <= base + 50 * spread; k += 50) if (I.buckets[k]) keys.push(k);
    let rows = (await Promise.all(keys.map(shard))).flat().filter(p => !seen.has(p[0]));
    if (theme) { const ti = String(I.themes.indexOf(theme)); rows = rows.filter(p => p[4].split('.').includes(ti)); }
    else if (spots && (spots.themes.length || spots.openings.length) && Math.random() < 0.7) {
      const tis = new Set(spots.themes.map(t => String(I.themes.indexOf(t))));
      const mine = rows.filter(p => p[4].split('.').some(i => tis.has(i)) || (p[5] >= 0 && spots.openings.includes(I.openings[p[5]])));
      if (mine.length) rows = mine;
    }
    if (rows.length) { rows.sort((a, b) => Math.abs(a[3] - target) - Math.abs(b[3] - target)); const near = rows.slice(0, 400); return unpack(near[Math.floor(Math.random() * near.length)], I); }
  }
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
      for (const [, a] of await pairs()) for (const m of a.moves) if (m.loss >= 0.2) for (const t of m.tags || []) for (const th of TAG_THEMES[t] || []) n[th] = (n[th] || 0) + 1;
      out.themes = Object.entries(n).sort((x, y) => y[1] - x[1]).slice(0, 4).map(x => x[0]).filter(t => I.themes.includes(t));
    }
    const losses = {};
    for (const g of S.games) if (g.s < 1 && g.eco) { const k = g.eco.replace(/ /g, '_'); const o = I.openings.find(x => k.startsWith(x)); if (o) losses[o] = (losses[o] || 0) + 1; }
    out.openings = Object.entries(losses).sort((x, y) => y[1] - x[1]).slice(0, 3).map(x => x[0]);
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
      // Lichess-style: flash the wrong move, then put the position back. Chessground flips its own turn after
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
export function cleanup() { ACTIVE.forEach(f => f()); ACTIVE = []; }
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
export async function render(root, mode = 'rated') {
  cleanup(); await (ME.ready || loadMe());
  if (!ME.user) { go('/signup?next=/puzzles', true); return; }
  const I = await getIndex(), st = await loadState();
  if (mode === 'storm') return storm(root, I, st);
  if (mode === 'streak') return streak(root, I, st);
  if (mode === 'themes') return themesPage(root, I, st);
  return rated(root, I, st);
}

function frame(root, side) {
  const boardEl = h('div', { class: 'cg-board-el' });
  root.replaceChildren(h('div', { class: 'play-grid puzzles' }, h('div', { class: 'board-col' }, h('div', { class: 'board-wrap' }, boardEl)), side));
  const pb = new PuzzleBoard(boardEl); boardEl.parentNode.after(flipBtn(pb.cg)); ACTIVE.push(() => pb.leave()); return pb;
}

async function rated(root, I, st) {
  const me = st.rating, spots = await weakSpots(I);
  const qTheme = new URLSearchParams(location.search).get('theme');
  let offset = prefs.get('pzLevel', 0), focus = qTheme && I.themes.includes(qTheme) ? qTheme : prefs.get('pzFocus', 'you'), cur = null, failed = false, autoNext = prefs.get('pzAuto', true);
  const session = [];
  const rating = h('strong', null, me.r), delta = h('em', { class: 'pz-delta' }), sparkBox = h('div', null, spark(st.history));
  const stake = h('p', { class: 'pz-stakes' });
  const status = h('p', { class: 'fb' }), info = h('div', { class: 'pz-info muted small' }), ctl = h('div', { class: 'row pz-ctl' }), strip = h('div', { class: 'pz-session' });
  const levelChips = h('div', { class: 'bots' });
  const drawLevels = () => levelChips.replaceChildren(...LEVELS.map(([v, t]) => h('button', { class: 'chip', 'aria-pressed': String(v === offset), title: `Puzzles around ${Math.max(600, me.r + v)}`, onclick: () => { offset = v; prefs.set('pzLevel', v); drawLevels(); next(); } },
    t, h('span', { class: 'chip-sub' }, ' ' + Math.max(600, Math.min(2850, me.r + v))))));
  drawLevels();
  const focusSel = h('select', { class: 'select', 'aria-label': 'Puzzle focus' },
    h('option', { value: 'you' }, 'Picked for you'), h('option', { value: 'mixed' }, 'Mixed'),
    h('optgroup', { label: 'One theme' }, ...FOCUS.filter(t => I.themes.includes(t)).map(t => h('option', { value: t }, NICE(t)))));
  focusSel.value = focus; focusSel.onchange = () => { focus = focusSel.value; prefs.set('pzFocus', focus); drawPicked(); next(); };
  const picked = h('p', { class: 'small' });
  const drawPicked = () => picked.replaceChildren(focus !== 'you' ? '' : spots.themes.length || spots.openings.length
    ? h('span', null, h('span', { class: 'muted' }, 'Your weak spots: '), [...spots.themes.map(NICE), ...spots.openings.map(o => o.replace(/_/g, ' '))].join(' · '))
    : h('span', { class: 'muted' }, 'Load your games in ', h('a', { href: '/analysis' }, 'Analysis'), ' and analyse some: puzzles will then aim at your mistakes.'));
  drawPicked();
  const auto = h('label', { class: 'chk muted small' }, h('input', { type: 'checkbox', checked: autoNext, onchange: e => { autoNext = e.target.checked; prefs.set('pzAuto', autoNext); } }), ' Next puzzle automatically after a solve');
  const side = h('div', { class: 'box side pz-side' },
    h('div', { class: 'pz-head' }, h('div', { class: 'pz-rating' }, rating, delta, h('span', null, me.n ? `Puzzle rating · ${me.n} done` : 'Puzzle rating · your first puzzles move it a lot')), sparkBox),
    stake,
    h('p', { class: 'muted small pz-lbl' }, 'Difficulty'), levelChips,
    h('p', { class: 'muted small pz-lbl' }, 'Focus'), focusSel, picked,
    status, ctl, info, strip, auto);
  const board = frame(root, side);

  async function report(win) {
    const cur0 = cur; // the player may already be on the next puzzle when the answer arrives
    st.ids.add(cur.id); prefs.set('pzSeen', [...st.ids].slice(-3000));
    try {
      const r = await api('/puzzle/result', { id: cur.id, rating: cur.rating, win, line: win ? board.line : [] });
      if (!r.repeat) {
        Object.assign(me, { r: r.r, rd: r.rd, vol: r.vol ?? me.vol, n: (me.n || 0) + 1, wins: (me.wins || 0) + (win ? 1 : 0) }); rating.textContent = r.r;
        delta.textContent = (r.delta >= 0 ? '+' : '') + r.delta; delta.className = 'pz-delta ' + (r.delta >= 0 ? 'good' : 'bad');
        st.history.push([Date.now(), r.r, win ? 1 : 0]); sparkBox.replaceChildren(spark(st.history)); drawLevels();
        for (const t of cur0.themes) { const o = st.themes[t] || (st.themes[t] = [0, 0]); o[0]++; if (win) o[1]++; }
      }
    } catch (e) { toast(e.message, 'bad'); }
  }
  const addStrip = (win, p) => { session.push([p, win]); strip.replaceChildren(...session.slice(-24).map(([q, w]) => h('button', { class: 'pz-dot ' + (w ? 'good' : 'bad'), title: `${q.rating} · ${w ? 'solved' : 'missed'} · replay`, onclick: () => replay(q) }))); };
  const showInfo = () => info.replaceChildren(
    h('p', null, h('b', null, `Puzzle rated ${cur.rating}`), ` · `, h('a', { href: `https://lichess.org/training/${cur.id}`, target: '_blank', rel: 'noopener' }, 'on Lichess')),
    h('p', null, cur.themes.filter(t => !SKIP_INFO.test(t)).map(NICE).join(' · ')), cur.opening ? h('p', null, cur.opening.replace(/_/g, ' ')) : null);
  const btn = (t, f, cls = 'button button-empty') => h('button', { class: cls, onclick: f }, t);

  function play1(p, isReplay = false) {
    cur = p; failed = isReplay;
    const [w, l] = stakes(me, p.rating);
    stake.replaceChildren(isReplay ? h('span', { class: 'muted' }, 'Replay: this one does not change your rating.') : h('span', null, h('span', { class: 'muted' }, 'At stake: '), h('b', { class: 'good' }, `+${w}`), h('span', { class: 'muted' }, ' if you solve it, '), h('b', { class: 'bad' }, `${l}`), h('span', { class: 'muted' }, ' if you miss')));
    status.className = 'fb'; info.replaceChildren(); delta.textContent = '';
    board.load(p, {
      onStatus: (t, c) => { status.className = 'fb ' + c; status.textContent = t; },
      onWrong: async () => { status.className = 'fb bad'; status.textContent = "That's not the move! Try something else."; if (!failed) { failed = true; report(false); addStrip(false, cur); } },
      onSolved: async secs => {
        status.className = 'fb ' + (failed ? '' : 'good'); status.textContent = failed ? 'Puzzle complete!' : `Success! ${secs.toFixed(1)}s`;
        if (!failed) { report(true); addStrip(true, cur); }
        showInfo(); ctl.replaceChildren(btn('Continue training', next, 'button'), btn('Retry', () => play1(cur, true)));
        if (autoNext && !failed) { const t = setTimeout(() => { if (cur === p) next(); }, 1100); ACTIVE.push(() => clearTimeout(t)); }
      },
    });
    status.textContent = `Your turn — find the best move for ${board.side === 'w' ? 'white' : 'black'}.`;
    ctl.replaceChildren(btn('Hint', () => { if (!failed) { failed = true; report(false); addStrip(false, cur); } board.hint(); status.className = 'fb'; status.textContent = board.hints === 1 ? 'Move this piece. (Counts as a miss.)' : 'Play the arrow.'; }),
      btn('Solution', () => { if (!failed) { failed = true; report(false); addStrip(false, cur); } status.className = 'fb'; status.textContent = 'Solution:'; board.reveal(() => { showInfo(); ctl.replaceChildren(btn('Continue training', next, 'button'), btn('Retry', () => play1(cur, true))); }); }),
      btn('Skip (a miss)', () => { if (!failed) { report(false); addStrip(false, cur); } next(); }));
  }
  function replay(p) { play1(p, true); }
  async function next() {
    board.stop(); status.className = 'fb'; status.textContent = 'Loading…';
    const p = await pickPuzzle(I, me.r + offset, { seen: st.ids, theme: focus !== 'you' && focus !== 'mixed' ? focus : null, spots: focus === 'you' ? spots : null });
    if (!p) { status.textContent = 'No new puzzles here. Try another difficulty or focus.'; return; }
    play1(p);
  }
  onKey(e => { if (e.target.closest && e.target.closest('input, select, textarea')) return; if (e.key === 'Enter' && board.done) next(); else if (e.key.toLowerCase() === 'h' && !board.done) ctl.querySelector('button')?.click(); });
  next();
}

// ---------- Storm: 3 minutes, rising difficulty, a wrong move costs 10 seconds ----------
async function storm(root, I, st) {
  const LEN = 180, best = st.best.storm || 0;
  const bestEl = h('span', null, `solved · best ${best}`);
  const clock = h('div', { class: 'pz-timer' }, '3:00'), score = h('strong', null, '0'), combo = h('span', { class: 'muted small' });
  const status = h('p', { class: 'fb' }), ctl = h('div', { class: 'row pz-ctl' }), strip = h('div', { class: 'pz-session' });
  const side = h('div', { class: 'box side pz-side' }, h('h2', null, 'Puzzle Storm'),
    h('p', { class: 'muted small' }, 'Three minutes. Puzzles get harder as you go. A wrong move costs 10 seconds; every 5 in a row gives 3 back.'),
    h('div', { class: 'pz-storm' }, clock, h('div', { class: 'pz-rating' }, score, bestEl), combo), status, ctl, strip);
  const board = frame(root, side);
  let left = LEN, end = 0, raf = 0, n = 0, run = 0, mistakes = 0, top = 0, target = 700, running = false;
  const seen = new Set(st.ids);
  const tick = () => { const t = Math.max(0, (end - performance.now()) / 1000); clock.textContent = `${Math.floor(t / 60)}:${String(Math.floor(t % 60)).padStart(2, '0')}`; clock.classList.toggle('low', t < 20); if (t <= 0) return over(); raf = requestAnimationFrame(tick); };
  ACTIVE.push(() => { running = false; cancelAnimationFrame(raf); });
  async function nextP() {
    const p = await pickPuzzle(I, target, { seen }); if (!p || !running) return; seen.add(p.id);
    board.load(p, { strict: true, firstMs: 150, replyMs: 120,
      onStatus: () => {},
      onWrong: () => { mistakes++; run = 0; end -= 10000; strip.append(h('i', { class: 'pz-dot bad', title: p.rating })); status.className = 'fb bad'; status.textContent = '−10s'; combo.textContent = ''; setTimeout(nextP, 250); },
      onSolved: () => { n++; run++; top = Math.max(top, p.rating); score.textContent = n; target += n < 10 ? 60 : 40; strip.append(h('i', { class: 'pz-dot good', title: p.rating }));
        if (run % 5 === 0) { end += 3000; status.className = 'fb good'; status.textContent = `${run} in a row: +3s`; } else status.textContent = '';
        combo.textContent = run >= 2 ? `${run} in a row` : ''; nextP(); },
    });
  }
  function begin() { running = true; n = 0; run = 0; mistakes = 0; top = 0; target = 700; strip.replaceChildren(); score.textContent = '0'; status.textContent = ''; end = performance.now() + LEN * 1000; ctl.replaceChildren(); tick(); nextP(); }
  let bestN = best;
  async function over() {
    if (!running) return; running = false; const rec = n > bestN; bestN = Math.max(bestN, n); bestEl.textContent = `solved · best ${bestN}`; board.stop(); cancelAnimationFrame(raf); clock.textContent = '0:00';
    let b = best; try { b = (await api('/puzzle/run', { mode: 'storm', score: n })).best; st.best.storm = b; } catch (e) {}
    status.className = 'fb good'; status.textContent = `${n} solved · ${mistakes} mistake${mistakes === 1 ? '' : 's'}${top ? ` · hardest ${top}` : ''}${rec ? ' · new best!' : ''}`;
    ctl.replaceChildren(h('button', { class: 'button', onclick: begin }, 'Play again'));
  }
  status.textContent = 'Ready when you are.';
  ctl.replaceChildren(h('button', { class: 'button big', onclick: begin }, 'Start'));
}

// ---------- Streak: no clock, rising difficulty, one mistake ends it (one skip allowed) ----------
async function streak(root, I, st) {
  const best = st.best.streak || 0, bestEl = h('span', null, `in a row · best ${best}`); let bestN = best;
  const score = h('strong', null, '0'), status = h('p', { class: 'fb' }), ctl = h('div', { class: 'row pz-ctl' }), strip = h('div', { class: 'pz-session' });
  const side = h('div', { class: 'box side pz-side' }, h('h2', null, 'Puzzle Streak'),
    h('p', { class: 'muted small' }, 'No clock. Each puzzle is a little harder. One wrong move ends the streak. You can skip once.'),
    h('div', { class: 'pz-rating' }, score, bestEl), status, ctl, strip);
  const board = frame(root, side);
  let n = 0, target = 900, skip = true, live = false; const seen = new Set(st.ids);
  async function nextP() {
    const p = await pickPuzzle(I, target, { seen }); if (!p) return; seen.add(p.id);
    status.className = 'fb'; status.textContent = `Puzzle ${n + 1} · about ${p.rating}`;
    ctl.replaceChildren(skip ? h('button', { class: 'button button-empty', onclick: () => { skip = false; nextP(); } }, 'Skip (once)') : '');
    board.load(p, { strict: true,
      onStatus: (t, c) => { status.className = 'fb ' + c; status.textContent = t; },
      onWrong: () => over(p),
      onSolved: () => { n++; score.textContent = n; target += 45; strip.append(h('i', { class: 'pz-dot good', title: p.rating })); setTimeout(nextP, 500); },
    });
  }
  async function over(p) {
    live = false; const rec = n > bestN; bestN = Math.max(bestN, n); bestEl.textContent = `in a row · best ${bestN}`; strip.append(h('i', { class: 'pz-dot bad', title: p.rating }));
    let b = best; try { b = (await api('/puzzle/run', { mode: 'streak', score: n })).best; st.best.streak = b; } catch (e) {}
    status.className = 'fb bad'; status.textContent = `Streak over at ${n}.${rec ? ' New best!' : ''}`;
    ctl.replaceChildren(h('button', { class: 'button', onclick: begin }, 'Start again'), h('button', { class: 'button button-empty', onclick: () => board.reveal() }, 'Show the solution'));
  }
  function begin() { live = true; n = 0; target = 900; skip = true; score.textContent = '0'; strip.replaceChildren(); nextP(); }
  status.textContent = 'Ready when you are.';
  ctl.replaceChildren(h('button', { class: 'button big', onclick: begin }, 'Start'));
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
        h('div', { class: 'kpi' }, h('strong', null, total ? Math.round(100 * r.wins / total) + '%' : '—'), h('span', null, 'Solved first try')),
        h('div', { class: 'kpi' }, h('strong', null, st.best.storm || 0), h('span', null, 'Storm best')),
        h('div', { class: 'kpi' }, h('strong', null, st.best.streak || 0), h('span', null, 'Streak best'))),
      spark(st.history, 600, 60)),
    weak.length ? h('div', { class: 'box' }, h('h2', null, 'Practise these'), h('div', { class: 'row' }, ...weak.map(x => h('a', { class: 'button button-empty', href: '/puzzles?theme=' + x.t }, `${NICE(x.t)} · ${Math.round(100 * x.p)}%`)))) : null,
    h('div', { class: 'box' }, h('h2', null, 'By theme'),
      rows.length ? h('div', { class: 'tbl' }, h('table', { class: 'slist' },
        h('thead', null, h('tr', null, h('th', null, 'Theme'), h('th', { class: 'num' }, 'Puzzles'), h('th', null, 'Solved first try'), h('th', null, ''))),
        h('tbody', null, ...rows.map(x => h('tr', null, h('td', null, NICE(x.t)), h('td', { class: 'num' }, x.n),
          h('td', null, h('div', { class: 'row', style: 'margin:0;flex-wrap:nowrap' }, h('div', { class: 'wbar' }, h('i', { style: `width:${Math.round(100 * x.p)}%;background:${x.p >= 0.7 ? 'var(--good)' : x.p >= 0.5 ? 'var(--warn)' : 'var(--bad)'}` })), h('span', { class: 'small' }, Math.round(100 * x.p) + '%'))),
          h('td', null, h('a', { class: 'small', href: '/puzzles?theme=' + x.t }, 'Practise'))))))) : h('p', { class: 'muted' }, 'Solve some rated puzzles and your results by theme show up here.'))));
}
