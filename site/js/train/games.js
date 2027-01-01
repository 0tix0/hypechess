// hypechess — your real games for the trainer: read once, then only the new ones (AGPL-3.0-or-later)
import { S, loadUser, evalsOf } from '../data.js';
import { open } from '../who.js';
import { diagnose, deep, deepOf } from './diagnose.js';
import { checks, sprints } from './items.js';
import { load, save } from './store.js';
import { keepControl } from './choose.js';
import { Pool } from '../engine.js';

let now = null; // the last one read: { id, D, T, checks, sprints, games }
export const last = id => (now && now.id === id ? now : null);
// onText(text): what is being done. Games kept in this browser are used at once; `fresh` says to ask chess.com or Lichess first
export async function ready(id, { onText = () => {}, stop = () => false, sync = true } = {}) {
  open(id); let failed = null; try { await loadUser({ sync, onProgress: onText }); } catch (e) { if (!S.games.length) throw e; failed = e; } if (stop()) return null;
  const games = S.games.slice(), T = await load(id), D = await diagnose(id, games, { stop, onStatus: (i, n) => onText(`Reading game ${i.toLocaleString('en-US')} of ${n.toLocaleString('en-US')}`) }); if (stop()) return null;
  if (D.n) { keepControl(T, D.value, D.A.list.map(x => x.g)); if (!T.since) T.since = Date.now(); T.score = D.score; await save(id, T); } // the profile shows the same number
  now = { id, D, T, games, failed, checks: D.n ? await checks(D.A.list) : [], sprints: D.n ? sprints(D.A, await deepOf(id)) : {} };
  return now;
}
// tactics are looked for while you train and while the page just stands there
let busy = null;
export function dig(R, stop) {
  if (busy || !R.D.n) return; const eng = new Pool(1);
  busy = (async () => { const have = await deep(R.id, R.D.A, eng, { stop, evals: await evalsOf(R.id) }); R.sprints = sprints(R.D.A, have); })().catch(e => console.warn('tactics', e)).finally(() => { eng.end(); busy = null; });
}
