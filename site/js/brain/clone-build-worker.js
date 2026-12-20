// hypechess — builds a clone (persona) off the page (AGPL-3.0-or-later)
// Running here instead of on the page means: the page never freezes, the build keeps full speed in a
// background tab (browsers slow down timers on hidden pages, not workers), and switching player or speed
// stops it instantly (the page simply terminates this worker). Several Maia workers share the model work.
import { buildPersona, savePersona } from './persona.js';
import { MaiaPool } from './maia.js';

onmessage = async e => {
  const { name, cls, games, workers } = e.data;
  const pool = new MaiaPool(workers);
  let lastF = -1;
  try {
    const P = await buildPersona(name, games, (text, f) => {
      if (f - lastF < 0.004 && f < 1) return; lastF = f; // a progress message every ~0.4% is plenty
      postMessage({ t: 'progress', text, f });
    }, { cls, M: pool });
    await savePersona(P);
    postMessage({ t: 'done', P });
  } catch (err) {
    postMessage({ t: 'error', error: String(err && err.message || err) });
  } finally { pool.terminate(); }
};
