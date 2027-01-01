// hypechess — when to stop playing for today, from your real games (AGPL-3.0-or-later)
// A session is a row of games with less than 15 minutes between them. Three losses in a row, or 40 points down, and it is over.
export function guard(games, now = Date.now() / 1000) {
  const L = games.filter(g => g.end && /^(bullet|blitz)$/.test(g.cls)).sort((a, b) => a.end - b.end); if (!L.length || now - L.at(-1).end > 5400) return null;
  let i = L.length - 1; while (i > 0 && L[i].end - L[i - 1].end < 900 + parseInt(L[i].tc, 10) * 2) i--;
  const S = L.slice(i), last = S.at(-1); let row = 0; for (let j = S.length - 1; j >= 0 && S[j].s === 0; j--) row++;
  const before = L.slice(0, i).reverse().find(g => g.cls === last.cls && g.site === last.site), first = S.find(g => g.cls === last.cls), down = last.r && (before || first).r ? last.r - (before || first).r : 0;
  return row >= 3 ? { id: last.id, why: `${row} losses in a row` } : down <= -40 ? { id: last.id, why: `${-down} points down` } : null;
}
