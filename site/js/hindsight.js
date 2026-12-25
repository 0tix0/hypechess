// Hypechess — after a game with a secret: the best chance each secret had, and whether it was taken (AGPL-3.0-or-later)
import { Pos, look, side, WAKE, OPEN, ROYAL } from './shared/variant.js';
const WORTH = [1, 3, 3, 5, 9, 50], NAME = ['pawn', 'knight', 'bishop', 'rook', 'queen', 'king'], price = c => (c & ROYAL ? 50 : WORTH[look(c)]);
// snaps: the position before every half-move, as I saw it · lasts: [from, to] of every half-move · me: 0 White, 1 Black · was: { w, b } where the secret of each side stood at the start
// → at most one line for me and one for them: { mine, i (before which half-move), from, to, took, times }
export function hindsight(mode, snaps, lasts, me, was) {
  const out = []; if (!was || !['traitor', 'undercover-queen', 'secret-king', 'ghost'].includes(mode)) return out;
  for (const s of [me, 1 - me]) {
    if (mode === 'ghost' && s !== me) continue; // where theirs stood was never on my board
    const hunted = mode === 'secret-king', z0 = was[(hunted ? 1 - s : s) ? 'b' : 'w']; if (z0 == null) continue; let z = z0, best = null, times = 0, used = 0;
    for (let i = 0; i < lasts.length && z >= 0; i++) {
      const g = snaps[i]; if (!g) break; const [a, b] = lasts[i];
      if (g.t === s && (mode !== 'traitor' || g.n >= WAKE)) {
        const p = new Pos(g); if (!hunted) p.spy[s] = z; const L = p.gen([], true).filter(m => (hunted ? (m >> 6 & 63) === z : (m & 63) === z && (mode !== 'undercover-queen' || m >> 12 === OPEN))); let top = null, v = 0;
        for (const m of L) { const x = p.b[m >> 6 & 63], w = hunted ? 50 : x > 0 ? price(x) : 0; if (w > v) { v = w; top = m; } } if (top != null && v >= 5) { if (!best || v > best.v) { best = { v, i, from: top & 63, to: top >> 6 & 63, took: hunted ? 'king' : NAME[look(p.b[top >> 6 & 63])] }; times = 1; } else if (v === best.v) times++; }
      }
      if (hunted) { if (b === z) { used = 50; z = -1; } else if (a === z) z = b; continue; }
      const mover = g.t; if (mover === s && a === z) { const x = g.b[b]; if (mode === 'traitor' || (mode === 'undercover-queen' && !(Math.abs((a & 7) - (b & 7)) <= 1 && Math.abs((a >> 3) - (b >> 3)) <= 2))) { used = x > 0 ? price(x) : 0; z = -1; } else if (mode === 'ghost' && x > 0) { used = price(x); z = -1; } else z = b; } else if (a === z) z = b; else if (b === z) z = -1;
    }
    if (best && best.v > used) out.push({ mine: s === me, ...best, times });
  }
  return out;
}
export function hindText(mode, x) {
  const n = Math.floor(x.i / 2) + 1, more = x.times > 1 ? `, and ${x.times - 1} more time${x.times > 2 ? 's' : ''}` : ''; if (mode === 'secret-king') return x.mine ? [`You could have taken their second king on move ${n}`, more] : [`They could have taken your second king on move ${n}`, more];
  const w = { traitor: 'traitor', 'undercover-queen': 'secret queen', ghost: 'ghost' }[mode]; return x.mine ? [`Your ${w} could have taken their ${x.took} on move ${n}`, more] : [`Their ${w} could have taken your ${x.took} on move ${n}`, more];
}
