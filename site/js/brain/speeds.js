// hypechess — which games belong to which speed (AGPL-3.0-or-later)
export const SPEEDS = ['bullet', 'blitz', 'rapid'], MIN_GAMES = 20;
// chess.com's own label when there is one, else from the clock (estimated length = base + 40 × increment)
export function speedOf(g) {
  if (SPEEDS.includes(g.cls)) return g.cls;
  if (String(g.tc).includes('/')) return 'daily';
  const [b, i] = String(g.tc).split('+').map(Number), est = (b || 0) + 40 * (i || 0);
  return est < 180 ? 'bullet' : est < 600 ? 'blitz' : 'rapid';
}
const usable = g => !g.init && g.san && g.san.length >= 8 && !String(g.tc).includes('/');
// how many usable games a player has at each speed, and their favourite clock in each
export function speedCounts(games) {
  const out = {}; for (const s of SPEEDS) out[s] = { n: 0, tcs: {} };
  for (const g of games) { if (!usable(g)) continue; const s = speedOf(g); if (!out[s]) continue; out[s].n++; out[s].tcs[g.tc] = (out[s].tcs[g.tc] || 0) + 1; }
  return out;
}
// only the games a build at this speed will read (sent to the build worker instead of every game)
export function trimForBuild(games, cls) {
  const ok = games.filter(usable).sort((a, b) => a.end - b.end);
  return ok.filter(g => speedOf(g) === cls).slice(-10000).concat(ok.filter(g => speedOf(g) !== cls).slice(-3000));
}
