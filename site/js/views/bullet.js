// Hypechess — bullet trainers: premoves, flagging, scramble endgames (AGPL-3.0-or-later)
// Built for hyperbullet and ultrabullet: everything is about time, not about finding deep moves.
//  · Premove: recapture sequences; the opponent answers instantly, so only premoves are fast enough.
//  · Flag: dead-even positions, a few seconds each; keep moving safely until their clock runs out.
//  · Scramble: won endgames with seconds left vs a fast engine; convert before your flag falls.
import { h, prefs, kv, now, sleep, rnd } from '../util.js';
import { info } from '../info.js';
import { Live, col, bulletDelay } from '../board.js';
import { Chess, dests, START } from '../chesslib.js';
import { Eng } from '../engine.js';
import { moveSound, play } from '../sound.js';
import { Round, confirmBtn } from '../round.js';
import { getIndex, shard, unpack } from './puzzles.js';
import { loadOpenings } from '../openingbook.js';

let game = null, timers = [], alive = false;
export function cleanup() { alive = false; if (game && game.kill) game.kill(); game = null; timers.forEach(clearTimeout); timers = []; }
const later = (f, ms) => timers.push(setTimeout(f, ms));
const best = async (k, v) => { const b = await kv.get('bt:' + k, 0); if (v != null && v > b) { await kv.set('bt:' + k, v); return [v, true]; } return [b, false]; };
const opts = (list, cur, on) => { const el = h('div', { class: 'seg seg-sm bt-seg' }); const draw = c => el.replaceChildren(...list.map(([v, t]) => h('button', { 'aria-pressed': String(v === c), onclick: () => { on(v); draw(v); } }, t))); draw(cur); return el; };
const stat = (v, t, cls = '') => { const b = h('b', null, v); const el = h('div', { class: 'bt-stat ' + cls }, b, h('span', null, t)); el.set = x => { b.textContent = x; }; return el; };

// puzzles from the Lichess database near a rating, filtered
async function puzzles(lo, hi, keep, want = 80) {
  const I = await getIndex(), keys = Object.keys(I.buckets).map(Number).filter(k => k >= lo && k <= hi);
  const rows = (await Promise.all(keys.map(shard))).flat().map(p => unpack(p, I)).filter(keep);
  for (let i = rows.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [rows[i], rows[j]] = [rows[j], rows[i]]; }
  return rows.slice(0, want);
}

export async function render(root, mode = 'premove') {
  cleanup(); alive = true; Eng.init();
  if (mode === 'flag') return flagTrainer(root);
  if (mode === 'scramble') return scramble(root);
  return premove(root);
}

