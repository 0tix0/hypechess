// Hypechess — puzzles from the Lichess puzzle database, rated like Lichess, picked for your mistakes (AGPL-3.0-or-later)
// Shards: /data/pz/r<rating>.json = [[id, fen, moves, rating, themeIdx '3.15', openingIdx], ...]; index.json has the names.
import { h, prefs, toast } from '../util.js';
import { api, ME, loadMe } from '../account.js';
import { makeBoard, col } from '../board.js';
import { Chess, dests } from '../chesslib.js';
import { moveSound, play } from '../sound.js';
import { S } from '../data.js';

const LEVELS = [[-600, 'Easiest'], [-300, 'Easier'], [0, 'Normal'], [300, 'Harder'], [600, 'Hardest']];
// what our game analysis calls a mistake → the Lichess puzzle themes that train it
const TAG_THEMES = {
  fork: ['fork'], missedMate: ['mateIn1', 'mateIn2'], missedLongMate: ['mateIn3', 'mateIn4'], walkedIntoMate: ['defensiveMove', 'backRankMate'],
  movedIntoCapture: ['hangingPiece', 'trappedPiece'], leftHanging: ['hangingPiece'], missedCapture: ['hangingPiece', 'capturingDefender'], ignoredThreat: ['defensiveMove', 'pin', 'skewer'],
};
const NICE = t => t.replace(/([A-Z])/g, ' $1').replace(/^./, c => c.toUpperCase()).replace(/In(\d)/, ' in $1').replace(/ +/g, ' ').trim();
let IDX = null; const SHARDS = new Map(); let cg = null, onKey = null;
export function cleanup() { if (onKey) removeEventListener('keydown', onKey); onKey = null; cg = null; }

const getIndex = () => IDX || (IDX = fetch('/data/pz/index.json').then(r => r.json()));
async function shard(k) { if (!SHARDS.has(k)) SHARDS.set(k, fetch(`/data/pz/r${k}.json`).then(r => r.ok ? r.json() : []).catch(() => [])); return SHARDS.get(k); }

