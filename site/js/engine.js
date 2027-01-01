// hypechess — Stockfish in a Web Worker (AGPL-3.0-or-later). Stockfish 17.1 lite (WASM), asm.js fallback.
import { bus } from './util.js';

function wasmOK() { try { return typeof WebAssembly === 'object' && new WebAssembly.Module(new Uint8Array([0, 97, 115, 109, 1, 0, 0, 0])) instanceof WebAssembly.Module; } catch (e) { return false; } }

export const Eng = {
  w: null, q: [], cur: null, ready: false, name: '', skill: 20,
  init() {
    if (this.w) return;
    try {
      if (!wasmOK()) return; this.w = new Worker('/engine/17/sf.js'); this.name = 'Stockfish 17.1 lite';
      this.w.onmessage = e => this.on(String(e.data));
      this.w.onerror = () => { this.ready = false; };
      this.post('uci'); this.post('setoption name Hash value 32'); this.post('isready');
    } catch (e) { this.w = null; }
  },
  post(c) { this.w && this.w.postMessage(c); },
  on(l) {
    if (l === 'readyok') { this.ready = true; bus.emit('engine'); }
    const c = this.cur; if (!c) return;
    if (l.startsWith('info') && l.includes(' pv ')) {
      const mp = +(l.match(/ multipv (\d+)/) || [0, 1])[1];
      const pv = l.match(/ pv (.+)$/)[1].split(' ');
      const cp = l.match(/ score cp (-?\d+)/), mt = l.match(/ score mate (-?\d+)/);
      c.pvs[mp] = { pv, move: pv[0], cp: cp ? +cp[1] : null, mate: mt ? +mt[1] : null };
    } else if (l.startsWith('bestmove')) {
      this.cur = null; const b = l.split(' ')[1];
      c.res({ best: b === '(none)' ? null : b, pvs: c.pvs, top: c.pvs[1] || null }); this.next();
    }
  },
  // limit: {nodes} | {movetime} | {depth}; returns scores from the side to move
  go(fen, limit = { movetime: 100 }, multipv = 1, skill = 20, clear = false) {
    this.init();
    return new Promise(res => {
      if (!this.w) return res({ best: null, pvs: {}, top: null });
      this.q.push({ fen, limit, multipv, skill, clear, res, pvs: {} }); if (!this.cur) this.next();
    });
  },
  next() {
    const j = this.q.shift(); if (!j) return; this.cur = j;
    if (j.skill !== this.skill) { this.post('setoption name Skill Level value ' + j.skill); this.skill = j.skill; }
    if (j.clear) this.post('ucinewgame'); // fresh hash: the same position gives the same answer
    this.post('setoption name MultiPV value ' + j.multipv);
    this.post('position fen ' + j.fen);
    const L = j.limit, parts = []; // nodes and movetime can be combined: whichever comes first stops the search
    if (L.nodes) parts.push('nodes ' + L.nodes); if (L.depth) parts.push('depth ' + L.depth); if (L.movetime || !parts.length) parts.push('movetime ' + (L.movetime || 100));
    this.post('go ' + parts.join(' '));
  },
  stop() { this.q.forEach(j => j.res({ best: null, pvs: {}, top: null })); this.q = []; if (this.cur) this.post('stop'); },
};

// several engines side by side, for work that can be split (reading a whole game, finding tactics). Same answers as Eng.go; end() frees them
export const cores = () => { const n = navigator.hardwareConcurrency || 4; return Math.max(1, Math.min(matchMedia('(pointer: coarse)').matches ? 2 : 4, Math.floor(n / 2))); };
export class Pool {
  constructor(n = cores()) { this.n = n; this.ws = []; this.q = []; }
  spawn() {
    const w = new Worker('/engine/17/sf.js'), x = { w, job: null, dead: false }; this.ws.push(x);
    const out = j => ({ best: j.best || null, pvs: j.pvs, top: j.pvs[1] || null });
    w.onmessage = e => { const l = String(e.data), j = x.job; if (!j) return;
      if (l.startsWith('bestmove')) { const b = l.split(' ')[1]; j.best = b === '(none)' ? null : b; x.job = null; j.res(out(j)); return this.feed(); }
      const q = / multipv (\d+) .*score (cp|mate) (-?\d+).* pv (.+)$/.exec(l); if (q) { const pv = q[4].split(' '); j.pvs[q[1]] = { pv, move: pv[0], cp: q[2] === 'cp' ? +q[3] : null, mate: q[2] === 'mate' ? +q[3] : null }; } };
    w.onerror = () => { x.dead = true; const j = x.job; x.job = null; if (j) this.q.unshift(j); if (this.ws.every(y => y.dead)) this.q.splice(0).forEach(k => Eng.go(k.fen, k.limit, k.k).then(k.res)); else this.feed(); }; // no worker left: the page's own engine does it
    w.postMessage('uci'); w.postMessage('setoption name Hash value 16');
  }
  feed() { for (const x of this.ws) { if (x.job || x.dead || !this.q.length) continue; const j = x.job = this.q.shift(); x.w.postMessage('setoption name MultiPV value ' + j.k); x.w.postMessage('position fen ' + j.fen); x.w.postMessage('go nodes ' + j.limit.nodes); } }
  go(fen, limit, k = 1) { if (this.over) return Promise.resolve({ best: null, pvs: {}, top: null }); while (this.ws.length < this.n) this.spawn(); return new Promise(res => { this.q.push({ fen, limit, k, res, pvs: {} }); this.feed(); }); }
  end() { this.over = true; this.ws.forEach(x => { x.w.terminate(); if (x.job) x.job.res({ best: null, pvs: {}, top: null }); }); this.q.splice(0).forEach(j => j.res({ best: null, pvs: {}, top: null })); this.ws = []; }
}

