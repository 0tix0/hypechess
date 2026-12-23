// Hypechess — Finish it: a won endgame, a few seconds, mate before you flag (AGPL-3.0-or-later)
// The lone king answers instantly and runs for the middle, so the only way to be fast enough is to premove.
import { h, kv, prefs } from '../util.js';
import { makeBoard, col } from '../board.js';
import { Chess, dests } from '../chesslib.js';
import { moveSound, play } from '../sound.js';
import { markActivity } from '../streak.js';

const KINDS = { q: ['Queen', ['q'], 12], rr: ['Two rooks', ['r', 'r'], 12], r: ['Rook', ['r'], 25] };
let cur = null;
export function cleanup() { if (cur) { cur.dead = true; cancelAnimationFrame(cur.raf); clearTimeout(cur.t); } cur = null; }
const sq = () => 'abcdefgh'[Math.floor(Math.random() * 8)] + (1 + Math.floor(Math.random() * 8));
function position(pieces) {
  for (;;) {
    const s = new Set(); while (s.size < pieces.length + 2) s.add(sq()); const [k, bk, ...ps] = [...s]; if ('ah'.includes(bk[0]) || '18'.includes(bk[1])) continue; // the king starts away from the edge
    const c = new Chess(); c.clear(); c.put({ type: 'k', color: 'w' }, k); c.put({ type: 'k', color: 'b' }, bk); ps.forEach((x, i) => c.put({ type: pieces[i], color: 'w' }, x));
    const at = c.fen().split(' ')[0]; try { if (new Chess(at + ' b - - 0 1').inCheck()) continue; const g = new Chess(at + ' w - - 0 1'); if (!g.isGameOver() && !g.inCheck()) return g.fen(); } catch (e) { /* kings touching */ }
  }
}
// the defender: take what hangs, otherwise the square nearest the middle
function flee(ch) { const mid = m => Math.max(Math.abs(m.to.charCodeAt(0) - 100.5), Math.abs(+m.to[1] - 4.5)); return ch.moves({ verbose: true }).sort((a, b) => !!b.captured - !!a.captured || mid(a) - mid(b))[0]; }