// ---------- Premove: answer recaptures before the opponent's move even lands ----------
async function premove(root) {
  const ui = Round(root, {}); const cg = ui.cg; ui.metaEl.hidden = true; ui.root.classList.add('bt-round', 'no-clock');
  const LEN = prefs.get('btPmLen', 60);
  const timer = stat('1:00', 'left', 'big'), solved = stat('0', 'lines'), react = stat('—', 'avg reply'), pre = stat('0%', 'premoved');
  const status = h('p', { class: 'bt-msg' }), ctl = h('div', { class: 'bt-ctl' }), strip = h('div', { class: 'pz-session' });
  const side = h('div', { class: 'box bt-box' }, h('h2', null, 'Premove', info('Premove trainer', 'Short recapture lines from real puzzles. After your move the opponent replies instantly, so the only way to be fast is to premove your recapture before their move lands.', 'Avg reply = time from their move to yours (a premove counts as 0). One wrong move skips the line.', 'Your best score per session length is saved in this browser.')),
    h('p', { class: 'muted small' }, 'Recapture lines. The opponent answers instantly: premove your reply. Wrong move = next line.'),
    h('div', { class: 'bt-stats' }, timer, solved, react, pre),
    h('div', { class: 'bt-opt' }, h('span', { class: 'muted small' }, 'Session'), opts([[30, '30s'], [60, '1 min'], [120, '2 min']], LEN, v => prefs.set('btPmLen', v))), status, ctl, strip);
  ui.side.insertBefore(side, ui.post);
  ui.players({ name: 'Opponent', bot: true }, { name: 'You' }); ui.controls(); ui.clock.el.me.textContent = ui.clock.el.op.textContent = '';
  status.textContent = 'Loading lines…';
  // lines where the opponent recaptures and you recapture back (the classic bullet premove)
  const pool = await puzzles(600, 1500, p => { const m = p.moves; return m.length >= 4 && m[2].slice(2, 4) === m[1].slice(2, 4) && (m[3].slice(2, 4) === m[2].slice(2, 4) || m.length >= 4); }, 300);
  if (!alive) return;
  let i = 0, end = 0, raf = 0, n = 0, reacts = [], pres = 0, mine = 0, running = false, cur = null, step = 0, ch = null, t0 = 0, me = 'w';
  const tick = () => { const t = Math.max(0, (end - performance.now()) / 1000); timer.set(`${Math.floor(t / 60)}:${String(Math.floor(t % 60)).padStart(2, '0')}`); timer.classList.toggle('low', t < 10); if (t <= 0) return over(); raf = requestAnimationFrame(tick); };
  const stopRaf = () => cancelAnimationFrame(raf);
  function load() {
    cur = pool[i++ % pool.length]; ch = new Chess(cur.fen); me = ch.turn() === 'w' ? 'b' : 'w'; step = 0;
    ui.orient(me); cg.set({ fen: cur.fen, lastMove: undefined, check: false, turnColor: col(ch.turn()), movable: { color: col(me), dests: new Map(), free: false, showDests: true, events: { after: user } }, premovable: { enabled: true, showDests: true, castle: true }, drawable: { autoShapes: [] } });
    later(() => opp(), 250);
  }
  function apply(u) { const mv = ch.move({ from: u.slice(0, 2), to: u.slice(2, 4), promotion: u[4] || 'q' }); cg.set({ fen: ch.fen(), lastMove: [mv.from, mv.to], turnColor: col(ch.turn()), check: ch.inCheck() ? col(ch.turn()) : false }); moveSound(mv); return mv; }
  function opp() {
    if (!running) return; apply(cur.moves[step++]);
    if (step >= cur.moves.length) return done(true);
    cg.set({ movable: { color: col(me), dests: dests(ch) } }); t0 = performance.now();
    cg.playPremove();
  }
  function user(o, d, meta) {
    if (!running || ch.turn() !== me) return;
    const want = cur.moves[step], u = o + d;
    const dt = performance.now() - t0, isPre = !!(meta && meta.premove);
    if (!want || want.slice(0, 4) !== u) { play('error'); strip.append(h('i', { class: 'pz-dot bad' })); return later(() => { if (running) load(); }, 200); }
    mine++; if (isPre) pres++; if (step > 1) reacts.push(isPre ? 0 : dt);
    apply(want); step++;
    react.set(reacts.length ? (reacts.reduce((a, b) => a + b, 0) / reacts.length / 1000).toFixed(2) + 's' : '—'); pre.set(Math.round(100 * pres / mine) + '%');
    if (step >= cur.moves.length) return done(true);
    cg.set({ movable: { color: col(me), dests: new Map() } });
    later(opp, 0); // instantly: only a premove keeps up
  }
  function done(ok) { if (ok) { n++; solved.set(String(n)); strip.append(h('i', { class: 'pz-dot good' })); } later(() => { if (running) load(); }, 150); }
  async function over() {
    running = false; stopRaf(); cg.set({ movable: { color: undefined, dests: new Map() } }); cg.cancelPremove();
    const avg = reacts.length ? reacts.reduce((a, b) => a + b, 0) / reacts.length / 1000 : null;
    const [b, rec] = await best('pm' + LEN, n);
    status.className = 'bt-msg good'; status.textContent = `${n} lines · ${avg != null ? avg.toFixed(2) + 's per reply' : ''} · ${Math.round(100 * pres / (mine || 1))}% premoved${rec ? ' · new best!' : ` · best ${b}`}`;
    ctl.replaceChildren(h('button', { class: 'button big', onclick: begin }, 'Again'));
  }
  function begin() { running = true; n = 0; reacts = []; pres = 0; mine = 0; i = Math.floor(Math.random() * pool.length); solved.set('0'); react.set('—'); pre.set('0%'); strip.replaceChildren(); status.textContent = ''; status.className = 'bt-msg';
    end = performance.now() + prefs.get('btPmLen', 60) * 1000; ctl.replaceChildren(); tick(); load(); }
  const [b] = await best('pm' + LEN); status.textContent = b ? `Best: ${b} lines` : '';
  ctl.replaceChildren(h('button', { class: 'button big', onclick: begin }, 'Start'));
  game = { kill: () => { running = false; stopRaf(); } };
}

