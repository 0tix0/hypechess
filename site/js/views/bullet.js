// Hypechess — Bullet: one speed trainer (AGPL-3.0-or-later)
// A speed run: a stream of positions where a bullet player must see the move at once — hanging pieces,
// recaptures, mates in one, short forcing lines. The opponent answers instantly, so lines of more than one
// move are premove practice. You race a clock: every move is timed, wrong moves cost time, fast streaks earn
// time. It gets harder as you go. The point is speed: the numbers are your reaction times.
import { h, kv, prefs } from '../util.js';
import { makeBoard, col } from '../board.js';
import { Chess, dests } from '../chesslib.js';
import { moveSound, play } from '../sound.js';
import { getIndex, shard, unpack } from './puzzles.js';
import { markActivity } from '../streak.js';

let stopRun = null, raf = 0, timers = [];
export function cleanup() { if (stopRun) stopRun(); stopRun = null; cancelAnimationFrame(raf); timers.forEach(clearTimeout); timers = []; }
const later = (f, ms) => timers.push(setTimeout(f, ms));
const QUICK = new Set(['oneMove', 'mateIn1', 'hangingPiece', 'mateIn2', 'short']);
const FAST = 600, OK = 1400; // reaction bands (ms): fast / fine / slow
const fmt = ms => (ms / 1000).toFixed(2) + 's';

// positions by difficulty tier: quick to see, at most two of your moves
const tiers = new Map();
function tier(t) {
  if (tiers.has(t)) return tiers.get(t);
  const p = (async () => {
    const I = await getIndex(), lo = 600 + t * 150, keys = Object.keys(I.buckets).map(Number).filter(k => k >= lo && k < lo + 150);
    const rows = (await Promise.all(keys.map(shard))).flat().map(r => unpack(r, I)).filter(p => p.moves.length <= 4 && p.themes.some(x => QUICK.has(x)));
    for (let i = rows.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [rows[i], rows[j]] = [rows[j], rows[i]]; }
    return rows;
  })();
  tiers.set(t, p); return p;
}