// ---------- Stockfish 19, for the analysis page ----------
// 'lite' is there at once (2 MB). 'full' is the whole engine, 99 MB: it is downloaded once in four packed parts and kept on this device.
// Both use several processor cores where the browser allows it (the page has to be cross-origin isolated, see site/_headers); else one.
const V19 = '/engine/19/', PARTS = 4, FULL = 79092922, BOX19 = 'hypechess-engine-19';
export const threads = () => { const n = navigator.hardwareConcurrency || 2; return !window.crossOriginIsolated || typeof SharedArrayBuffer === 'undefined' ? 1 : Math.max(1, Math.min(matchMedia('(pointer: coarse)').matches ? 3 : 16, n > 4 ? n - 2 : n - 1)); };
export const canFull = () => threads() > 1 && typeof DecompressionStream !== 'undefined' && !matchMedia('(pointer: coarse)').matches;
export const hasFull = async () => { try { const c = await caches.open(BOX19), k = await c.keys(); return k.length >= PARTS; } catch (e) { return false; } };
let fullUrl = null;
export function getFull(onProgress = () => {}) { return fullUrl ||= (async () => {
  const c = await caches.open(BOX19).catch(() => null), got = new Array(PARTS).fill(0), tell = () => onProgress(Math.min(1, got.reduce((a, b) => a + b, 0) / FULL));
  const part = async i => { const u = `${V19}full.part${i}`, had = c && await c.match(u); if (had) { const b = await had.blob(); got[i] = b.size; tell(); return b; } const r = await fetch(u); if (!r.ok) throw new Error('The engine could not be downloaded.'); const L = [], rd = r.body.getReader(); for (;;) { const { done, value } = await rd.read(); if (done) break; L.push(value); got[i] += value.length; tell(); } const b = new Blob(L); if (c) await c.put(u, new Response(b)).catch(() => {}); return b; };
  const all = []; for (let i = 0; i < PARTS; i++) all.push(await part(i)); if (all.reduce((a, b) => a + b.size, 0) !== FULL) { await caches.delete(BOX19); throw new Error('The engine did not arrive whole. Try again.'); }
  const wasm = await new Response(new Blob(all).stream().pipeThrough(new DecompressionStream('gzip'))).blob(); return URL.createObjectURL(new Blob([wasm], { type: 'application/wasm' }));
})().catch(e => { fullUrl = null; throw e; }); }

// one position for as long as it is looked at: on({ depth, nps, lines: [{ cp, mate, pv }] }) is called with every new depth. A new position replaces the old one
export class Stream {
  constructor() { this.w = null; this.want = null; this.now = null; this.kind = 'lite'; this.n = threads(); this.deep = false; }
  // kind: 'lite' or 'full'. url: where the full engine is, from getFull()
  use(kind, url) { if (kind === this.kind && this.w) return; this.kind = kind; this.url = url; this.end(); }
  make() {
    const src = this.kind === 'full' ? `${V19}full.js#${encodeURIComponent(this.url)}` : V19 + (this.n > 1 ? 'lite.js' : 'single.js'), w = this.w = new Worker(src);
    w.onmessage = e => this.hear(String(e.data)); w.onerror = () => { if (this.w !== w) return; const j = this.now || this.want; w.terminate(); this.w = this.now = null; if (this.kind === 'full') { this.kind = 'lite'; if (this.fail) this.fail(); } else if (this.n > 1) this.n = 1; else return; if (j) { this.want = j; this.make(); this.next(); } }; // too much for this device: the small one instead of the large one, and then one core instead of many
    w.postMessage('uci'); if (this.n > 1) w.postMessage('setoption name Threads value ' + this.n); w.postMessage('setoption name Hash value ' + (this.n > 1 ? 256 : 64));
  }
  run(fen, k, on) { this.want = { fen, k, on, L: [], depth: 0 }; if (!this.w) this.make(); if (this.now) this.w.postMessage('stop'); else this.next(); }
  next() { const j = this.now = this.want; this.want = null; if (!j) return; this.w.postMessage('setoption name MultiPV value ' + j.k); this.w.postMessage('position fen ' + j.fen); this.w.postMessage(this.deep ? 'go infinite' : 'go depth 34 movetime 60000'); }
  hear(l) {
    const j = this.now; if (!j) return; if (l.startsWith('bestmove')) { this.now = null; if (this.want) this.next(); return; } if (this.want || / (lower|upper)bound /.test(l)) return;
    const m = / depth (\d+) .*?multipv (\d+) .*?score (cp|mate) (-?\d+).* pv (.+)$/.exec(l); if (!m) return; const s = / nps (\d+)/.exec(l); if (s) j.nps = +s[1];
    j.L[m[2] - 1] = { cp: m[3] === 'cp' ? +m[4] : null, mate: m[3] === 'mate' ? +m[4] : null, pv: m[5].split(' ') }; j.depth = +m[1]; clearTimeout(j.t); j.t = setTimeout(() => { if (this.now === j && !this.want) j.on({ depth: j.depth, nps: j.nps, lines: j.L.filter(Boolean) }); }, 30);
  }
  stop() { this.want = null; if (this.now) { clearTimeout(this.now.t); this.now.on = () => {}; this.w.postMessage('stop'); } }
  end() { if (this.w) this.w.terminate(); this.w = this.now = this.want = null; }
}
