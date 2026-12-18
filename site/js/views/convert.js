// hypechess — conversion, mate sprints, stalemate traps and sparring (AGPL-3.0-or-later)
import { h, fx, kv, toast, link, rnd } from '../util.js';
import { S, key } from '../data.js';
import { pairs, progressLine } from '../ctx.js';
import { Chess, sqName } from '../chesslib.js';
import { makeBoard, Clock, Live, col, bulletDelay } from '../board.js';
import { Eng } from '../engine.js';

let game = null;
const MODES = [['won', 'Convert wins'], ['mates', 'Mate sprints']];
export async function render(root, mode = 'won') {
  if (game) game.kill();
  const tabs = mode === 'spar' || mode === 'replay' ? h('div', { class: 'tabs' }, h('a', { href: '#/play', class: mode === 'spar' ? 'active' : '' }, 'Play a bot'), h('a', { href: '#/play/clone' }, 'Play the clone'), h('a', { href: '#/play/replay', class: mode === 'replay' ? 'active' : '' }, 'Replay your losses')) : h('div', { class: 'tabs' }, h('a', { href: '#/drills/fix' }, 'Fix your blunders'), h('a', { href: '#/drills/recap' }, 'Recapture check'), ...MODES.map(([k, t]) => h('a', { href: '#/convert/' + k, class: k === mode ? 'active' : '' }, t)));
  const boardEl = h('div', { class: 'cg-board-el' });
  const top = h('div', { class: 'clock-row' }, h('span', { class: 'who' }, 'Opponent'), h('span', { class: 'clock' }, '—'));
  const bot = h('div', { class: 'clock-row' }, h('span', { class: 'who' }, 'You'), h('span', { class: 'clock' }, '—'));
  const side = h('div', { class: 'box side' });
  root.replaceChildren(h('div', { class: 'page' }, tabs, h('div', { class: 'play-grid' }, h('div', null, top, h('div', { class: 'board-wrap' }, boardEl), bot), side)));
  const cg = makeBoard(boardEl);
  const clock = new Clock(bot.querySelector('.clock'), top.querySelector('.clock'));
  Eng.init();
  ({ won, mates, spar, replay })[mode](side, cg, clock);
}
const engineMove = (ms = 80, skill = 20) => async ch => { const r = await Eng.go(ch.fen(), { movetime: ms }, 1, skill); return r.best ? { from: r.best.slice(0, 2), to: r.best.slice(2, 4), promotion: r.best[4] || 'q' } : null; };
async function tally(k, res, kind) { const s = await kv.get(k, { w: 0, d: 0, l: 0, st: 0 }); s[res[0]]++; if (kind === 'stalemate') s.st++; await kv.set(k, s); return s; }
const score = s => h('div', { class: 'kpis small' }, ...[['Won', s.w], ['Drawn', s.d + (s.st ? ` (${s.st} stalemates)` : '')], ['Lost', s.l]].map(([l, v]) => h('div', { class: 'kpi' }, h('strong', null, String(v)), h('span', null, l))));

