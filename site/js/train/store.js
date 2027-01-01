// hypechess — what the trainer remembers about you, one record per chess name (AGPL-3.0-or-later)
// items   position → [stability in days, difficulty, due, last seen, times seen]   (fsrs.js)
// skills  skill → { t: ability, n: answers, e: recent share right }
// runs    one line per session
import { kv } from '../util.js';
const key = id => 'train:' + id.toLowerCase();
const blank = () => ({ v: 1, items: {}, skills: {}, runs: [], dead: 900, since: 0, control: null, quiet: 0, game: '' });
export const load = async id => ({ ...blank(), ...(await kv.get(key(id), null)) });
export async function save(id, T) {
  const L = Object.entries(T.items); if (L.length > 2500) T.items = Object.fromEntries(L.sort((a, b) => b[1][3] - a[1][3]).slice(0, 2500)); // the ones seen longest ago go first
  T.runs = T.runs.slice(-400); await kv.set(key(id), T);
}
