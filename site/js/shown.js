// Hypechess — a finished game as a link: whoever opens it watches how it ended (views/watch.js). The whole game is in the address, nothing is stored (AGPL-3.0-or-later)
import { Pos, begin, hide, sq, at } from './shared/variant.js';
import { toast } from './util.js';

export const SHOWN = ['traitor', 'undercover-queen', 'secret-king', 'bomb', 'level-up']; // the modes where both sides know every move that was played
const ABC = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_', name = n => String(n || '').replace(/[^A-Za-z0-9_-]/g, '').slice(0, 25);
const WHY = ['king', 'found', 'boom', 'both', 'stuck', 'time', 'resign', 'left', 'kings', 'still'];
// g: { mode, hero: 'w' | 'b', spies: { w, b }, raw: the moves as variant.js counts them, names: { w, b }, win: 'w' | 'b' | null, why }
export const linkOf = g => `${location.origin}/w/${g.mode}/${[g.hero, g.spies.w == null || g.spies.w < 0 ? 0 : at(g.spies.w), g.spies.b == null || g.spies.b < 0 ? 0 : at(g.spies.b), (g.win || 'd') + Math.max(0, WHY.indexOf(g.why)), name(g.names.w), name(g.names.b), g.raw.map(m => ABC[m >> 12 & 63] + ABC[m >> 6 & 63] + ABC[m & 63]).join('')].join('.')}`;
export function read(mode, code) {
  const [hero, w, b, end, nw, nb, moves = ''] = String(code).split('.'); if (!SHOWN.includes(mode) || !/^[wb]$/.test(hero) || !/^[wbd]\d$/.test(end || '') || moves.length % 3 || moves.length < 6 || moves.length > 1500) return null; const p = new Pos(begin(mode)), S = { w: /^[a-h][1-8]$/.test(w) ? sq(w) : -1, b: /^[a-h][1-8]$/.test(b) ? sq(b) : -1 }; if (S.w >= 0) hide(p, 0, S.w); if (S.b >= 0) hide(p, 1, S.b); const first = p.save(), raw = [];
  for (let i = 0; i < moves.length; i += 3) { const [x, y, z] = [0, 1, 2].map(k => ABC.indexOf(moves[i + k])), m = x << 12 | y << 6 | z; if (p.win >= 0 || !p.gen().includes(m)) break; raw.push(m); p.make(m); } // a link somebody changed by hand ends where it stops making sense
  return raw.length > 1 ? { mode, hero, spies: S, names: { w: name(nw) || 'White', b: name(nb) || 'Black' }, win: end[0] === 'd' ? null : end[0], why: WHY[+end[1]], first, raw } : null;
}
export async function showSomeone(g, title) { const url = linkOf(g), text = `${title}. Watch how it ended:`; if (navigator.share && matchMedia('(pointer: coarse)').matches) return navigator.share({ title, text, url }).catch(() => {}); try { await navigator.clipboard.writeText(url); toast('Link copied. Whoever opens it sees how the game ended.', 'ok'); } catch (e) { prompt('The link to this game', url); } }
