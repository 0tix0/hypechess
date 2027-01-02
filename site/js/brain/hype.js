// Hypechess — our human-move engine: inputs, and the last steps of the network (AGPL-3.0-or-later)
// The network is Maia-3 5M (CSSLab, AGPL-3.0) trained further by us on real hyperbullet, bullet, blitz and rapid games, with the clocks,
// the rhythm of the last moves and the site as extra inputs. For one position it says: which moves this kind of player makes, how long each
// would take, whether they would premove, and a small "style vector" per move that is matched to one player's own games.
import { moveIndex } from './maia-encode.js';
import { squaresOf } from './own.js';
const CH = { p: 0, n: 1, b: 2, r: 3, q: 4, k: 5 }, hat = (x, a, b, c) => (x <= a || x >= c ? 0 : x < b ? (x - a) / (b - a) : (c - x) / (c - b)), lim = (x, a, b) => Math.min(b, Math.max(a, x));
const OWN = [-2.5, -1, 0, 1, 2, 3, 4, 5, 6, 7.5, 9, 11], OPP = [-2, 0, 2, 4, 6, 8, 11], BASE = [2.5, 3.9, 4.9, 5.9, 7.5, 9.2, 11];
// 40 numbers about the clock (the same as tools/engine/hc.cpp). t, ot: seconds of the last own / opponent moves, newest first
export function context({ own, opp, base, inc = 0, ply, t = [], ot = [], site = 0, pre = false }) {
  const v = new Float32Array(40); let k = 0, x = lim(Math.log2(Math.max(own, .1)), -1, 9); for (let i = 1; i < 11; i++) v[k++] = hat(x, OWN[i - 1], OWN[i], OWN[i + 1]);
  x = lim(Math.log2(Math.max(opp, .1)), 0, 8); for (let i = 1; i < 6; i++) v[k++] = hat(x, OPP[i - 1], OPP[i], OPP[i + 1]);
  v[k++] = own / base; v[k++] = opp / base; v[k++] = lim((own - opp) / base * 2, -2, 2); x = lim(Math.log2(base), 3.9, 9.2); for (let i = 1; i < 6; i++) v[k++] = hat(x, BASE[i - 1], BASE[i], BASE[i + 1]);
  v[k++] = inc / 10; v[k++] = inc > 0 ? 1 : 0; const say = s => { const q = s == null || s < 0; v[k++] = q ? 0 : (Math.log(s + .05) + 1) / 2; v[k++] = !q && s <= .105 ? 1 : 0; };
  for (let i = 0; i < 3; i++) say(t[i]); for (let i = 0; i < 2; i++) say(ot[i]);
  v[k++] = Math.min(ply, 100) / 100; v[k++] = 1 / (1 + ply / 10); v[k++] = site; v[k++] = pre ? 1 : 0; v[k++] = 1; return v;
}
// items: { hist: [fen…] (up to 8, current last), me: 'w'|'b', self, oppo, ctx, osp (seconds the opponent just took, null: unknown), moves: [uci…], pre }
export function feeds(items, Tensor) {
  const B = items.length, tok = new Float32Array(B * 6144), se = new Float32Array(B), oe = new Float32Array(B), cx = new Float32Array(B * 40);
  items.forEach((p, j) => {
    const h = p.hist.slice(-8), n = h.length; for (let s = 0; s < 8; s++) { const i = Math.max(0, s - (8 - n)), black = (p.me === 'b') !== ((n - 1 - i) % 2 === 1); // each past board as its own side saw it
      let r = 7, f = 0; for (const c of h[i]) { if (c === ' ') break; if (c === '/') { r--; f = 0; } else if (c < '9') f += +c; else { const white = c < 'a'; tok[j * 6144 + ((black ? 7 - r : r) * 8 + f) * 96 + s * 12 + CH[c.toLowerCase()] + (black === white ? 6 : 0)] = 1; f++; } } }
    se[j] = p.self; oe[j] = p.oppo; cx.set(p.ctx, j * 40); });
  return { tokens: new Tensor('float32', tok, [B, 64, 96]), self_elo: new Tensor('float32', se, [B]), oppo_elo: new Tensor('float32', oe, [B]), ctx: new Tensor('float32', cx, [B, 40]) };
}
const gelu = x => { const a = Math.abs(x) * Math.SQRT1_2, t = 1 / (1 + .3275911 * a), e = 1 - ((((1.061405429 * t - 1.453152027) * t + 1.421413741) * t - .284496736) * t + .254829592) * t * Math.exp(-a * a); return x * .5 * (1 + (x < 0 ? -e : e)); };
export const OSP = [.1, .3, .6, 1, 1.6, 2.5, 4, 7, 12, 20, 40]; // premove chances are given for these opponent think times
// → [{ logits, wdl, phi (moves × K), time (moves × 32), premove (one per OSP) }]
// own: also what a person's own layers read (own.js): x (the squares) and hid (128 numbers behind each time). y: only the move they made counts, so T and h are for that one
const LAST = '/norm/LayerNormalization_output_0'; // the network's last layer, as it is called in the file
export function finish(items, r, Hd) {
  const { K, R } = Hd, L = r.logits_move.data, V = r.logits_value.data, A = r.a.data, Bb = r.b.data, TF = r.tf.data, TT = r.tt.data, TP = r.tp.data, PH = r.ph.data, KR = K * R, h = new Float32Array(128);
  return items.map((p, j) => {
    const n = p.moves.length, logits = new Float32Array(n), phi = new Float32Array(n * K), lo = Math.log(Math.max(0, p.osp ?? 0) + .05) / 2, wants = p.time !== false && !p.pre, one = p.y != null, time = wants ? new Float32Array(one ? 32 : n * 32) : null, hid = wants && p.own ? new Float32Array(one ? 128 : n * 128) : null;
    p.moves.forEach((u, m) => { const ix = moveIndex(u, p.me); logits[m] = ix == null ? -30 : L[j * 4352 + ix]; const q = (ix - 4096) >> 2, f = ix < 4096 ? ix >> 6 : 48 + (q >> 3), t = ix < 4096 ? ix & 63 : 56 + (q & 7);
      const a = (j * 64 + f) * KR, b = (j * 64 + t) * KR; for (let k = 0; k < K; k++) { let s = 0; for (let i = k * R; i < (k + 1) * R; i++) s += A[a + i] * Bb[b + i]; phi[m * K + k] = s / 16; }
      if (wants && (!one || m === p.y)) { const x = (j * 64 + f) * 128, y = (j * 64 + t) * 128, at = one ? 0 : m; for (let i = 0; i < 128; i++) { const e = TF[x + i] + TT[y + i] + TP[j * 128 + i] + Hd.tlo[i] * lo; if (hid) hid[at * 128 + i] = e; h[i] = gelu(e); } for (let o = 0; o < 32; o++) { let s = Hd.t2b[o]; for (let i = 0; i < 128; i++) s += Hd.t2[o * 128 + i] * h[i]; time[at * 32 + o] = s; } } });
    let premove = null; if (p.pre) premove = OSP.map(T => { const l = Math.log(T + .05) / 2; let s = Hd.p2b[0]; for (let i = 0; i < 96; i++) s += Hd.p2[i] * gelu(PH[j * 96 + i] + Hd.plo[i * 2] * l); return s; });
    const v = [V[j * 3], V[j * 3 + 1], V[j * 3 + 2]], mx = Math.max(...v), e = v.map(x => Math.exp(x - mx)), s = e[0] + e[1] + e[2]; return { logits, phi, time, hid, premove, x: p.own ? squaresOf(r[LAST].data, j, p.moves, p.me) : null, wdl: e.map(x => x / s) };
  });
}
// ---------- several copies of the network side by side ----------
export class HypePool {
  constructor(n = 1) { this.n = Math.max(1, Math.min(4, n | 0)); this.ws = []; this.seq = 0; this.per = 0; this.fails = 0; }
  spawn() {
    const w = new Worker(new URL('./hype-worker.js', import.meta.url), { type: 'module' }), pend = new Map();
    w.onmessage = e => { const m = e.data, p = pend.get(m.id); if (!p) return; pend.delete(m.id); if (m.n) this.per = this.per ? .7 * this.per + .3 * m.ms / m.n : m.ms / m.n; m.ok ? p.res(m.res) : p.rej(new Error(m.error)); };
    w.onerror = e => { console.error('engine', e.message, e.filename, e.lineno); for (const p of pend.values()) p.rej(new Error('The engine stopped')); pend.clear(); };
    return { w, call: (t, items) => new Promise((res, rej) => { const id = ++this.seq; pend.set(id, { res, rej }); w.postMessage({ id, t, items }); }) };
  }
  load() {
    return this.ready ||= (async () => { const a = this.spawn(); await a.call('load'); this.ws.push(a); const rest = Array.from({ length: this.n - 1 }, () => this.spawn()); await Promise.all(rest.map(x => x.call('load').then(() => this.ws.push(x), () => x.w.terminate()))); })().catch(e => { this.ready = null; throw e; });
  }
  async run(items, tell = () => {}) {
    await this.load(); const out = new Array(items.length); let next = 0, done = 0; if (!items.length) return out;
    // on a device short of memory one of the engines may stop: the others take over its work, and the last one is started again
    const again = [], take = () => again.pop() ?? (next < items.length ? (next += 16) - 16 : null), help = async x => { for (let i; (i = take()) != null;) { let r; try { r = await x.call('run', items.slice(i, i + 16)); } catch (e) { again.push(i); this.ws = this.ws.filter(y => y !== x); x.w.terminate(); if (++this.fails > 6) throw e; return; } r.forEach((y, k) => { out[i + k] = y; }); done += r.length; tell(done, items.length); } };
    do { if (!this.ws.length) { const a = this.spawn(); await a.call('load'); this.ws.push(a); } await Promise.all(this.ws.map(help)); } while (again.length || next < items.length); return out;
  }
  terminate() { this.ws.forEach(x => x.w.terminate()); this.ws = []; this.ready = null; }
}
let one = null; export const Hype = { load: () => (one ||= new HypePool(1)).load(), run: (i, t) => (one ||= new HypePool(1)).run(i, t) };
