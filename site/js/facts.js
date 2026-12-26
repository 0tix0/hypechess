// Hypechess — what a player's own games say about the move their clone has just played (AGPL-3.0-or-later)
// Only numbers from their public games, always about them and never as if they said it.
import { fint } from './util.js';
import { posKey } from './brain/book5.js';
// who: the name to use ("Hikaru"), or '' when "they" is enough. Returns next(chess) → a line, or '' when there is nothing new to say
export function Facts(P, who = '') {
  const They = who || 'They', s = who ? 's' : '', st = P.stats || {}, tree = (P.book && P.book.tree) || {}; let out = false, told = 0, k = 0;
  const L = [st.won && st.games ? `${They} win${s} ${Math.round(100 * st.won / st.games)}% of the games at this speed.` : '', st.mid ? `A normal move takes ${who || 'them'} ${st.mid.toFixed(1)} seconds.` : '', st.low ? `With little time left it is ${st.low.toFixed(1)} seconds a move.` : '', st.premove ? `${Math.round(100 * st.premove)}% of ${who ? who + '’s' : 'their'} moves are premoves.` : ''].filter(Boolean);
  return ch => {
    const V = ch.history({ verbose: true }), m = V.at(-1); if (!m) return '';
    const node = tree[posKey(m.before)], n = node ? Object.values(node).reduce((a, e) => a + (e[1] || 0), 0) : 0, e = node && node[m.from + m.to + (m.promotion || '')];
    if (!out && n >= 3 && e) { told = V.length; const pc = Math.round(100 * e[1] / n); return V.length < 2 ? `${They} open${s} ${m.san} in ${pc}% of ${fint(n)} games.` : `${They} had this position ${fint(n)} times and played ${m.san} in ${pc}% of them.`; }
    if (!out && V.length > 4) { out = true; told = V.length; return `Here ${who ? who + '’s' : 'their'} usual openings end.`; }
    if (out && L.length && V.length - told >= 10) { told = V.length; return L[k++ % L.length]; } return '';
  };
}
