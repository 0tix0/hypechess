// Hypechess — ready-made clones: strong players, built once from their public Lichess games (AGPL-3.0-or-later)
// tools/clones/build.mjs makes data/clones/list.json and one file per player and speed.
import { PERSONA6 } from './persona6.js';
const PAUSED = true; // taken off the page for now; to bring them back, rebuild them with persona6.js and set this to false
let list = null;
export const famous = () => PAUSED ? Promise.resolve([]) : (list ||= fetch('/data/clones/list.json').then(r => (r.ok ? r.json() : [])).catch(() => { list = null; return []; }));
export const famousOf = async id => (await famous()).find(f => f.id.toLowerCase() === String(id).toLowerCase()) || null;
export async function famousPersona(id, cls) {
  const f = await famousOf(id); if (!f || !f.speeds[cls]) return null;
  const r = await fetch(`/data/clones/${f.file}-${cls}.json`); if (!r.ok) return null; const P = await r.json(); if (P.v !== PERSONA6) return null; P.label = f.name; return P;
}
