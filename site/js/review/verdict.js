// hypechess — is this move good enough? Worked out before the position is on the board, so the answer is there at once (AGPL-3.0-or-later)
import { wp } from '../util.js';
const WIDE = 14, NODES = 70000, cache = new Map();
const win = x => (x.mate != null ? (x.mate > 0 ? 1 : 0) : wp(x.cp));
export function judge(eng, fen) {
  if (!cache.has(fen)) cache.set(fen, eng.go(fen, { nodes: NODES }, WIDE).then(r => { const m = new Map(Object.values(r.pvs).map(x => [x.move, win(x)])), v = [...m.values()]; if (!v.length) { cache.delete(fen); return null; } return { best: r.best, top: Math.max(...v), rest: m.size < WIDE ? 0 : Math.min(...v), m }; }));
  return cache.get(fen);
}
// what this move gives away, from 0 to 1. null: not known
export const loss = (V, uci) => (V ? Math.max(0, V.top - (V.m.get(uci) ?? V.m.get(uci.slice(0, 4)) ?? V.rest)) : null);
