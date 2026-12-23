// hypechess — opening names and bot book from the Lichess chess-openings set (CC0) (AGPL-3.0-or-later)
let P = null;
export function loadOpenings() { return P || (P = fetch('data/openings.json').then(r => r.json()).catch(() => ({ names: {}, lines: [] }))); }
const keyOf = fen => fen.split(' ').slice(0, 4).join(' ');
// deepest named position in a list of FENs → {eco, name} or null
export async function openingName(fens) {
  const { names } = await loadOpenings();
  for (let i = Math.min(fens.length, 40) - 1; i >= 0; i--) { const n = names[keyOf(fens[i])]; if (n) return { eco: n[0], name: n[1] }; }
  return null;
}
export function openingNameSync(fens, data) {
  for (let i = Math.min(fens.length, 40) - 1; i >= 0; i--) { const n = data.names[keyOf(fens[i])]; if (n) return { eco: n[0], name: n[1] }; }
  return null;
}
// a book move continuing the moves played so far (UCI list), or null. Lines with many sub-variations
// (main openings) are naturally picked more often.
export async function bookMove(played, maxPly = 10) {
  if (played.length >= maxPly) return null;
  const { lines } = await loadOpenings();
  const pre = played.join(' ');
  const c = lines.filter(l => (pre ? l.startsWith(pre + ' ') : true));
  if (!c.length) return null;
  const pick = c[Math.floor(Math.random() * c.length)].split(' ');
  return pick[played.length] || null;
}
// every book continuation of the moves played (UCI), repeated by how many lines use it, in a fixed order
// (the bot picks from this list with its seed, so the choice can be replayed)
export async function bookCandidates(played) {
  const { lines } = await loadOpenings();
  const pre = played.join(' '), out = [];
  for (const l of lines) { if (pre && !l.startsWith(pre + ' ')) continue; const mv = l.split(' ')[played.length]; if (mv) out.push(mv); }
  return out;
}
// how many moves of this game are book: up to the last position that opening theory knows (move order doesn't matter)
export async function bookPlies(fens, ucis) {
  const { names, lines } = await loadOpenings(); let n = 0;
  for (let i = 0; i < Math.min(ucis.length, 30); i++) { const pre = ucis.slice(0, i + 1).join(' '); if (names[keyOf(fens[i + 1])] || lines.some(l => l === pre || l.startsWith(pre + ' '))) n = i + 1; }
  return n;
}
