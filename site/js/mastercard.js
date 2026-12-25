// Hypechess — a master's card: their colour, their piece and their sculpture. Beat them and the piece falls over (AGPL-3.0-or-later)
import { h, kv } from './util.js';
import { skyline } from './skyline.js';
export const first = n => n.split(' ')[0], secs = t => (t % 1 ? t.toFixed(1) : String(t)) + 's';

// ---------- time odds: how much clock a much stronger player gets. Win and they get more, lose and they get less ----------
// kv 'odds': { 'hikaru:30': { t: their seconds next time, w, l, d, best: the most they had when you beat them } }
const key = (id, tc) => id.toLowerCase() + ':' + tc, half = x => Math.round(x * 2) / 2, baseOf = tc => +String(tc).split('+')[0];
export async function oddsOf(id, tc, theirs, mine) { const O = await kv.get('odds', {}); return O[key(id, tc)] || { t: half(baseOf(tc) * Math.max(.3, Math.min(.85, 1 - (theirs - (mine || 1500)) / 2600))), w: 0, l: 0, d: 0, best: 0 }; }
export async function saveOdds(id, tc, o, res) { const O = await kv.get('odds', {}), base = baseOf(tc), k = res === 'win' ? 'w' : res === 'loss' ? 'l' : 'd', n = { ...o, [k]: (o[k] || 0) + 1 }; if (res === 'win') { n.best = Math.max(n.best || 0, o.t); n.t = Math.min(base, half(Math.max(o.t + .5, o.t * 1.18))); } else if (res === 'loss') n.t = Math.max(2, half(Math.min(o.t - .5, o.t * .87))); O[key(id, tc)] = n; await kv.set('odds', O); return n; }
// a win with the same clock for both
export async function evenWin(id, tc, o) { const O = await kv.get('odds', {}); O[key(id, tc)] = { ...(O[key(id, tc)] || o), best: baseOf(tc) }; await kv.set('odds', O); }
// your best win against a master at any time control: { t: their seconds, base }, or null
export function bestOf(O, id) { let b = null; for (const [k, o] of Object.entries(O || {})) { if (!k.startsWith(id.toLowerCase() + ':') || !o.best) continue; const base = baseOf(k.split(':').at(-1)); if (!b || o.best / base > b.t / b.base) b = { t: o.best, base }; } return b; }

// what they play far more often against weaker players than against equals
export function expect(f) { const L = []; for (const c of ['b', 'w']) for (const [m, pc] of f.weak[c].top) { const was = (f.even[c].top.find(x => x[0] === m) || [0, 0])[1]; if (pc >= 10) L.push([pc - was, (c === 'w' ? '1.' : '…') + m]); } return L.sort((a, b) => b[0] - a[0]).slice(0, 2).map(x => x[1]); }
// s: your score against their clone { w, l, d }. O: your time odds. mini: only the picture and the name
export function masterCard(f, { s = null, O = null, onclick = null, href = null, mini = false } = {}) {
  const cv = h('canvas', { 'aria-hidden': 'true' }), n = s ? s.w + s.l + s.d : 0, b = bestOf(O, f.id); let art = null;
  const small = b ? h('small', { class: 'won' }, b.t >= b.base ? 'Beaten, same clock' : `Beaten with ${secs(b.t)}`) : h('small', null, n ? `You ${s.w}, ${first(f.name)} ${s.l}${s.d ? `, ${s.d} drawn` : ''}` : mini ? `${f.title} ${f.r}` : `Likes ${expect(f).join(' and ')}`);
  const el = h(href ? 'a' : 'button', { type: href ? null : 'button', href, class: 'gmc' + (mini ? ' mini' : '') + (b ? ' beat' : '') + (b && b.t >= b.base ? ' even' : ''), style: `--c:${f.colour}`, onclick, 'aria-label': `Play a clone of ${f.name}`, onpointerenter: e => { if (e.pointerType !== 'touch' && art) art.wave(); } },
    mini ? '' : h('span', { class: 'gmc-t' }, h('i', null, f.title), h('b', { class: 'n' }, f.r)), cv, h('span', { class: 'gmc-n' }, h('b', { class: f.name.length > 15 ? 'long' : '' }, mini ? first(f.name) : f.name), small));
  el.build = () => { art = skyline(cv, f.tower, { man: 'w' + f.man, spot: f.spot, down: !!b }); }; return el;
}
