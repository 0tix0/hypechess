// Hypechess — the owner's last games on this device, ready to become a film (AGPL-3.0-or-later)
// Everybody else's games never come here: only the owner has the film studio (Admin, Videos).
import { h, kv, go } from './util.js';
import { ME } from './account.js';
import { Pos, KINDS, side, look } from './shared/variant.js';

export const mine = () => !!(ME.user && ME.user.role === 'admin');
export const ofFen = fen => { const b = Array(64).fill('.'); let r = 7, f = 0; for (const c of fen.split(' ')[0]) { if (c === '/') { r--; f = 0; } else if (c > '0' && c < '9') f += +c; else b[r * 8 + f++] = c; } return b.join(''); };
const ofPos = s => Array.from(new Pos(s).b, c => { if (!(c > 0)) return '.'; const k = KINDS[look(c)]; return side(c) ? k.toLowerCase() : k.toUpperCase(); }).join(''), WHAT = { spy: 'traitor', open: 'queen', show: 'ghost', boom: 'boom', king: 'king' };
export async function keep(g) { if (!mine() || g.moves.length < 6) return null; const L = (await kv.get('films', [])).filter(x => x.at !== g.at); L.unshift(g); await kv.set('films', L.slice(0, 40)); return g.at; }
// f: what the page of a mode remembers (vargame.js film) · a game against a clone: the moves of chesslib, with the position after each
export const keepMode = (mode, f, more) => keep({ at: Date.now(), mode, boards: f.snaps.map(ofPos), moves: f.moves, what: Object.fromEntries(f.saw.map((w, i) => [i, WHAT[w]]).filter(x => x[1])), spies: f.spies, hero: f.hero, ...more });
const sq = s => 'abcdefgh'.indexOf(s[0]) + (+s[1] - 1) * 8;
export const keepClone = (V, more) => keep({ at: Date.now(), mode: '', clone: true, boards: [ofFen(V[0].before), ...V.map(m => ofFen(m.after))], moves: V.map(m => [sq(m.from), sq(m.to)]), what: {}, spies: {}, ...more });
// the button after a game
export const button = at => h('button', { class: 'button button-empty', type: 'button', onclick: async () => { await kv.set('film', at); go('/admin/videos'); } }, 'Make a video');