// a quick, human-ish bot move: weak engine search (a bullet player doesn't calculate), never slow
async function quickMove(ch, nodes = 1500) { const r = await Eng.go(ch.fen(), { nodes, movetime: 60 }, 1, 6); if (r.best) return { from: r.best.slice(0, 2), to: r.best.slice(2, 4), promotion: r.best[4] || 'q' }; return rnd(ch.moves({ verbose: true })); }
async function strongMove(ch) { const r = await Eng.go(ch.fen(), { nodes: 60000, movetime: 120 }, 1, 20); if (r.best) return { from: r.best.slice(0, 2), to: r.best.slice(2, 4), promotion: r.best[4] || 'q' }; return rnd(ch.moves({ verbose: true })); }

// a shared frame for the clock trainers: Round + a side box with stats and settings
function clockFrame(root, title, intro, note = []) {
  const ui = Round(root, { onLive: () => game && game.resync && game.resync() }); ui.metaEl.hidden = true; ui.root.classList.add('bt-round');
  const status = h('p', { class: 'bt-msg' }), ctl = h('div', { class: 'bt-ctl' }), statsEl = h('div', { class: 'bt-stats' }), optsEl = h('div', { class: 'bt-opts' }), strip = h('div', { class: 'pz-session' });
  ui.side.insertBefore(h('div', { class: 'box bt-box' }, h('h2', null, title, note.length ? info(title, ...note) : null), h('p', { class: 'muted small' }, intro), statsEl, optsEl, status, ctl, strip), ui.post);
  return { ui, status, ctl, statsEl, optsEl, strip };
}
function runLive(F, { fen, me, myTime, opTime, pick, delay, onEnd }) {
  const { ui } = F; if (game && game.kill) game.kill();
  const c = new Chess(fen); ui.orient(me); ui.players({ name: 'Bot', bot: true }, { name: 'You' }); ui.result('', ''); ui.after();
  ui.reset(fen, []);
  game = new Live({ cg: ui.cg, clock: ui.clock, fen, me, myTime, opTime, pick, delay, isPast: () => !ui.live,
    onMove: g => { const hist = g.ch.history({ verbose: true }), m = hist.at(-1); if (m && hist.length === ui.list.length + 1) ui.push(m.san, g.ch.fen(), [m.from, m.to]); },
    onEnd: (res, why, g) => { ui.controls(); onEnd(res, why, g); } });
  ui.controls(confirmBtn('flag', 'Give up', () => game.finish('loss', 'Gave up.')));
  game.begin();
  return c;
}

