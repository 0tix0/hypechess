// Hypechess — ready-made clones: strong players, built from a year of their public chess.com games (AGPL-3.0-or-later)
// tools/clones makes data/clones/list.json (what is on the cards) and one file per player and speed.
import { PERSONA6 } from './persona6.js';
let all = null;
const data = () => (all ||= fetch('/data/clones/list.json').then(r => (r.ok ? r.json() : null)).then(j => j || { list: [], avg: null }).catch(() => { all = null; return { list: [], avg: null }; }));
export const famous = async () => (await data()).list;
// a different one every day
export const ofDay = async () => { const L = await famous(); return L[Math.floor(Date.now() / 864e5) % Math.max(1, L.length)] || null; };
export const famousOf = async id => (await famous()).find(f => f.id.toLowerCase() === String(id).toLowerCase()) || null;
export async function famousPersona(id, cls) {
  const f = await famousOf(id); if (!f || !f.speeds[cls]) return null;
  const r = await fetch(`/data/clones/${f.file}-${cls}.json`); if (!r.ok) return null; const P = await r.json(); if (P.v !== PERSONA6) return null; P.label = f.name; P.ready = true; return P;
}
// anyone's sculpture, on the same scale as the masters': squares they go to more often than those players stand higher
export async function towerOf(sky) { const { avg } = await data(); if (!avg || !sky) return null; const t = sky.reduce((a, b) => a + b, 0) + 26, m = Math.max(...avg), h = sky.map((v, i) => { const r = (v + .4) / t * 1e4 / avg[i], f = avg[i] / m; return Math.max(.03, .1 + .3 * f ** .6 + (r > 1 ? 1.15 * (r - 1) : .5 * (r - 1)) * (.35 + .65 * f ** .5)); }), top = Math.max(...h); return h.map(v => Math.round(99 * v / top)); }
