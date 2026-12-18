// hypechess — tiny SVG charts in the Lichess style (AGPL-3.0-or-later)
import { h, s, fx } from './util.js';

function tip(box) { let t = box.querySelector('.tip'); if (!t) { t = h('div', { class: 'tip' }); box.append(t); } return t; }
function showTip(box, ev, lines) {
  const t = tip(box); t.replaceChildren(...lines.map((l, i) => h('div', i === 0 ? { class: 'b' } : null, l)));
  const r = box.getBoundingClientRect(); let x = ev.clientX - r.left + 12, y = ev.clientY - r.top + 10;
  t.style.display = 'block'; if (x + t.offsetWidth > r.width) x = ev.clientX - r.left - t.offsetWidth - 12; t.style.left = x + 'px'; t.style.top = y + 'px';
}
const hideTip = box => { const t = box.querySelector('.tip'); if (t) t.style.display = 'none'; };

// Horizontal bars. rows: [{k, v, sub?, cls?}]
export function hbars(rows, { max, suffix = '', dp = 1, color, label = 'chart', tipFn } = {}) {
  if (!rows.length || rows.every(r => r.v == null || Number.isNaN(r.v))) return h('p', { class: 'muted small' }, 'Not enough data here yet (needs engine-analysed games, or tenth-of-a-second clocks: chess.com games have them, Lichess PGN exports do not).');
  const box = h('div', { class: 'chart' });
  const draw = () => {
    box.querySelector('svg')?.remove();
    const W = box.clientWidth || 360, bh = 22, gap = 6, H = rows.length * (bh + gap);
    const lw = Math.min(Math.max(...rows.map(r => String(r.k).length)) * 7 + 10, W * 0.5);
    const mx = max || Math.max(1, ...rows.map(r => r.v || 0));
    const sv = s('svg', { viewBox: `0 0 ${W} ${H}`, width: W, height: H, role: 'img', 'aria-label': label });
    rows.forEach((r, i) => {
      const y = i * (bh + gap), bw = Math.max(1, ((r.v || 0) / mx) * (W - lw - 60));
      sv.append(s('text', { x: lw - 8, y: y + bh / 2 + 4, 'text-anchor': 'end', class: 'lab' }, String(r.k)));
      const rect = s('rect', { x: lw, y, width: bw, height: bh, class: 'bar ' + (r.cls || (color ? color(r) : '')) });
      rect.addEventListener('mousemove', ev => showTip(box, ev, tipFn ? tipFn(r) : [String(r.k), fx(r.v, dp) + suffix]));
      rect.addEventListener('mouseleave', () => hideTip(box));
      sv.append(rect, s('text', { x: lw + bw + 6, y: y + bh / 2 + 4, class: 'val' }, r.v == null ? '—' : fx(r.v, dp) + suffix + (r.sub ? '  ' + r.sub : '')));
    });
    box.prepend(sv);
  };
  const ro = new ResizeObserver(() => { if (!box.isConnected) return ro.disconnect(); draw(); }); ro.observe(box);
  return box;
}

