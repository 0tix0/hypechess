// Hypechess — pieces in your own colours: any set, drawn again with the two colours you pick (AGPL-3.0-or-later)
// Every colour in the drawing is placed on a line from its darkest to its lightest part. The big area takes your colour, outlines and details stay readable next to it.
import { prefs } from './util.js';
export const SIDES = ['w', 'b'], KINDS = ['K', 'Q', 'R', 'B', 'N', 'P'];
const NAMED = { white: '#ffffff', black: '#000000' };
const rgb = h => { h = NAMED[h] || h; if (h.length === 4 || h.length === 5) h = '#' + [1, 2, 3].map(i => h[i] + h[i]).join(''); return [1, 3, 5].map(i => parseInt(h.slice(i, i + 2), 16)); }, hex = a => '#' + a.map(v => Math.round(Math.max(0, Math.min(255, v))).toString(16).padStart(2, '0')).join('');
export const mix = (a, b, t) => { const x = rgb(a), y = rgb(b); return hex(x.map((v, i) => v + (y[i] - v) * t)); }, light = c => { const [r, g, b] = rgb(c); return (r * .299 + g * .587 + b * .114) / 255; };
// one drawing in one colour. main: how light the big area of this set is, so that it lands exactly on your colour
export function tint(svg, side, colour, main) {
  const l = light(colour), w = side === 'w', edge = w ? mix(colour, '#000000', l > .35 ? .86 : .62) : mix(colour, '#000000', .72), top = mix(colour, '#ffffff', w ? .5 : l > .45 ? .82 : .74);
  const one = c => { const v = light(c); return v <= main + .015 ? (main < .04 ? colour : mix(edge, colour, Math.min(1, v / main) ** (w ? 1.15 : 1))) : mix(colour, top, Math.min(1, (v - main) / (1 - main)) ** .9); };
  let s = svg.replace(/#(?:[0-9a-f]{8}|[0-9a-f]{6}|[0-9a-f]{3,4})\b(?![\w-]*\))/gi, one).replace(/((?:fill|stroke|stop-color)\s*[:=]\s*["']?)(white|black)\b/gi, (m, a, c) => a + one(c.toLowerCase()));
  if (!/\sfill=/.test(s.match(/<svg[^>]*>/)[0])) s = s.replace('<svg', `<svg fill="${one('#000000')}"`); return s; // parts without a colour of their own are black
}
const levels = {}, picture = svg => new Promise((ok, no) => { const i = new Image(); i.onload = () => ok(i); i.onerror = no; i.src = 'data:image/svg+xml,' + encodeURIComponent(svg.replace('<svg', '<svg data-x="1"')); });
// measured on the drawing itself: the middle value of all its pixels
export const level = (set, side) => (levels[set + side] ||= (async () => { const cv = document.createElement('canvas'), n = 40, c = cv.getContext('2d', { willReadFrequently: true }), L = []; cv.width = cv.height = n; for (const k of ['N', 'R']) { const im = await picture(await drawing(set, side + k)); c.clearRect(0, 0, n, n); c.drawImage(im, 0, 0, n, n); const d = c.getImageData(0, 0, n, n).data; for (let i = 0; i < d.length; i += 4) if (d[i + 3] > 250) L.push((d[i] * .299 + d[i + 1] * .587 + d[i + 2] * .114) / 255); } L.sort((a, b) => a - b); return L[L.length * (side === 'w' ? .6 : .5) | 0] ?? (side === 'w' ? 1 : 0); })().catch(e => { delete levels[set + side]; throw e; }));
export const painted = async (set, p, colour) => uri(tint(await drawing(set, p), p[0], colour, await level(set, p[0])));
const files = {}; export const drawing = (set, p) => (files[set + p] ||= fetch(new URL(`../piece/${set}/${p}.svg`, import.meta.url)).then(r => { if (!r.ok) throw new Error('piece'); return r.text(); }).catch(e => { delete files[set + p]; throw e; }));
export const uri = svg => `url("data:image/svg+xml,${encodeURIComponent(svg)}")`;
export const MEN = [['', 'As drawn'], ['w:#f6e7c8,b:#5a3a22', 'Wood'], ['w:#ffd86b,b:#23355c', 'Gold'], ['w:#e8f3ff,b:#1f5f8b', 'Ice'], ['w:#ffe3ea,b:#8c2f4b', 'Wine'], ['w:#eafbe7,b:#2c6b46', 'Forest'], ['w:#f1f1f1,b:#d0342c', 'Red'], ['w:#d9d2ff,b:#4b3a99', 'Violet']];
export const readMen = t => { const m = /^w:(#[0-9a-f]{6}),b:(#[0-9a-f]{6})$/i.exec(t || ''); return m ? { w: m[1], b: m[2] } : null; };
// the page's rule sheet for your pieces. No colours chosen: nothing is changed
let turn = 0; export async function useMen(set, own = prefs.get('men', '')) {
  const my = ++turn, D = document.documentElement, C = readMen(own), st = document.getElementById('men-own') || document.head.appendChild(Object.assign(document.createElement('style'), { id: 'men-own' })); if (!C) { st.textContent = ''; const l = document.getElementById('men-kept'); if (l) l.remove(); delete D.dataset.men; delete D.dataset.sheet; return; }
  try { const build = async () => { const L = await Promise.all(SIDES.flatMap(s => KINDS.map(async k => `html[data-men] .hbp.${s}${k},html[data-men] .cap.${s}${k},html[data-men] .man.${s}${k}{background-image:${await painted(set, s + k, C[s])}!important}`))); return L.join('\n'); }; const { made } = await import('./skin.js'); let text = ''; const url = await made(`m-${set}-${C.w.slice(1)}-${C.b.slice(1)}.css`, async () => new Blob([text = await build()], { type: 'text/css' })); if (my !== turn) return;
    const l = document.getElementById('men-kept'); if (url && l && l.getAttribute('href') === url) { D.dataset.men = '1'; D.dataset.sheet = url; return; } // the page came with it
    text ||= url ? await (await fetch(url)).text() : await build(); if (my !== turn) return; if (l) l.remove(); st.textContent = text; D.dataset.men = '1'; if (url) D.dataset.sheet = url; else delete D.dataset.sheet; } catch (e) { /* the set stays as drawn */ }
}
