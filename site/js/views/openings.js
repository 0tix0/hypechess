// hypechess — your opening tree from your own games, and the shell speedrun (AGPL-3.0-or-later)
import { h, fx, fint, kv, rnd } from '../util.js';
import { S, view, key } from '../data.js';
import { Chess, START } from '../chesslib.js';
import { makeBoard, Clock, Live, col } from '../board.js';
import { Eng } from '../engine.js';
import { own } from '../stats.js';

const fkey = fen => fen.split(' ').slice(0, 2).join(' ');
let tree = null, tv = null, game = null;
function buildTree() {
  const G = view(); if (tv === G) return tree; tv = G;
  const T = new Map(); // fenkey -> Map(san -> {n, s, clk, c})
  for (const g of G) {
    if (g.init) continue; const ch = new Chess(); const base = +String(g.tc).split('+')[0] || 30;
    for (let i = 0; i < Math.min(g.san.length, 24); i++) {
      const k = fkey(ch.fen()); let mv; try { mv = ch.move(g.san[i]); } catch (e) { break; }
      let row = T.get(k); if (!row) T.set(k, row = new Map());
      const e = row.get(mv.san) || { n: 0, s: 0, spent: 0, sn: 0, uci: mv.from + mv.to + (mv.promotion || ''), mine: 0 };
      e.n++; e.s += g.s; const mine = (i % 2 === 0) === (g.c === 'w'); if (mine) e.mine++;
      const prev = i >= 2 ? g.clk[i - 2] : base; if (g.clk[i] != null && prev != null) { e.spent += prev - g.clk[i]; e.sn++; }
      row.set(mv.san, e);
    }
  }
  tree = T; return T;
}
export async function render(root, mode = 'tree') {
  if (game) game.kill();
  const tabs = h('div', { class: 'tabs' }, h('a', { href: '#/openings/tree', class: mode === 'tree' ? 'active' : '' }, 'Your opening tree'), h('a', { href: '#/openings/drill', class: mode === 'drill' ? 'active' : '' }, 'Shell speedrun'));
  const boardEl = h('div', { class: 'cg-board-el' });
  const side = h('div', { class: 'box side' });
  const top = h('div', { class: 'clock-row' }, h('span', { class: 'who' }, 'Opponent'), h('span', { class: 'clock' }, '—'));
  const bot = h('div', { class: 'clock-row' }, h('span', { class: 'who' }, 'You'), h('span', { class: 'clock' }, '—'));
  root.replaceChildren(h('div', { class: 'page' }, tabs, h('div', { class: 'play-grid' }, h('div', null, mode === 'drill' ? top : null, h('div', { class: 'board-wrap' }, boardEl), mode === 'drill' ? bot : null), side)));
  const cg = makeBoard(boardEl);
  const T = buildTree();
  if (mode === 'tree') explorer(side, cg, T); else drill(side, cg, T, new Clock(bot.querySelector('.clock'), top.querySelector('.clock')));
}
function explorer(side, cg, T) {
  let ch = new Chess(); const path = [];
  const draw = () => {
    const fen = ch.fen(); const row = T.get(fkey(fen));
    const last = ch.history({ verbose: true }).at(-1);
    cg.set({ fen, turnColor: col(ch.turn()), lastMove: last ? [last.from, last.to] : undefined, viewOnly: false, movable: { color: col(ch.turn()), dests: destsOf(ch), events: { after: (o, d) => { try { ch.move({ from: o, to: d, promotion: 'q' }); } catch (e) {} draw(); } } }, premovable: { enabled: false },
      drawable: { autoShapes: row ? [...row.values()].sort((a, b) => b.n - a.n).slice(0, 4).map((e, i) => ({ orig: e.uci.slice(0, 2), dest: e.uci.slice(2, 4), brush: i === 0 ? 'blue' : 'paleBlue' })) : [] } });
    const rows = row ? [...row.entries()].sort((a, b) => b[1].n - a[1].n) : [];
    const total = rows.reduce((a, [, e]) => a + e.n, 0);
    side.replaceChildren(h('h2', null, 'Your opening tree'),
      h('p', { class: 'muted small' }, `Built from your ${fint(view().length)} games in this time control. Your score after each move, how often it was played, and the average seconds it took.`),
      h('div', { class: 'row' }, h('button', { class: 'button button-empty', onclick: () => { ch = new Chess(); draw(); } }, 'Start'), h('button', { class: 'button button-empty', onclick: () => { ch.undo(); draw(); } }, 'Back'), h('button', { class: 'button button-empty', onclick: () => cg.toggleOrientation() }, 'Flip')),
      h('p', { class: 'pgnline' }, ch.history().map((m, i) => (i % 2 ? '' : (i / 2 + 1) + '. ') + m).join(' ') || 'Start position'),
      rows.length ? h('table', { class: 'slist explorer' }, h('thead', null, h('tr', null, h('th', null, 'Move'), h('th', { class: 'num' }, 'Games'), h('th', { class: 'num' }, 'Your score'), h('th', { class: 'num' }, 'Avg time'), h('th', null, ''))),
        h('tbody', null, ...rows.map(([san, e]) => h('tr', { class: 'clickable', onclick: () => { ch.move(san); draw(); } }, h('td', null, h('b', null, san)), h('td', { class: 'num' }, `${e.n} (${Math.round(100 * e.n / total)}%)`),
          h('td', { class: 'num ' + (e.s / e.n >= 0.55 ? 'good' : e.s / e.n < 0.42 ? 'bad' : '') }, Math.round(100 * e.s / e.n) + '%'), h('td', { class: 'num' }, e.sn ? fx(e.spent / e.sn, 2) + 's' : '—'),
          h('td', null, h('div', { class: 'wbar' }, h('i', { style: { width: Math.round(100 * e.s / e.n) + '%' } }))))))) : h('p', { class: 'muted' }, 'No games reached this position.'));
  };
  draw();
}
function destsOf(ch) { const m = new Map(); for (const mv of ch.moves({ verbose: true })) { if (!m.has(mv.from)) m.set(mv.from, []); m.get(mv.from).push(mv.to); } return m; }

