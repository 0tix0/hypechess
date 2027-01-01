// hypechess — the names of openings, from the Lichess chess-openings set (CC0) (AGPL-3.0-or-later)
let P = null;
function loadOpenings() { return P || (P = fetch('/data/openings.json').then(r => r.json()).catch(() => ({ names: {}, lines: [] }))); }
const keyOf = fen => fen.split(' ').slice(0, 4).join(' ');
// deepest named position in a list of FENs → {eco, name} or null
export async function openingName(fens) {
  const { names } = await loadOpenings();
  for (let i = Math.min(fens.length, 40) - 1; i >= 0; i--) { const n = names[keyOf(fens[i])]; if (n) return { eco: n[0], name: n[1] }; }
  return null;
}
// how many moves of this game are book: up to the last position that opening theory knows (move order doesn't matter)
export async function bookPlies(fens, ucis) {
  const { names, lines } = await loadOpenings(); let n = 0;
  for (let i = 0; i < Math.min(ucis.length, 30); i++) { const pre = ucis.slice(0, i + 1).join(' '); if (names[keyOf(fens[i + 1])] || lines.some(l => l === pre || l.startsWith(pre + ' '))) n = i + 1; }
  return n;
}
