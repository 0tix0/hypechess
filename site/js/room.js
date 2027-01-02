// hypechess — the match room: two plain chairs and a table, seen from behind your shoulder, next to the flat board you play on (AGPL-3.0-or-later)
// Modelled in Blender and rendered once. Every piece was rendered on every square too, so the same position stands on the table in 3D and follows
// each move, with both real clocks running and both names on the cards, and nothing is left for this device to compute but a few small pictures.
import { h, prefs } from './util.js';
import { read } from './chessboard.js';
import { clockText } from './board.js';
import { thump } from './sound.js';

const still = () => matchMedia('(prefers-reduced-motion: reduce)').matches, get = f => fetch('/room/' + f).then(r => { if (!r.ok) throw new Error('room ' + r.status); return r; });
export const wanted = () => prefs.get('room', true);
let had = null; // fetched before you sit down, so that the room is there at once
export const prepare = () => (had ||= Promise.all([get('room.json').then(r => r.json()), get('men.json').then(r => r.json()), get('men.webp').then(r => r.blob()).then(createImageBitmap), get('room.webp').then(r => r.blob()).then(async b => { const i = new Image(); i.src = '/room/room.webp'; await i.decode(); return i; })]).then(([map, at, men, pic]) => ({ map, at, men, pic })).catch(e => { had = null; throw e; }));

// what lays a flat w by h box onto four corners of the picture, in perspective
function onto(w, hh, [x0, y0, x1, y1, x2, y2, x3, y3]) {
  const a = x1 - x2, b = x3 - x2, c = x0 - x1 + x2 - x3, d = y1 - y2, e = y3 - y2, f = y0 - y1 + y2 - y3, k = a * e - b * d, g = (c * e - b * f) / k, i = (a * f - c * d) / k;
  return `matrix3d(${[(x1 - x0 + g * x1) / w, (y1 - y0 + g * y1) / w, 0, g / w, (x3 - x0 + i * x3) / hh, (y3 - y0 + i * y3) / hh, 0, i / hh, 0, 0, 1, 0, x0, y0, 0, 1].map(v => +v.toFixed(8)).join()})`;
}
// the numbers on the clock: seven bars each
const BARS = { 0: 'abcdef', 1: 'bc', 2: 'abged', 3: 'abgcd', 4: 'fgbc', 5: 'afgcd', 6: 'afgedc', 7: 'abc', 8: 'abcdefg', 9: 'abcdfg' }, LINE = { a: [0, 0, 1, 0], b: [1, 0, 1, 1], c: [1, 1, 1, 2], d: [0, 2, 1, 2], e: [0, 1, 0, 2], f: [0, 0, 0, 1], g: [0, 1, 1, 1] };
function digits(cv, t) {
  const g = cv.getContext('2d'), W = 26, H = 24; g.clearRect(0, 0, 200, 98); g.strokeStyle = g.fillStyle = '#14170f'; g.lineWidth = 7.5; g.lineCap = 'butt'; let x = 200 - 16; const S = [...t].reverse();
  for (const c of S) { if (c === ':' || c === '.') { x -= 9; g.fillRect(x - 1, 24 + H * 2 - 5, 8, 8); if (c === ':') g.fillRect(x - 1, 24 + 9, 8, 8); x -= 9; continue; } for (const k of BARS[c] || '') { const [a, b, d, e] = LINE[k], v = a === d; g.beginPath(); g.moveTo(x - W + a * W + (v ? 0 : 2), 25 + b * H + (v ? 2 : 0)); g.lineTo(x - W + d * W - (v ? 0 : 2), 25 + e * H - (v ? 2 : 0)); g.stroke(); } x -= W + 12; }
}

