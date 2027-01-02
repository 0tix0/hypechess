// Hypechess — builds a clone off the page (AGPL-3.0-or-later)
// Here the page never freezes, the build keeps full speed in a background tab, and changing player or speed stops it at once (the page ends
// this worker). Several copies of the engine share the work.
import { buildPersona, savePersona } from './persona6.js';
import { HypePool } from './hype.js';
import { Look } from './look.js';
onmessage = async e => {
  const { name, cls, games, workers, small } = e.data, M = new HypePool(workers), eye = new Look(Math.max(1, Math.min(3, workers))); let last = -1;
  try {
    const heads = await (await fetch(new URL('../../models/hype-1.json', import.meta.url))).json();
    const P = await buildPersona(name, games, (text, f) => { if (f - last < .004 && f < 1) return; last = f; postMessage({ t: 'progress', text, f }); }, { cls, M, eye, heads, positions: small || workers < 2 ? 5000 : 12000, early: P0 => postMessage({ t: 'early', P: P0 }) });
    await savePersona(P); postMessage({ t: 'done', P });
  } catch (x) { postMessage({ t: 'error', error: String(x && x.message || x) }); } finally { M.terminate(); eye.end(); }
};
// rules 6a723c93bf90
