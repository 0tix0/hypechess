// hypechess — builds a clone (persona) off the page (AGPL-3.0-or-later)
// Running here instead of on the page means: the page never freezes, the build keeps full speed in a
// background tab (browsers slow down timers on hidden pages, not workers), and switching player or speed
// stops it instantly (the page simply terminates this worker). Several Maia workers share the model work.
// The modules are loaded with import() rather than import statements: in a worker, the site's security
// policy checks import statements against worker-src (this site only), which blocks chess.js from jsdelivr.
const mods = Promise.all([import('./persona5.js'), import('./maia.js')]);

onmessage = async e => {
  const { name, cls, games, workers } = e.data;
  let pool = null, lastF = -1;
  try {
    const [{ buildPersona5, savePersona5 }, { MaiaPool }] = await mods;
    pool = new MaiaPool(workers);
    const P = await buildPersona5(name, games, (text, f) => {
      if (f - lastF < 0.004 && f < 1) return; lastF = f; // a progress message every ~0.4% is plenty
      postMessage({ t: 'progress', text, f });
    }, { cls, M: pool });
    await savePersona5(P);
    postMessage({ t: 'done', P });
  } catch (err) {
    postMessage({ t: 'error', error: String(err && err.message || err) });
  } finally { if (pool) pool.terminate(); }
};
