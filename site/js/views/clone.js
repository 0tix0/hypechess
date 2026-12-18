// hypechess — Play the clone: a bot built from any player's real games (AGPL-3.0-or-later)
// Opening moves come from what the player actually played in each position; move speed is sampled
// from their real clock usage (opening, middlegame, scramble); outside their book the engine plays
// at a strength and error rate matched to their rating.
import { h, fx, fint, kv, toast, rnd, prefs } from '../util.js';
import { S, ccSync, key, setUser } from '../data.js';
import { Chess, START, spentArr } from '../chesslib.js';
import { makeBoard, Clock, Live, col } from '../board.js';
import { Eng } from '../engine.js';

let game = null; const cache = new Map();
const posKey = fen => fen.split(' ').slice(0, 4).join(' ');
const BOOK_PLIES = 24;

export function buildProfile(name, games) {
  const me = name.toLowerCase();
  const book = new Map(); const tm = { open: [], mid: [], low: [] }; const firsts = { w: {}, b: {} };
  let n = 0, rsum = 0, rn = 0, flagW = 0, flagL = 0, wins = 0, pre = 0, moves = 0;
  for (const g of games) {
    if (g.init || !g.san || g.san.length < 6) continue; n++;
    if (g.r) { rsum += g.r; rn++; }
    if (g.s === 1) wins++; if (g.s === 1 && g.how === 'timeout') flagW++; if (g.s === 0 && g.how === 'timeout') flagL++;
    const mine = g.c === 'w' ? 0 : 1; const sp = spentArr(g);
    const ch = new Chess(START);
    for (let i = 0; i < g.san.length; i++) {
      if (i % 2 === mine) {
        const s = sp[i];
        if (s != null && s >= 0) { moves++; if (s <= 0.1) pre++; const clkBefore = (g.clk[i] ?? 99) + s; (clkBefore < 5 ? tm.low : i < 16 ? tm.open : tm.mid).push(s); }
      }
      if (i >= BOOK_PLIES) continue;
      const k = posKey(ch.fen()); let mv; try { mv = ch.move(g.san[i]); } catch (e) { break; }
      if (i % 2 === mine) {
        const u = mv.from + mv.to + (mv.promotion || '');
        let e = book.get(k); if (!e) book.set(k, e = {}); e[u] = (e[u] || 0) + 1;
        if (i < 2) firsts[g.c][mv.san] = (firsts[g.c][mv.san] || 0) + 1;
      }
    }
  }
  const rating = rn ? Math.round(rsum / rn) : 1500;
  const all = [...tm.open, ...tm.mid, ...tm.low]; const coarse = all.length > 50 && all.filter(x => x === Math.round(x)).length / all.length > 0.9;
  const mean = a => a.length ? a.reduce((x, y) => x + y, 0) / a.length : null;
  return { name, n, rating, book, tm, coarse, mean: { open: mean(tm.open), mid: mean(tm.mid), low: mean(tm.low) }, firsts, winRate: n ? wins / n : 0, flagW, flagL, premove: moves ? pre / moves : 0 };
}
// engine strength matched to rating: [skill, random-move chance, movetime]
function strength(r) {
  if (r < 800) return [0, 0.22, 10]; if (r < 1100) return [1, 0.14, 12]; if (r < 1400) return [2, 0.09, 15];
  if (r < 1700) return [4, 0.06, 20]; if (r < 2000) return [7, 0.035, 30]; if (r < 2300) return [11, 0.02, 40]; if (r < 2600) return [15, 0.01, 50]; return [20, 0, 60];
}
const sample = (a, d) => a.length ? a[Math.floor(Math.random() * a.length)] : d;
// whole-second clocks (Lichess PGN exports) can't be sampled; use the average with jitter instead
const moveTime = (P, b) => P.coarse ? (P.mean[b] ?? 0.6) * (0.4 + Math.random() * 1.2) : sample(P.tm[b], 0.6);
const top = o => Object.entries(o).sort((a, b) => b[1] - a[1]);

async function loadClone(name, onP) {
  const k = name.toLowerCase();
  if (cache.has(k)) return cache.get(k);
  let games;
  if (k === S.user.toLowerCase() && S.games.length) games = S.games;
  else games = await ccSync(name, onP);
  const bullet = games.filter(g => g.cls === 'bullet' || +String(g.tc).split('+')[0] <= 60);
  const p = buildProfile(name, bullet.length >= 30 ? bullet : games);
  cache.set(k, p); return p;
}

