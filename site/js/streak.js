// hypechess — daily streak with automatic freezes (AGPL-3.0-or-later)
// One game OR the Daily 5 keeps the streak alive. Missed days use a freeze (you start with 2, earn one
// back every 7 days, hold at most 2). Days are the player's local calendar days.
import { kv, bus } from './util.js';

const day = (d = new Date()) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
const diffDays = (a, b) => Math.round((new Date(b + 'T12:00') - new Date(a + 'T12:00')) / 864e5);
const K = 'streak';
const fresh = () => ({ current: 0, best: 0, freezes: 2, lastDay: null, days: [] });

// current state, with missed days already settled (freezes spent or streak reset)
export async function getStreak() {
  const s = Object.assign(fresh(), await kv.get(K, {}));
  if (s.lastDay) {
    const gap = diffDays(s.lastDay, day()) - 1; // full days missed
    if (gap > 0) {
      if (gap <= s.freezes) { s.freezes -= gap; s.lastDay = day(new Date(Date.now() - 864e5)); s.frozeRecently = gap; }
      else { s.current = 0; s.freezes = Math.max(s.freezes, 1); }
      await kv.set(K, s);
    }
  }
  s.today = s.lastDay === day();
  return s;
}
// record that the player did something today
export async function markActivity(kind = 'game') {
  const s = await getStreak();
  if (s.lastDay === day()) return s;
  s.current = s.lastDay && diffDays(s.lastDay, day()) === 1 ? s.current + 1 : 1;
  s.best = Math.max(s.best, s.current); s.lastDay = day();
  if (s.current % 7 === 0) s.freezes = Math.min(2, s.freezes + 1);
  s.days = [...(s.days || []).slice(-60), day()];
  delete s.frozeRecently; await kv.set(K, s);
  s.today = true; s.milestone = [7, 30, 100, 365].includes(s.current) ? s.current : null; s.kind = kind;
  bus.emit('streak', s);
  return s;
}
export const today = day;