// ---------- Flag: even positions, a few seconds each; win on the clock ----------
async function flagTrainer(root) {
  const F = clockFrame(root, 'Flag', 'Even position, a few seconds each. Make safe moves fast and flag the bot. Mate counts too.', ['Positions come from real opening lines, 8–16 moves in, so nothing is hanging.', 'If their flag falls but you have no mating material, it is a draw (chess.com and Lichess rules).', 'Give yourself less time than the bot to train scrambles under pressure. Moves/s = your moves per second of your clock used.']);
  const S = { my: prefs.get('btFlMy', 5), op: prefs.get('btFlOp', 5), speed: prefs.get('btFlSp', 'normal') };
  const wins = stat('0', 'flags'), tries = stat('0', 'games'), mps = stat('—', 'moves/s'), streakS = stat('0', 'streak');
  F.statsEl.append(wins, tries, mps, streakS);
  F.optsEl.append(
    h('div', { class: 'bt-opt' }, h('span', { class: 'muted small' }, 'You'), opts([[3, '3s'], [5, '5s'], [10, '10s'], [15, '15s']], S.my, v => { S.my = v; prefs.set('btFlMy', v); })),
    h('div', { class: 'bt-opt' }, h('span', { class: 'muted small' }, 'Bot'), opts([[3, '3s'], [5, '5s'], [10, '10s'], [15, '15s']], S.op, v => { S.op = v; prefs.set('btFlOp', v); })),
    h('div', { class: 'bt-opt' }, h('span', { class: 'muted small' }, 'Bot speed'), opts([['slow', 'Slow'], ['normal', 'Normal'], ['fast', 'Fast']], S.speed, v => { S.speed = v; prefs.set('btFlSp', v); })));
  const { lines } = await loadOpenings(); if (!alive) return;
  let w = 0, n = 0, streak = 0, moveTimes = [];
  const SPD = { slow: [380, 420], normal: [240, 300], fast: [130, 180] };
  function start() {
    // a random book position after 8–16 plies: even, familiar, no tactics hanging
    let fen = START; const c = new Chess();
    const line = lines.length ? rnd(lines).split(' ') : [];
    for (const u of line.slice(0, 8 + Math.floor(Math.random() * 9))) { try { c.move({ from: u.slice(0, 2), to: u.slice(2, 4), promotion: u[4] || 'q' }); } catch (e) { break; } }
    fen = c.fen(); const me = c.turn();
    const [b, sp] = SPD[S.speed]; let tMine = 0;
    F.status.textContent = ''; F.ctl.replaceChildren();
    runLive(F, { fen, me, myTime: S.my, opTime: S.op,
      pick: ch => quickMove(ch, 800), delay: ch => { const lowFactor = game && game.clock.left('op') < 1.5 ? 0.6 : 1; return bulletDelay(b * lowFactor, sp * lowFactor)(ch); },
      onEnd: (res, why, g) => {
        n++; const mine = g.log.filter(l => l.by === 'me').length, used = S.my - g.clock.t.me; if (mine) moveTimes.push(mine / Math.max(0.1, used));
        if (res === 'win') { w++; streak++; } else streak = 0;
        wins.set(String(w)); tries.set(String(n)); streakS.set(String(streak)); mps.set(moveTimes.length ? (moveTimes.reduce((a, b) => a + b, 0) / moveTimes.length).toFixed(1) : '—');
        F.strip.append(h('i', { class: 'pz-dot ' + (res === 'win' ? 'good' : 'bad') }));
        F.status.className = 'bt-msg ' + (res === 'win' ? 'good' : 'bad'); F.status.textContent = why;
        best('flagStreak', streak);
        F.ctl.replaceChildren(h('button', { class: 'button big', onclick: start }, 'Next'));
        later(() => { if (alive && prefs.get('btAuto', true) && F.ctl.isConnected && res === 'win') start(); }, 900);
      } });
  }
  F.ctl.replaceChildren(h('button', { class: 'button big', onclick: start }, 'Start'));
  F.ui.cg.set({ fen: START, viewOnly: false }); F.ui.players({ name: 'Bot', bot: true }, { name: 'You' });
}

