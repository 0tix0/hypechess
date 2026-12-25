// Hypechess — time odds against the masters: a much stronger player gets less clock than you (AGPL-3.0-or-later)
import { kv } from './util.js';
export const first = n => n.split(' ')[0], secs = t => (t % 1 ? t.toFixed(1) : String(t)) + 's';
// How much they get: win and it is more next time, lose and it is less
// kv 'odds': { 'hikaru:30': { t: their seconds next time, w, l, d, best: the most they had when you beat them } }
const key = (id, tc) => id.toLowerCase() + ':' + tc, half = x => Math.round(x * 2) / 2, baseOf = tc => +String(tc).split('+')[0];
export async function oddsOf(id, tc, theirs, mine) { const O = await kv.get('odds', {}); return O[key(id, tc)] || { t: half(baseOf(tc) * Math.max(.3, Math.min(.85, 1 - (theirs - (mine || 1500)) / 2600))), w: 0, l: 0, d: 0, best: 0 }; }
export async function saveOdds(id, tc, o, res) { const O = await kv.get('odds', {}), base = baseOf(tc), k = res === 'win' ? 'w' : res === 'loss' ? 'l' : 'd', n = { ...o, [k]: (o[k] || 0) + 1 }; if (res === 'win') { n.best = Math.max(n.best || 0, o.t); n.t = Math.min(base, half(Math.max(o.t + .5, o.t * 1.18))); } else if (res === 'loss') n.t = Math.max(2, half(Math.min(o.t - .5, o.t * .87))); O[key(id, tc)] = n; await kv.set('odds', O); return n; }
// a win with the same clock for both
export async function evenWin(id, tc, o) { const O = await kv.get('odds', {}); O[key(id, tc)] = { ...(O[key(id, tc)] || o), best: baseOf(tc) }; await kv.set('odds', O); }
// your best win against a master at any time control: { t: their seconds, base }, or null
export function bestOf(O, id) { let b = null; for (const [k, o] of Object.entries(O || {})) { if (!k.startsWith(id.toLowerCase() + ':') || !o.best) continue; const base = baseOf(k.split(':').at(-1)); if (!b || o.best / base > b.t / b.base) b = { t: o.best, base }; } return b; }
