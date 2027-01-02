// Hypechess — a helper that plays positions on, beside the page (AGPL-3.0-or-later)
import { core } from './flash-core.js';
let ready = null; const stopped = new Set(), at = f => new URL('../../' + f, import.meta.url).href, breathe = () => new Promise(r => { const c = new MessageChannel(); c.port1.onmessage = r; c.port2.postMessage(0); });
const get = async f => { const r = await fetch(at(f)); if (!r.ok) throw new Error('The engine could not be loaded. Check your connection.'); return r.arrayBuffer(); }, load = () => (ready ||= Promise.all([get('engine/flash-2.wasm'), get('models/flash-2.bin')]).then(([w, n]) => core(w, n)).catch(e => { ready = null; throw e; }));
onmessage = async e => {
  const { id, t, s, list, n, k, first = 0, cost = -1, far = 0, who = null, stop } = e.data; if (t === 'stop') { stopped.add(stop); return; }
  try {
    const E = await load(); if (t === 'load') return postMessage({ id, done: true }); if (t === 'look') return postMessage({ id, done: true, out: list.map(E.look) }); if (t === 'play') return postMessage({ id, done: true, out: E.play(s, who) }); if (t === 'learn') return postMessage({ id, done: true, out: E.learn(list) }); if (t === 'choose') return postMessage({ id, done: true, out: E.choose(s, k, n, cost, far) });
    let left = n, size = 4; while (left > 0 && !stopped.has(id)) { const q = Math.min(left, size), out = E.roll(s, q, first, cost); size = Math.min(24, size * 2); left -= q; postMessage({ id, out }, [out.meta.buffer, out.mv.buffer, out.cs.buffer, out.w.buffer]); await breathe(); } stopped.delete(id); postMessage({ id, done: true });
  } catch (x) { postMessage({ id, error: String(x && x.message || x) }); }
};
// rules 6a723c93bf90
