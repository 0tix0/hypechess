// Hypechess — landing page centrepiece: a real bullet game replayed at its real speed beside a
// mechanical tournament clock (AGPL-3.0-or-later). The game: Magnus Carlsen vs Hikaru Nakamura, 1+0,
// chess.com, 21 July 2023 (chess.com/game/live/83706549747). Moves and clock times are from the game record.
import { Chessground } from 'https://cdn.jsdelivr.net/npm/chessground@9.2.1/dist/chessground.min.js';
import { Chess } from '../chesslib.js';
import { s as svg } from '../util.js';

const GAME = { white: 'Carlsen', black: 'Nakamura', base: 60, loser: 'b',
  san: ["e4","g6","Nf3","Bg7","d4","d6","h3","Nf6","Bd3","Nc6","O-O","e5","dxe5","Nxe5","Nxe5","dxe5","Bb5+","c6","Qxd8+","Kxd8","Bd3","Be6","Be3","Kc7","Nd2","h5","Nf3","Nd7","Ng5","Rhe8","Nxe6+","Rxe6","Bc4","Re7","Rfd1","f6","a4","a5","Rd3","Rh8","f3","Bh6","Bf2","Bf8","Rad1","Rhh7","Be1","b6","Bf2","Re8","Kf1","Nc5","Ra3","Ne6","Raa1","h4","c3","Bc5","Be1","Nf4","b4","axb4","cxb4","Bd4","Rac1","Kb7","a5","b5","Bb3","Rc7","Rc2","g5","Rdc1","Rec8","Bd2","c5","Bxf4","gxf4","Be6","Re8","Bd5+","Ka6","bxc5","Rb8","Ke2","b4","Bc4+","Ka7","Bb3","Rb5","a6","Rbxc5","Rxc5","Rxc5","Rxc5","Bxc5","Kd3","Kxa6","Kc4","Kb6","Kd5","Bf2","Ke6","Kc5","Kxf6","Kd4","Bd5","Bg3","Kf5","Be1","Kf6","Bc3","Kg5","Be1","Kf6","Bf2","Kg5","Kc3","Kf5","Bd4","Kg5","Bf2","Kf5","Kd4","Kg5","Bg3","Kf6","Be1","Kf5","Bc3","Kf6","Ke3","Kg5","Be1","Kf5","Kf2","Kxe5","Kxg2","Kxf4","Kxh3","e5","Bg3+","Kf5","Kh2","f4","h3","e6","Bh4","Kg4","Be7","f5","Kg1","Kxh3","Kf2","Kg4","Ke3","Kh5","Kd4","Bb3","Ke5","Kg6","Bd6","Kf7","Kf4","f6","Kf5","e7","Bxe7","fxe7","Ke5","e8=Q+","Kd4","Qe6","Kc3","Qc4+","Kb2","Qxb4"],
  clk: [60.0,60.0,59.5,59.9,59.4,59.6,58.7,59.3,58.5,58.9,58.4,58.6,57.9,58.5,57.1,58.4,56.6,57.8,56.5,57.7,56.2,56.9,55.9,56.5,55.5,56.0,54.8,54.9,54.4,54.5,53.2,54.4,53.1,54.1,52.4,53.7,51.6,52.2,50.3,50.6,47.5,49.8,47.3,47.0,46.8,46.4,45.3,45.2,45.0,44.5,40.0,43.4,38.1,41.9,37.9,40.0,36.9,37.3,36.1,36.5,35.5,34.9,35.4,34.7,34.9,34.2,33.9,33.7,33.7,33.2,33.0,32.8,31.6,32.2,29.5,30.8,28.1,30.7,27.5,30.0,27.0,29.8,26.7,29.0,25.1,28.5,24.4,27.3,23.6,26.4,21.9,25.5,21.3,25.4,20.6,25.3,20.5,24.6,20.4,24.3,19.8,23.8,19.2,23.7,18.8,23.5,17.6,22.0,17.0,21.1,16.5,20.3,16.0,18.6,15.7,18.0,15.1,16.7,14.6,16.0,14.1,15.4,13.3,14.9,12.6,14.1,12.1,13.3,11.7,12.4,11.4,11.2,10.5,10.9,9.7,9.0,9.1,8.8,9.0,8.5,8.7,8.1,7.9,6.0,7.6,4.5,7.0,4.4,6.4,3.5,6.1,3.4,5.3,3.2,5.2,3.0,4.7,2.7,4.2,2.4,4.1,1.9,3.6,1.2,2.9,1.1,2.8,1.0,1.9,0.9,1.8,0.8,1.7,0.7,1.3,0.6,1.2] };

