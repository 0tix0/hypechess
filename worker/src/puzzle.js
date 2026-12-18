// Hypechess — puzzles: Glicko-2 rating (like Lichess), history, theme stats, Storm and Streak bests (AGPL-3.0-or-later)
// Puzzles live as static files (site/data/pz, from the Lichess puzzle database). The browser sends the
// result of the first try at a puzzle; each puzzle counts once per player.
import { json, bad, body, now } from './lib.js';
import { requireUser } from './auth.js';
import { rate } from '../../site/js/shared/glicko2.js';

const START = { r: 1500, rd: 500, vol: 0.09 };
const cleanThemes = t => String(t || '').split(/[ ,]+/).filter(x => /^[A-Za-z0-9]{2,30}$/.test(x)).slice(0, 12).join(' ');
export async function puzzleRating(env, userId) {
  const r = await env.DB.prepare('SELECT r, rd, vol, n, wins FROM puzzle_ratings WHERE user_id = ?').bind(userId).first();
  return r ? { r: Math.round(r.r), rd: Math.round(r.rd), vol: r.vol, n: r.n, wins: r.wins } : { r: START.r, rd: START.rd, vol: START.vol, n: 0, wins: 0 };
}
export async function puzzleResult(req, env) {
  const s = await requireUser(req, env), b = await body(req);
  const id = String(b.id || ''), pr = Number(b.rating), win = b.win === true;
  if (!/^[A-Za-z0-9]{5,8}$/.test(id) || !Number.isFinite(pr) || pr < 300 || pr > 3400) return bad('Bad puzzle result.');
  const seen = await env.DB.prepare('SELECT win FROM puzzle_log WHERE user_id = ? AND pid = ?').bind(s.id, id).first();
  const cur = await env.DB.prepare('SELECT r, rd, vol, n, wins FROM puzzle_ratings WHERE user_id = ?').bind(s.id).first() || { ...START, n: 0, wins: 0 };
  if (seen) return json({ r: Math.round(cur.r), rd: Math.round(cur.rd), vol: cur.vol, delta: 0, repeat: true });
  const nw = rate({ r: cur.r, rd: cur.rd, vol: cur.vol }, { r: pr, rd: 75 }, win ? 1 : 0), t = now();
  await env.DB.batch([
    env.DB.prepare(`INSERT INTO puzzle_ratings (user_id, r, rd, vol, n, wins, updated_at) VALUES (?, ?, ?, ?, 1, ?, ?)
      ON CONFLICT(user_id) DO UPDATE SET r = excluded.r, rd = excluded.rd, vol = excluded.vol, n = n + 1, wins = wins + excluded.wins, updated_at = excluded.updated_at`).bind(s.id, nw.r, nw.rd, nw.vol, win ? 1 : 0, t),
    env.DB.prepare('INSERT INTO puzzle_log (user_id, pid, win, r_after, at, themes) VALUES (?, ?, ?, ?, ?, ?)').bind(s.id, id, win ? 1 : 0, nw.r, t, cleanThemes(b.themes)),
  ]);
  return json({ r: Math.round(nw.r), rd: Math.round(nw.rd), vol: nw.vol, delta: Math.round(nw.r - cur.r), n: cur.n + 1 });
}
// everything the puzzle pages need in one call: done ids, rating, rating history, theme results, bests
export async function puzzleSeen(req, env) {
  const s = await requireUser(req, env);
  const [log, best] = await Promise.all([
    env.DB.prepare('SELECT pid, win, r_after, at, themes FROM puzzle_log WHERE user_id = ? ORDER BY at DESC LIMIT 5000').bind(s.id).all(),
    env.DB.prepare('SELECT mode, score FROM puzzle_best WHERE user_id = ?').bind(s.id).all(),
  ]);
  const themes = {};
  for (const x of log.results.slice(0, 2000)) for (const t of (x.themes || '').split(' ')) if (t) { const o = themes[t] || (themes[t] = [0, 0]); o[0]++; if (x.win) o[1]++; }
  return json({
    ids: log.results.map(x => x.pid), rating: await puzzleRating(env, s.id),
    history: log.results.slice(0, 120).reverse().map(x => [x.at, Math.round(x.r_after || 0), x.win]),
    themes, best: Object.fromEntries(best.results.map(x => [x.mode, x.score])),
  });
}
// Storm and Streak scores: keep each player's best
export async function puzzleRun(req, env) {
  const s = await requireUser(req, env), b = await body(req);
  const mode = b.mode === 'storm' || b.mode === 'streak' ? b.mode : null, score = Math.round(Number(b.score));
  if (!mode || !Number.isFinite(score) || score < 0 || score > 500) return bad('Bad score.');
  await env.DB.prepare(`INSERT INTO puzzle_best (user_id, mode, score, at) VALUES (?, ?, ?, ?)
    ON CONFLICT(user_id, mode) DO UPDATE SET score = MAX(score, excluded.score), at = CASE WHEN excluded.score > score THEN excluded.at ELSE at END`).bind(s.id, mode, score, now()).run();
  const r = await env.DB.prepare('SELECT score FROM puzzle_best WHERE user_id = ? AND mode = ?').bind(s.id, mode).first();
  return json({ best: r ? r.score : score });
}
