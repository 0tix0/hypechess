// Hypechess — puzzles: Glicko-2 rating (like Lichess), history, theme stats, Storm and Streak bests (AGPL-3.0-or-later)
// Puzzles live as static files (site/data/pz, from the Lichess puzzle database). The browser sends the
// result of the first try at a puzzle; each puzzle counts once per player. The server reads the puzzle
// itself (its real rating and themes, never the browser's word for them) and checks that a solve really
// solves it.
import { Chess } from 'chess.js';
import { json, bad, body, now, limit, HttpError } from './lib.js';
import { requireUser } from './auth.js';
import { rate } from '../../site/js/shared/glicko2.js';

const START = { r: 1500, rd: 500, vol: 0.09 };
// ---- the puzzle files, read from the site (kept in memory for a while; the edge cache keeps them a day) ----
// /data/pz/r<bucket>.json = [[id, fen, moves, rating, themeIdx '3.15', openingIdx], ...], bucket = rating rounded down to 50
const FILES = new Map();
// The Worker answers on hypechess.pro itself, and asking your own domain for a file can fail, so the Pages address
// comes first. Only good answers are cached.
async function readFile(env, path) {
  let why = '';
  for (const base of [env.FILES || 'https://hypechess.pages.dev', env.ORIGIN || 'https://hypechess.pro']) {
    try {
      const r = await fetch(new URL(path, base), { cf: { cacheTtlByStatus: { '200-299': 86400, '300-599': 0 }, cacheEverything: true } });
      if (r.ok) return await r.text(); if (r.status === 404) return '';
      why += ' ' + r.status;
    } catch (e) { why += ' ' + String(e && e.message || e).slice(0, 90); }
  }
  console.error('puzzle file', path, why);
  throw new HttpError(503, `Puzzles are unavailable right now. Try again in a minute. (${why.trim()})`);
}
function pzFile(env, path) {
  let t = FILES.get(path);
  if (!t) {
    t = readFile(env, path);
    t.catch(() => FILES.delete(path)); FILES.set(path, t);
    if (FILES.size > 60) FILES.delete(FILES.keys().next().value);
  }
  return t;
}
// the puzzle as the database has it, or null. near = the rating the browser shows, only used to know which file to open.
async function findPuzzle(env, id, near, at) {
  if (at) { // its own small file
    const txt = await pzFile(env, `/data/pz/c/${at}.json`), row = txt && JSON.parse(txt).find(x => x[0] === id); if (!row) return null;
    const M = JSON.parse(await pzFile(env, '/data/pz/map.json'));
    return { id, fen: row[1], moves: row[2].split(' '), rating: row[3], themes: String(row[4]).split('.').map(k => M.themes[+k]).filter(Boolean).join(' ') };
  }
  const b = Math.floor(near / 50) * 50, txt = await pzFile(env, `/data/pz/r${b}.json`);
  const i = txt.indexOf('["' + id + '"'); if (i < 0) return null;
  const row = JSON.parse(txt.slice(i, txt.indexOf(']', i) + 1));
  const idx = JSON.parse(await pzFile(env, '/data/pz/index.json'));
  return { id: row[0], fen: row[1], moves: row[2].split(' '), rating: row[3], themes: String(row[4]).split('.').map(k => idx.themes[+k]).filter(Boolean).join(' ') };
}
// does this list of the player's moves solve it? The first move in the database is the opponent's; then the
// player and the opponent take turns. Like Lichess, any move that mates counts as right.
function solves(p, line) {
  if (!Array.isArray(line) || !line.length || line.length > 40) return false;
  let ch; try { ch = new Chess(p.fen); } catch (e) { return false; }
  const mv = u => { try { return ch.move({ from: u.slice(0, 2), to: u.slice(2, 4), promotion: u[4] || 'q' }); } catch (e) { return null; } };
  if (!mv(p.moves[0])) return false;
  let i = 1;
  for (const u of line) {
    if (typeof u !== 'string' || !/^[a-h][1-8][a-h][1-8][qrbn]?$/.test(u) || i >= p.moves.length) return false;
    const want = p.moves[i];
    if (!mv(u)) return false;
    if (ch.isCheckmate()) return true;
    if (u !== want) return false;
    i++; if (i >= p.moves.length) return true;
    if (!mv(p.moves[i])) return false; i++;
  }
  return i >= p.moves.length;
}
export async function puzzleRating(env, userId) {
  const r = await env.DB.prepare('SELECT r, rd, vol, n, wins FROM puzzle_ratings WHERE user_id = ?').bind(userId).first();
  return r ? { r: Math.round(r.r), rd: Math.round(r.rd), vol: r.vol, n: r.n, wins: r.wins } : { r: START.r, rd: START.rd, vol: START.vol, n: 0, wins: 0 };
}
export async function puzzleResult(req, env) {
  const s = await requireUser(req, env), b = await body(req);
  const id = String(b.id || ''), near = Number(b.rating);
  if (!/^[A-Za-z0-9]{5,8}$/.test(id) || !Number.isFinite(near) || near < 300 || near > 3400) return bad('Bad puzzle result.');
  await limit(env, 'pz:' + s.id, 400, 3600); // far more than anyone solves by hand in an hour
  const at = /^\d{3,4}\/\d{1,3}$/.test(b.at || '') ? b.at : null, pz = await findPuzzle(env, id, near, at); if (!pz) return bad('Unknown puzzle.');
  // a solve only counts with the moves that solve it; anything else is a miss
  const pr = pz.rating, win = b.win === true && solves(pz, b.line);
  const seen = await env.DB.prepare('SELECT win FROM puzzle_log WHERE user_id = ? AND pid = ?').bind(s.id, id).first();
  const cur = await env.DB.prepare('SELECT r, rd, vol, n, wins FROM puzzle_ratings WHERE user_id = ?').bind(s.id).first() || { ...START, n: 0, wins: 0 };
  if (seen) return json({ r: Math.round(cur.r), rd: Math.round(cur.rd), vol: cur.vol, delta: 0, repeat: true });
  const nw = rate({ r: cur.r, rd: cur.rd, vol: cur.vol }, { r: pr, rd: 75 }, win ? 1 : 0), t = now();
  await env.DB.batch([
    env.DB.prepare(`INSERT INTO puzzle_ratings (user_id, r, rd, vol, n, wins, updated_at) VALUES (?, ?, ?, ?, 1, ?, ?)
      ON CONFLICT(user_id) DO UPDATE SET r = excluded.r, rd = excluded.rd, vol = excluded.vol, n = n + 1, wins = wins + excluded.wins, updated_at = excluded.updated_at`).bind(s.id, nw.r, nw.rd, nw.vol, win ? 1 : 0, t),
    env.DB.prepare('INSERT INTO puzzle_log (user_id, pid, win, r_after, at, themes) VALUES (?, ?, ?, ?, ?, ?)').bind(s.id, id, win ? 1 : 0, nw.r, t, pz.themes),
  ]);
  return json({ r: Math.round(nw.r), rd: Math.round(nw.rd), vol: nw.vol, delta: Math.round(nw.r - cur.r), n: cur.n + 1, win });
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
