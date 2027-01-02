// Hypechess — runs the human-move engine off the page, so the board never stutters (AGPL-3.0-or-later)
import * as ort from '../../vendor/ort/ort.wasm.min.mjs';
import { feeds, finish } from './hype.js';
ort.env.wasm.wasmPaths = new URL('../../vendor/ort/', import.meta.url).href; ort.env.wasm.numThreads = 1;
const at = f => new URL('../../models/' + f, import.meta.url).href, MODEL = at('hype-2.onnx'), HEADS = at('hype-1.json'); let S = null, H = null;
async function get(url) {
  try { const c = await caches.open('hypechess-models-v1'), hit = await c.match(url); if (hit) return hit; const r = await fetch(url); if (!r.ok) throw new Error('model ' + r.status); await c.put(url, r.clone()); return r; }
  catch (e) { const r = await fetch(url); if (!r.ok) throw new Error('The engine could not be downloaded. Check your connection.'); return r; } // private windows have no such storage
}
const load = () => (S ||= (async () => { H = await (await get(HEADS)).json(); return ort.InferenceSession.create(await (await get(MODEL)).arrayBuffer(), { executionProviders: ['wasm'], graphOptimizationLevel: 'all' }); })().catch(e => { S = null; throw e; }));
// one job after the other: two at once inside the same engine spoil each other's memory, and it stops
let line = Promise.resolve(); onmessage = e => { line = line.then(() => work(e.data)); };
async function work({ id, t, items }) {
  try { const s = await load(); if (t === 'load') return postMessage({ id, ok: true }); const t0 = performance.now(), out = await s.run(feeds(items, ort.Tensor)), res = finish(items, out, H); postMessage({ id, ok: true, res, ms: performance.now() - t0, n: items.length }); }
  catch (x) { S = null; postMessage({ id, ok: false, error: String(x && x.message || x) }); }
}
// rules 6a723c93bf90