// ---------- Scramble: won endgames, seconds left, a fast engine defends ----------
const BASIC = { // piece sets for the basic mates, placed at random
  kq: 'Q', kr: 'R', kbb: 'BB', kbn: 'BN', kp: 'P',
};
function randomEndgame(set) {
  for (let t = 0; t < 400; t++) {
    const sq = () => 'abcdefgh'[Math.floor(Math.random() * 8)] + (1 + Math.floor(Math.random() * 8)), used = new Set(), place = [];
    const put = (p, ok = () => true) => { for (let i = 0; i < 50; i++) { const s = sq(); if (!used.has(s) && ok(s)) { used.add(s); place.push([p, s]); return true; } } return false; };
    put('K'); put('k'); for (const p of BASIC[set]) put(p, s => p !== 'P' || (s[1] !== '1' && s[1] !== '8'));
    const rows = Array.from({ length: 8 }, () => Array(8).fill(''));
    for (const [p, s] of place) rows[8 - +s[1]][s.charCodeAt(0) - 97] = p;
    const fen = rows.map(r => r.map(x => x || '1').join('').replace(/1+/g, m => m.length)).join('/') + ' w - - 0 1';
    try { const c = new Chess(fen); if (!c.inCheck() && !c.isGameOver() && !new Chess(fen.replace(' w ', ' b ')).inCheck()) return fen; } catch (e) {}
  }
  return '8/8/8/4k3/8/8/8/4K2Q w - - 0 1';
}
async function scramble(root) {
  const F = clockFrame(root, 'Scramble', 'A won endgame, seconds on your clock, and a fast engine defending. Mate it before your flag falls.', ['K+Q, K+R and two bishops are random won positions. Real = won endgames from real games (Lichess puzzle database).', 'The engine defends at full strength but answers quickly, like a bullet player.', 'Stalemate or running out of time ends the try.']);
  const S = { set: prefs.get('btScSet', 'mix'), my: prefs.get('btScMy', 10) };
  const conv = stat('0', 'converted'), tries = stat('0', 'tried'), avgT = stat('—', 'avg time'), streakS = stat('0', 'streak');
  F.statsEl.append(conv, tries, avgT, streakS);
  F.optsEl.append(
    h('div', { class: 'bt-opt' }, h('span', { class: 'muted small' }, 'Endgames'), opts([['mix', 'Mix'], ['kq', 'K+Q'], ['kr', 'K+R'], ['kbb', '2B'], ['real', 'Real']], S.set, v => { S.set = v; prefs.set('btScSet', v); })),
    h('div', { class: 'bt-opt' }, h('span', { class: 'muted small' }, 'Your clock'), opts([[5, '5s'], [10, '10s'], [15, '15s'], [30, '30s']], S.my, v => { S.my = v; prefs.set('btScMy', v); })));
  let real = []; puzzles(800, 1700, p => p.themes.includes('endgame') && (p.themes.includes('crushing') || p.themes.some(t => /^mate/.test(t))) && p.fen.split(' ')[0].replace(/[^a-zA-Z]/g, '').length <= 9, 200).then(r => { real = r; });
  let c = 0, n = 0, streak = 0, times = [];
  function pickStart() {
    const set = S.set === 'mix' ? rnd(['kq', 'kr', 'kq', 'real', 'real', 'kbb']) : S.set;
    if (set === 'real' && real.length) { const p = rnd(real), ch = new Chess(p.fen); ch.move({ from: p.moves[0].slice(0, 2), to: p.moves[0].slice(2, 4), promotion: p.moves[0][4] || 'q' }); return ch.fen(); }
    let fen = randomEndgame(set === 'real' ? 'kq' : set);
    if (Math.random() < 0.5) { // play as black sometimes: mirror the colours
      const [b, , ...rest] = fen.split(' '); fen = b.split('/').reverse().join('/').replace(/[a-zA-Z]/g, x => x === x.toUpperCase() ? x.toLowerCase() : x.toUpperCase()) + ' b - - 0 1';
    }
    return fen;
  }
  function start() {
    const fen = pickStart(), me = fen.split(' ')[1]; const t0 = now();
    F.status.textContent = ''; F.ctl.replaceChildren();
    runLive(F, { fen, me, myTime: S.my, opTime: 60,
      pick: strongMove, delay: bulletDelay(150, 220),
      onEnd: (res, why) => {
        n++; const ok = res === 'win'; if (ok) { c++; streak++; times.push((now() - t0) / 1000); } else streak = 0;
        conv.set(String(c)); tries.set(String(n)); streakS.set(String(streak)); avgT.set(times.length ? (times.reduce((a, b) => a + b, 0) / times.length).toFixed(1) + 's' : '—');
        F.strip.append(h('i', { class: 'pz-dot ' + (ok ? 'good' : 'bad') }));
        F.status.className = 'bt-msg ' + (ok ? 'good' : 'bad'); F.status.textContent = ok ? 'Converted. ' + why : why;
        best('scStreak', streak);
        F.ctl.replaceChildren(h('button', { class: 'button big', onclick: start }, 'Next'));
        later(() => { if (alive && ok && F.ctl.isConnected) start(); }, 900);
      } });
  }
  F.ctl.replaceChildren(h('button', { class: 'button big', onclick: start }, 'Start'));
  F.ui.players({ name: 'Bot', bot: true }, { name: 'You' });
}