export async function render(root) {
  cleanup();
  let LEN = prefs.get('spLen', 60);
  const boardEl = h('div', { class: 'cg-board-el' });
  const clockEl = h('div', { class: 'sp-clock' }, '1:00'), scoreEl = h('b', null, '0');
  const flash = h('div', { class: 'sp-flash' }), comboBar = h('i'), comboEl = h('div', { class: 'sp-combo' }, h('span', null, 'Fast streak'), h('div', { class: 'sp-combo-bar' }, comboBar));
  const lastEl = h('div', { class: 'sp-stats' }), dots = h('div', { class: 'sp-dots' }), pane = h('div', { class: 'sp-pane' });
  const side = h('div', { class: 'sp-side box' }, h('div', { class: 'sp-top' }, h('div', { class: 'sp-score' }, scoreEl, h('span', null, 'moves')), clockEl), flash, comboEl, lastEl, pane);
  root.replaceChildren(h('div', { class: 'sp' }, h('div', { class: 'sp-board' }, h('div', { class: 'board-wrap' }, boardEl), dots), side));
  const cg = makeBoard(boardEl, { animation: { enabled: true, duration: 60 }, movable: { free: false, showDests: true, events: { after: user } }, premovable: { enabled: true, showDests: true, castle: true } });

  let dead = false; stopRun = () => { dead = true; running = false; };
  let running = false, end = 0, score = 0, combo = 0, n = 0, wrong = 0, pres = 0, times = [], cur = null, step = 0, ch = null, me = 'w', t0 = 0, queue = [], bonus = 0;
  async function next() {
    const t = Math.min(5, Math.floor(score / 12));
    if (queue.length < 3) { const rows = await tier(t); queue.push(...rows.splice(0, 30)); if (!rows.length) tiers.delete(t); }
    tier(Math.min(5, t + 1)); // warm the next tier
    return queue.shift();
  }
  async function load() {
    if (!running) return; const r = run; const p = await next().catch(() => null); if (!running || r !== run) return;
    if (!p) { end = performance.now(); flash.textContent = 'Could not load positions'; return; } cur = p;
    ch = new Chess(cur.fen); me = ch.turn() === 'w' ? 'b' : 'w'; step = 0;
    cg.set({ orientation: col(me), fen: cur.fen, lastMove: undefined, check: false, turnColor: col(ch.turn()), movable: { color: col(me), dests: new Map() }, drawable: { autoShapes: [] } });
    later(opp, 120); // their move lands, then the clock on your reply starts
  }
  function apply(u) { const mv = ch.move({ from: u.slice(0, 2), to: u.slice(2, 4), promotion: u[4] || 'q' }); cg.set({ fen: ch.fen(), lastMove: [mv.from, mv.to], turnColor: col(ch.turn()), check: ch.inCheck() ? col(ch.turn()) : false }); moveSound(mv); return mv; }
  function opp() {
    if (!running) return; apply(cur.moves[step++]);
    cg.set({ movable: { color: col(me), dests: dests(ch) } }); t0 = performance.now();
    cg.playPremove();
  }
  function user(o, d, meta) {
    if (!running || !cur || ch.turn() !== me) return;
    const want = cur.moves[step], ms = meta && meta.premove ? 0 : performance.now() - t0;
    let exact = !!want && want.slice(0, 4) === o + d, mate = false;
    if (!exact) { const c = new Chess(ch.fen()); try { const mv = c.move({ from: o, to: d, promotion: 'q' }); mate = !!mv && c.isCheckmate(); } catch (e) {} } // any mate in one counts
    if (!exact && !mate) return miss();
    n++; if (ms === 0) pres++; times.push(ms); score++;
    apply(exact ? want : o + d + 'q'); step++;
    const band = ms === 0 ? 'pre' : ms < FAST ? 'fast' : ms < OK ? 'ok' : 'slow';
    dots.append(h('i', { class: 'sp-dot ' + band, title: ms ? fmt(ms) : 'premove' })); scoreEl.textContent = String(score);
    show(ms === 0 ? 'premove' : fmt(ms), band);
    combo = band === 'slow' ? 0 : combo + (band === 'ok' ? 0.5 : 1); // five fast moves in a row earn three seconds
    if (combo >= 5) { combo = 0; end += 3000; bonus += 3; play('confirm'); show('+3s', 'bonus'); }
    comboBar.style.width = (combo / 5 * 100) + '%';
    stats();
    if (mate || step >= cur.moves.length) { cg.set({ movable: { color: undefined, dests: new Map() } }); return later(load, 160); }
    cg.set({ movable: { color: col(me), dests: new Map() } });
    later(opp, 0); // instantly: only a premove keeps up
  }
  function miss() {
    wrong++; combo = 0; comboBar.style.width = '0%'; end -= 5000; play('error');
    dots.append(h('i', { class: 'sp-dot bad', title: 'wrong' })); show('−5s', 'bad'); stats();
    const want = cur.moves[step];
    cg.set({ fen: ch.fen(), movable: { color: undefined, dests: new Map() }, drawable: { autoShapes: want ? [{ orig: want.slice(0, 2), dest: want.slice(2, 4), brush: 'green' }] : [] } });
    later(load, 650);
  }
  function show(t, cls) { flash.textContent = t; flash.className = 'sp-flash ' + cls; void flash.offsetWidth; flash.classList.add('pop'); }
  const stat = (v, k) => h('div', { class: 'sp-st' }, h('b', null, v), h('span', null, k));
  function stats() {
    const real = times.filter(x => x > 0), avg = real.length ? real.reduce((a, b) => a + b, 0) / real.length : null;
    lastEl.replaceChildren(stat(avg != null ? fmt(avg) : '—', 'avg reaction'), stat(n ? Math.round(100 * pres / n) + '%' : '—', 'premoved'), stat(String(wrong), 'wrong'));
  }
  const clockText = ms => `${Math.floor(ms / 60000)}:${String(Math.floor(ms / 1000) % 60).padStart(2, '0')}`;
  function tick() {
    const left = Math.max(0, end - performance.now());
    clockEl.textContent = clockText(left); clockEl.classList.toggle('low', left < 10000);
    if (left <= 0) return finish();
    raf = requestAnimationFrame(tick);
  }
  let run = 0;
  async function begin() {
    timers.forEach(clearTimeout); timers = []; run++;
    pane.replaceChildren(h('p', { class: 'muted small' }, 'Get ready…')); try { await tier(0); } catch (e) {} if (dead) return; // the clock never runs while positions load
    running = true; score = 0; combo = 0; n = 0; wrong = 0; pres = 0; times = []; bonus = 0; queue = [];
    dots.replaceChildren(); scoreEl.textContent = '0'; comboBar.style.width = '0%'; flash.textContent = ''; stats();
    pane.replaceChildren(h('button', { class: 'button button-empty small sp-stop', onclick: () => { end = performance.now(); } }, 'Stop'));
    play('start'); end = performance.now() + LEN * 1000; tick(); load();
  }
  async function finish() {
    running = false; cancelAnimationFrame(raf); cg.set({ movable: { color: undefined, dests: new Map() } }); cg.cancelPremove();
    const real = times.filter(x => x > 0), avg = real.length ? real.reduce((a, b) => a + b, 0) / real.length : null, fastest = real.length ? Math.min(...real) : null;
    const hist = await kv.get('sp:hist', []); hist.push({ at: Date.now(), len: LEN, score, avg, pres: n ? pres / n : 0, wrong }); await kv.set('sp:hist', hist.slice(-50)); markActivity('bullet').catch(() => {});
    const key = 'sp:best:' + LEN, b = await kv.get(key, 0), rec = score > b; if (rec) await kv.set(key, score);
    play(rec ? 'win' : 'draw');
    pane.replaceChildren(h('div', { class: 'sp-end' },
      h('div', { class: 'sp-big' }, h('b', null, String(score)), h('span', null, rec ? 'New best!' : `moves · best ${b}`)),
      h('div', { class: 'sp-grid' }, stat(avg != null ? fmt(avg) : '—', 'avg reaction'), stat(fastest != null ? fmt(fastest) : '—', 'fastest'), stat(n ? Math.round(100 * pres / n) + '%' : '—', 'premoved'), stat(`+${bonus}s`, 'earned')),
      spark(hist.filter(x => x.len === LEN).slice(-15)),
      h('button', { class: 'button big', onclick: begin }, 'Again')));
  }
  // your last runs at this length: the line going down means you are getting faster
  function spark(list) {
    if (list.length < 2) return null;
    const vals = list.map(x => x.avg || 0), max = Math.max(...vals), min = Math.min(...vals), W = 240, H = 40;
    const pts = vals.map((v, i) => `${((i / (vals.length - 1)) * W).toFixed(1)},${(H - 4 - ((v - min) / ((max - min) || 1)) * (H - 8)).toFixed(1)}`).join(' ');
    const el = h('div', { class: 'sp-spark' }, h('span', null, 'Avg reaction, last runs'));
    el.insertAdjacentHTML('beforeend', `<svg viewBox="0 0 ${W} ${H}" preserveAspectRatio="none"><polyline points="${pts}" fill="none" stroke="var(--primary)" stroke-width="2"/></svg>`);
    return el;
  }
  async function intro() {
    const b = await kv.get('sp:best:' + LEN, 0);
    const lens = h('div', { class: 'seg seg-sm sp-lens' }, ...[[30, '30s'], [60, '1 min'], [180, '3 min']].map(([v, t]) => h('button', { 'aria-pressed': String(v === LEN), onclick: () => { LEN = v; prefs.set('spLen', v); intro(); } }, t)));
    pane.replaceChildren(h('div', { class: 'sp-intro' },
      h('p', null, 'Play the obvious move, fast. Their reply is instant: premove.'),
      h('ul', { class: 'sp-rules' }, h('li', null, h('b', null, '−5s'), ' wrong move'), h('li', null, h('b', null, '+3s'), ' five fast moves in a row'), h('li', null, 'Harder as you score')),
      lens, h('button', { class: 'button big', onclick: begin }, 'Start'), b ? h('p', { class: 'muted small' }, `Best: ${b} moves`) : null));
    clockEl.textContent = clockText(LEN * 1000);
  }
  stats(); intro(); tier(0);
}
