// Hypechess — a quick look ahead for clones (AGPL-3.0-or-later)
// The human-move model knows which moves look natural but never checks what happens next, so on its own it hangs
// pieces far more often than the real player. This asks Stockfish what each candidate move costs, and the clone then
// avoids costly moves exactly as much as the real player does (fitted per player, see persona6.js).
export const LOOK_NODES = 20000, LOOK_K = 10;
const win = (kind, v) => kind === 'mate' ? (v > 0 ? 1 : 0) : 1 / (1 + Math.exp(-0.00368208 * Math.max(-2000, Math.min(2000, v))));
export class Look {
  constructor(n = 1) { this.ws = []; this.q = []; this.n = n; }
  spawn() {
    const w = new Worker(new URL('../../engine/17/sf.js', import.meta.url)), x = { w, job: null };
    w.onmessage = e => { const l = String(e.data), j = x.job; if (!j) return;
      if (l.startsWith('bestmove')) { x.job = null; this.feed(); return j.res(j.m); }
      const s = / score (cp|mate) (-?\d+).* pv (\S+)/.exec(l); if (s) j.m.set(s[3], win(s[1], +s[2])); };
    w.onerror = () => { const j = x.job; x.job = null; x.dead = true; if (j) j.res(j.m); this.feed(); };
    w.postMessage('uci'); w.postMessage('setoption name Hash value 16'); this.ws.push(x); return x;
  }
  feed() {
    while (this.q.length) { const x = this.ws.find(y => !y.job && !y.dead); if (!x) { if (this.ws.every(y => y.dead)) this.q.splice(0).forEach(j => j.res(j.m)); return; }
      const j = x.job = this.q.shift(); x.w.postMessage('setoption name MultiPV value ' + j.k); x.w.postMessage('position fen ' + j.fen); x.w.postMessage('go nodes ' + j.nodes); }
  }
  // win chance after each of the best k moves, for the side to move
  go(fen, k, nodes = LOOK_NODES, idle = false) { while (this.ws.length < this.n) this.spawn(); return new Promise(res => { const j = { fen, k, nodes, res, m: new Map(), idle }; idle ? this.q.push(j) : this.q.splice(this.q.findIndex(x => x.idle) < 0 ? this.q.length : this.q.findIndex(x => x.idle), 0, j); this.feed(); }); }
  // work done while the opponent thinks is dropped as soon as they have moved
  drop() { const L = this.q.filter(j => j.idle); this.q = this.q.filter(j => !j.idle); L.forEach(j => j.res(j.m)); }
  async cost(fen, ucis, nodes, idle = false) { return costs(await this.go(fen, Math.min(LOOK_K, ucis.length), nodes, idle), ucis); }
  end() { this.ws.forEach(x => x.w.terminate()); this.ws = []; this.q = []; }
}
// what each move gives away (0..1), and the best win chance; moves outside the list cost at least as much as its last one
export function costs(m, ucis) {
  if (!m.size) return { best: 0.5, q: ucis.map(() => 0) };
  const v = [...m.values()], best = Math.max(...v), rest = Math.min(...v);
  return { best, q: ucis.map(u => Math.max(0, best - (m.get(u) ?? rest))) };
}
