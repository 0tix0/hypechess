// Hypechess — today's training: eight squares, a few minutes. Drills, with your own mistakes in between (AGPL-3.0-or-later)
import { kv } from './util.js';
import { today } from './streak.js';
import { profile, loadRuns, DRILLS } from './drills.js';
import { myId, loadBox } from './blunders.js';
export const SQUARES = 8;
const dayNo = () => Math.floor((Date.now() - new Date().getTimezoneOffset() * 6e4) / 864e5);
// the four drills: warm the eyes up, your weakest skill, premoves, and the clock last
function drills(D) {
  const odd = dayNo() % 2, S = profile(D).skill, taken = new Set([odd ? 'retake' : 'hang', odd ? 'flow' : 'premove', odd ? 'finish' : 'scramble']);
  const weak = Object.keys(DRILLS).filter(k => !taken.has(k) && k !== 'mouse').sort((a, b) => (S[DRILLS[a].skill] ?? 0) - (S[DRILLS[b].skill] ?? 0) || (dayNo() + a.length) % 3 - 1)[0], [a, b, c] = [...taken]; return [a, weak, b, c];
}
export async function loadDay() {
  const s = await kv.get('day', null); if (s && s.d === today() && s.steps) return s;
  const [D, B] = await Promise.all([loadRuns(), loadBox(myId())]), t = Date.now(), own = Math.min(4, B.cards.filter(c => !c.due || c.due <= t).length), k = drills(D);
  // a drill, two of your own mistakes, a drill, two more, then two drills. Without games of yours yet, puzzles take those squares
  const fix = n => Array.from({ length: 2 }, (_, i) => (n + i < own ? 'fix' : 'puzzle'));
  return { d: today(), steps: ['d:' + k[0], ...fix(0), 'd:' + k[1], ...fix(2), 'd:' + k[2], 'd:' + k[3]], done: 0 };
}
export const saveDay = s => kv.set('day', s);
