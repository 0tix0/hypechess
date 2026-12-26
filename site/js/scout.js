// Hypechess — an engine that looks at whatever is on the board, deeper and deeper (AGPL-3.0-or-later)
// It has a worker of its own. A new position ends the old search at once, and what has been seen is remembered, so going back costs nothing.
const small = () => matchMedia('(pointer: coarse)').matches;
export class Scout {
  // on({ fen, depth, k, lines: [{ move, pv, cp, mate }], done }): seen from the side to move, best line first. on(null): there is no engine here
  constructor(on) { this.on = on; this.seen = new Map(); this.w = null; this.job = null; this.want = null; this.last = 0; this.t = 0; }
  open() {
    if (this.w) return; try { this.w = new Worker('/engine/sf.js'); } catch (e) { this.w = null; this.on(null); return; }
    const w = this.w; w.onmessage = e => { if (this.w === w) this.hear(String(e.data)); }; w.onerror = () => { if (this.w !== w) return; this.end(); this.on(null); }; for (const c of ['uci', `setoption name Hash value ${small() ? 16 : 64}`]) w.postMessage(c);
  }
  // fen: a legal position with at least one move · n: how many moves there are · k: how many lines you want · more: look longer than usual
  look(fen, n, k = 3, more = 0) {
    k = Math.min(k, n); const goal = (small() ? 20 : 24) + more, old = this.seen.get(fen), W = { fen, k, goal, ms: (small() ? 8000 : 18000) * (more ? 5 : 1) }; if (this.want && this.want.fen === fen && this.want.k === k && this.want.goal === goal && this.job) return; this.want = W;
    if (old && old.k >= k) { this.on(old); if (old.goal >= goal) { this.want = null; if (this.job) this.say('stop'); return; } }
    this.open(); if (this.job) this.say('stop'); else this.begin();
  }
  say(c) { if (this.w) this.w.postMessage(c); }
  begin() { const W = this.want; if (!W || !this.w) return; this.job = { ...W, of: W, part: {}, depth: 0 }; this.say('setoption name MultiPV value ' + W.k); this.say('position fen ' + W.fen); this.say(`go depth ${W.goal} movetime ${W.ms}`); }
  hear(l) {
    const J = this.job; if (l.startsWith('bestmove')) { this.job = null; if (J && J.of === this.want) { this.want = null; const o = this.seen.get(J.fen); if (o && o.of === J.of) { o.goal = J.goal; o.done = true; this.tell(o, true); } return; } this.begin(); return; }
    if (!J || J.of !== this.want || !l.startsWith('info') || / (lower|upper)bound/.test(l)) return; const q = / depth (\d+) .*?multipv (\d+) .*?score (cp|mate) (-?\d+).* pv (.+)$/.exec(l); if (!q) return;
    const d = +q[1], i = +q[2], pv = q[5].split(' '); if (d !== J.depth) { J.depth = d; J.part = {}; } J.part[i] = { move: pv[0], pv, cp: q[3] === 'cp' ? +q[4] : null, mate: q[3] === 'mate' ? +q[4] : null };
    if (d < 6 || Object.keys(J.part).length < J.k) return; const old = this.seen.get(J.fen); if (old && old.k >= J.k && old.depth > d) return; // it has been seen deeper before
    const o = { fen: J.fen, depth: d, k: J.k, lines: Array.from({ length: J.k }, (_, x) => J.part[x + 1]), goal: 0, done: false, of: J.of }; this.seen.set(J.fen, o); if (this.seen.size > 600) this.seen.delete(this.seen.keys().next().value); this.tell(o);
  }
  // not more often than the eye can follow
  tell(o, now = false) { clearTimeout(this.t); const wait = now ? 0 : 90 - (performance.now() - this.last), go = () => { this.last = performance.now(); if (!this.want || this.want.fen === o.fen) this.on(o); }; if (wait > 0) this.t = setTimeout(go, wait); else go(); }
  stop() { this.want = null; clearTimeout(this.t); if (this.job) this.say('stop'); }
  end() { this.want = null; this.job = null; clearTimeout(this.t); if (this.w) this.w.terminate(); this.w = null; }
}
