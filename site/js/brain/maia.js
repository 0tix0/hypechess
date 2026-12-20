// hypechess — talk to the Maia worker, plus the small maths every bot shares (AGPL-3.0-or-later)
let W = null, seq = 0, loadP = null;
const pend = new Map();
export const Maia = {
  state: 'idle', got: 0, total: 0, lastMs: 0, perPos: 0, onProgress: null,
  // rough cost of n positions in ms on this device (measured as we go)
  cost(n) { return n * (this.perPos || 25) + 4; },
  // download (first time ~7.8 MB, then cached) and start the network
  load() {
    if (loadP) return loadP;
    this.state = 'loading';
    W = new Worker(new URL('./maia-worker.js', import.meta.url), { type: 'module' });
    W.onmessage = e => {
      const m = e.data;
      if (m.t === 'progress') { this.got = m.got; this.total = m.total; this.onProgress && this.onProgress(m.got, m.total); return; }
      const p = pend.get(m.id); if (!p) return; pend.delete(m.id);
      if (m.ms != null) { this.lastMs = m.ms; if (m.n) this.perPos = this.perPos ? 0.7 * this.perPos + 0.3 * m.ms / m.n : m.ms / m.n; }
      m.ok ? p.res(m.res) : p.rej(new Error(m.error));
    };
    W.onerror = e => { this.state = 'failed'; for (const p of pend.values()) p.rej(new Error('model worker crashed')); pend.clear(); };
    loadP = this.call('load').then(() => { this.state = 'ready'; }, e => { this.state = 'failed'; loadP = null; W && W.terminate(); W = null; throw e; });
    return loadP;
  },
  ready() { return this.state === 'ready'; },
  call(t, items) { return new Promise((res, rej) => { const id = ++seq; pend.set(id, { res, rej }); W.postMessage({ id, t, items }); }); },
  // items: [{hist, self, oppo, moves}] → [{logits, wdl}]
  async run(items) { await this.load(); return items.length ? this.call('run', items) : []; },
};

// Several Maia workers side by side, for big jobs (building a clone): the positions are split into
// batches of 32 and every worker takes the next batch as soon as it is free, so a 4-core device runs
// about 3× faster than one worker. Results come back in the original order. terminate() stops everything.
export class MaiaPool {
  constructor(n = 2) { this.n = Math.max(1, Math.min(4, n | 0)); this.ws = []; this.seq = 0; }
  spawn() {
    const w = new Worker(new URL('./maia-worker.js', import.meta.url), { type: 'module' }), pend = new Map();
    w.onmessage = e => { const m = e.data; if (m.t === 'progress') return; const p = pend.get(m.id); if (!p) return; pend.delete(m.id); m.ok ? p.res(m.res) : p.rej(new Error(m.error)); };
    w.onerror = () => { for (const p of pend.values()) p.rej(new Error('model worker crashed')); pend.clear(); };
    const call = (t, items) => new Promise((res, rej) => { const id = ++this.seq; pend.set(id, { res, rej }); w.postMessage({ id, t, items }); });
    return { w, call };
  }
  // the first worker downloads the model (or reads it from the cache); the others then read the cached copy
  async load() {
    if (this.ready) return this.ready;
    return (this.ready = (async () => {
      const first = this.spawn(); this.ws.push(first); await first.call('load');
      const rest = []; for (let i = 1; i < this.n; i++) rest.push(this.spawn());
      await Promise.all(rest.map(x => x.call('load').then(() => this.ws.push(x), () => x.w.terminate()))); // a worker that fails to start is simply left out
    })());
  }
  // items → results (same order). onBatch(doneSoFar, total) after every batch.
  async run(items, onBatch = () => {}) {
    await this.load(); if (!items.length) return [];
    const out = new Array(items.length); let next = 0, done = 0;
    const loop = async ({ call }) => {
      while (next < items.length) {
        const i = next; next += 32;
        const res = await call('run', items.slice(i, i + 32));
        for (let k = 0; k < res.length; k++) out[i + k] = res[k];
        done += res.length; onBatch(done, items.length);
      }
    };
    await Promise.all(this.ws.map(loop));
    return out;
  }
  terminate() { for (const x of this.ws) x.w.terminate(); this.ws = []; this.ready = null; }
}
// the single page-wide worker, with the same run(items, onBatch) shape as a pool
export const MaiaOne = {
  load: () => Maia.load(),
  async run(items, onBatch = () => {}) { const out = []; for (let i = 0; i < items.length; i += 32) { out.push(...await Maia.run(items.slice(i, i + 32))); onBatch(out.length, items.length); } return out; },
};

// ---------- shared helpers ----------
export const uciOf = m => m.from + m.to + (m.promotion || '');
// the last 8 positions (oldest first) of a chess.js game, current position last
export function historyFens(ch, extra = []) {
  const v = ch.history({ verbose: true }); const out = v.slice(-7).map(m => m.before);
  out.push(ch.fen()); return out.concat(extra).slice(-8);
}
export function softmax(z, T = 1) {
  let m = -Infinity; for (const x of z) if (x > m) m = x;
  const e = Array.from(z, x => Math.exp((x - m) / T)), s = e.reduce((a, b) => a + b, 0);
  return e.map(x => x / s);
}
export function entropy(p) { let h = 0; for (const x of p) if (x > 1e-9) h -= x * Math.log(x); return h; }
// expected score for the side to move from the value head [loss, draw, win]
export const score = wdl => wdl[2] + 0.5 * wdl[1];
// sample an index from probabilities with nucleus (top-p) cut; r() in [0,1)
export function sample(p, r, topP = 1) {
  const order = p.map((x, i) => i).sort((a, b) => p[b] - p[a]);
  let keep = 1, cum = p[order[0]]; while (keep < order.length && cum < topP) cum += p[order[keep++]];
  let x = r() * cum; for (let k = 0; k < keep; k++) { x -= p[order[k]]; if (x <= 0) return order[k]; }
  return order[keep - 1];
}
export const argmax = a => { let b = 0; for (let i = 1; i < a.length; i++) if (a[i] > a[b]) b = i; return b; };
// clock bucket used everywhere: 0 = >50% of base left, 1 = 20-50%, 2 = 5-20%, 3 = <5% (scramble)
export const clockBucket = (left, base) => { const f = left / base; return f > 0.5 ? 0 : f > 0.2 ? 1 : f > 0.05 ? 2 : 3; };
export const BUCKET_NAMES = ['plenty of time', 'under half', 'under 20%', 'scramble (<5%)'];
