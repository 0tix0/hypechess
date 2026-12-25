// Hypechess — the board beside the settings. It is a real 30-second game against a very simple opponent, so a change can be felt and not only seen (AGPL-3.0-or-later)
import { h } from './util.js';
import { Round } from './round.js';
import { Live, col } from './board.js';
import { Chess, dests } from './chesslib.js';
import { nameOf } from './data.js';
import { myId } from './who.js';
import { ME } from './account.js';

const FEN = 'r1bqkb1r/pppp1ppp/2n2n2/4p3/2B1P3/5N2/PPPP1PPP/RNBQK2R w KQkq - 4 4', VAL = { p: 1, n: 3, b: 3, r: 5, q: 9, k: 0 };
// takes what hangs, keeps its own pieces most of the time, answers at once
function simple(ch) {
  const foe = ch.turn() === 'w' ? 'b' : 'w'; let best = null, top = -99;
  for (const m of ch.moves({ verbose: true })) { ch.move(m); const v = (m.captured ? VAL[m.captured] : 0) - (ch.isAttacked(m.to, foe) ? VAL[m.piece] * .9 : 0) + (ch.isCheckmate() ? 50 : 0) + Math.random() * 1.6; ch.undo(); if (v > top) { top = v; best = m; } } return best;
}
export function tryBoard(root) {
  let ui, live = null, timer = 0, dead = false, demo = null; const say = h('p', { class: 'try-s' });
  function idle() {
    if (dead) return; clearTimeout(timer); if (live) live.kill(); live = null; const ch = new Chess(FEN), { cg, clock } = ui; clock.setup(30, 30);
    cg.set({ fen: FEN, orientation: 'white', turnColor: 'white', lastMove: ['b8', 'c6'], check: false, selected: undefined, viewOnly: false, movable: { free: false, color: 'white', dests: dests(ch) }, drawable: { enabled: true, visible: true, shapes: [], autoShapes: [] }, highlight: { custom: new Map() } }); ui.result('', ''); if (demo) show(demo);
  }
  // the clock starts when you touch the board
  function begin() {
    if (live || dead) return; demo = null; ui.cg.set({ highlight: { custom: new Map() }, selected: undefined }); say.textContent = 'Thirty seconds, for real. Premoves work too.';
    live = new Live({ cg: ui.cg, clock: ui.clock, fen: FEN, me: 'w', myTime: 30, opTime: 30, pick: async ch => simple(ch), delay: () => 220 + Math.random() * 700, onMove: g => { ui.start = FEN; const f = g.ch.fen(); ui.list = [{ fen: f, last: [] }]; ui.at = 1; ui.material(); }, onEnd: () => { timer = setTimeout(idle, 2100); } }); live.begin();
  }
  function build() {
    if (live) live.kill(); live = null; ui = Round(root, { orientation: 'w', still: true }); ui.root.classList.add('set-try'); ui.root.append(say); say.textContent = 'A real board. Play a move to try it.';
    const u = ME.user; ui.players({ name: 'Opponent', bot: true }, { name: u && !u.guest ? u.name : nameOf(myId()) || 'You' }); ui.reset(FEN, []); ui.boardEl.addEventListener('pointerdown', begin, { capture: true }); idle();
  }
  // what a setting is about, shown on the board while nobody plays
  function show(k) {
    demo = k; if (live) return; const c = new Map(); if (k === 'pre') for (const s of ['f3', 'g5']) c.set(s, 'pre'); ui.cg.set({ highlight: { custom: c }, selected: k === 'dots' ? 'f3' : undefined }); ui.clock.t = k === 'low' ? { me: 4.7, op: 12.4 } : { me: 30, op: 30 }; ui.clock.t0me = 30; ui.clock.draw();
  }
  build(); return { show, idle, build, get cg() { return ui.cg; }, get ui() { return ui; }, kill() { dead = true; clearTimeout(timer); if (live) live.kill(); } };
}
