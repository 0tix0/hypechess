// hypechess — a player's accuracy in one game (AGPL-3.0-or-later)
// The average of e^(-3 × expected points lost) over their moves, put on a 0–100 scale. The constants are fitted to the accuracy chess.com itself
// gave 142 sides of real bullet and blitz games: on games it had not seen, this lands 4.3 points from chess.com's number on average.
const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v)), SLOPE = 0.0031; // how steeply centipawns turn into points at club level (fitted with the accuracy)
export const slopeFor = r => (!r ? SLOPE : clamp(SLOPE + (r - 1700) / 600 * 0.00058, SLOPE, 0.004));
export function accuracyOf(losses) { if (!losses.length) return null; const m = losses.reduce((a, l) => a + Math.exp(-3 * Math.max(0, l)), 0) / losses.length; return clamp(100 - 285.4 * (1 - m), 5, 100); }
