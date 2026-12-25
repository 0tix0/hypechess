// Hypechess — one habit a week, and three parts a day against it (AGPL-3.0-or-later)
// The habit that costs you most in your real games is the week's. Every day: a field of your own positions, something for your clock, and one game to win back.
import { kv } from './util.js';
import { today } from './streak.js';
import { HABITS } from './habits.js';

// two minutes before the first game: hands, your own openings, eyes. The first game after an hour away scores 3 points in 100 below a player's usual, the second 1.5, and
// from the sixth on it is gone (164,000 rated 30-second games of 152 players)
export const WARM = ['s:ans', 's:open', 'mines:into'];
export const PART = { 'mines:into': ['Minefield', 'mine'], 'mines:hang': ['Minefield', 'mine'], 'mines:mated': ['Minefield', 'mine'], 'mines:free': ['Free pieces', 'mine'], 'mines:long': ['No thinking', 'fast'], 's:open': ['Opening', 'fast'], 's:won': ['Winning', 'fast'], 's:ans': ['Reactions', 'fast'], back: ['Win it back', 'back'], mates: ['Missed mates', 'mate'] };
export const pathOf = p => (p === 'back' ? '/train/back' : p === 'mates' ? '/train/missed-mates' : p === 's:open' ? '/train/opening' : p === 's:won' ? '/train/winning' : p === 's:ans' ? '/train/answers' : p === 'mines:into' ? '/train/minefield' : '/train/minefield/' + p.slice(6));
const V = 3, WEEK = 7 * 864e5, trains = k => (HABITS[k].drill ? 'mines:' + k : k === 'quit' ? 'back' : 's:' + k);

// what the week is about: kept for seven days, then the dearest habit of that moment
export async function focusOf(P, base) {
  const f = await kv.get('focus', null), L = P ? P.list.filter(x => x.pts >= 5 && x.pts > x.sure * .8) : []; if (f && f.base === base && (Date.now() - f.at < WEEK || (L[0] && L[0].k === f.k)) && HABITS[f.k]) { if (Date.now() - f.at >= WEEK) { f.at += WEEK * Math.floor((Date.now() - f.at) / WEEK); f.done = []; await kv.set('focus', f); } return f; }
  if (!P) return null; const x = L[0] || P.list[0], n = { k: x.k, base, at: Date.now(), start: Date.now(), was: +x.n.toFixed(3), wasC: +x.cost.toFixed(2), done: [] }; await kv.set('focus', n); return n;
}
export async function setFocus(P, base, k) { const x = P.list.find(q => q.k === k); await kv.set('focus', { k, base, at: Date.now(), start: Date.now(), was: +x.n.toFixed(3), wasC: +x.cost.toFixed(2), done: [] }); await kv.del('day'); }
// today's three parts
export function partsFor(P, f, back, sp = 30) {
  if (sp >= 180) { const k = f && HABITS[f.k].drill && f.k !== 'long' ? f.k : 'into', L = P ? P.list.filter(x => HABITS[x.k].drill && !['long', k].includes(x.k)).map(x => 'mines:' + x.k) : []; return [...new Set(['mines:' + k, L[0] || 'mines:hang', back ? 'back' : 'mates'])]; } // slower games: eyes, not hands
  const k = f ? f.k : 'into', one = trains(k), rest = P ? P.list.filter(x => x.k !== k && x.pts >= 3).map(x => x.k) : [], clock = rest.find(q => ['open', 'long', 'won'].includes(q)), eye = rest.find(q => HABITS[q].drill && q !== 'long'), two = clock ? trains(clock) : eye ? trains(eye) : 's:open', three = back && one !== 'back' ? 'back' : eye && trains(eye) !== two ? trains(eye) : 'mates';
  return [...new Set([one, two, three, 's:open', 'mines:into'])].slice(0, 3);
}
export async function loadDay(P = null, f = null, back = false, sp = 30) { const s = await kv.get('day', null); if (s && s.v === V && s.d === today() && s.parts) return s; return { v: V, d: today(), parts: partsFor(P, f, back, sp), done: 0 }; }
export async function saveDay(s) { await kv.set('day', s); if (s.done >= s.parts.length) { const f = await kv.get('focus', null); if (f && !f.done.includes(s.d)) { f.done = [...f.done, s.d].slice(-7); await kv.set('focus', f); } } }