export async function render(root, preset) {
  if (game) game.kill();
  const tabs = h('div', { class: 'tabs' }, h('a', { href: '#/play' }, 'Play a bot'), h('a', { href: '#/play/clone', class: 'active' }, 'Play the clone'), h('a', { href: '#/play/replay' }, 'Replay your losses'));
  const boardEl = h('div', { class: 'cg-board-el' });
  const topRow = h('div', { class: 'clock-row' }, h('span', { class: 'who' }, 'Clone'), h('span', { class: 'clock' }, '—'));
  const botRow = h('div', { class: 'clock-row' }, h('span', { class: 'who' }, 'You'), h('span', { class: 'clock' }, '—'));
  const side = h('div', { class: 'box side' });
  root.replaceChildren(h('div', { class: 'page' }, tabs, h('div', { class: 'play-grid' }, h('div', null, topRow, h('div', { class: 'board-wrap' }, boardEl), botRow), side)));
  const cg = makeBoard(boardEl); const clock = new Clock(botRow.querySelector('.clock'), topRow.querySelector('.clock'));
  Eng.init();

  const who = h('input', { class: 'input', placeholder: 'any chess.com username', value: preset || prefs.get('cloneLast', S.user || ''), 'aria-label': 'Player to clone' });
  const load = h('button', { class: 'button', type: 'submit' }, 'Build clone');
  const msg = h('p', { class: 'muted small' }); const card = h('div'); const fb = h('p', { class: 'fb' }); const status = h('p', { class: 'muted small' });
  const tc = h('select', { class: 'select' }, ...[[30, '30 seconds'], [15, '15 seconds'], [60, '1 minute']].map(([v, t]) => h('option', { value: v }, t)));
  const color = h('select', { class: 'select' }, h('option', { value: 'r' }, 'Random colour'), h('option', { value: 'w' }, 'I play White'), h('option', { value: 'b' }, 'I play Black'));
  const go = h('button', { class: 'button', disabled: true }, 'Play');
  side.replaceChildren(h('h2', null, 'Play the clone'),
    h('p', null, 'A bot built from any player\'s real games: their openings move for move, their speed, their rating-level mistakes. Scout an opponent, or play against yourself.'),
    h('form', { class: 'row', onsubmit: e => { e.preventDefault(); build(); } }, who, load), msg, card, h('div', { class: 'row' }, tc, color, go), fb, status);

  let P = null;
  async function build() {
    const name = who.value.trim(); if (!name) return who.focus();
    load.disabled = true; go.disabled = true; msg.textContent = 'Reading ' + name + '\'s games…'; card.replaceChildren();
    try {
      P = await loadClone(name, t => msg.textContent = t); prefs.set('cloneLast', name);
      if (P.n < 20) { msg.textContent = `Only ${P.n} games found for ${name}. The clone needs at least 20 bullet games.`; P = null; return; }
      msg.textContent = '';
      const fw = top(P.firsts.w), fb2 = top(P.firsts.b), tw = fw.reduce((s, x) => s + x[1], 0), tb = fb2.reduce((s, x) => s + x[1], 0);
      const pct = (x, t) => `${x[0]} ${Math.round(100 * x[1] / t)}%`;
      const med = a => { if (!a.length) return null; const b = [...a].sort((x, y) => x - y); return b[b.length >> 1]; };
      card.replaceChildren(h('div', { class: 'clone-card' },
        h('h3', null, P.name, h('span', { class: 'muted' }, ` · ~${P.rating} · ${fint(P.n)} games`)),
        h('p', null, h('b', null, 'As White: '), fw.slice(0, 3).map(x => pct(x, tw)).join(', ') || '—'),
        h('p', null, h('b', null, 'As Black: '), fb2.slice(0, 3).map(x => pct(x, tb)).join(', ') || '—'),
        h('p', null, h('b', null, 'Speed: '), `opening ${fx(P.mean.open ?? 0, 2)}s a move, middlegame ${fx(P.mean.mid ?? 0, 2)}s, under 5s ${fx(P.mean.low ?? 0, 2)}s · premoves ${Math.round(P.premove * 100)}%`),
        h('p', null, h('b', null, 'Results: '), `wins ${Math.round(P.winRate * 100)}% · flags opponents in ${Math.round(100 * P.flagW / P.n)}% of games · gets flagged in ${Math.round(100 * P.flagL / P.n)}%`),
        h('p', { class: 'muted small' }, `${fint(P.book.size)} opening positions memorised from their games.`)));
      go.disabled = false;
    } catch (e) { msg.textContent = e.message; toast(e.message, 'bad'); }
    finally { load.disabled = false; }
  }
  go.onclick = () => {
    if (!P) return; if (game) game.kill();
    const me = color.value === 'r' ? rnd(['w', 'b']) : color.value; const T = +tc.value; const [skill, slip, mt] = strength(P.rating);
    topRow.querySelector('.who').textContent = `${P.name} (clone)`; fb.className = 'fb'; fb.textContent = 'Go.';
    let inBook = 0, outBook = 0;
    game = new Live({ cg, clock, fen: START, me, myTime: T, opTime: T,
      pick: async ch => {
        const e = P.book.get(posKey(ch.fen()));
        if (e) { const tot = Object.values(e).reduce((a, b) => a + b, 0); let r = Math.random() * tot; for (const [u, c] of Object.entries(e)) { r -= c; if (r <= 0) { inBook++; status.textContent = `Book: ${P.name} played this here in ${c} of ${tot} games.`; return { from: u.slice(0, 2), to: u.slice(2, 4), promotion: u[4] || 'q' }; } } }
        outBook++; status.textContent = 'Out of their book: thinking like a ~' + P.rating + ' player.';
        if (Math.random() < slip) return rnd(ch.moves({ verbose: true }));
        const r = await Eng.go(ch.fen(), { movetime: mt }, 1, skill); return r.best ? { from: r.best.slice(0, 2), to: r.best.slice(2, 4), promotion: r.best[4] || 'q' } : null;
      },
      // their real move times, scaled to the chosen time control (profile is mostly from 30s/60s games)
      delay: ch => { const left = clock.t.op, n = ch.history().length; const s = moveTime(P, left < 5 ? 'low' : n < 16 ? 'open' : 'mid') * (T / 30 > 1 ? 1 : T / 30 < 1 ? 0.6 : 1); return Math.max(60, Math.min(left * 1000 * 0.25, s * 1000)); },
      onEnd: (res, why) => { fb.className = 'fb ' + (res === 'win' ? 'good' : res === 'loss' ? 'bad' : ''); fb.textContent = { win: 'You beat the clone. ', draw: 'Draw. ', loss: 'The clone won. ' }[res] + why; status.textContent = `The clone played ${inBook} moves from ${P.name}'s real games and ${outBook} on its own.`; go.textContent = 'Rematch'; } });
    game.begin();
  };
  if (who.value) build();
}
export function cleanup() { if (game) game.kill(); }
