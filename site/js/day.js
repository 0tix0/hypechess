// Hypechess — today's training: eight squares, a few minutes. Races, with your own mistakes in between (AGPL-3.0-or-later)
import { kv } from './util.js';
import { today } from './streak.js';
import { loadRace, raceBase, orderOf } from './race.js';
import { myId, loadBox } from './blunders.js';
export const SQUARES = 8;
const V = 2, dayNo = () => Math.floor((Date.now() - new Date().getTimezoneOffset() * 6e4) / 864e5);
export async function loadDay() {
  const s = await kv.get('day', null); if (s && s.v === V && s.d === today() && s.steps) return s;
  const [R, B] = await Promise.all([loadRace(), loadBox(myId())]), t = Date.now(), order = orderOf(R, raceBase()), L = order.filter(k => k !== 'hang'), other = L[2 + dayNo() % 3], [a, b] = L;
  // what costs you most comes first and last; a third part takes turns. Do hung pieces cost you most? Then more of your own mistakes
  const plan = order[0] === 'hang' ? ['fix', 's:' + a, 'fix', 'fix', 's:' + b, 'fix', 'fix', 's:' + other] : ['s:' + a, 'fix', 'fix', 's:' + b, 'fix', 's:' + other, 'fix', 's:' + a];
  let own = B.cards.filter(c => !c.due || c.due <= t).length; return { v: V, d: today(), steps: plan.map(x => (x === 'fix' && own-- <= 0 ? 'puzzle' : x)), done: 0 }; // without games of yours yet, puzzles take those squares
}
export const saveDay = s => kv.set('day', s);
