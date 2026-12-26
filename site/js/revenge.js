// Hypechess — who beat you last, and whom you have paid back (AGPL-3.0-or-later)
import { kv } from './util.js';
import { recentGames, isLi, nameOf } from './data.js';
import { climbOf } from './climb.js';

const slim = g => ({ id: g.id, s: g.s, opp: g.opp, or: g.or, r: g.r, end: g.end, how: g.how, tc: g.tc, site: g.site }), HOW = { timeout: 'on time', checkmated: 'by checkmate', resigned: 'after you resigned', abandoned: 'after you left' };
export const ago = t => { const m = (Date.now() / 1000 - t) / 60, n = (v, w) => `${v} ${w}${v === 1 ? '' : 's'} ago`; return m < 1.5 ? 'just now' : m < 60 ? n(Math.round(m), 'minute') : m < 1440 ? n(Math.round(m / 60), 'hour') : m < 86400 ? n(Math.round(m / 1440), 'day') : 'in ' + new Date(t * 1000).toLocaleDateString('en-GB', { month: 'long' }); };
// your last 64 games: the same ones the Play page shows
export async function last64(id) {
  const key = 'sixty:' + id.toLowerCase(), old = await kv.get(key); if (old && Date.now() - old.at < 90e3) return old.L;
  try { const all = (await recentGames(id)).filter(g => g.s != null), L = all.slice().sort((a, b) => a.end - b.end).slice(-64).map(slim); await kv.set(key, { at: Date.now(), L, C: climbOf(all) }); return L; } catch (e) { if (old) return old.L; throw e; }
}
// the people who beat you, the last one first, everybody once: { id, opp, or, tc, end, text }
export function losses(L, id, n = 6) {
  const seen = new Set([nameOf(id).toLowerCase()]), out = []; for (const g of L.slice().reverse()) { const k = (g.opp || '').toLowerCase(); if (g.s !== 0 || !k || seen.has(k) || /^(anonymous|stockfish level)/.test(k)) continue; seen.add(k); out.push({ id: (isLi(id) ? 'li:' : '') + g.opp, opp: g.opp, or: g.or, tc: g.tc, end: g.end, text: ['Beat you', ago(g.end), HOW[g.how]].filter(Boolean).join(' ').replace(/ (on time|by checkmate|after)/, ', $1') }); if (out.length === n) break; } return out;
}
export const paid = () => kv.get('revenge', {});
export const isPaid = (R, x) => (R[x.id.toLowerCase()] || 0) > x.end * 1000;
export async function payBack(id) { const R = await paid(); R[id.toLowerCase()] = Date.now(); await kv.set('revenge', R); }