let run = 0, raf = 0, timer = 0, cg = null;
export function cleanup() { run++; cancelAnimationFrame(raf); clearTimeout(timer); if (cg) { cg.destroy(); cg = null; } }

// ---------- the clock: walnut case, two ivory dials, push buttons and red flags ----------
function dial(cx, label) {
  const g = svg('g', { class: 'mc-dial' });
  g.append(svg('circle', { cx, cy: 128, r: 64, class: 'mc-bezel' }), svg('circle', { cx, cy: 128, r: 57, class: 'mc-face' }));
  for (let i = 0; i < 60; i++) {
    const a = i * 6 * Math.PI / 180, big = i % 5 === 0, r1 = big ? 46 : 51, r2 = 54;
    g.append(svg('line', { x1: cx + r1 * Math.sin(a), y1: 128 - r1 * Math.cos(a), x2: cx + r2 * Math.sin(a), y2: 128 - r2 * Math.cos(a), class: big ? 'mc-tick big' : 'mc-tick' }));
  }
  g.append(svg('text', { x: cx, y: 160, class: 'mc-brand' }, label));
  // the flag sits at twelve; the minute hand lifts it in the last minute and it drops at 0:00
  const flag = svg('g', { class: 'mc-flag', transform: `rotate(0 ${cx + 4} 76)` }, svg('path', { d: `M${cx + 4} 76 L${cx + 4} 60 L${cx + 15} 64 L${cx + 4} 68 Z` }));
  const min = svg('line', { x1: cx, y1: 128, x2: cx, y2: 84, class: 'mc-min' });
  const sec = svg('line', { x1: cx, y1: 138, x2: cx, y2: 78, class: 'mc-sec' });
  g.append(flag, min, sec, svg('circle', { cx, cy: 128, r: 3.5, class: 'mc-hub' }));
  return { g, flag, min, sec, cx };
}
function buildClock(host) {
  const root = svg('svg', { viewBox: '0 0 380 230', class: 'mc', role: 'img', 'aria-label': 'A tournament chess clock counting down' });
  const btn = x => svg('g', { class: 'mc-btn' }, svg('rect', { x, y: 12, width: 64, height: 34, rx: 6, class: 'mc-plunger' }), svg('rect', { x: x + 4, y: 14, width: 56, height: 5, rx: 2.5, class: 'mc-cap' }));
  const btnL = btn(78), btnR = btn(238);
  root.append(btnL, btnR,
    svg('path', { d: 'M24 52 Q24 40 38 40 L342 40 Q356 40 356 52 L366 208 Q366 220 352 220 L28 220 Q14 220 14 208 Z', class: 'mc-case' }),
    svg('path', { d: 'M24 52 Q24 40 38 40 L342 40 Q356 40 356 52 L358 70 L22 70 Z', class: 'mc-top' }));
  const L = dial(110, 'WHITE'), R = dial(270, 'BLACK');
  root.append(L.g, R.g);
  const nameL = svg('text', { x: 110, y: 210, class: 'mc-name' }, GAME.white), nameR = svg('text', { x: 270, y: 210, class: 'mc-name' }, GAME.black);
  root.append(nameL, nameR);
  host.replaceChildren(root);
  return { L, R, btnL, btnR };
}
function setHands(d, left) {
  // dial shows minutes to twelve (the flag): minute hand at 60 - left/60 minutes, seconds hand sweeps
  const used = GAME.base - left, minA = (354 + used / 60 * 6) % 360, secA = (used % 60) * 6;
  d.min.setAttribute('transform', `rotate(${minA} ${d.cx} 128)`);
  d.sec.setAttribute('transform', `rotate(${secA} ${d.cx} 128)`);
  // the minute hand lifts the flag during the last 10 seconds of the minute
  const lift = left < 10 ? Math.min(28, (10 - left) * 2.8) : 0;
  d.flag.setAttribute('transform', `rotate(${-lift} ${d.cx + 4} 76)`);
}
const fmt = v => v >= 10 ? `0:${String(Math.floor(v)).padStart(2, '0')}` : `0:0${Math.max(0, v).toFixed(1)}`;

