// Hypechess — the small clone that plays in the league: made from somebody's newest games in about a second, a few thousand bytes long (AGPL-3.0-or-later)
import { Flash } from './flash.js';
import { syncPlayer, isLi, baseOf } from '../data.js';
let one = null; const engine = () => (one ||= new Flash(1)); export const ready = () => engine().load();
export const b64 = u => { let s = ''; for (let i = 0; i < u.length; i += 8192) s += String.fromCharCode(...u.subarray(i, i + 8192)); return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, ''); }, un64 = s => Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/')), c => c.charCodeAt(0));
const fast = g => { const b = +baseOf(g.tc); return b >= 30 && b <= 180; }, whole = g => !g.init && g.san.length > 9 && g.clk && g.clk.length > 5;
// their games → { who, games, moves }. tell(text, 0…1)
export async function learnFrom(id, tell = () => {}) {
  const load = ready(); load.catch(() => {}); let G = []; for (const months of [3, 13]) { G = await syncPlayer(id, (t, f, n) => tell(n ? `${n.toLocaleString()} games so far` : 'Looking for games', .1 + .6 * f), { months }); if (G.filter(g => fast(g) && whole(g)).length >= 120 || isLi(id)) break; }
  const L = G.filter(whole).sort((a, b) => b.end - a.end), Q = L.filter(fast), list = (Q.length >= 30 ? Q : [...Q, ...L.filter(g => !fast(g))]).slice(0, 320); if (list.length < 8) throw new Error(`There are too few games to learn from${G.length ? ` (${list.length})` : ''}. Play some, then try again.`);
  tell(`Learning from ${list.length} games`, .75); await load; const P = await engine().learn(list.map(g => { const [b, i] = String(g.tc).split('+'); return { san: g.san, clk: Array.from({ length: g.san.length }, (_, k) => (g.clk[k] == null ? null : g.clk[k])), base: +b, inc: +(i || 0), c: g.c, r: g.r || 1500, or: g.or || 1500, li: g.site === 'lc' }; })); if (!P) throw new Error('These games could not be read.'); tell('Done', 1); return { ...P, id, newest: list[0].end };
}
// a player for the game screen (round.js, versus.js): one of these small clones, sitting across from you
export class Light {
  constructor({ who, r, base = 60, side, seen = [] }) { Object.assign(this, { who: who ? (typeof who === 'string' ? un64(who) : who) : null, r, base, side, t: { w: [], b: [] }, low: 0 }); this.last = { w: base, b: base }; for (const m of seen) this.note(m.by, m.left); }
  note(c, left) { if (left == null) return; this.t[c].unshift(Math.max(0, this.last[c] - left)); this.t[c].length = Math.min(2, this.t[c].length); this.last[c] = left; }
  async pick(ch, { left, oppLeft, oppElo }) {
    const me = this.side, op = me === 'w' ? 'b' : 'w', H = ch.history({ verbose: true }), l = H.at(-1); if (H.length) this.note(op, oppLeft); const m = await engine().play({ fen: ch.fen(), left: { [me]: left, [op]: oppLeft }, r: { [me]: this.r, [op]: oppElo || this.r }, base: this.base, ply: H.length, t: this.t, hist: H.slice(-2).map(v => v.from + v.to + (v.promotion || '')), cap: !!(l && l.captured) }, this.who); if (!m) return null;
    this.low = m.win < .025 ? this.low + 1 : 0; if (this.low > 2 && oppLeft > 4 && Math.random() < .3) return { resign: true, ms: 900 }; const s = Math.max(.1, m.secs); this.note(me, Math.max(0, left - s)); return { move: { from: m.uci.slice(0, 2), to: m.uci.slice(2, 4), promotion: m.uci[4] }, secs: s, ms: s * 1000, pre: s <= .1 };
  }
  ponder() {} end() {}
}
