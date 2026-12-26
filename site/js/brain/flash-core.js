// Hypechess — the engine itself, wherever it runs: beside the page (flash-worker.js) or in a test (AGPL-3.0-or-later)
// wasm: tools/flash/roll.c compiled for the browser. net: the network, every row in 8 bits with its own scale
const H1 = 384, H2 = 128, TB = 32, IN = 3447, MR = 832, SHAPE = [[1, H1], [IN, H1], [H1, H2], [1, H2], [MR, H2], [1, MR], [H2, TB], [1, TB], [MR, TB], [H2, 3], [1, 3]], name = i => 'abcdefgh'[i & 7] + ((i >> 3) + 1);
export const dec = m => name(m & 63) + name(m >> 6 & 63) + ['', 'q', 'r', 'b', 'n'][m >> 12];
export async function core(wasm, net) {
  const { instance } = await WebAssembly.instantiate(wasm, {}), E = instance.exports, n = new DataView(net).getUint32(0, true), sc = new Float32Array(net.slice(8, 8 + 4 * n)), q = new Int8Array(net, 8 + 4 * n), W = new Float32Array(E.memory.buffer, E.net(), E.sizeof_net() >> 2), M = () => E.memory.buffer; let r = 0, k = 0;
  for (const [R, C] of SHAPE) for (let i = 0; i < R; i++) { const s = sc[r++]; for (let j = 0; j < C; j++, k++) W[k] = q[k] * s; } E.seed((Math.random() * 2 ** 32) >>> 0, (Math.random() * 2 ** 32) >>> 0); const SG = E.sizeof_game();
  const put = s => { const p = E.start(); new Uint8Array(M(), p, 64).set(s.on); new Int32Array(M(), p + 64, 11).set(s.i); new Float32Array(M(), p + 108, 10).set(s.f); };
  return {
    // what people like these two do here
    look(s) { put(s); const k = E.look(), mv = new Uint16Array(M(), E.moves(), k), p = new Float32Array(M(), E.odds(), k), t = new Float32Array(M(), E.times(), k); return { wdl: [...new Float32Array(M(), E.value(), 3)], moves: Array.from(mv, (u, i) => ({ uci: dec(u), p: p[i], t: t[i] })) }; },
    // the k moves they think of first, each played on n times: how often the side to move wins
    choose(s, k, n, cost) { put(s); k = E.choose(k, n, cost); const mv = new Uint16Array(M(), E.moves(), k), p = new Float32Array(M(), E.odds(), k), w = new Float32Array(M(), E.times(), k); return Array.from(mv, (u, i) => ({ uci: dec(u), p: p[i], w: w[i] })); },
    // k games from here (64 at most), packed
    roll(s, k, first, cost) {
      put(s); E.roll(k, first, cost); const O = E.games(), meta = new Int32Array(5 * k); let tot = 0; for (let i = 0; i < k; i++) { const a = new Int32Array(M(), O + i * SG, 3), f = new Float32Array(M(), O + i * SG + 12, 2); meta.set([a[0], a[1], a[2], f[0] * 100, f[1] * 100], 5 * i); tot += a[0]; }
      const mv = new Uint16Array(tot), cs = new Uint16Array(tot), w = new Uint8Array(tot); let a = 0; for (let i = 0; i < k; i++) { const g = O + i * SG, l = meta[5 * i]; mv.set(new Uint16Array(M(), g + 20, l), a); cs.set(new Uint16Array(M(), g + 460, l), a); w.set(new Uint8Array(M(), g + 900, l), a); a += l; } return { meta, mv, cs, w };
    } };
}