export async function mount(root) {
  cleanup(); const me = ++run;
  const boardEl = root.querySelector('#lp-board'), clockEl = root.querySelector('#lp-clock'), cap = root.querySelector('#lp-status');
  if (!boardEl || !clockEl) return;
  const times = { w: root.querySelector('#lp-tw'), b: root.querySelector('#lp-tb') };
  boardEl.replaceChildren(); boardEl.classList.add('live');
  cg = Chessground(boardEl, { viewOnly: true, coordinates: false, animation: { enabled: true, duration: 90 }, highlight: { lastMove: true, check: true } });
  const C = buildClock(clockEl);
  const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const loop = () => {
    if (me !== run) return;
    const ch = new Chess(); cg.set({ fen: ch.fen(), lastMove: undefined, check: false });
    const left = { w: GAME.base, b: GAME.base }; let ply = 0, turn = 'w', since = performance.now();
    C.L.flag.classList.remove('down'); C.R.flag.classList.remove('down');
    if (cap) cap.textContent = 'Live replay at real speed';
    const draw = () => {
      if (me !== run) return;
      const t = (performance.now() - since) / 1000;
      const cur = { ...left }; cur[turn] = Math.max(0, left[turn] - t);
      setHands(C.L, cur.w); setHands(C.R, cur.b);
      C.btnL.classList.toggle('down', turn === 'b'); C.btnR.classList.toggle('down', turn === 'w');
      times.w && (times.w.textContent = fmt(cur.w)); times.b && (times.b.textContent = fmt(cur.b));
      times.w && times.w.classList.toggle('on', turn === 'w'); times.b && times.b.classList.toggle('on', turn === 'b');
      if (ply >= GAME.san.length && cur[turn] <= 0) return finish();
      raf = requestAnimationFrame(draw);
    };
    const next = () => {
      if (me !== run || ply >= GAME.san.length) return;
      const before = ply >= 2 ? GAME.clk[ply - 2] : GAME.base, after = GAME.clk[ply], think = Math.max(0.05, before - after);
      timer = setTimeout(() => {
        if (me !== run) return;
        const mv = ch.move(GAME.san[ply]); left[turn] = after; ply++; turn = turn === 'w' ? 'b' : 'w'; since = performance.now();
        cg.set({ fen: ch.fen(), lastMove: [mv.from, mv.to], turnColor: turn === 'w' ? 'white' : 'black', check: ch.inCheck() ? (turn === 'w' ? 'white' : 'black') : false });
        next();
      }, (left[turn] - after) * 1000);
    };
    const finish = () => {
      (GAME.loser === 'w' ? C.L : C.R).flag.classList.add('down');
      if (cap) cap.textContent = `${GAME.loser === 'w' ? GAME.white : GAME.black}'s flag fell. ${GAME.loser === 'w' ? GAME.black : GAME.white} wins on time.`;
      timer = setTimeout(loop, 6000);
    };
    if (reduce) { for (const m of GAME.san) ch.move(m); cg.set({ fen: ch.fen() }); left.w = GAME.clk.at(-1); left.b = 0; setHands(C.L, left.w); setHands(C.R, 0); C.R.flag.classList.add('down'); if (cap) cap.textContent = 'Final position: Nakamura lost on time.'; return; }
    next(); draw();
  };
  loop();
}
