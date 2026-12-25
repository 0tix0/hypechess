// Hypechess — the day's number in Find the traitor, and what you did on which day (AGPL-3.0-or-later)
import { kv, bus } from './util.js';

const DAY = 864e5, FIRST = '2026-12-26', local = d => Date.UTC(d.getFullYear(), d.getMonth(), d.getDate());
export const dayNo = (d = new Date()) => Math.max(1, Math.round((local(d) - Date.parse(FIRST)) / DAY) + 1), dateOf = n => new Date(Date.parse(FIRST + 'T12:00') + (n - 1) * DAY);
export const results = () => kv.get('traitorDays', {}), keep = async R => { await kv.set('traitorDays', R); bus.emit('today'); };
// days in a row that you found it, up to today (or yesterday, while today is still open)
export function streakOf(R, n = dayNo()) { let k = R[n] ? n : n - 1, c = 0; while (R[k] && R[k].ok) { c++; k--; } return c; }
// one line about today, for the pages that point there
export async function todayLine() { const R = await results(), n = dayNo(), r = R[n], s = streakOf(R, n); return { n, open: !r, text: !r ? (s > 1 ? `${s} days in a row` : 'New today') : r.ok ? ['Found at once', 'Found on the second guess', 'Found on the last guess'][r.w.length] : 'It got away' }; }