// ---- your own won positions ----
async function won(side, cg, clock) {
  const p = progressLine(); side.replaceChildren(h('h2', null, 'Convert your won positions'), p);
  const P = await pairs((d, t) => p.set(d, t, 'Finding your won positions…'));
  const pos = [];
  for (const [g, a] of P) { const m = a.moves.find(m => m.before >= 0.9 && m.myClk >= 5 && m.n >= 12); if (m && !new Chess(m.fen).inCheck()) pos.push({ g, m }); }
  const thrown = pos.filter(x => x.g.s !== 1);
  const k = 'conv:' + key(); let s = await kv.get(k, { w: 0, d: 0, l: 0, st: 0 });
  const clk = h('select', { class: 'select' }, ...[['real', 'Clock from the real game'], ['5', '5 seconds'], ['10', '10 seconds'], ['15', '15 seconds']].map(([v, t]) => h('option', { value: v }, t)));
  const set = h('select', { class: 'select' }, h('option', { value: 'thrown' }, `Games you didn't win (${thrown.length})`), h('option', { value: 'all' }, `All won positions (${pos.length})`));
  const go = h('button', { class: 'button' }, 'Start'); const fb = h('p', { class: 'fb' }); const ctx = h('p', { class: 'muted small' }); const sc = h('div');
  side.replaceChildren(h('h2', null, 'Convert your won positions'), h('p', null, 'Positions where you were 90%+ winning in a real game. Finish them against a defending engine at bullet speed. Premoves cost 0.1s like chess.com.'),
    h('ul', { class: 'rules' }, h('li', null, 'Trade down; push the passed pawn; mate with ladders.'), h('li', null, 'Lower clock than them? Take their last pawns first: a flag against a bare king is only a draw.'), h('li', null, 'Near their king, check instead of quiet moves: a check can never stalemate.')),
    h('div', { class: 'row' }, clk, set, go), fb, ctx, sc);
  sc.replaceChildren(score(s));
  if (!pos.length) { fb.textContent = 'Analyse more games on the home page to unlock this drill.'; go.disabled = true; return; }
  go.onclick = () => {
    if (game) game.kill(); const pool = set.value === 'thrown' && thrown.length ? thrown : pos; const { g, m } = rnd(pool);
    const t = clk.value === 'real' ? m.myClk : +clk.value, ot = clk.value === 'real' ? m.opClk : +clk.value;
    fb.className = 'fb'; fb.textContent = 'Go.'; ctx.replaceChildren(`Real game: you were ${Math.round(m.before * 100)}% winning with ${fx(m.myClk)}s vs ${fx(m.opClk)}s, and the game ended: ${g.s === 1 ? 'you won' : g.s === 0 ? 'you lost' : 'draw'} (${g.how}). `, link(g.url, 'Open game'));
    game = new Live({ cg, clock, fen: m.fen, me: g.c, myTime: t, opTime: ot, pick: engineMove(70), delay: bulletDelay(220, 330),
      onEnd: async (res, why, _g, kind) => { s = await tally(k, res, kind); sc.replaceChildren(score(s)); fb.className = 'fb ' + (res === 'win' ? 'good' : 'bad'); fb.textContent = { win: 'Converted. ', draw: 'Drawn. ', loss: 'Lost. ' }[res] + why; go.textContent = 'Next position'; } });
    game.begin();
  };
}

