// Hypechess — a mode shown on a board: a short scene from a real game of it, again and again until you play (AGPL-3.0-or-later)
import { h } from './util.js';
import { makeBoard, col } from './board.js';
import { Stage, fen } from './stage.js';
import { from, find, hide, follow, sq, side } from './shared/variant.js';
import { calm } from './feel.js';

// at: where it starts · n: how many half-moves have been played · do: what happens, one after the other
//   'e2e4' a move · { mv, hit … } a move with something behind it, as the referee would say · { say } a few words · { spy } this one is our secret
// you: the move of the scene that you can play yourself, on the same board: [which of `do`, what you are told before, what the band says, the line under it, what you are told after]
const SCENE = {
  'traitor': { you: [3, 'It is night, and this knight works for you. Take their queen with it.', 'Your traitor strikes', 'Their knight is yours now', 'They never saw it coming. That is Traitor.'], at: 'r1bqkb1r/pppp1ppp/2n2n2/4p3/2B1P3/3P1N2/PPP2PPP/RNBQK2R b', n: 11, do: [{ spy: 'c6' }, 'f8c5', { say: 'This knight works for you' }, 'c6d8', { wait: 900 }, 'e8d8'] },
  'level-up': { you: [0, 'A piece that takes another one learns its moves. Take the knight.', '', '', 'Your rook jumps like a knight now. That is Level up.'], at: '2r3k1/pp2bppp/8/3n4/8/8/PPP2PPP/3R2K1 w', do: ['d1d5', { wait: 500 }, 'a7a6', 'd5e7', { wait: 500 }, 'c8c2', 'e7g8', { wait: 800 }] },
  'no-turns': { at: 'r1bqk1nr/pppp1ppp/2n5/2b1p3/2B1P3/5N2/PPPP1PPP/RNBQK2R w', free: true, do: [['f3g5', 0], ['d8g5', 380], ['b1c3', 520], ['c4f7', 760], ['g8f6', 900], ['f7e8', 1500]] },
};
// line(text, state): where the words under the board go. state: 'try' it is your move · 'done' you played it · '' the board plays by itself
export function Demo(el, mode, { board = null, line = null, onTry = null } = {}) {
  const X = SCENE[mode], cg = board || makeBoard(el, { viewOnly: true, coordinates: false, drawable: { enabled: false, visible: true, autoShapes: [], shapes: [] } }), stage = Stage(cg, { quiet: true }); let p = null, run = 0, over = false, timer = 0, on = false, tried = 0; const words = h('div', { class: 'dm-w', 'aria-hidden': 'true' }); cg.el.append(words);
  const start = () => from(X.at, mode, { n: X.n || 0 }), hands = (L, c) => ({ viewOnly: !L, movable: { free: false, color: L ? c : undefined, dests: L || new Map(), events: { after: played } } });
  const draw = l => { cg.set({ fen: fen(p), lastMove: l || undefined, check: false, turnColor: col(p.t ? 'b' : 'w'), orientation: 'white', highlight: { custom: new Map() }, drawable: { autoShapes: [], shapes: [] }, ...hands(null) }); stage.dress(p, { me: 0, all: over }); };
  const say = (k, ms = 1300) => { words.replaceChildren(k); words.classList.add('on'); const my = run; setTimeout(() => { if (my === run) words.classList.remove('on'); }, ms); };
  const wait = ms => new Promise(r => { timer = setTimeout(r, ms); });
  // ---------- your turn: the same scene, stopped just before the move it is about ----------
  const Y = X.you, act = Y && X.do[Y[0]], mv = act && (act.mv || act);
  function pose() {
    run++; clearTimeout(timer); words.classList.remove('on'); over = false; p = start(); let last = null; for (const s of X.do.slice(0, Y[0])) { if (typeof s === 'string' || s.mv) { const x = typeof s === 'string' ? {} : s, m = find(p, x.mv || s); follow(p, { ...x, m }); p.make(m); last = [(x.mv || s).slice(0, 2), (x.mv || s).slice(2, 4)]; } else if (s.spy) hide(p, 0, sq(s.spy)); }
    p.log.length = p.back.length = 0; draw(last); const a = mv.slice(0, 2), b = mv.slice(2, 4), c = side(p.b[sq(a)]) ? 'black' : 'white'; cg.set({ turnColor: c, highlight: { custom: new Map([[a, 'pickme yours']]) }, ...hands(new Map([[a, [b]]]), c) }); if (line) line(Y[1], 'try');
    const my = run; setTimeout(() => { if (my === run && cg.el.isConnected) cg.set({ drawable: { autoShapes: [{ orig: a, dest: b, brush: 'green' }] } }); }, tried ? 600 : 2600);
  }
  async function played() {
    const my = ++run, go = () => my === run && cg.el.isConnected, x = typeof act === 'string' ? {} : act, m = find(p, mv); tried++; clearTimeout(timer); stage.loud(true); follow(p, { ...x, m }); const r = stage.play(p, m, draw, x); if (Y[2]) stage.cinema(sq(mv.slice(2, 4)), Y[2], { good: true, sub: Y[3] }); if (line) line(Y[4], 'done'); if (onTry) onTry(mode, r);
    await wait(Y[2] ? 2300 : 1500); if (!go()) return; for (const s of X.do.slice(Y[0] + 1)) if (typeof s === 'string') { const q = find(p, s); if (q == null) break; stage.play(p, q, draw, {}); await wait(900); if (!go()) return; break; } stage.loud(false); await wait(3200); if (go()) pose();
  }
  if (Y) cg.el.addEventListener('pointerdown', () => { if (on && cg.el.classList.contains('vg') && cg.state && cg.state.viewOnly) pose(); }, true);
  async function loop() {
    const my = ++run, go = () => my === run && cg.el.isConnected; for (let n = 0; ; n++) { if (Y && n) { pose(); return; } p = start(); over = false; draw(null); await wait(900); if (!go()) return;
      if (X.free) { const t0 = performance.now(); for (const [u, ms] of X.do) { await wait(Math.max(0, ms - (performance.now() - t0))); if (!go()) return; const a = sq(u.slice(0, 2)), b = sq(u.slice(2)), c = p.b[a], took = p.b[b]; p.b[a] = 0; p.b[b] = c; draw([u.slice(0, 2), u.slice(2)]); if (took > 0) stage.burst(b, { n: took & (1 << 13) ? 22 : 8, far: 1.4 }); const r = h('b', null, h('i', { style: 'animation-duration:1300ms' })), z = b; r.style.cssText = `left:${(z & 7) * 12.5}%;top:${(7 - (z >> 3)) * 12.5}%`; words.parentNode.append(r); r.className = 'dm-r'; setTimeout(() => r.remove(), 1300); } await wait(1700); if (!go()) return; continue; }
      for (const s of X.do) {
        if (typeof s === 'string' || s.mv) { const x = typeof s === 'string' ? {} : s, m = find(p, x.mv || s); if (m == null) { console.warn('scene', mode, s); break; } follow(p, { ...x, m }); stage.play(p, m, draw, x); await wait(1050); } else if (s.wait) await wait(s.wait); else if (s.say) { say(h('b', null, s.say)); await wait(1100); }
        else if (s.spy) { hide(p, 0, sq(s.spy)); draw(null); stage.shine([sq(s.spy)]); await wait(700); }
        if (!go()) return;
      } await wait(1300); if (!go()) return; } }
  p = start(); draw(null);
  return { cg, play() { if (on) return; on = true; if (Y) return pose(); if (line) line('', ''); if (!calm()) loop(); }, show() { if (!Y || !on) return; loop(); }, stop() { on = false; run++; clearTimeout(timer); words.classList.remove('on'); }, end() { on = false; run++; clearTimeout(timer); if (line) line('', ''); stage.kill(); words.remove(); cg.el.querySelectorAll('.vg-h, .vg-o, .dm-r').forEach(e => e.remove()); cg.el.classList.remove('vg'); cg.wear(() => ''); cg.set({ viewOnly: false, lastMove: undefined, highlight: { custom: new Map() }, drawable: { autoShapes: [], shapes: [] }, movable: { color: undefined, dests: new Map(), events: { after: null } } }); } };
}