// Line chart. pts: [{x, y, label}] ; opts: {yfmt, xfmt, height, band:[lo,hi]}
export function line(pts, { height = 220, yfmt = v => fx(v, 0), xfmt = v => v, label = 'chart', onClick, area = false, zero = null, yMin, yMax } = {}) {
  const box = h('div', { class: 'chart' });
  const draw = () => {
    box.querySelector('svg')?.remove();
    if (!pts.length) return;
    const W = box.clientWidth || 600, H = height, m = { t: 10, r: 10, b: 22, l: 44 };
    const xs = pts.map(p => p.x), ys = pts.map(p => p.y);
    const x0 = Math.min(...xs), x1 = Math.max(...xs) || 1;
    let y0 = yMin ?? Math.min(...ys), y1 = yMax ?? Math.max(...ys); if (y0 === y1) { y0 -= 1; y1 += 1; }
    const X = v => m.l + ((v - x0) / (x1 - x0 || 1)) * (W - m.l - m.r), Y = v => m.t + (1 - (v - y0) / (y1 - y0)) * (H - m.t - m.b);
    const sv = s('svg', { viewBox: `0 0 ${W} ${H}`, width: W, height: H, role: 'img', 'aria-label': label });
    for (let i = 0; i <= 4; i++) { const v = y0 + (y1 - y0) * i / 4; sv.append(s('line', { x1: m.l, x2: W - m.r, y1: Y(v), y2: Y(v), class: 'grid' }), s('text', { x: m.l - 6, y: Y(v) + 4, 'text-anchor': 'end', class: 'lab' }, yfmt(v))); }
    const nt = Math.max(2, Math.floor(W / 120));
    for (let i = 0; i <= nt; i++) { const v = x0 + (x1 - x0) * i / nt; sv.append(s('text', { x: X(v), y: H - 6, 'text-anchor': i === 0 ? 'start' : i === nt ? 'end' : 'middle', class: 'lab' }, xfmt(v))); }
    if (zero != null) sv.append(s('line', { x1: m.l, x2: W - m.r, y1: Y(zero), y2: Y(zero), class: 'zero' }));
    const d = pts.map((p, i) => (i ? 'L' : 'M') + X(p.x).toFixed(1) + ' ' + Y(p.y).toFixed(1)).join(' ');
    if (area) sv.append(s('path', { d: d + ` L ${X(pts.at(-1).x)} ${Y(zero ?? y0)} L ${X(pts[0].x)} ${Y(zero ?? y0)} Z`, class: 'area' }));
    sv.append(s('path', { d, class: 'line' }));
    const dot = s('circle', { r: 4, class: 'dot', style: 'display:none' }); sv.append(dot);
    const hit = s('rect', { x: m.l, y: 0, width: W - m.l - m.r, height: H, fill: 'transparent' });
    const near = ev => { const r = sv.getBoundingClientRect(); const px = (ev.clientX - r.left) * (W / r.width); let best = pts[0]; for (const p of pts) if (Math.abs(X(p.x) - px) < Math.abs(X(best.x) - px)) best = p; return best; };
    hit.addEventListener('mousemove', ev => { const p = near(ev); dot.setAttribute('cx', X(p.x)); dot.setAttribute('cy', Y(p.y)); dot.style.display = ''; showTip(box, ev, p.label || [xfmt(p.x), yfmt(p.y)]); });
    hit.addEventListener('mouseleave', () => { dot.style.display = 'none'; hideTip(box); });
    if (onClick) hit.addEventListener('click', ev => onClick(near(ev)));
    sv.append(hit);
    box.prepend(sv);
  };
  const ro = new ResizeObserver(() => { if (!box.isConnected) return ro.disconnect(); draw(); }); ro.observe(box);
  box.redraw = draw;
  return box;
}

// Game graph: eval (white POV win %) area + both clocks; click jumps to ply
export function gameGraph({ wps, clkW, clkB, base, onPly, cursor = 0 }) {
  const box = h('div', { class: 'chart gamegraph' });
  let cur = cursor;
  const draw = () => {
    box.querySelector('svg')?.remove();
    const W = box.clientWidth || 600, H = 150, n = Math.max(wps.length - 1, 1);
    const X = i => (i / n) * W, Y = v => (1 - v) * H, YC = v => H - (Math.min(v, base) / base) * H;
    const sv = s('svg', { viewBox: `0 0 ${W} ${H}`, width: W, height: H, role: 'img', 'aria-label': 'Evaluation and clock graph' });
    sv.append(s('rect', { x: 0, y: 0, width: W, height: H, class: 'gg-bg' }));
    const d = wps.map((v, i) => (i ? 'L' : 'M') + X(i).toFixed(1) + ' ' + Y(v).toFixed(1)).join(' ');
    sv.append(s('path', { d: d + ` L ${W} ${H} L 0 ${H} Z`, class: 'gg-white' }));
    sv.append(s('line', { x1: 0, x2: W, y1: H / 2, y2: H / 2, class: 'zero' }));
    const cl = (arr, cls) => { const p = []; arr.forEach((v, i) => v != null && p.push((p.length ? 'L' : 'M') + X(i).toFixed(1) + ' ' + YC(v).toFixed(1))); if (p.length) sv.append(s('path', { d: p.join(' '), class: cls })); };
    cl(clkW, 'gg-clk-w'); cl(clkB, 'gg-clk-b');
    const cursorLine = s('line', { x1: X(cur), x2: X(cur), y1: 0, y2: H, class: 'gg-cur' }); sv.append(cursorLine);
    sv.addEventListener('click', ev => { const r = sv.getBoundingClientRect(); const i = Math.round(((ev.clientX - r.left) / r.width) * n); onPly && onPly(Math.max(0, Math.min(n, i))); });
    box.prepend(sv);
  };
  const ro = new ResizeObserver(() => { if (!box.isConnected) return ro.disconnect(); draw(); }); ro.observe(box);
  box.setCursor = i => { cur = i; draw(); };
  return box;
}