// ---- mate sprints with stalemate traps ----
const SPRINTS = { kqk: ['K+Q vs K', 'Q'], krk: ['K+R vs K', 'R'], rr: ['Two rooks vs K', 'RR'], kqp: ['K+Q vs K+pawns (stalemate traps)', 'Q', 'p'] };
function randomPos(pieces, blackPawns) {
  for (let tries = 0; tries < 500; tries++) {
    const used = new Set(); const sq = () => { let s; do { s = sqName(Math.floor(Math.random() * 8), Math.floor(Math.random() * 8)); } while (used.has(s)); used.add(s); return s; };
    const ch = new Chess(); ch.clear();
    ch.put({ type: 'k', color: 'w' }, sq()); const bk = sq(); ch.put({ type: 'k', color: 'b' }, bk);
    for (const p of pieces) ch.put({ type: p.toLowerCase(), color: 'w' }, sq());
    if (blackPawns) for (let i = 0; i < 2; i++) { let s; do { s = sqName(Math.floor(Math.random() * 8), 1 + Math.floor(Math.random() * 5)); } while (used.has(s)); used.add(s); ch.put({ type: 'p', color: 'b' }, s); }
    const fen = ch.fen().replace(/ [wb] /, ' w ').replace(/ \S+ \S+ (\d+) (\d+)$/, ' - - 0 1');
    let c2; try { c2 = new Chess(fen); } catch (e) { continue; }
    if (c2.inCheck() || c2.isGameOver()) continue;
    // black king must not be in check after placement and must have moves
    const fb = fen.replace(' w ', ' b '); let c3; try { c3 = new Chess(fb); } catch (e) { continue; } if (c3.inCheck() || c3.moves().length === 0) continue;
    const [bf, br] = [bk.charCodeAt(0) - 97, +bk[1] - 1]; if (bf > 1 && bf < 6 && br > 1 && br < 6 && Math.random() < 0.6) continue; // prefer edge-ish kings sometimes
    return fen;
  }
  return '8/8/8/4k3/8/8/8/4K2Q w - - 0 1';
}
async function mates(side, cg, clock) {
  const k = 'mates:' + key(); const best = await kv.get(k, {});
  const kind = h('select', { class: 'select' }, ...Object.entries(SPRINTS).map(([v, [t]]) => h('option', { value: v }, t)));
  const secs = h('select', { class: 'select' }, ...[5, 8, 10, 15].map(v => h('option', { value: v }, v + ' seconds'))); secs.value = '10';
  const go = h('button', { class: 'button' }, 'Start'); const fb = h('p', { class: 'fb' }); const rec = h('p', { class: 'muted small' });
  const showRec = () => rec.textContent = Object.entries(SPRINTS).map(([v, [t]]) => best[v] ? `${t}: best ${fx(best[v].t, 1)}s left, ${best[v].n} mates, ${best[v].st || 0} stalemates` : null).filter(Boolean).join(' · ') || 'No records yet.';
  side.replaceChildren(h('h2', null, 'Mate sprints'), h('p', null, 'Random positions with a basic mate. Mate before your clock runs out, without stalemating. This is the end of most of your thrown wins: make it automatic.'),
    h('div', { class: 'row' }, kind, secs, go), fb, rec); showRec();
  go.onclick = () => {
    if (game) game.kill(); const [, pcs, pawns] = SPRINTS[kind.value];
    const fen = randomPos(pcs.split(''), !!pawns); const T = +secs.value; fb.className = 'fb'; fb.textContent = 'Mate them.';
    game = new Live({ cg, clock, fen, me: 'w', myTime: T, opTime: 60, pick: engineMove(40), delay: () => 120 + Math.random() * 150,
      onEnd: async (res, why, g, kd) => {
        const b = best[kind.value] || { t: 0, n: 0, st: 0, tries: 0 }; b.tries++;
        if (res === 'win') { b.n++; b.t = Math.max(b.t, clock.t.me); } if (kd === 'stalemate') b.st = (b.st || 0) + 1;
        best[kind.value] = b; await kv.set(k, best); showRec();
        fb.className = 'fb ' + (res === 'win' ? 'good' : 'bad'); fb.textContent = res === 'win' ? `Mated with ${fx(clock.t.me, 1)}s left.` : why; go.textContent = 'Again';
      } });
    game.begin();
  };
}

