// Hypechess — a finished game as a link: whoever opens it watches how it ended (views/watch.js). The whole game is in the address, nothing is stored (AGPL-3.0-or-later)
import { Pos, begin, hide, sq, at, side, dawn, newDay, accuse, suspects, ACCUSE, PERK } from './shared/variant.js';
import { toast } from './util.js';

export const SHOWN = ['traitor', 'level-up']; // the modes with turns
const ABC = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_', name = n => String(n || '').replace(/[^A-Za-z0-9_-]/g, '').slice(0, 25), two = i => (i == null || i < 0 ? '00' : at(i));
const WHY = ['king', 'found', 'boom', 'both', 'stuck', 'time', 'resign', 'left', 'kings', 'still'];
// g: { mode, hero: 'w' | 'b', raw: the moves as variant.js counts them, names: { w, b }, win: 'w' | 'b' | null, why }
// Traitor also: days: [{ mine: { at }, theirs: { at } }], whom each side picked, day by day · Level up also: perk: [colour, who], the talent somebody started with
export const linkOf = g => `${location.origin}/w/${g.mode}/${[g.hero, ...(g.mode === 'traitor' ? [g.days.map(D => { const [w, b] = g.hero === 'w' ? [D.mine, D.theirs] : [D.theirs, D.mine]; return two(w.at) + two(b.at); }).join('')] : [g.perk ? g.perk.join('-') : '0', '0']), (g.win || 'd') + Math.max(0, WHY.indexOf(g.why)), name(g.names.w), name(g.names.b), g.raw.map(m => ABC[m >> 12 & 63] + ABC[m >> 6 & 63] + ABC[m & 63]).join('')].join('.')}`;
// → the game, step by step: { m, was: the position before it, day: a new day began just before, acc: somebody was accused, right, spy: a traitor struck }
export function read(mode, code) {
  const f = String(code).split('.'), T = mode === 'traitor', hero = f[0], end = f[T ? 2 : 3] || '', [nw, nb, moves] = f.slice(-3); if (!SHOWN.includes(mode) || f.length !== (T ? 6 : 7) || !/^[wb]$/.test(hero) || !/^[wbd]\d$/.test(end) || moves.length % 3 || moves.length < 6 || moves.length > 1800) return null;
  const k = /^([wb])-([a-z]+)$/.exec(T ? '' : f[1]), perk = k && Object.hasOwn(PERK, k[2]) ? [k[1] === 'b' ? 1 : 0, k[2]] : null, picks = T ? (f[1].match(/../g) || []).map(s => (/^[a-h][1-8]$/.test(s) ? sq(s) : -1)) : [], p = new Pos(begin(mode, { perk })), steps = []; let d = 0;
  const pick = () => { for (const t of [0, 1]) { const z = picks[d * 2 + t] ?? -1; if (z >= 0 && p.b[z] > 0 && side(p.b[z]) !== t) hide(p, t, z); else p.fin[t] = 4; } d++; }; if (T) pick(); const first = p.save();
  // a link somebody changed by hand ends where it stops making sense
  for (let i = 0; i < moves.length && p.win < 0; i += 3) {
    const [x, y, z] = [0, 1, 2].map(j => ABC.indexOf(moves[i + j])), m = x << 12 | y << 6 | z, day = T && dawn(p); if (day) { newDay(p); pick(); } const was = p.save();
    if (x === ACCUSE) { if (!T || !suspects(p, p.t).includes(z)) break; steps.push({ m, was, day, acc: true, right: accuse(p, z) }); continue; }
    if (!p.gen().includes(m)) break; steps.push({ m, was, day, spy: T && p.spy[p.t] === z && side(p.b[z]) !== p.t }); p.make(m);
  }
  return steps.length > 1 ? { mode, hero, perk, names: { w: name(nw) || 'White', b: name(nb) || 'Black' }, win: end[0] === 'd' ? null : end[0], why: WHY[+end[1]], first, steps, last: p.save() } : null;
}
export async function showSomeone(g, title, url = linkOf(g)) { const text = `${title}. Watch how it ended:`; if (navigator.share && matchMedia('(pointer: coarse)').matches) return navigator.share({ title, text, url }).catch(() => {}); try { await navigator.clipboard.writeText(url); toast('Link copied. Whoever opens it sees how the game ended.', 'ok'); } catch (e) { prompt('The link to this game', url); } }
