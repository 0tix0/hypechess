// Hypechess — today's training: eight squares, a few minutes. Races, with your own mistakes in between; and the short warm-up before you play (AGPL-3.0-or-later)
import { kv } from './util.js';
import { today } from './streak.js';
import { loadRace, raceBase, orderOf } from './race.js';
import { myId, loadBox } from './blunders.js';
export const SQUARES = 8;
// two minutes before the first game: hands, your own openings, eyes. The first game after an hour away scores 3 points in 100 below a player's usual, the second 1.5, and
// from the sixth on it is gone (164,000 rated 30-second games of 152 players)
export const WARM = ['s:ans', 's:open', 'mates'];
const V = 2, dayNo = () => Math.floor((Date.now() - new Date().getTimezoneOffset() * 6e4) / 864e5);
export async function loadDay() {
  const s = await kv.get('day', null); if (s && s.v === V && s.d === today() && s.steps) return s;
  const [R, B] = await Promise.all([loadRace(), loadBox(myId())]), t = Date.now(), order = orderOf(R, raceBase()), L = order.filter(k => k !== 'hang'), other = L[2 + dayNo() % 3], [a, b] = L;
  // what costs you most comes first and last; a third part takes turns. Do hung pieces cost you most? Then more of your own mistakes
  const plan = order[0] === 'hang' ? ['fix', 's:' + a, 'fix', 'fix', 's:' + b, 'fix', 'fix', 's:' + other] : ['s:' + a, 'fix', 'fix', 's:' + b, 'fix', 's:' + other, 'fix', 's:' + a];
  let own = B.cards.filter(c => !c.due || c.due <= t).length, k = dayNo() % 2; return { v: V, d: today(), steps: plan.map(x => (x === 'fix' && own-- <= 0 ? ['mates', 'traps'][k++ % 2] : x)), done: 0 }; // no mistakes of yours waiting: positions other bullet players got wrong take those squares
}
export const saveDay = s => kv.set('day', s);