export async function render(root) {
  cleanup(); const cx = cur = { dead: false, raf: 0, t: 0 };
  let kind = prefs.get('finKind', 'q'), ch = null, end = 0, live = false, row = 0, times = [];
  const boardEl = h('div', { class: 'cg-board-el' }), wrap = h('div', { class: 'board-wrap' }, boardEl);
  const clock = h('div', { class: 'sp-clock' }, ''), score = h('b', null, '0'), msg = h('p', { class: 'fb', 'aria-live': 'polite' }), strip = h('div', { class: 'pz-session' }), ctl = h('div', { class: 'row' }), best = h('p', { class: 'muted small' });
  const kinds = h('div', { class: 'seg seg-sm sp-lens' }, ...Object.entries(KINDS).map(([k, v]) => h('button', { 'aria-pressed': String(k === kind), onclick: e => { kind = k; prefs.set('finKind', k); kinds.querySelectorAll('button').forEach(b => b.setAttribute('aria-pressed', String(b === e.currentTarget))); stop(); idle(); } }, v[0])));
  root.replaceChildren(h('div', { class: 'sp' }, h('div', { class: 'sp-board' }, wrap), h('div', { class: 'sp-side box' }, h('div', { class: 'sp-top' }, h('div', { class: 'sp-score' }, score, h('span', null, 'in a row')), clock), msg, kinds, ctl, strip, best)));
  const cg = makeBoard(boardEl, { animation: { enabled: true, duration: 60 }, premovable: { enabled: true, showDests: true }, movable: { free: false, showDests: true, events: { after: user } } });
  const none = { color: undefined, dests: new Map() }, txt = ms => (Math.max(0, ms) / 1000).toFixed(1);
  const later = (f, ms) => { clearTimeout(cx.t); cx.t = setTimeout(() => { if (!cx.dead) f(); }, ms); };
  function show(m) { cg.set({ fen: ch.fen(), lastMove: m ? [m.from, m.to] : undefined, turnColor: col(ch.turn()), check: ch.inCheck() ? col(ch.turn()) : false, movable: { color: 'white', dests: ch.turn() === 'w' ? dests(ch) : new Map() } }); if (m) moveSound(m); }
  function deal() { ch = new Chess(position(KINDS[kind][1])); live = true; end = performance.now() + KINDS[kind][2] * 1000; msg.className = 'fb'; msg.textContent = 'Mate before the clock runs out.'; cg.cancelPremove(); cg.set({ orientation: 'white', lastMove: undefined }); show(); ctl.replaceChildren(h('button', { class: 'button button-empty small', onclick: () => { stop(); idle(); } }, 'Stop')); cancelAnimationFrame(cx.raf); tick(); }
  function tick() { if (!live || cx.dead) return; const left = end - performance.now(); clock.textContent = txt(left); clock.classList.toggle('low', left < 4000); if (left <= 0) return over(false, 'Out of time.'); cx.raf = requestAnimationFrame(tick); }
  function user(o, d) {
    if (!live || ch.turn() !== 'w') return; let m = null; try { m = ch.move({ from: o, to: d }); } catch (e) {} if (!m) return show(); show(m);
    if (ch.isCheckmate()) return over(true); if (ch.isStalemate()) return over(false, 'Stalemate.');
    later(() => { if (!live) return; const r = ch.move(flee(ch)); show(r); if (ch.isInsufficientMaterial()) return over(false, 'You lost the piece.'); if (ch.isDraw()) return over(false, 'Draw.'); cg.playPremove(); }, 0);
  }
  async function over(ok, why) {
    if (!live) return; live = false; const used = KINDS[kind][2] * 1000 - (end - performance.now()); cancelAnimationFrame(cx.raf); cg.cancelPremove(); cg.set({ movable: none });
    wrap.classList.remove('ok', 'bad'); void wrap.offsetWidth; wrap.classList.add(ok ? 'ok' : 'bad'); play(ok ? 'confirm' : 'error');
    if (ok) { row++; times.push(used); } strip.append(h('i', { class: 'pz-dot ' + (ok ? 'good' : 'bad'), title: ok ? txt(used) + 's' : why })); score.textContent = row;
    msg.className = 'fb ' + (ok ? 'good' : 'bad'); msg.textContent = ok ? `Mate in ${txt(used)}s` : why; markActivity('bullet').catch(() => {});
    const k = 'fin:' + kind, b = await kv.get(k, { row: 0, fast: null }); b.row = Math.max(b.row, row); if (ok) b.fast = Math.min(b.fast ?? 1e9, used); await kv.set(k, b); if (!ok) row = 0; bests(b);
    if (!cx.dead) later(() => { if (!ok) score.textContent = '0'; deal(); }, ok ? 450 : 1100);
  }
  const bests = b => { best.textContent = b.fast ? `Best: ${b.row} in a row · fastest ${txt(b.fast)}s` : ''; };
  function stop() { live = false; clearTimeout(cx.t); cancelAnimationFrame(cx.raf); cg.cancelPremove(); cg.set({ movable: none }); }
  async function idle() { row = 0; score.textContent = '0'; strip.replaceChildren(); ch = new Chess(position(KINDS[kind][1])); cg.set({ fen: ch.fen(), orientation: 'white', lastMove: undefined, check: false, movable: none }); clock.textContent = txt(KINDS[kind][2] * 1000); msg.className = 'fb'; msg.textContent = 'Mate the king before your clock runs out. It answers instantly, so premove.'; ctl.replaceChildren(h('button', { class: 'button big', onclick: deal }, 'Start')); bests(await kv.get('fin:' + kind, { row: 0, fast: null })); }
  idle();
}
