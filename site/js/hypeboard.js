// Hypechess board: our own, written from scratch (AGPL-3.0-or-later)
// Made for speed first: pieces are placed in per cent, so nothing is measured or redrawn when the page changes size; one element per piece,
// moved with transform only; a position is drawn by comparing it with what is on screen and touching just the difference.
//
// Premoves work like chess.com's: queue as many as you like. Each one is shown at once, the pieces stand where they will be, the squares
// turn red, and the next one starts from there. When the opponent moves, the first is played if it is legal; if it isn't, all of them go.
// Right click cancels them.
const FILES = 'abcdefgh', NAME = { p: 'pawn', n: 'knight', b: 'bishop', r: 'rook', q: 'queen', k: 'king' };
const other = c => (c === 'white' ? 'black' : 'white'), colour = p => (p[0] === 'w' ? 'white' : 'black');
const X = s => FILES.indexOf(s[0]), Y = s => +s[1] - 1, SQ = (x, y) => FILES[x] + (y + 1), on = (x, y) => x >= 0 && x < 8 && y >= 0 && y < 8;
const el = (tag, cls, parent) => { const e = document.createElement(tag); e.className = cls; if (parent) parent.append(e); return e; };
const BRUSH = { green: '#3fa66b', red: '#e0553f', blue: '#3b87d9', paleBlue: '#3b87d980', yellow: '#f0a92e', orange: 'var(--arrow, #f59a23)', fear: '#ff5a3ccc' };
const EMPTY = new Map();

export function read(fen) { // 'rnbq…' -> Map(square -> 'wK')
  const m = new Map(); let x = 0, y = 7;
  for (const c of fen.split(' ')[0]) { if (c === '/') { x = 0; y--; } else if (c > '0' && c < '9') x += +c; else { const u = c.toUpperCase(); m.set(SQ(x, y), (c === u ? 'w' : 'b') + u); x++; } }
  return m;
}
// put a piece from one square to another on a position, with castling, en passant and queening
function step(pos, from, to) {
  const p = pos.get(from); if (!p) return; const dx = X(to) - X(from), home = p[0] === 'w' ? '1' : '8'; pos.delete(from);
  if (p[1] === 'K' && from === 'e' + home && Math.abs(dx) === 2 && to[1] === home) { const a = dx > 0 ? 'h' : 'a', r = pos.get(a + home); if (r === p[0] + 'R') { pos.delete(a + home); pos.set((dx > 0 ? 'f' : 'd') + home, r); } }
  if (p[1] === 'P' && dx && !pos.has(to)) { const s = to[0] + from[1], q = pos.get(s); if (q && q[1] === 'P' && q[0] !== p[0]) pos.delete(s); }
  pos.set(to, p[1] === 'P' && (to[1] === '8' || to[1] === '1') ? p[0] + 'Q' : p);
}
// squares a piece could go to later, whatever stands in the way now: lines may open and your own piece may have been taken
const LINES = { R: [[1, 0], [-1, 0], [0, 1], [0, -1]], B: [[1, 1], [1, -1], [-1, 1], [-1, -1]] }, HOPS = [[1, 2], [2, 1], [-1, 2], [-2, 1], [1, -2], [2, -1], [-1, -2], [-2, -1]];
export function ahead(pos, from) {
  const p = pos.get(from), x = X(from), y = Y(from), out = [], add = (a, b) => on(a, b) && out.push(SQ(a, b)); if (!p) return out;
  const k = p[1], w = p[0] === 'w';
  if (k === 'P') { const d = w ? 1 : -1; add(x, y + d); if (y === (w ? 1 : 6)) add(x, y + 2 * d); add(x - 1, y + d); add(x + 1, y + d); }
  else if (k === 'N') HOPS.forEach(([a, b]) => add(x + a, y + b));
  else if (k === 'K') { for (let a = -1; a < 2; a++) for (let b = -1; b < 2; b++) if (a || b) add(x + a, y + b); const h = w ? '1' : '8'; if (from === 'e' + h) { if (pos.get('h' + h) === p[0] + 'R') out.push('g' + h); if (pos.get('a' + h) === p[0] + 'R') out.push('c' + h); } }
  else for (const [a, b] of k === 'Q' ? [...LINES.R, ...LINES.B] : LINES[k]) for (let i = 1; i < 8 && on(x + a * i, y + b * i); i++) add(x + a * i, y + b * i);
  return out;
}

