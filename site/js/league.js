// Hypechess — your clone in the league: joining, looking what it did, keeping it up to date (AGPL-3.0-or-later). The server side is worker/src/league.js
import { h, kv, bus } from './util.js';
import { api } from './account.js';
import { isLi, nameOf } from './data.js';
import { photo, face } from './who.js';
import { famous } from './brain/famous.js';
import { tile } from './clones.js';
import { b64 } from './brain/light.js';
export const keyFor = id => String(id || '').toLowerCase(), idOf = c => (c.k.startsWith('li:') ? 'li:' + c.n : c.n);
let mine = null; // { k, own, seen, learned, at }
export const myClone = async () => (mine ||= await kv.get('league', null)), keep = async v => { mine = v ? { ...v, at: Date.now() } : null; if (v) await kv.set('league', mine); else await kv.del('league'); bus.emit('league'); return mine; }; bus.on('saves', () => { mine = null; });
let skew = 0; const timed = async p => { const t = Date.now(), r = await p, s = Date.now(); if (r && r.now) skew = r.now + (s - t) / 2 - s; return r; }; export const there = () => Date.now() + skew, here = t => t - skew; // the server's clock, and a moment of it on ours
export const table = () => timed(api('/league')), look = async k => { const m = await myClone(); return timed(api('/league/clone', { k, own: m && m.k === k ? m.own : '' })); }, game = id => api('/league/g/' + id), battled = id => api('/league/b/' + id);
// put somebody's clone in. P: from light.js learnFrom. Returns { k, there } — there: it was in already
export async function join(id, P) { const r = await api('/league/join', { name: nameOf(id), li: isLi(id), who: b64(P.who) }); if (r.own) await keep({ k: r.k, own: r.own, seen: Date.now(), learned: P.newest || 0 }); else await keep({ k: r.k, own: '', seen: Date.now(), learned: 0 }); return r; }
export const relearn = async P => { const m = await myClone(); if (!m || !m.own) return; await api('/league/learn', { k: m.k, own: m.own, who: b64(P.who) }); await keep({ ...m, learned: P.newest || 0 }); };
export async function leave() { const m = await myClone(); if (m && m.own) await api('/league/leave', { k: m.k, own: m.own }).catch(e => { if (e.status !== 404) throw e; }); await keep(null); }
export const take = async g => { const m = await myClone(); return api('/league/take', { k: m.k, own: m.own, g }); }, took = async x => { const m = await myClone(); return api('/league/took', { k: m.k, own: m.own, ...x }); };
export const battle = (a, b) => api('/league/battle', { a, b });

// ---------- a line of its diary ----------
export const line = x => ({ g: x[0], end: x[1], k: x[2], n: x[3], t: x[4], r: x[5], c: x[6] ? 'b' : 'w', s: x[7], how: x[8], moves: x[9], d: x[10], lo: x[11], hi: x[12], left: x[13], foe: x[14], took: x[15] });
// what happened, in a few true words
export function said(x) {
  const m = x.moves, back = x.lo <= 12, gave = x.hi >= 88; if (x.s === 1) return x.how === 'mate' ? (back ? 'Was lost, then gave mate' : m <= 18 ? `Mate in only ${m} moves` : `Mate in ${m} moves`) : x.how === 'time' ? (back ? 'Was lost, won on time' : x.left < 3 ? `Won on time with ${x.left.toFixed(1)} s left` : 'Won on time') : back ? 'Came back from a lost game' : `They gave up after ${m} moves`;
  if (x.s === 0) return x.how === 'mate' ? (gave ? 'Was winning, then got mated' : `Got mated in ${m} moves`) : x.how === 'time' ? (gave ? 'Was winning, ran out of time' : 'Ran out of time') : gave ? 'Threw away a won game' : `Gave up after ${m} moves`;
  return x.how === 'stalemate' ? (gave ? 'Stalemate in a won game' : back ? 'Saved by stalemate' : 'Stalemate') : x.how === 'repetition' ? 'Draw by repetition' : x.how === 'time' ? 'Time out, nothing left to mate with' : 'Draw';
}
export const signed = d => (d > 0 ? '+' + d : d < 0 ? '−' + -d : '±0');
// ---------- faces ----------
let F = null; famous().then(L => { F = new Map(L.map(f => [f.id.toLowerCase(), f])); bus.emit('faces'); }).catch(() => {});
const man = p => h('i', { class: 'man b' + p.toUpperCase(), style: `background-image:url(/piece/${document.documentElement.dataset.piece || 'cburnett'}/b${p.toUpperCase()}.svg)` });
export function pic(c, cls = '') { if (c.t === 'm') { const f = F && F.get(c.k); return f ? tile(f, cls) : face({ name: c.n }, cls); } if (c.t === 'h') return h('span', { class: 'face house ' + cls }, man(c.man || 'p')); return c.a ? face({ name: c.n, pic: c.a }, cls) : photo(idOf(c), cls, c.n); }
export const short = c => c.n;
export const kind = c => (c.t === 'm' ? 'Master' : c.t === 'h' ? 'House clone' : '');
