// Hypechess — the charts of the owner's dashboard: every visit is a square (AGPL-3.0-or-later)
import { h } from '../util.js';
import { calm } from '../feel.js';

export const num = v => (v == null ? '–' : v >= 10000 ? (v / 1000).toFixed(v >= 1e5 ? 0 : 1).replace(/\.0$/, '') + 'k' : Math.round(v).toLocaleString('en-US'));
export const mins = s => (s == null ? '–' : s < 60 ? `${Math.round(s)} s` : s < 3600 ? `${Math.floor(s / 60)}:${String(Math.round(s % 60)).padStart(2, '0')}` : `${Math.floor(s / 3600)} h ${Math.round((s % 3600) / 60)} min`);
export const ago = t => { const s = Math.max(0, (Date.now() - t) / 1000); return s < 45 ? 'just now' : s < 3570 ? `${Math.round(s / 60)} min ago` : s < 86400 ? `${Math.round(s / 3600)} h ago` : s < 864e3 ? `${Math.round(s / 86400)} d ago` : new Date(t).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' }); };
// the look can change while the page is open (the account's own look arrives, or a new theme is chosen): draw again then
const looks = new Set(); new MutationObserver(() => { for (const f of [...looks]) f(); }).observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme', 'data-accent', 'style', 'class', 'data-board'] });
export const onLook = (el, f) => { const g = () => { if (el.isConnected) f(); else if (g.was) looks.delete(g); g.was = el.isConnected; }; looks.add(g); };
const css = (el, k) => getComputedStyle(document.documentElement).getPropertyValue(k).trim(), UNITS = [1, 2, 5, 10, 20, 25, 50, 100, 200, 250, 500, 1000, 2000, 5000, 1e4, 2e4, 5e4, 1e5], DAY = 864e5;

// ---------- columns made of squares ----------
export function Columns({ pick, height = 206 }) {
  const cv = h('canvas'), axis = h('div', { class: 'cq-x' }), hits = h('div', { class: 'cq-h' }), tip = h('div', { class: 'ad-tip', hidden: true }), note = h('span', { class: 'cq-u' }), el = h('div', { class: 'cq' }, h('div', { class: 'cq-p', style: `height:${height}px` }, cv, hits, tip), axis);
  let D = null, w = 0, hot = -1, raf = 0, seen = '', G = null;
  // the largest squares that still fit the tallest column; past that, one square stands for 2, 5, 10 … visits
  function plan() { const n = D.n, cw = w / n, H = height - 22, mx = Math.max(1, ...D.now, ...D.was); for (const s of [28, 24, 20, 17, 14, 12, 10]) { if (s > cw - 2) continue; const a = Math.max(1, Math.min(9, Math.floor((cw * .8 + 2) / (s + 2)))), r = Math.floor(H / (s + 2)); if (a * r >= mx) return { s, a, u: 1 }; } const s = Math.max(2, Math.min(12, Math.floor(cw - 2.4))), a = Math.max(1, Math.min(9, Math.floor((cw * .8 + 2) / (s + 2)))), r = Math.floor(H / (s + 2)); return { s, a, u: UNITS.find(x => mx / x <= a * r) || 1e6 }; }
  function draw(p = 1) {
    if (!D || !w) return; const k = devicePixelRatio || 1, g = cv.getContext('2d'); if (cv.width !== Math.round(w * k)) { cv.width = Math.round(w * k); cv.height = Math.round(height * k); } g.setTransform(k, 0, 0, k, 0, 0); g.clearRect(0, 0, w, height); const { s, a, u } = G, t = s + 2, cw = w / D.n, bw = a * t - 2, base = height - 4, C = D.col;
    g.fillStyle = C.line; g.fillRect(0, base + 1, w, 1.5); for (let i = 0; i < D.n; i++) {
      const x0 = i * cw + (cw - bw) / 2, v = D.now[i], c = v / u, full = Math.floor(c), q = p >= 1 ? 1 : Math.max(0, Math.min(1, p * 1.7 - .7 * i / D.n)), show = c * q; g.globalAlpha = hot >= 0 && hot !== i ? .42 : 1; g.fillStyle = C.main;
      for (let j = 0; j < Math.ceil(show - 1e-9); j++) { const f = j < full ? 1 : c - full, x = x0 + (j % a) * t, y = base - (Math.floor(j / a) + 1) * t + 2, hh = Math.max(2, s * f); g.fillRect(x, y + s - hh, s, hh); }
      if (D.was[i]) { const y = base - D.was[i] / u / a * t; g.globalAlpha = hot >= 0 && hot !== i ? .4 : .95; g.fillStyle = C.dim; g.fillRect(x0 - 2, y - 1, bw + 4, 2); }
      if (v && cw >= 25 && p >= 1) { g.globalAlpha = hot >= 0 && hot !== i ? .5 : 1; g.fillStyle = C.text; g.font = "800 13px 'Instrument Sans', sans-serif"; g.fontStretch = 'condensed'; g.textAlign = 'center'; const top = base - Math.ceil(c / a) * t; g.fillText(num(v), i * cw + cw / 2, Math.min(top, D.was[i] ? base - D.was[i] / u / a * t : 1e9) - 6 < 10 ? Math.max(11, top - 5) : (D.was[i] && Math.abs(base - D.was[i] / u / a * t - (top - 9)) < 8 ? base - D.was[i] / u / a * t - 6 : top - 5)); }
      if (D.marks[i]) { g.globalAlpha = 1; g.fillStyle = C.link; g.beginPath(); g.moveTo(i * cw + cw / 2 - 4, height); g.lineTo(i * cw + cw / 2 + 4, height); g.lineTo(i * cw + cw / 2, height - 6); g.fill(); } } g.globalAlpha = 1;
  }
  function run() { cancelAnimationFrame(raf); if (calm()) return draw(); const t0 = performance.now(), f = t => { const p = Math.min(1, (t - t0) / 620); draw(p >= 1 ? 1 : 1 - (1 - p) ** 2); if (p < 1) raf = requestAnimationFrame(f); }; raf = requestAnimationFrame(f); }
  function size() { if (!D) return; G = plan(); note.textContent = G.u === 1 ? `1 square is 1 ${D.word[0]}` : `1 square is ${G.u} ${D.word[1]}`; const cw = w / D.n, every = Math.max(1, Math.ceil((D.step < DAY ? 34 : 54) / cw)); axis.replaceChildren(...D.label.map((t, i) => { const at = D.step === DAY && D.n > 14 ? (D.n - 1 - i) % every === 0 : i % every === 0; return at ? h('span', { style: `left:clamp(18px, ${(i + .5) * 100 / D.n}%, calc(100% - 20px))`, class: D.today === i ? 'now' : '' }, t) : null; }).filter(Boolean)); }
  const over = i => { if (i === hot) return; hot = i; draw(); tip.hidden = i < 0; if (i < 0) return; tip.replaceChildren(h('b', null, D.title[i]), ...D.rows[i].map(([t, v, c]) => h('span', { class: c || '' }, h('i', null, t), h('em', { class: 'n' }, num(v)))), D.marks[i] ? h('span', { class: 'up' }, h('i', null, D.marks[i] === 1 ? 'You updated the site' : `You updated the site ${D.marks[i]} times`)) : ''); const cw = w / D.n, x = (i + .5) * cw, tw = tip.offsetWidth; tip.style.transform = `translate(${Math.max(0, Math.min(w - tw, x + (x > w / 2 ? -tw - cw / 2 - 8 : cw / 2 + 8)))}px, 6px)`; };
  hits.addEventListener('pointermove', e => { const r = hits.getBoundingClientRect(); over(Math.max(0, Math.min(D.n - 1, Math.floor((e.clientX - r.left) / r.width * D.n)))); }); hits.addEventListener('pointerleave', () => over(-1));
  new ResizeObserver(() => { const x = el.clientWidth; if (x && x !== w) { w = x; if (D) { size(); draw(); } } }).observe(el);
  const paint = () => ({ main: css(el, '--accent'), dim: css(el, '--dim'), text: css(el, '--clear'), line: css(el, '--line2'), link: css(el, '--link') }); onLook(el, () => { if (D) { D.col = paint(); draw(); } });
  return { el, note, set(d) {
    D = { ...d, col: paint() }; hot = -1; tip.hidden = true;
    hits.replaceChildren(...d.title.map((t, i) => h('button', { type: 'button', 'aria-label': `${t}: ${d.now[i]}`, onclick: () => pick && pick(d.k[i]), onfocus: () => over(i), onblur: () => over(-1), tabindex: pick ? 0 : -1 }))); w = el.clientWidth || w; if (!w) return; size(); const key = d.key; if (key !== seen) { seen = key; run(); } else draw(); } };
}

// ---------- a ranking: name, bar, number. Press a row to look at only that ----------
export function List(title, tabs, { on, pick, short = 8, total = 0, empty = 'Nothing yet.' }) {
  const el = h('section', { class: 'panel ad-l' }), body = h('div', { class: 'ad-rk' }); let at = 0, all = false;
  const head = h('div', { class: 'ad-h' }, h('h2', null, title), tabs.length > 1 ? h('div', { class: 'seg', role: 'group' }, ...tabs.map((t, i) => h('button', { type: 'button', 'aria-pressed': String(i === 0), onclick: e => { at = i; all = false; head.querySelectorAll('.seg button').forEach(b => b.setAttribute('aria-pressed', String(b === e.currentTarget))); draw(); } }, t.t))) : '');
  function draw() {
    const T = tabs[at], R = T.rows, mx = Math.max(1, ...R.map(r => r.n)), sum = T.total ?? total; body.replaceChildren(...(R.length ? (all ? R : R.slice(0, short)).map(r => { const me = T.f && on(T.f) === r.k; return h(T.f ? 'button' : 'div', { class: 'rk' + (me ? ' on' : ''), ...(T.f ? { type: 'button', title: me ? 'Show everything again' : `Look at only this`, onclick: () => pick(T.f, me ? '' : r.k, r) } : {}) }, h('i', { style: `width:${Math.max(1.5, 100 * r.n / mx)}%` }), r.icon || '', h('span', { class: 'rk-t' }, r.t), r.sub ? h('span', { class: 'rk-s' }, r.sub) : '', sum ? h('span', { class: 'rk-p' }, `${Math.round(100 * r.n / sum) || '<1'}%`) : '', h('b', { class: 'n' }, num(r.n))); }) : [h('p', { class: 'muted' }, T.empty || empty)]),
      ...(R.length > short ? [h('button', { class: 'linkish', type: 'button', onclick: () => { all = !all; draw(); } }, all ? 'Show fewer' : `Show all ${R.length}`)] : [])); }
  el.append(head, body); draw(); return el;
}

// ---------- when people come: hours across, days down ----------
export function Heat(hours, { on, pick }) {
  const mx = Math.max(1, ...hours.flat()), days = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'], tip = h('div', { class: 'ht-t' }, 'Your time zone'), g = h('div', { class: 'ht' }, h('span'), ...Array.from({ length: 24 }, (_, i) => h('span', { class: 'ht-h' }, i % 6 === 0 ? `${String(i).padStart(2, '0')}:00` : '')));
  hours.forEach((r, d) => { g.append(h('span', { class: 'ht-d' }, days[d])); r.forEach((v, i) => { const me = String(on('day')) === String(d) && String(on('hour')) === String(i), t = `${days[d]} ${String(i).padStart(2, '0')}:00, ${v} ${v === 1 ? 'visit' : 'visits'}`; g.append(h('button', { type: 'button', class: me ? 'on' : '', 'aria-label': t, style: v ? `--v:${Math.round(22 + 78 * Math.sqrt(v / mx))}%` : '', onpointerenter: () => { tip.textContent = t; }, onfocus: () => { tip.textContent = t; }, onclick: () => pick(me ? null : [d, i]) })); }); });
  g.addEventListener('pointerleave', () => { tip.textContent = 'Your time zone'; }); return h('div', null, g, tip);
}
// a share as twenty squares
export const Share = (label, n, of, sub) => { const p = of ? n / of : 0; return h('div', { class: 'ash' }, h('span', { class: 'ash-t' }, label), h('b', { class: 'n' }, of ? `${Math.round(100 * p)}%` : '–'), h('div', { class: 'ash-q', 'aria-hidden': 'true' }, ...Array.from({ length: 20 }, (_, i) => h('i', { style: `--f:${Math.max(0, Math.min(1, p * 20 - i))}` }))), sub ? h('span', { class: 'ash-s' }, sub) : ''); };
