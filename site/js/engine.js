// hypechess — Stockfish in a Web Worker (AGPL-3.0-or-later). Stockfish 17.1 lite (WASM), asm.js fallback.
import { replay } from './chesslib.js';
import { bus, tick, sleep, liveGames } from './util.js';

function wasmOK() { try { return typeof WebAssembly === 'object' && new WebAssembly.Module(new Uint8Array([0, 97, 115, 109, 1, 0, 0, 0])) instanceof WebAssembly.Module; } catch (e) { return false; } }

export const Eng = {
  w: null, q: [], cur: null, ready: false, name: '', skill: 20,
  init() {
    if (this.w) return;
    try {
      if (wasmOK()) { this.w = new Worker('engine/sf.js'); this.name = 'Stockfish 17.1 lite'; }
      else { const src = URL.createObjectURL(new Blob(["importScripts('https://cdn.jsdelivr.net/npm/stockfish.js@10.0.2/stockfish.js');"], { type: 'application/javascript' })); this.w = new Worker(src); this.name = 'Stockfish 10 (asm)'; }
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

// several engines side by side, for work that can be split (Game Review, finding blunders). Same answers as Eng.go; end() frees them
export const cores = () => { const n = navigator.hardwareConcurrency || 4; return Math.max(1, Math.min(matchMedia('(pointer: coarse)').matches ? 2 : 4, Math.floor(n / 2))); };
export class Pool {
  constructor(n = cores()) { this.n = n; this.ws = []; this.q = []; }
  spawn() {
    const w = new Worker('/engine/sf.js'), x = { w, job: null, dead: false }; this.ws.push(x);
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

// Analyse one game record → {ev, mt, bm} in white's point of view (same format as the server pipeline)
export async function analyseGame(g, nodes = 25000, eng = Eng) {
  const { fens } = replay(g);
  const ev = [], mt = [], bm = [];
  for (const fen of fens) {
    const r = await eng.go(fen, { nodes });
    const white = fen.split(' ')[1] === 'w', sg = white ? 1 : -1;
    if (!r.top) { // game over: mate or stalemate
      ev.push(0); mt.push(0); bm.push(''); continue;
    }
    const t = r.top;
    if (t.mate != null) { ev.push(sg * (t.mate > 0 ? 100000 - t.mate : -100000 - t.mate)); mt.push(sg * t.mate); }
    else { ev.push(sg * t.cp); mt.push(0); }
    bm.push(r.best || '');
  }
  // checkmate at the end: the side to move is mated
  const last = fens[fens.length - 1];
  if (g.how === 'checkmated') {
    const whiteToMove = last.split(' ')[1] === 'w';
    ev[ev.length - 1] = whiteToMove ? -100000 : 100000;
  }
  return { ev, mt, bm, src: 'local' };
}
export async function analyseMany(games, nodes, onProgress, shouldStop) {
  let done = 0;
  for (const g of games) {
    if (shouldStop && shouldStop()) break;
    while (liveGames.n > 0) await sleep(500); // never compete with a live game for the engine
    const e = await analyseGame(g, nodes);
    done++; onProgress && onProgress(done, games.length, g, e);
    await tick();
  }
  return done;
}