// your weak spots, from analysed chess.com games: themes behind your blunders and the openings you lose in
async function weakSpots(I) {
  const key = 'pzprof:' + (S.user || ''), cached = prefs.get(key, null);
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

export async function render(root) {
  cleanup(); await (ME.ready || loadMe());
  const I = await getIndex();
  let me = { r: 1500, rd: 500, n: 0 }, seen = new Set(prefs.get('pzSeen', []));
  try { const j = await api('/puzzle/seen'); me = j.rating; j.ids.forEach(x => seen.add(x)); } catch (e) { /* offline: local list only */ }
  const spots = await weakSpots(I);
  const T = new Map(I.themes.map((t, i) => [String(i), t]));
  let offset = prefs.get('pzLevel', 0), cur = null;

  const boardEl = h('div', { class: 'cg-board-el' });
  const rating = h('strong', null, me.r), delta = h('em', { class: 'pz-delta' });
  const status = h('p', { class: 'fb' }), info = h('div', { class: 'pz-info muted small' });
  const ctl = h('div', { class: 'row' });
  const chip = (v, t) => h('button', { class: 'chip', 'aria-pressed': String(v === offset), onclick: e => { offset = v; prefs.set('pzLevel', v); e.target.parentNode.querySelectorAll('.chip').forEach(c => c.setAttribute('aria-pressed', String(c === e.target))); next(); } }, t);
  const picked = spots.themes.length || spots.openings.length
    ? h('p', { class: 'small' }, h('span', { class: 'muted' }, 'Picked for you: '), [...spots.themes.map(NICE), ...spots.openings.map(o => o.replace(/_/g, ' '))].join(' · '))
    : h('p', { class: 'muted small' }, S.user ? 'Analyse more of your games and puzzles will focus on the mistakes you make.' : h('span', null, 'Add your chess.com name in ', h('a', { href: '/settings/profile' }, 'Settings'), ' and puzzles will focus on the mistakes you make.'));
  root.replaceChildren(h('div', { class: 'play-grid puzzles' },
    h('div', { class: 'board-col' }, h('div', { class: 'board-wrap' }, boardEl)),
    h('div', { class: 'box side pz-side' }, h('h2', null, 'Puzzles'),
      h('div', { class: 'pz-rating' }, rating, delta, h('span', null, me.n ? `Puzzle rating · ${me.n} solved` : 'Puzzle rating · first puzzles move it a lot')),
      h('p', { class: 'muted small', style: 'margin-top:12px' }, 'Difficulty'), h('div', { class: 'bots' }, ...LEVELS.map(([v, t]) => chip(v, t))),
      picked, status, info, ctl)));
  cg = makeBoard(boardEl, { movable: { free: false, showDests: true, events: { after: (o, d) => userMove(o, d) } }, premovable: { enabled: false } });

  async function pick() {
    const want = Math.max(600, Math.min(2850, me.r + offset)), base = Math.floor(want / 50) * 50;
    const rows = (await Promise.all([base - 50, base, base + 50].filter(k => I.buckets[k]).map(shard))).flat().filter(p => !seen.has(p[0]));
    if (!rows.length) return null;
    const mine = rows.filter(p => p[4].split('.').some(i => spots.themes.includes(T.get(i))) || (p[5] >= 0 && spots.openings.includes(I.openings[p[5]])));
    const pool = mine.length && Math.random() < 0.7 ? mine : rows;
    return pool[Math.floor(Math.random() * pool.length)];
  }

  let ch, sol, step, failed, done, startAt;
  async function next() {
    status.className = 'fb'; status.textContent = 'Loading…'; delta.textContent = ''; ctl.replaceChildren(); info.replaceChildren();
    const p = await pick(); if (!p) { status.textContent = 'No new puzzles at this level. Try another difficulty.'; return; }
    cur = { id: p[0], fen: p[1], moves: p[2].split(' '), rating: p[3], themes: p[4].split('.').map(i => T.get(i)).filter(Boolean), opening: p[5] >= 0 ? I.openings[p[5]] : null };
    ch = new Chess(cur.fen); sol = cur.moves; step = 0; failed = false; done = false;
    const meSide = ch.turn() === 'w' ? 'b' : 'w';
    cg.set({ fen: cur.fen, orientation: col(meSide), lastMove: undefined, check: false, turnColor: col(ch.turn()), movable: { color: undefined, dests: new Map() }, drawable: { autoShapes: [] } });
    status.textContent = `${meSide === 'w' ? 'White' : 'Black'} to move: find the best move.`;
    ctl.replaceChildren(h('button', { class: 'button button-empty', onclick: () => { if (!done) { fail(); } reveal(); } }, 'View solution'), h('button', { class: 'button button-empty', onclick: () => { if (!done && !failed) fail(); next(); } }, 'Skip'));
    setTimeout(() => { reply(); startAt = performance.now(); }, 450);
  }
  function applyUci(u) { const m = ch.move({ from: u.slice(0, 2), to: u.slice(2, 4), promotion: u[4] || 'q' }); if (!m) return null;
    cg.set({ fen: ch.fen(), lastMove: [m.from, m.to], turnColor: col(ch.turn()), check: ch.inCheck() ? col(ch.turn()) : false }); moveSound(m); return m; }
  function reply() { // the side that is not you plays the next move of the line, then it's your turn
    if (step >= sol.length) return;
    applyUci(sol[step++]);
    if (step >= sol.length) return solved();
    cg.set({ movable: { color: col(ch.turn()), dests: dests(ch) } });
  }
  function userMove(o, d) {
    if (done) return;
    const want = sol[step], prom = want && want.length === 5 && want.slice(0, 4) === o + d ? want[4] : 'q';
    const u = o + d + (ch.get(o) && ch.get(o).type === 'p' && (d[1] === '8' || d[1] === '1') ? prom : '');
    const test = new Chess(ch.fen()); let m = null; try { m = test.move({ from: o, to: d, promotion: u[4] || 'q' }); } catch (e) {}
    if (u === want || (m && test.isCheckmate())) {
      applyUci(u); step++;
      if (step >= sol.length || ch.isCheckmate()) return solved();
      status.className = 'fb good'; status.textContent = 'Best move! Keep going.';
      cg.set({ movable: { color: undefined, dests: new Map() } });
      setTimeout(reply, 380);
    } else {
      play('error'); fail();
      status.className = 'fb bad'; status.textContent = 'That\'s not it. Try again, or view the solution.';
      cg.set({ fen: ch.fen(), movable: { color: col(ch.turn()), dests: dests(ch) } });
    }
  }
  async function fail() { if (failed || done) return; failed = true; await report(false); }
  async function solved() {
    done = true; cg.set({ movable: { color: undefined, dests: new Map() } });
    status.className = 'fb ' + (failed ? '' : 'good'); status.textContent = failed ? 'Solved, but not on the first try.' : `Solved in ${((performance.now() - startAt) / 1000).toFixed(1)}s.`;
    if (!failed) await report(true);
    finish();
  }
  function reveal() { // play out the rest of the line
    done = true; cg.set({ movable: { color: undefined, dests: new Map() } });
    const run = () => { if (step >= sol.length || !cg) return finish(); applyUci(sol[step++]); setTimeout(run, 550); };
    status.className = 'fb'; status.textContent = 'Solution:'; run();
  }
  function finish() {
    info.replaceChildren(h('p', null, `Puzzle rated ${cur.rating}`), cur.themes.length ? h('p', null, cur.themes.filter(t => !/^(short|long|veryLong|oneMove|middlegame|endgame|opening|master|masterVsMaster|superGM|crushing|advantage|equality|mate)$/.test(t)).map(NICE).join(' · ')) : null,
      h('p', null, h('a', { href: `https://lichess.org/training/${cur.id}`, target: '_blank', rel: 'noopener' }, 'Puzzle ' + cur.id + ' on Lichess')));
    ctl.replaceChildren(h('button', { class: 'button', onclick: next }, 'Next puzzle'));
  }
  async function report(win) {
    seen.add(cur.id); prefs.set('pzSeen', [...seen].slice(-3000));
    try { const r = await api('/puzzle/result', { id: cur.id, rating: cur.rating, win }); if (!r.repeat) { me.r = r.r; me.n = r.n || me.n + 1; rating.textContent = r.r; delta.textContent = (r.delta >= 0 ? '+' : '') + r.delta; delta.className = 'pz-delta ' + (r.delta >= 0 ? 'good' : 'bad'); } }
    catch (e) { toast(e.message, 'bad'); }
  }
  onKey = e => { if (e.key === 'Enter' && done) next(); };
  addEventListener('keydown', onKey);
  next();
}
