// Hypechess — Traitor: how much somebody suspects each of their own knights and bishops, from nothing but what the other side does (AGPL-3.0-or-later)
// Nobody takes their own traitor. So a piece that could have been taken and was left alone looks more and more suspicious, and that is
// also how you can make somebody throw out an innocent one.
import { side, look, suspects } from '../shared/variant.js';
const PRICE = [100, 310, 330, 500, 900, 5000];
export class Doubt {
  constructor(p, me) { this.me = me; this.w = new Map(suspects(p, me).map(i => [i, 1])); }
  // before the other side plays m on p. → [square of the piece they left alone, what it would have brought them], or null
  see(p, m) {
    const me = this.me, to = m >> 6 & 63, got = p.b[to] > 0 && side(p.b[to]) === me ? PRICE[look(p.b[to])] : 0; let out = null; if (p.t === me) return null; const L = p.gen([], true);
    for (const i of suspects(p, me)) { if (i === to) continue; let cheap = 0; for (const x of L) if ((x >> 6 & 63) === i && (x & 63) !== p.spy[1 - me]) { const v = PRICE[look(p.b[x & 63])]; if (!cheap || v < cheap) cheap = v; } if (!cheap) continue;
      const gain = PRICE[look(p.b[i])] - (p.attacked(i, me) ? Math.min(cheap, 900) : 0) - got; if (gain < 110) continue; this.w.set(i, (this.w.get(i) ?? 1) * (1 + Math.min(2.2, gain / 150))); if (!out || gain > out[1]) out = [i, gain]; }
    return out;
  }
  // after a move from a to b
  moved(a, b) { const v = this.w.get(a); this.w.delete(b); if (v != null) { this.w.delete(a); this.w.set(b, v); } }
  // [square, weight] of everybody who is still under suspicion
  list(p) { return suspects(p, this.me).map(i => [i, this.w.get(i) ?? 1]); }
}
