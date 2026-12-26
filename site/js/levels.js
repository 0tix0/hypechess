// Hypechess — the levels of the computer in ordinary chess, and how it stands between you and each of them (AGPL-3.0-or-later)
import { h, kv } from './util.js';
export const SAYS = r => (r < 1000 ? 'New player' : r < 1400 ? 'Casual player' : r < 1800 ? 'Club player' : r < 2300 ? 'Strong player' : 'Very strong, and it aims at your weak openings');
// { 1200: { w, l, d } }
export const met = () => kv.get('met', {});
export async function count(r, res) { if (res === 'abort') return; const S = await met(), x = { w: 0, l: 0, d: 0, ...S[r] }; x[res === 'win' ? 'w' : res === 'loss' ? 'l' : 'd']++; S[r] = x; await kv.set('met', S); }
// after a win: the level above
export const nextLevel = (r, bots, onclick) => { const L = bots.slice().sort((a, b) => a.r - b.r), n = L[L.findIndex(b => b.r === +r) + 1]; return n ? h('button', { class: 'button big', onclick: () => onclick(n.r) }, `Next level: ${n.r}`) : null; };