export function Board(root, config = {}) {
  const S = { orientation: 'white', turnColor: 'white', check: false, lastMove: undefined, selected: undefined, viewOnly: false, coordinates: true,
    animation: { enabled: true, duration: 120 }, highlight: { lastMove: true, check: true, custom: EMPTY }, movable: { free: false, color: undefined, dests: EMPTY, showDests: true, events: {} },
    premovable: { enabled: true, showDests: true }, hands: 'both', premax: 99, drawable: { enabled: true, shapes: [], autoShapes: [] }, events: {} };
  let pos = read('rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR'), fen = '', queue = [], shown = pos, drag = null, draw = null, fallen = null, hover = '', marksKey = '', shapeKey = '', still = false;
  root.replaceChildren(); root.classList.add('hb');
  const bg = el('div', 'hb-bg', root), marks = el('div', 'hb-marks', root), coords = el('div', 'hb-xy', root), men = el('div', 'hb-men', root);
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg'); svg.setAttribute('viewBox', '0 0 800 800'); svg.setAttribute('class', 'hb-ink'); root.append(svg);
  const alive = new Map(); // square -> piece element on screen

  // ---------- where things are ----------
  const cx = s => (S.orientation === 'white' ? X(s) : 7 - X(s)), cy = s => (S.orientation === 'white' ? 7 - Y(s) : Y(s));
  const spot = s => `translate(${cx(s) * 100}%,${cy(s) * 100}%)`;
  const under = (b, x, y) => { const a = Math.floor((x - b.left) / b.width * 8), c = Math.floor((y - b.top) / b.height * 8); return on(a, c) ? (S.orientation === 'white' ? SQ(a, 7 - c) : SQ(7 - a, c)) : null; };

  // ---------- drawing ----------
  function pieces(quiet) {
    const next = queue.length ? new Map(pos) : pos; for (const [a, b] of queue) step(next, a, b);
    const want = [], spare = []; shown = next;
    for (const [s, p] of next) { const e = alive.get(s); if (!e || e.p !== p) want.push([s, p]); }
    for (const [s, e] of alive) if (next.get(s) !== e.p) { spare.push([s, e]); alive.delete(s); }
    const ms = quiet || still || !S.animation.enabled ? 0 : S.animation.duration, plan = [];
    // a piece that changed sides where it stands keeps its element (the modes turn it over)
    for (const w of want) { const i = spare.findIndex(([s, e]) => e && s === w[0] && e.p[1] === w[1][1] && e.p[0] !== w[1][0]); if (i >= 0) { const e = spare[i][1]; e.p = w[1]; e.className = 'hbp ' + w[1]; alive.set(w[0], e); spare[i] = [spare[i][0], null]; w.done = true; } }
    // the same piece on another square has moved; take the nearest one
    for (const w of want) { if (w.done) continue; let best = -1, d = 99; spare.forEach(([s, e], i) => { if (!e || e.p !== w[1]) return; const n = Math.max(Math.abs(X(s) - X(w[0])), Math.abs(Y(s) - Y(w[0]))); if (n < d) { d = n; best = i; } }); if (best >= 0) { plan.push([w, spare[best][1]]); spare[best] = [spare[best][0], null]; } else plan.push([w, null]); }
    // a pawn that became a queen (or back) keeps its element, so it slides too
    for (const q of plan) if (!q[1]) { const i = spare.findIndex(([, e]) => e && e.p[0] === q[0][1][0] && (e.p[1] === 'P' || q[0][1][1] === 'P') && spare.length <= 3); if (i >= 0) { q[1] = spare[i][1]; spare[i] = [spare[i][0], null]; } }
    const slide = ms && plan.filter(q => q[1]).length <= 4 ? ms : 0; // a whole new position just appears
    for (const [[s, p], had] of plan) {
      const e = had || el('i', '', men); if (e.p !== p) { e.p = p; e.className = 'hbp ' + p; }
      alive.set(s, e); if (drag && drag.e === e) { drag.moved = true; continue; }
      e.style.transition = had && slide ? `transform ${slide}ms cubic-bezier(.25,.6,.3,1)` : 'none'; e.style.zIndex = had && slide ? 2 : ''; e.style.transform = spot(s);
    }
    for (const [, e] of spare) if (e) { if (drag && drag.e === e) drag = null; if (slide && plan.length) { e.classList.add('gone'); setTimeout(() => e.remove(), slide); } else e.remove(); }
    if (drag && alive.get(drag.from) !== drag.e) letGo(false); // the piece in your hand was taken
  }
  function squares() {
    const L = [], put = (s, c) => s && L.push([s, c]), sel = S.selected;
    if (S.highlight.lastMove && S.lastMove) S.lastMove.forEach(s => put(s, 'last'));
    for (const [s, c] of S.highlight.custom || EMPTY) put(s, c);
    if (S.highlight.check && S.check) { const c = S.check === true ? S.turnColor : S.check; for (const [s, p] of shown) if (p[1] === 'K' && colour(p) === c) put(s, 'check'); }
    new Set(queue.flat()).forEach(s => put(s, 'pre'));
    if (sel && shown.has(sel)) { put(sel, 'sel'); const pre = !mine(sel); if (pre ? S.premovable.showDests : S.movable.showDests) for (const s of goals(sel)) put(s, (shown.has(s) ? 'take' : 'dot') + (pre ? ' soon' : '')); }
    put(hover, 'over');
    const key = S.orientation + L.join('|'); if (key === marksKey) return; marksKey = key;
    while (marks.children.length > L.length) marks.lastChild.remove(); while (marks.children.length < L.length) el('b', '', marks);
    L.forEach(([s, c], i) => { const e = marks.children[i]; e.className = c; e.style.transform = spot(s); });
  }
  function letters() {
    coords.hidden = !S.coordinates; coords.replaceChildren(); if (!S.coordinates) return;
    const w = S.orientation === 'white'; // from either side the square in the left bottom corner is dark, then they alternate
    for (let i = 0; i < 8; i++) {
      const r = el('span', i % 2 ? 'r l' : 'r', coords), f = el('span', i % 2 ? 'f l' : 'f', coords);
      r.textContent = w ? i + 1 : 8 - i; r.style.bottom = i * 12.5 + '%'; f.textContent = FILES[w ? i : 7 - i]; f.style.left = i * 12.5 + '%';
    }
  }
  const mid = s => [cx(s) * 100 + 50, cy(s) * 100 + 50];
  function arrow(a, b, c, wide = 22) { // straight, or with a corner for a knight's move
    const [x1, y1] = mid(a), [x2, y2] = mid(b), dx = x2 - x1, dy = y2 - y1, hop = Math.abs(dx * dy) === 20000, H = wide * 1.55, W = wide * 1.35, h = wide / 2;
    const pts = (px, py, ux, uy, len) => [[0, h], [len - H, h], [len - H, W], [len, 0], [len - H, -W], [len - H, -h], [0, -h]].map(([l, s]) => `${(px + ux * l - uy * s).toFixed(1)},${(py + uy * l + ux * s).toFixed(1)}`);
    if (hop) { const v = Math.abs(dy) > Math.abs(dx), ux = v ? 0 : Math.sign(dx), uy = v ? Math.sign(dy) : 0, kx = v ? x1 : x2, ky = v ? y2 : y1, n = pts(kx, ky, v ? Math.sign(dx) : 0, v ? 0 : Math.sign(dy), 100), sx = x1 + ux * 34, sy = y1 + uy * 34, l = 200 - 34 + h;
      const bar = [[0, h], [l, h], [l, -h], [0, -h]].map(([d, s]) => `${(sx + ux * d - uy * s).toFixed(1)} ${(sy + uy * d + ux * s).toFixed(1)}`); return `<path style="fill:${c}" d="M${bar.join('L')}ZM${n.join('L').replace(/,/g, ' ')}Z" fill-rule="nonzero"/>`; }
    const len = Math.hypot(dx, dy), ux = dx / len, uy = dy / len; return `<polygon style="fill:${c}" points="${pts(x1 + ux * 34, y1 + uy * 34, ux, uy, len - 34).join(' ')}"/>`;
  }
  function ink() {
    const L = [...S.drawable.autoShapes || [], ...S.drawable.shapes || [], ...draw && draw.to ? [shape(draw)] : []], key = S.orientation + JSON.stringify(L); if (key === shapeKey) return; shapeKey = key;
    svg.innerHTML = L.map(s => { const c = BRUSH[s.brush] || BRUSH.green;
      if (s.customSvg) return `<svg x="${cx(s.orig) * 100}" y="${cy(s.orig) * 100}" width="100" height="100" viewBox="0 0 100 100" overflow="visible">${s.customSvg.html}</svg>`;
      if (s.dest && s.dest !== s.orig) return `<g opacity=".82">${arrow(s.orig, s.dest, c, s.modifiers && s.modifiers.lineWidth ? s.modifiers.lineWidth * 1.9 : 22)}</g>`;
      return `<rect x="${cx(s.orig) * 100}" y="${cy(s.orig) * 100}" width="100" height="100" style="fill:${s.brush === 'orange' ? '#eb6150' : c}" opacity=".62"/>`; }).join(''); // a marked square is red, an arrow orange, as on chess.com
  }
  function all(quiet) { pieces(quiet); if (S.selected && !shown.has(S.selected)) S.selected = undefined; squares(); ink(); }

  // ---------- what may move ----------
  const side = s => { const p = shown.get(s); return p && colour(p); };
  const mine = s => { const c = side(s), m = S.movable; return !!c && ((m.color === 'both' || m.color === c) && (m.free || S.turnColor === c) || !!(m.extra && m.extra.has(s) && S.turnColor === m.color)); }; // extra: pieces of the other colour that obey you
  const soon = s => { const c = side(s), m = S.movable; return !!c && S.premovable.enabled && S.premax > 0 && !m.free && m.color === c && S.turnColor !== c; };
  const goals = s => (mine(s) ? (S.movable.free ? [] : S.movable.dests && S.movable.dests.get(s) || []) : soon(s) ? (S.premovable.ahead ? S.premovable.ahead(s, shown) : ahead(shown, s)) : []);
  // a king dropped on its own rook castles too
  const aim = (a, b) => { const p = shown.get(a), r = shown.get(b); return p && r && p[1] === 'K' && r === p[0] + 'R' && a[0] === 'e' && a[1] === b[1] && 'ah'.includes(b[0]) ? (b[0] === 'h' ? 'g' : 'c') + b[1] : b; };
  const can = (a, b) => a !== b && (mine(a) && S.movable.free ? true : goals(a).includes(b));

  function play(a, b, meta, quiet) { // on the board at once; the page checks it and sends back the real position
    const p = new Map(pos); step(p, a, b); if (pos.get(a) && pos.get(a)[1] === 'P' && p.has(b) && !meta.premove) p.set(b, pos.get(a)); pos = p; fen = '';
    const c = S.movable.extra && S.movable.extra.has(a) ? S.movable.color : colour(p.get(b)); S.lastMove = [a, b]; S.selected = undefined; S.check = false; S.turnColor = other(c); if (!S.movable.free) S.movable.dests = EMPTY;
    all(quiet); const f = S.movable.events.after; if (f) queueMicrotask(() => f(a, b, meta));
  }
  function tryMove(a, b, quiet) {
    const t = aim(a, b), to = can(a, t) ? t : b; if (!can(a, to)) return false;
    if (mine(a)) play(a, to, { premove: false }, quiet); else { let f = a; if (S.premax === 1 && queue.length) { if (queue[0][1] === a) f = queue[0][0]; queue = []; } queue.push([f, to]); // one at a time: the new one takes the old one's place
      S.selected = undefined; all(quiet); say('premove', queue.length); }
    return true;
  }
  const say = (n, v) => { const f = S.events[n]; if (f) f(v); };
  const clearQueue = () => { if (!queue.length) return false; queue = []; S.selected = undefined; return true; };

  // ---------- hands ----------
  function hand(ev) { // the piece follows the pointer; a finger covers it, so there it is bigger and sits above
    const b = drag.b, u = b.width / 8, x = Math.max(b.left - u / 3, Math.min(b.right + u / 3, ev.clientX)), y = Math.max(b.top - u / 3, Math.min(b.bottom + u / 3, ev.clientY));
    drag.e.style.transform = `translate(${x - b.left - u / 2}px,${y - b.top - u / 2}px)` + (drag.touch ? ' translateY(-38%) scale(1.75)' : ' scale(1.06)');
    const s = under(b, ev.clientX, ev.clientY); if (s !== hover) { hover = s; squares(); }
  }
  function lift(ev) { drag.up = true; drag.e.classList.add('held'); drag.e.style.transition = 'none'; hand(ev); }
  function letGo(back) { // back: glide home
    const d = drag; drag = null; hover = ''; root.classList.remove('hold'); if (!d) return; d.e.classList.remove('held'); if (!d.e.isConnected) return;
    const s = [...alive].find(([, e]) => e === d.e); if (s) { d.e.style.transition = back ? 'transform 110ms ease-out' : 'none'; d.e.style.transform = spot(s[0]); d.e.style.zIndex = ''; }
  }
  const shape = d => ({ orig: d.from, dest: d.to !== d.from ? d.to : undefined, brush: d.brush });
  function down(ev) {
    if (S.viewOnly || ev.isPrimary === false || (drag && ev.button !== 2)) return; const b = root.getBoundingClientRect(), s = under(b, ev.clientX, ev.clientY); if (!s) return;
    if (ev.button === 2) { ev.preventDefault(); if (drag) { letGo(true); S.selected = undefined; all(); return; } if (clearQueue()) { all(); say('cancel'); return; }
      if (S.drawable.enabled) { draw = { b, from: s, to: s, brush: ev.shiftKey ? 'green' : ev.altKey ? 'blue' : ev.ctrlKey ? 'red' : 'orange' }; ink(); } return; }
    if (ev.button) return; if (draw) { draw = null; ink(); } ev.preventDefault(); const a = document.activeElement; if (a && a !== document.body && /INPUT|TEXTAREA/.test(a.tagName)) a.blur();
    if (S.drawable.enabled && S.drawable.shapes && S.drawable.shapes.length) S.drawable.shapes = [];
    const had = S.selected; if (S.events.select) S.events.select(s);
    if (had && had !== s && (!(side(s) === side(had) && (mine(s) || soon(s)) && aim(had, s) === s) || (mine(had) && goals(had).includes(s))) && tryMove(had, s)) return;
    if (!mine(s) && !soon(s)) { S.selected = undefined; all(); return; }
    S.selected = s; drag = { e: alive.get(s), from: s, b, x: ev.clientX, y: ev.clientY, id: ev.pointerId, touch: ev.pointerType === 'touch', again: had === s, up: false }; root.classList.add('hold'); squares(); ink();
  }
  function move(ev) {
    if (draw) { const s = under(draw.b, ev.clientX, ev.clientY); if (s && s !== draw.to) { draw.to = s; ink(); } return; }
    if (!drag && ev.target === root && ev.type === 'mousemove') { const u = root.clientWidth / 8, a = ev.offsetX / u | 0, c = ev.offsetY / u | 0, q = on(a, c) && !S.viewOnly && (S.orientation === 'white' ? SQ(a, 7 - c) : SQ(7 - a, c)), g = q && (mine(q) || soon(q)) ? 'grab' : S.selected && q && goals(S.selected).includes(q) ? 'pointer' : ''; if (g !== root.style.cursor) root.style.cursor = g; return; }
    if (!drag || ev.pointerId !== drag.id) return; if (!drag.up) { if (S.hands === 'click') return; if (Math.hypot(ev.clientX - drag.x, ev.clientY - drag.y) < (drag.touch ? 6 : 3)) return; lift(ev); } else hand(ev);
  }
  function up(ev) {
    if (draw && ev.button === 2) { const n = shape(draw), L = S.drawable.shapes || (S.drawable.shapes = []), i = L.findIndex(x => x.orig === n.orig && x.dest === n.dest), old = L[i]; draw = null; if (i >= 0) L.splice(i, 1); if (!old || old.brush !== n.brush) L.push(n); ink(); return; }
    if (!drag || ev.pointerId !== drag.id || ev.button > 0) return; const d = drag, s = under(d.b, ev.clientX, ev.clientY);
    if (!d.up) { letGo(false); if (d.again || S.hands === 'drag') S.selected = undefined; squares(); return; }
    if (s && s !== d.from && ev.type !== 'pointercancel') {
      d.e.classList.remove('held'); drag = null; hover = ''; root.classList.remove('hold'); d.e.style.transition = 'none';
      if (tryMove(d.from, s, true)) { d.e.style.zIndex = ''; return; }
      drag = d; if (S.check && mine(d.from)) { say('illegal'); const k = marks.querySelector('.check'); if (k) { k.classList.remove('shake'); void k.offsetWidth; k.classList.add('shake'); } }
    }
    letGo(true); if (s !== d.from) S.selected = undefined; squares();
  }
  // the mouse uses mouse events, not pointer events: those say nothing when a second button goes down, and a right click to cancel premoves
  // followed at once by a new drag would lose the drag. Fingers and pens use pointer events.
  let seen = false; const live = f => ev => { if (root.isConnected) { seen = true; f(ev); } else if (seen) api.destroy(); };
  const touch = f => ev => { if (ev.pointerType !== 'mouse') f(ev); }, M = live(move), U = live(up), MT = touch(M), UT = touch(U), stop = ev => { if (!S.viewOnly) ev.preventDefault(); };
  const L3 = [['mousemove', M], ['mouseup', U], ['pointermove', MT], ['pointerup', UT], ['pointercancel', UT]];
  root.addEventListener('mousedown', down); root.addEventListener('pointerdown', touch(down)); root.addEventListener('contextmenu', stop); root.addEventListener('dragstart', stop);
  L3.forEach(([n, f]) => addEventListener(n, f, { passive: true }));

  // ---------- for the page ----------
  const api = {
    el: root, get orientation() { return S.orientation; }, get selected() { return S.selected; }, get premoves() { return queue.slice(); },
    at(s) { const p = pos.get(s); return p ? { role: NAME[p[1].toLowerCase()], color: colour(p) } : undefined; },
    set(c) {
      const turned = c.orientation && c.orientation !== S.orientation;
      for (const [k, v] of Object.entries(c)) { if (k === 'fen') continue; if (v && typeof v === 'object' && !Array.isArray(v) && !(v instanceof Map) && S[k] && typeof S[k] === 'object') { for (const [a, b] of Object.entries(v)) S[k][a] = a === 'events' ? { ...S[k].events, ...b } : b; } else S[k] = v; }
      if (c.fen != null && c.fen !== fen) { if (fallen) { fallen.cancel(); fallen = null; } fen = c.fen; pos = read(fen); if (!(c.drawable && c.drawable.shapes)) S.drawable.shapes = []; }
      if (!S.movable.color || S.movable.free) queue = []; else for (let i = 0, p = new Map(pos); i < queue.length; i++) { const x = p.get(queue[i][0]); if (!x || colour(x) !== S.movable.color) { queue = []; S.selected = undefined; queueMicrotask(() => say('cancel')); break; } step(p, ...queue[i]); } // a piece with a premove was taken
      if (turned) { letGo(false); still = true; for (const [s, e] of alive) { e.style.transition = 'none'; e.style.transform = spot(s); } }
      if (turned || 'coordinates' in c || !coords.firstChild) letters();
      root.classList.toggle('view', S.viewOnly); root.dataset.o = S.orientation; if (S.movable.color === 'both') root.dataset.me = ''; else if (S.movable.color) root.dataset.me = S.movable.color[0]; all(); still = false;
    },
    // the opponent has moved: play the first queued move if it is legal now
    playPremove() {
      if (!queue.length) return false; const [a, b] = queue[0], L = S.movable.dests && S.movable.dests.get(a);
      if (S.turnColor !== S.movable.color || !L || !L.includes(b)) { clearQueue(); all(); say('cancel'); return false; }
      queue.shift(); play(a, b, { premove: true }); return true;
    },
    cancelPremove() { if (clearQueue()) all(); },
    cancelMove() { letGo(false); S.selected = undefined; squares(); },
    // the losing king tips over; returns the middle of its square on the page
    topple(c) { const s = [...shown].find(([, p]) => p === c[0] + 'K'); const b = root.getBoundingClientRect(); if (!s) return [b.left + b.width / 2, b.top + b.height / 2]; const e = alive.get(s[0]), at = spot(s[0]), k = d => at + ` rotate(${d}deg)`;
      if (e) { e.style.transformOrigin = '50% 84%'; fallen = e.animate([{ transform: k(0) }, { transform: k(-9), offset: .16 }, { transform: k(88), offset: .58, easing: 'ease-in' }, { transform: k(74), offset: .76 }, { transform: k(88) }], { duration: 620, fill: 'forwards' }); }
      return [b.left + (cx(s[0]) + .5) * b.width / 8, b.top + (cy(s[0]) + .5) * b.height / 8]; },
    // for the modes: the piece on a square, small things it wears, and a movement on top of the place where it stands
    man: s => alive.get(s), spot, center: s => { const b = root.getBoundingClientRect(), u = b.width / 8; return { left: b.left + cx(s) * u, top: b.top + cy(s) * u, width: u, height: u }; },
    wear(f) { for (const [s, e] of alive) { const t = f(s) || ''; if (e.w !== t) { e.w = t; e.innerHTML = t; } } },
    fx(s, frames, o) { const e = alive.get(s); if (!e) return null; const at = spot(s); return e.animate(frames.map(k => ({ ...k, transform: at + (k.transform ? ' ' + k.transform : '') })), o); },
    toggleOrientation() { api.set({ orientation: other(S.orientation) }); },
    setAutoShapes(L) { S.drawable.autoShapes = L; ink(); }, setShapes(L) { S.drawable.shapes = L; ink(); },
    destroy() { L3.forEach(([n, f]) => removeEventListener(n, f)); },
  };
  still = true; api.set({ fen: 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR', ...config }); return api;
}
