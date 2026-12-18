// hypechess — Maia-3 human-move model in a Web Worker (AGPL-3.0-or-later)
// The network runs here, off the main thread, so the board never stutters while a bot "thinks".
// Board encoding and move vocabulary follow maia3-js (MIT, github.com/CSSLab/maia3 reference code).
import * as ort from '../../vendor/ort/ort.wasm.min.mjs';

ort.env.wasm.wasmPaths = new URL('../../vendor/ort/', import.meta.url).href;
ort.env.wasm.numThreads = self.crossOriginIsolated ? Math.min(4, navigator.hardwareConcurrency || 1) : 1;

const MODEL = new URL('../../models/maia3-5m.int8.onnx', import.meta.url).href;
const FILES = 'abcdefgh', PROMO = ['q', 'r', 'b', 'n'];
const CH = { p: 0, n: 1, b: 2, r: 3, q: 4, k: 5 };

// move vocabulary: index = from*64 + to (a1=0 … h8=63), then 256 white promotions a7a8q … h7h8n
const M2I = new Map();
{ let i = 0;
  for (let f = 0; f < 64; f++) for (let t = 0; t < 64; t++) M2I.set(FILES[f & 7] + ((f >> 3) + 1) + FILES[t & 7] + ((t >> 3) + 1), i++);
  for (let f = 0; f < 8; f++) for (let t = 0; t < 8; t++) for (const p of PROMO) M2I.set(`${FILES[f]}7${FILES[t]}8${p}`, i++); }
// the model always sees the side to move as White: for Black we flip ranks
const flip = s => s[0] + (9 - +s[1]);
const moveIndex = (uci, turn) => M2I.get(turn === 'b' ? flip(uci.slice(0, 2)) + flip(uci.slice(2, 4)) + uci.slice(4) : uci);

// one board → 64 squares × 12 channels, mirrored (ranks flipped, colours swapped) when Black is to move
function tokenize(fen, out, slot) {
  const [placement, turn] = fen.split(' '), rows = placement.split('/');
  for (let ri = 0; ri < 8; ri++) {
    let file = 0; const rank = 7 - ri;
    for (const c of rows[ri]) {
      if (c >= '1' && c <= '8') { file += +c; continue; }
      const white = c < 'a';
      const sq = turn === 'b' ? (7 - rank) * 8 + file : rank * 8 + file;
      const colour = (turn === 'b') === white ? 6 : 0; // "own" pieces go in channels 0-5
      out[sq * 96 + slot * 12 + CH[c.toLowerCase()] + colour] = 1;
      file++;
    }
  }
}
// hist: fens oldest → current (up to 8). Fewer than 8 are padded at the front with the oldest one.
function encode(hist, out, off) {
  const h = hist.slice(-8), pad = 8 - h.length, view = out.subarray(off, off + 6144);
  for (let s = 0; s < 8; s++) tokenize(h[Math.max(0, s - pad)], view, s);
}

let session = null;
async function load() {
  if (session) return;
  let buf;
  try {
    const cache = await caches.open('hypechess-models-v1');
    let r = await cache.match(MODEL);
    if (!r) {
      const net = await fetch(MODEL); if (!net.ok) throw new Error('model download failed (' + net.status + ')');
      const total = +net.headers.get('content-length') || 7841294, reader = net.body.getReader(), parts = []; let got = 0;
      for (;;) { const { done, value } = await reader.read(); if (done) break; parts.push(value); got += value.length; postMessage({ t: 'progress', got, total }); }
      buf = await new Blob(parts).arrayBuffer();
      await cache.put(MODEL, new Response(buf.slice(0), { headers: { 'content-type': 'application/octet-stream' } }));
    } else buf = await r.arrayBuffer();
  } catch (e) { // no Cache API (private mode): plain fetch
    const net = await fetch(MODEL); if (!net.ok) throw e; buf = await net.arrayBuffer();
  }
  session = await ort.InferenceSession.create(buf, { executionProviders: ['wasm'], graphOptimizationLevel: 'all' });
}

// items: [{hist:[fen…], self, oppo, moves:[uci…]}] → [{logits: Float32Array (one per move), wdl:[loss, draw, win]}]
async function run(items) {
  const out = [];
  for (let i = 0; i < items.length; i += 32) {
    const chunk = items.slice(i, i + 32), B = chunk.length;
    const tok = new Float32Array(B * 6144), se = new BigInt64Array(B), oe = new BigInt64Array(B);
    chunk.forEach((p, j) => { encode(p.hist, tok, j * 6144); se[j] = BigInt(Math.round(p.self)); oe[j] = BigInt(Math.round(p.oppo)); });
    const r = await session.run({ tokens: new ort.Tensor('float32', tok, [B, 64, 96]), self_elo: new ort.Tensor('int64', se, [B]), oppo_elo: new ort.Tensor('int64', oe, [B]) });
    const L = r.logits_move.data, V = r.logits_value.data;
    chunk.forEach((p, j) => {
      const turn = p.hist.at(-1).split(' ')[1];
      const logits = new Float32Array(p.moves.length);
      p.moves.forEach((u, k) => { const ix = moveIndex(u, turn); logits[k] = ix == null ? -30 : L[j * 4352 + ix]; });
      const v = [V[j * 3], V[j * 3 + 1], V[j * 3 + 2]], m = Math.max(...v), e = v.map(x => Math.exp(x - m)), s = e[0] + e[1] + e[2];
      out.push({ logits, wdl: e.map(x => x / s) });
    });
  }
  return out;
}

onmessage = async e => {
  const { id, t, items } = e.data;
  try {
    if (t === 'load') { await load(); postMessage({ id, ok: true }); return; }
    if (t === 'run') { await load(); const t0 = performance.now(); const res = await run(items); postMessage({ id, ok: true, res, ms: performance.now() - t0, n: items.length }); }
  } catch (err) { postMessage({ id, ok: false, error: String(err && err.message || err) }); }
};
