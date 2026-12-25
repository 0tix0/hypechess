// Hypechess — a mode shown on a board: a short scene from a real game of it, again and again until you play (AGPL-3.0-or-later)
import { h } from './util.js';
import { makeBoard, col } from './board.js';
import { Stage, fen, sign } from './stage.js';
import { from, find, begin, take, Pos, sq, at, look, side, man, CARDS, KINDS } from './shared/variant.js';
import { army } from './shared/table.js';
import { calm } from './feel.js';
import { art } from './vargame.js';

// at: where it starts · n: how many half-moves have been played · do: what happens, one after the other
//   'e2e4' a move · { say } a few words · { card, t } a power is taken · { spy } this one of theirs is ours · { no } the last move is refused · { both } two at once · { deal } a new army
const SCENE = {
  'powers': { at: 'r4rk1/pp3ppp/3b4/4N3/8/2P5/PP3PPP/R3R1K1 w', do: [{ card: 'walking-knights', t: 0 }, 'e5d6', { card: 'jumping-rooks', t: 1 }, 'a8c7', 'd6c7', { card: 'jumping-king', t: 0 }] },
  'falling-board': { at: 'r3r3/1pp2k1p/5p2/3q4/3N4/2P3Q1/P4P1P/4R1K1 w', n: 18, do: ['g1g2', { say: 'One move left' }, 'd5a2', { wait: 1500 }, 'g3c7', { wait: 900 }] },
  'traitor': { at: 'r1bqkb1r/pppp1ppp/2n2n2/4p3/2B1P3/3P1N2/PPP2PPP/RNBQK2R b', n: 11, do: [{ spy: 'c6', t: 0 }, 'f8c5', { say: 'Your traitor: the knight' }, 'c6d8', { wait: 900 }, 'e8d8'] },
  'say-no': { at: 'r1bqk2r/pppp1ppp/2n2n2/2b1p1N1/2B1P3/8/PPPP1PPP/RNBQK2R w', do: ['g5f7', { no: 1 }, 'c4f7', 'e8e7', { wait: 700 }] },
  'recruit': { at: 'r1bqkb1r/ppp2ppp/2n2n2/3p4/8/3Q4/PPP2PPP/RNB1KBNR w', do: ['d3b5', { wait: 700 }, 'a7a6', { wait: 700 }, 'g1f3', { wait: 600 }] },
  'level-up': { at: '2r3k1/pp2bppp/8/3n4/8/8/PPP2PPP/3R2K1 w', do: ['d1d5', { wait: 500 }, 'a7a6', 'd5e7', { wait: 500 }, 'c8c2', 'e7g8', { wait: 800 }] },
  'no-turns': { at: 'r1bqk1nr/pppp1ppp/2n5/2b1p3/2B1P3/5N2/PPPP1PPP/RNBQK2R w', free: true, do: [['f3g5', 0], ['d8g5', 380], ['b1c3', 520], ['c4f7', 760], ['g8f6', 900], ['f7e8', 1500]] },
  'random-army': { at: 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w', do: [{ deal: 'nqbrkqnr' }, { wait: 1200 }, { deal: 'bbnkrnqb' }, { wait: 1200 }, { deal: 'rnrqknbn' }, { wait: 1200 }] },
  'time-thief': { at: 'r2qkbnr/ppp2ppp/2np4/4p3/2B1P1b1/2N2N2/PPPP1PPP/R1BQK2R w', do: ['f3e5', { steal: 1 }, 'g4d1', { steal: 9 }, 'c4f7', { steal: 1 }, 'e8e7', 'c3d5', { wait: 700 }] },
};
export function Demo(el, mode, { board = null } = {}) {
  const X = SCENE[mode], cg = board || makeBoard(el, { viewOnly: true, coordinates: false, drawable: { enabled: false, visible: true, autoShapes: [], shapes: [] } }), stage = Stage(cg, { quiet: true }); let p = null, run = 0, timer = 0, on = false; const words = h('div', { class: 'dm-w', 'aria-hidden': 'true' }); cg.el.append(words);
  const start = () => { const q = from(X.at, mode, { n: X.n || 0 }); return q; }, draw = l => { cg.set({ fen: fen(p), lastMove: l || undefined, check: false, turnColor: col(p.t ? 'b' : 'w'), viewOnly: true, orientation: 'white', movable: { color: undefined, dests: new Map() }, drawable: { autoShapes: [], shapes: [] } }); stage.dress(p, { me: 0 }); };
  const say = (k, ms = 1300) => { words.replaceChildren(k); words.classList.add('on'); const my = run; setTimeout(() => { if (my === run) words.classList.remove('on'); }, ms); };
  const wait = ms => new Promise(r => { timer = setTimeout(r, ms); });
  async function loop() {
    const my = ++run, go = () => my === run && cg.el.isConnected; for (;;) { p = start(); let last = null, kept = null; draw(null); await wait(900); if (!go()) return;
      if (X.free) { const t0 = performance.now(); for (const [u, ms] of X.do) { await wait(Math.max(0, ms - (performance.now() - t0))); if (!go()) return; const a = sq(u.slice(0, 2)), b = sq(u.slice(2)), c = p.b[a], took = p.b[b]; p.b[a] = 0; p.b[b] = c; draw([u.slice(0, 2), u.slice(2)]); if (took > 0) stage.burst(b, { n: took & (1 << 13) ? 22 : 8, far: 1.4 }); const r = h('b', null, h('i', { style: 'animation-duration:1300ms' })), z = b; r.style.cssText = `left:${(z & 7) * 12.5}%;top:${(7 - (z >> 3)) * 12.5}%`; words.parentNode.append(r); r.className = 'dm-r'; setTimeout(() => r.remove(), 1300); } await wait(1700); if (!go()) return; continue; }
      for (const s of X.do) {
        if (typeof s === 'string') { const m = find(p, s); if (m == null) { console.warn('scene', mode, s); break; } kept = p.save(); last = m; stage.play(p, m, draw); await wait(1050); } else if (s.wait) await wait(s.wait); else if (s.say) { say(h('b', null, s.say)); await wait(1000); }
        else if (s.card) { const t0 = p.t; take(p, s.t, s.card, () => .5); p.t = t0; draw(null); const L = []; for (let i = 0; i < 64; i++) if (p.b[i] > 0 && side(p.b[i]) === s.t && CARDS[s.card].g && look(p.b[i]) === CARDS[s.card].g[0]) L.push(i); say(h('span', { class: 'dm-c' }, art(s.card, s.t ? 'b' : 'w'), h('b', null, CARDS[s.card].name)), 1500); await wait(420); if (!go()) return; stage.shine(L); await wait(1150); }
        else if (s.spy) { p.spy[s.t] = sq(s.spy); draw(null); stage.shine([sq(s.spy)]); await wait(1100); }
        else if (s.no) { p = new Pos({ ...kept, ban: [last], no: [3, 2] }); stage.no(p, last, l => draw(null)); await wait(1500); }
        else if (s.steal) say(h('b', { class: 'n gold' }, `+${s.steal} s`), 800);
        else if (s.deal) { const q = new Pos(begin(mode, { army: [...s.deal] })); p = q; draw(null); stage.land([...Array(8).keys()].flatMap(x => [x, 56 + x])); await wait(500); }
        if (!go()) return;
      } await wait(1300); if (!go()) return; } }
  p = start(); draw(null);
  return { cg, play() { if (on) return; on = true; if (calm()) return; loop(); }, stop() { on = false; run++; clearTimeout(timer); words.classList.remove('on'); }, end() { on = false; run++; clearTimeout(timer); stage.kill(); words.remove(); cg.el.querySelectorAll('.vg-h, .vg-o, .dm-r').forEach(e => e.remove()); cg.el.classList.remove('vg'); cg.wear(() => ''); cg.set({ viewOnly: false, lastMove: undefined }); } };
}
