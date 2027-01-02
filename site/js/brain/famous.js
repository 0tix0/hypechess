// Hypechess — ready-made clones: strong players, built from a year of their public chess.com games (AGPL-3.0-or-later)
// tools/clones makes data/clones/list.json (what is on the cards) and one file per player and speed.
let all = null; // [{ id, name, title, man, r, … }]
export const famous = () => (all ||= fetch('/data/clones/list.json').then(r => (r.ok ? r.json() : null)).then(j => (j && j.list) || []).catch(() => { all = null; return []; }));
export const famousOf = async id => (await famous()).find(f => f.id.toLowerCase() === String(id).toLowerCase()) || null;
export async function famousPersona(id, cls) {
  const f = await famousOf(id); if (!f || !f.speeds[cls]) return null;
  const r = await fetch(`/data/clones/${f.file}-${cls}.json?v=${f.b || 8}`); if (!r.ok) return null; const P = await r.json(); if (!(P.v >= 8)) return null; P.label = f.name; P.ready = true; return P;
}