// ---- sparring vs a bullet bot ----
async function spar(side, cg, clock) {
  const k = 'spar:' + key(); let s = await kv.get(k, { w: 0, d: 0, l: 0, st: 0 });
  const tc = h('select', { class: 'select' }, ...[[30, '30 seconds'], [15, '15 seconds'], [60, '1 minute']].map(([v, t]) => h('option', { value: v }, t)));
  const lvl = h('select', { class: 'select' }, ...[[0, 'Rookie'], [1, 'Club'], [3, 'Strong club'], [5, 'Expert'], [8, 'Master'], [20, 'Engine']].map(([v, t]) => h('option', { value: v }, t))); lvl.value = '1';
  const color = h('select', { class: 'select' }, h('option', { value: 'w' }, 'White (g3 shell)'), h('option', { value: 'b' }, 'Black (…b6 shell)'), h('option', { value: 'r' }, 'Random'));
  const go = h('button', { class: 'button' }, 'Play'); const fb = h('p', { class: 'fb' }); const sc = h('div');
  side.replaceChildren(h('h2', null, 'Play a bullet bot'), h('p', null, 'Full games against a bot that moves at bullet speed: fast recaptures, quick forced moves, occasional slips. Practise your shells, premoves and flagging without touching your rating.'),
    h('div', { class: 'row' }, tc, lvl, color, go), fb, sc, h('p', { class: 'muted small' }, 'Strength labels are rough. The bot is Stockfish with its skill level lowered, so it errs differently from humans.'));
  sc.replaceChildren(score(s));
  go.onclick = () => {
    if (game) game.kill(); const me = color.value === 'r' ? rnd(['w', 'b']) : color.value; const T = +tc.value; const skill = +lvl.value;
    fb.className = 'fb'; fb.textContent = 'Go.';
    game = new Live({ cg, clock, fen: 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1', me, myTime: T, opTime: T, pick: async ch => { if (skill < 5 && Math.random() < [0.25, 0.18, 0.1, 0.05, 0.03][skill]) { const m = ch.moves({ verbose: true }); return m[Math.floor(Math.random() * m.length)]; } return engineMove(skill < 5 ? 15 : 60, skill)(ch); }, delay: bulletDelay(T <= 15 ? 120 : 220, T <= 15 ? 250 : 450),
      onEnd: async (res, why, _g, kd) => { s = await tally(k, res, kd); sc.replaceChildren(score(s)); fb.className = 'fb ' + (res === 'win' ? 'good' : res === 'loss' ? 'bad' : ''); fb.textContent = { win: 'You won. ', draw: 'Draw. ', loss: 'You lost. ' }[res] + why; go.textContent = 'Play again'; } });
    game.begin();
  };
}
// ---- replay your losses: restart from the moment it went wrong, with the real clocks ----
async function replay(side, cg, clock) {
  const p = progressLine(); side.replaceChildren(h('h2', null, 'Replay your losses'), p);
  const P = await pairs((d, t) => p.set(d, t, 'Finding the turning points…'));
  const pool = [];
  for (const [g, a] of P) { if (g.s !== 0) continue; const m = a.moves.find(m => m.before >= 0.55 && m.loss >= 0.2 && m.myClk >= 2 && !new Chess(m.fen).inCheck()); if (m) pool.push({ g, m }); }
  const k = 'replay:' + key(); let s = await kv.get(k, { w: 0, d: 0, l: 0, st: 0 });
  const go = h('button', { class: 'button' }, 'Replay a loss'); const fb = h('p', { class: 'fb' }); const ctx = h('p', { class: 'muted small' }); const sc = h('div');
  side.replaceChildren(h('h2', null, 'Replay your losses'), h('p', null, `${pool.length} games you lost from a good or winning position. You start on the move where it went wrong, with the exact clocks from that moment. Win it this time.`), h('div', { class: 'row' }, go), fb, ctx, sc);
  sc.replaceChildren(score(s));
  if (!pool.length) { fb.textContent = 'No turning points yet. Games analyse automatically on Overview; come back after 30 or so.'; go.disabled = true; return; }
  go.onclick = () => {
    if (game) game.kill(); const { g, m } = rnd(pool);
    fb.className = 'fb'; fb.textContent = 'Your move. Do not repeat ' + m.san + '.';
    ctx.replaceChildren(`vs ${g.opp} (${g.or || '?'}): you were ${Math.round(m.before * 100)}% winning with ${fx(m.myClk, 1)}s vs ${fx(m.opClk, 1)}s and played ${m.san}. `, link(g.url, 'Open game'));
    game = new Live({ cg, clock, fen: m.fen, me: g.c, myTime: m.myClk, opTime: m.opClk ?? m.myClk, pick: engineMove(40, 8), delay: bulletDelay(200, 300),
      onEnd: async (res, why, _g, kind) => { s = await tally(k, res, kind); sc.replaceChildren(score(s)); fb.className = 'fb ' + (res === 'win' ? 'good' : 'bad'); fb.textContent = { win: 'Fixed. You won it this time. ', draw: 'Drawn. ', loss: 'Lost again. ' }[res] + why; go.textContent = 'Another one'; } });
    game.begin();
  };
}
export function cleanup() { if (game) game.kill(); }
