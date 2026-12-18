// Hypechess — puzzle rating (Glicko-2, like Lichess puzzles) (AGPL-3.0-or-later)
// Puzzles live as static files (site/data/pz, from the Lichess puzzle database). The browser sends the
// result of the first try at a puzzle; each puzzle counts once per player.
import { json, bad, body, now } from './lib.js';
import { requireUser } from './auth.js';
import { rate } from '../../site/js/shared/glicko2.js';

const START = { r: 1500, rd: 500, vol: 0.09 };
export async function puzzleRating(env, userId) {
  const r = await env.DB.prepare('SELECT r, rd, n, wins FROM puzzle_ratings WHERE user_id = ?').bind(userId).first();
  return r ? { r: Math.round(r.r), rd: Math.round(r.rd), n: r.n, wins: r.wins } : { r: START.r, rd: START.rd, n: 0, wins: 0 };
}
export async function puzzleResult(req, env) {
  const s = await requireUser(req, env), b = await body(req);
  const id = String(b.id || ''), pr = Number(b.rating), win = b.win === true;
  if (!/^[A-Za-z0-9]{5,8}$/.test(id) || !Number.isFinite(pr) || pr < 300 || pr > 3400) return bad('Bad puzzle result.');
  const seen = await env.DB.prepare('SELECT win FROM puzzle_log WHERE user_id = ? AND pid = ?').bind(s.id, id).first();
  const cur = await env.DB.prepare('SELECT r, rd, vol, n, wins FROM puzzle_ratings WHERE user_id = ?').bind(s.id).first() || { ...START, n: 0, wins: 0 };
  if (seen) return json({ r: Math.round(cur.r), rd: Math.round(cur.rd), delta: 0, repeat: true });
  const nw = rate({ r: cur.r, rd: cur.rd, vol: cur.vol }, { r: pr, rd: 75 }, win ? 1 : 0), t = now();
  await env.DB.batch([
    env.DB.prepare(`INSERT INTO puzzle_ratings (user_id, r, rd, vol, n, wins, updated_at) VALUES (?, ?, ?, ?, 1, ?, ?)
      ON CONFLICT(user_id) DO UPDATE SET r = excluded.r, rd = excluded.rd, vol = excluded.vol, n = n + 1, wins = wins + excluded.wins, updated_at = excluded.updated_at`).bind(s.id, nw.r, nw.rd, nw.vol, win ? 1 : 0, t),
    env.DB.prepare('INSERT INTO puzzle_log (user_id, pid, win, r_after, at) VALUES (?, ?, ?, ?, ?)').bind(s.id, id, win ? 1 : 0, nw.r, t),
  ]);
  return json({ r: Math.round(nw.r), rd: Math.round(nw.rd), delta: Math.round(nw.r - cur.r), n: cur.n + 1 });
}
// the ids this player has already done, so they are not served again
export async function puzzleSeen(req, env) {
  const s = await requireUser(req, env);
  const r = await env.DB.prepare('SELECT pid FROM puzzle_log WHERE user_id = ? ORDER BY at DESC LIMIT 5000').bind(s.id).all();
  return json({ ids: r.results.map(x => x.pid), rating: await puzzleRating(env, s.id) });
}