const SHELL = { w: ['g3', 'Bg2', 'e3', 'Ne2', 'O-O', 'd3'], b: ['b6', 'Bb7', 'e6', 'Nf6|Ne7', 'Be7', 'O-O'] };
async function drill(side, cg, T, clock) {
  Eng.init();
  const k = 'shell:' + key(); let st = await kv.get(k, { runs: 0, pass: 0, best: null, hist: [] });
  const colorSel = h('select', { class: 'select' }, h('option', { value: 'w' }, 'White'), h('option', { value: 'b' }, 'Black'));
  const go = h('button', { class: 'button' }, 'Start'); const fb = h('p', { class: 'fb' }); const chips = h('div', { class: 'chips' }); const res = h('div');
  const edit = h('input', { class: 'input', value: (await kv.get('shellmoves:' + key(), SHELL)).w.join(' ') });
  let shells = await kv.get('shellmoves:' + key(), SHELL);
  const showChips = (played = []) => { const c = colorSel.value; chips.replaceChildren(...shells[c].map(m => h('span', { class: 'chip' + (m.split('|').some(x => played.includes(x)) ? ' on' : '') }, m.replace('|', ' / ')))); edit.value = shells[c].join(' '); };
  const showRes = () => res.replaceChildren(h('div', { class: 'kpis small' }, h('div', { class: 'kpi' }, h('strong', null, `${st.pass}/${st.runs}`), h('span', null, 'Passed runs')), h('div', { class: 'kpi' }, h('strong', null, st.best != null ? fx(st.best) + 's' : '—'), h('span', null, 'Best clock @10'))),
    st.hist.length ? h('p', { class: 'muted small' }, 'Last runs: ' + st.hist.slice(-10).map(x => fx(x, 1)).join(' · ')) : '');
  edit.onchange = async () => { shells[colorSel.value] = edit.value.trim().split(/\s+/); await kv.set('shellmoves:' + key(), shells); showChips(); };
  colorSel.onchange = () => { showChips(); cg.set({ orientation: col(colorSel.value) }); };
  side.replaceChildren(h('h2', null, 'Shell speedrun'), h('p', null, 'Play your setup to move 10 on a 30-second clock. The opponent plays what your real opponents played most in each position. Pass: 26s+ at move 10 and no material dropped.'),
    h('div', { class: 'row' }, colorSel, go), chips, h('label', { class: 'muted small' }, 'Your shell (edit to change): ', edit), fb, res);
  showChips(); showRes();
  cg.set({ fen: START, orientation: 'white', movable: { color: undefined } }); clock.setup(30, 30);
  go.onclick = () => {
    if (game) game.kill(); const me = colorSel.value; const played = []; let lastEval = 0, dropped = null; showChips(played); fb.className = 'fb'; fb.textContent = 'Go.';
    game = new Live({ cg, clock, fen: START, me, myTime: 30, opTime: 30,
      pick: async ch => {
        const row = T.get(fkey(ch.fen()));
        if (row && row.size) { const opts = [...row.values()]; const tot = opts.reduce((a, e) => a + e.n, 0); let r = Math.random() * tot; for (const e of opts) { r -= e.n; if (r <= 0) return { from: e.uci.slice(0, 2), to: e.uci.slice(2, 4), promotion: e.uci[4] || 'q' }; } }
        const r = await Eng.go(ch.fen(), { movetime: 60 }, 3); const pv = Object.values(r.pvs); const m = pv.length ? rnd(pv).move : r.best; return m ? { from: m.slice(0, 2), to: m.slice(2, 4), promotion: 'q' } : null;
      },
      delay: () => 150 + Math.random() * 400,
      afterMine: (mv, pre, gm) => {
        played.push(mv.san.replace(/[+#]/g, '')); showChips(played);
        if (gm.moves === 10) { gm.c10 = clock.t.me; gm.finish('done', ''); return; }
        Eng.go(gm.ch.fen(), { movetime: 60 }).then(r => { const sc = r.top ? -(r.top.cp ?? (r.top.mate > 0 ? 1000 : -1000)) : null; if (sc != null && dropped == null && lastEval - sc >= 180 && sc < 150) { dropped = gm.moves; fb.textContent = `Move ${gm.moves} (${mv.san}${pre ? ', premoved' : ''}) dropped material.`; fb.className = 'fb bad'; } if (sc != null) lastEval = sc; });
      },
      onEnd: async (r, why, gm) => {
        if (r !== 'done') { fb.className = 'fb bad'; fb.textContent = 'Ended before move 10: ' + why; st.runs++; await kv.set(k, st); showRes(); return; }
        const c10 = +gm.c10.toFixed(1); const pass = c10 >= 26 && dropped == null;
        st.runs++; if (pass) st.pass++; if (dropped == null && (st.best == null || c10 > st.best)) st.best = c10; st.hist.push(c10); await kv.set(k, st); showRes();
        fb.className = 'fb ' + (pass ? 'good' : 'bad'); fb.textContent = pass ? `Pass: ${c10}s at move 10.` : dropped != null ? `Dropped material at move ${dropped}.` : `${c10}s at move 10. Premove more of the shell.`;
        go.textContent = 'Again';
      } });
    game.begin();
  };
}
export function cleanup() { if (game) game.kill(); }
