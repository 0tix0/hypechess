// hypechess — Maia-3 human-move model in a Web Worker (AGPL-3.0-or-later)
// The network runs here, off the main thread, so the board never stutters while a bot "thinks".
// Board encoding and move vocabulary follow maia3-js (MIT, github.com/CSSLab/maia3 reference code).
import * as ort from '../../vendor/ort/ort.wasm.min.mjs';
import { feeds, decode } from './maia-encode.js';

ort.env.wasm.wasmPaths = new URL('../../vendor/ort/', import.meta.url).href;
ort.env.wasm.numThreads = self.crossOriginIsolated ? Math.min(4, navigator.hardwareConcurrency || 1) : 1;

const MODEL = new URL('../../models/maia3-5m.int8.onnx', import.meta.url).href;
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
    const chunk = items.slice(i, i + 32);
    out.push(...decode(chunk, await session.run(feeds(chunk, ort.Tensor))));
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
