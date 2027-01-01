// hypechess — when to show a position again: FSRS-4.5 with its published default numbers (AGPL-3.0-or-later)
// Written from the description of the algorithm by the open-spaced-repetition project.
// A memory has a stability S (days until the chance of recall falls to 90%) and a difficulty D (1 to 10).
const W = [.4872, 1.4003, 3.7145, 13.8206, 5.1618, 1.2298, .8975, .031, 1.6474, .1367, 1.0461, 2.1072, .0793, .3246, 1.587, .2272, 2.8755];
const DAY = 864e5, lim = (x, a, b) => Math.max(a, Math.min(b, x)), first = g => lim(W[4] - (g - 3) * W[5], 1, 10);
export const AGAIN = 1, HARD = 2, GOOD = 3, EASY = 4, WANT = .85;
export const recall = (m, now) => (1 + 19 / 81 * Math.max(0, now - m[3]) / DAY / m[0]) ** -.5;
// m: what is remembered of this position or null; g: how it went → the new memory
export function review(m, g, now = Date.now()) {
  let S, D, n = 1;
  if (!m) { S = W[g - 1]; D = first(g); }
  else {
    const R = recall(m, now); n = m[4] + 1; D = lim(W[7] * first(3) + (1 - W[7]) * (m[1] - W[6] * (g - 3)), 1, 10);
    S = g === AGAIN ? Math.min(m[0], W[11] * m[1] ** -W[12] * ((m[0] + 1) ** W[13] - 1) * Math.exp(W[14] * (1 - R)))
      : m[0] * (1 + Math.exp(W[8]) * (11 - m[1]) * m[0] ** -W[9] * (Math.exp(W[10] * (1 - R)) - 1) * (g === HARD ? W[15] : g === EASY ? W[16] : 1));
  }
  S = lim(S, .01, 365); const days = S * 81 / 19 * (WANT ** -2 - 1);
  return [+S.toFixed(3), +D.toFixed(2), Math.round(now + (g === AGAIN ? 6e5 : Math.max(.5, days) * DAY)), now, n];
}
// how well an answer went, from whether it was right and how much of the time it took
export const gradeOf = (ok, share) => (!ok || share > 1 ? AGAIN : share > .8 ? HARD : share < .5 ? EASY : GOOD);
