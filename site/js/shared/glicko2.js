// hypechess — Glicko-2 (Glickman 2012), instant per-game updates like Lichess (AGPL-3.0-or-later)
// Shared by the browser (previews) and the server (official ratings).
export const G2 = { start: 1500, rd: 350, vol: 0.06, tau: 0.75, minRd: 45, maxRd: 500, maxVol: 0.1, periodsPerDay: 0.21436, provisionalRd: 110 };
const SCALE = 173.7178;
const g = phi => 1 / Math.sqrt(1 + (3 * phi * phi) / (Math.PI * Math.PI));
const E = (mu, muj, phij) => 1 / (1 + Math.exp(-g(phij) * (mu - muj)));
// RD grows while a player is inactive (Lichess: RD 60 → 110 in about a year)
export function decayRd(rd, vol, days) {
  const phi = rd / SCALE, p = Math.sqrt(phi * phi + vol * vol * Math.max(0, days) * G2.periodsPerDay);
  return Math.min(G2.maxRd, p * SCALE);
}
// one game: player {r, rd, vol}, opponent {r, rd}, score 1 / 0.5 / 0 → new {r, rd, vol}
export function rate(p, o, s) {
  const mu = (p.r - 1500) / SCALE, phi = p.rd / SCALE, muj = (o.r - 1500) / SCALE, phij = o.rd / SCALE, sig = p.vol;
  const gj = g(phij), e = E(mu, muj, phij);
  const v = 1 / (gj * gj * e * (1 - e));
  const delta = v * gj * (s - e);
  // new volatility: Illinois algorithm
  const a = Math.log(sig * sig), tau = G2.tau, eps = 1e-6;
  const f = x => { const ex = Math.exp(x), d = phi * phi + v + ex; return (ex * (delta * delta - phi * phi - v - ex)) / (2 * d * d) - (x - a) / (tau * tau); };
  let A = a, B;
  if (delta * delta > phi * phi + v) B = Math.log(delta * delta - phi * phi - v);
  else { let k = 1; while (f(a - k * tau) < 0) k++; B = a - k * tau; }
  let fA = f(A), fB = f(B), n = 0;
  while (Math.abs(B - A) > eps && n++ < 100) { const C = A + ((A - B) * fA) / (fB - fA), fC = f(C); if (fC * fB <= 0) { A = B; fA = fB; } else fA /= 2; B = C; fB = fC; }
  const sigNew = Math.min(G2.maxVol, Math.exp(A / 2));
  const phiStar = Math.sqrt(phi * phi + sigNew * sigNew);
  const phiNew = 1 / Math.sqrt(1 / (phiStar * phiStar) + 1 / v);
  const muNew = mu + phiNew * phiNew * gj * (s - e);
  return { r: SCALE * muNew + 1500, rd: Math.max(G2.minRd, Math.min(G2.maxRd, SCALE * phiNew)), vol: sigNew };
}
export const provisional = rd => rd > G2.provisionalRd;