export class Room {
  // desk: the flat board with its two clocks; me: 'w' or 'b'; names: [yours, theirs]
  constructor(desk, me, names) { Object.assign(this, { desk, me, names, clock: null, pos: new Map(), heat: 0, beat: -1, said: ['', ''] }); }
  async open() {
    const A = this.A = await prepare(); if (this.gone) return; const { map } = A, all = map.spots.flat(), [x0, y0] = this.o = [Math.min(...all.filter((v, i) => i % 2 === 0)) - 70, Math.min(...all.filter((v, i) => i % 2)) - 90];
    this.men = h('canvas', { width: Math.ceil(Math.max(...all.filter((v, i) => i % 2 === 0)) + 70 - x0), height: Math.ceil(Math.max(...all.filter((v, i) => i % 2)) + 50 - y0), style: `left:${x0}px;top:${y0}px` }); this.lcd = map.clock.map(q => h('canvas', { width: 200, height: 98, style: 'transform:' + onto(200, 98, q) }));
    this.cards = map.cards.map((q, i) => h('b', { style: 'transform:' + onto(400, 120, q) }, h('span', null, ''))); A.pic.alt = ''; this.pic = h('div', { class: 'room-pic', style: `width:${map.size[0]}px;height:${map.size[1]}px` }, A.pic, this.men, ...this.lcd, ...this.cards); this.el = h('div', { class: 'room', 'aria-hidden': 'true' }, h('div', { class: 'room-in' }, this.pic));
    this.call(this.names); document.body.prepend(this.el); document.documentElement.classList.add('on-room'); this.fit = () => this.layout(); addEventListener('resize', this.fit); this.layout(); this.timer = setInterval(() => this.tick(), 50);
  }
  call(names) { names.forEach((n, i) => { const s = this.cards[i].firstChild; s.textContent = n; s.style.fontSize = Math.min(56, 620 / Math.max(6, n.length)) + 'px'; }); }
  mark(s) { document.documentElement.dataset.room = s; }
  // the table stands in the middle of the space the board leaves free, and the picture covers the rest
  layout() {
    if (this.gone) return; const b = this.desk.getBoundingClientRect(), vw = innerWidth, vh = innerHeight, { size: [W, H], see: [cx, cy] } = this.A.map, tall = b.width > vw * .8; let x, y, k;
    if (tall) { x = vw / 2; y = b.bottom + (vh - b.bottom) / 2; k = Math.max(Math.min(vw / 1480, (vh - b.bottom) / 1150), (y - b.bottom + 40) / cy, (vh - y) / (H - cy)); } else { const l = b.right, top = 30; x = l + (vw - l) / 2; y = top + (vh - top) / 2; k = Math.max(Math.min((vw - l) / 1480, vh / 1400), y / cy, (vh - y) / (H - cy), x / cx, (vw - x) / (W - cx)); }
    this.pic.style.transform = `translate(${x - cx * k}px,${y - cy * k}px) scale(${k})`; this.el.style.setProperty('--x', x + 'px'); this.el.style.setProperty('--y', y + 'px');
  }
  // the position on the table; mv: the move that led to it, which then slides across
  show(fen, mv) {
    const was = this.pos; this.pos = read(fen); this.slide = null; if (mv && !still()) { const p = this.pos.get(mv.to); if (p && was.get(mv.from)) { this.slide = { from: mv.from, to: mv.to, t: performance.now() }; const q = was.get(mv.to); this.slide.took = q && q[0] !== p[0] ? q : null; } }
    const go = () => { if (this.gone) return; this.draw(); if (this.slide) this.raf = requestAnimationFrame(go); }; cancelAnimationFrame(this.raf); go();
  }
  seat(s) { const f = s.charCodeAt(0) - 97, r = +s[1] - 1; return this.me === 'w' ? r * 8 + f : (7 - r) * 8 + 7 - f; }
  draw() {
    const g = this.men.getContext('2d'), { at, men, map } = this.A, [ox, oy] = this.o, L = [], s = this.slide, n = s ? Math.min(1, (performance.now() - s.t) / 240) : 1, e = 1 - (1 - n) ** 3; if (s && n >= 1) this.slide = null; g.clearRect(0, 0, this.men.width, this.men.height);
    for (const [q, p] of this.pos) { const i = this.seat(q); let dx = 0, dy = 0, z = i; if (s && q === s.to && n < 1) { const a = map.spots[this.seat(s.from)], b = map.spots[i]; dx = (a[0] - b[0]) * (1 - e); dy = (a[1] - b[1]) * (1 - e) - 16 * Math.sin(Math.PI * e); } L.push([z, p, dx, dy]); } if (s && s.took && n < .6) L.push([this.seat(s.to) + .1, s.took, 0, 0]);
    L.sort((a, b) => (b[0] >> 3) - (a[0] >> 3) || a[0] - b[0]); for (const [z, p, dx, dy] of L) { const k = at[p + (p[1] === 'N' ? (p[0] === this.me ? 1 : 0) : '')], j = (z | 0) * 6, [x, y, w, hh, px, py] = k.slice(j, j + 6); g.drawImage(men, x, y, w, hh, px - ox + dx, py - oy + dy, w, hh); }
  }
  tick() { // both clocks, and when time runs short the room falls away and a heart beats with the seconds
    const c = this.clock; if (!c || this.gone) return; ['me', 'op'].forEach((s, i) => { const t = clockText(c.left(s)); if (t !== this.said[i]) { this.said[i] = t; digits(this.lcd[i], t.replace(/^0:0(?=\d\.)/, '0:0')); } });
    const r = c.run, left = r ? c.left(r) : 99, heat = r ? Math.max(0, Math.min(1, 1.25 - left / Math.max(1, c.low * 1.5))) : 0; if (Math.abs(heat - this.heat) > .03 || (!heat && this.heat)) { this.heat = heat; this.el.style.setProperty('--heat', heat.toFixed(2)); }
    if (r === 'me' && left < c.low) { const n = Math.floor(left * (left < c.low / 2 ? 1.6 : 1)); if (n !== this.beat && this.beat >= 0 && left > .2) thump(.45); this.beat = n; } else this.beat = -1;
  }
  async enter() { this.mark('in'); if (!still()) await new Promise(r => setTimeout(r, 900)); if (!this.gone) this.mark('live'); }
  // the arbiter's way of showing the result: both kings in the middle, on white squares when White won, on black ones when Black did
  end(res) {
    this.tick(); this.clock = null; this.heat = 0; this.el.style.setProperty('--heat', 0); this.mark('end'); const won = res === 'draw' ? '' : res === 'win' ? this.me : this.me === 'w' ? 'b' : 'w', [w, b] = won === 'w' ? ['e4', 'd5'] : won === 'b' ? ['d4', 'e5'] : ['e4', 'e5'];
    this.kings = setTimeout(() => { if (this.gone) return; for (const [s, p] of [...this.pos]) if (p[1] === 'K') this.pos.delete(s); this.pos.set(w, 'wK').set(b, 'bK'); this.draw(); }, 1600);
  }
  again() { clearTimeout(this.kings); this.mark('live'); }
  close() { if (this.gone) return; this.gone = true; clearInterval(this.timer); clearTimeout(this.kings); cancelAnimationFrame(this.raf); removeEventListener('resize', this.fit); if (this.el) this.el.remove(); document.documentElement.classList.remove('on-room'); delete document.documentElement.dataset.room; }
}
