// hypechess — moderation and site health, for admins and mods only (AGPL-3.0-or-later)
import { json, bad, body, HttpError, now } from './lib.js';
import { requireUser } from './auth.js';

const DAY = 864e5;
export async function requireMod(req, env) {
  const s = await requireUser(req, env);
  if (s.role !== 'admin' && s.role !== 'mod') throw new HttpError(403, 'Moderators only');
  return s;
}
async function audit(env, actor, target, action, reason, before, after) {
  await env.DB.prepare('INSERT INTO mod_actions (actor_id, target_id, action, reason, before, after, at) VALUES (?, ?, ?, ?, ?, ?, ?)')
    .bind(actor, target, action, reason || null, before ? JSON.stringify(before) : null, after ? JSON.stringify(after) : null, now()).run();
}

// dashboard home: counts, today's activity, open reports, free-plan usage estimate
export async function overview(req, env) {
  await requireMod(req, env);
  const db = env.DB, t0 = Date.parse(new Date().toISOString().slice(0, 10));
  const [users, newUsers, games, rated, active, open, week] = await Promise.all([
    db.prepare('SELECT COUNT(*) AS n FROM users WHERE closed = 0').first(),
    db.prepare('SELECT COUNT(*) AS n FROM users WHERE created_at >= ?').bind(t0).first(),
    db.prepare('SELECT COUNT(*) AS n FROM games WHERE created_at >= ?').bind(t0).first(),
    db.prepare('SELECT COUNT(*) AS n FROM games WHERE created_at >= ? AND rated = 1').bind(t0).first(),
    db.prepare('SELECT COUNT(*) AS n FROM activity WHERE day = ?').bind(new Date().toISOString().slice(0, 10)).first(),
    db.prepare(`SELECT COUNT(*) AS n FROM reports WHERE status = 'open'`).first(),
    db.prepare(`SELECT day, COUNT(*) AS n FROM activity WHERE day >= ? GROUP BY day ORDER BY day`).bind(new Date(Date.now() - 13 * DAY).toISOString().slice(0, 10)).all(),
  ]);
  // rough free-plan usage: ~4 database writes and ~5 Durable Object requests per game, ~25 API calls per active player
  const est = { d1Writes: games.n * 4 + active.n * 5, d1WritesLimit: 100000, doRequests: games.n * 5, doLimit: 100000, workerRequests: games.n * 3 + active.n * 25, workerLimit: 100000 };
  return json({ users: users.n, newUsers: newUsers.n, gamesToday: games.n, ratedToday: rated.n, activeToday: active.n, openReports: open.n, activity: week.results, usage: est });
}
export async function reports(req, env, url) {
  await requireMod(req, env);
  const st = url.searchParams.get('status') === 'closed' ? 'closed' : 'open';
  const r = await env.DB.prepare(`SELECT r.id, r.kind, r.score, r.source, r.detail, r.game_id, r.created_at, r.status, u.name, u.marked
    FROM reports r JOIN users u ON u.id = r.target_id WHERE r.status = ? ORDER BY r.score DESC, r.created_at DESC LIMIT 200`).bind(st).all();
  return json({ reports: r.results });
}
export async function player(req, env, name) {
  await requireMod(req, env);
  const db = env.DB;
  const u = await db.prepare('SELECT id, name, email, lichess_id, chesscom, role, flair, marked, closed, created_at FROM users WHERE name_lc = ?').bind(String(name).toLowerCase()).first();
  if (!u) return bad('No such player', 404);
  const [ratings, games, notes, actions, reps, sess] = await Promise.all([
    db.prepare('SELECT * FROM ratings WHERE user_id = ?').bind(u.id).all(),
    db.prepare('SELECT id, pool, tc, colour, bot_r, result, reason, rated, r_before, r_after, thinks, created_at, void FROM games WHERE user_id = ? ORDER BY created_at DESC LIMIT 60').bind(u.id).all(),
    db.prepare('SELECT n.text, n.at, a.name AS by FROM notes n JOIN users a ON a.id = n.actor_id WHERE n.target_id = ? ORDER BY n.at DESC').bind(u.id).all(),
    db.prepare('SELECT m.action, m.reason, m.at, a.name AS by FROM mod_actions m JOIN users a ON a.id = m.actor_id WHERE m.target_id = ? ORDER BY m.at DESC LIMIT 50').bind(u.id).all(),
    db.prepare('SELECT id, kind, score, detail, source, status, game_id, created_at FROM reports WHERE target_id = ? ORDER BY created_at DESC LIMIT 50').bind(u.id).all(),
    db.prepare('SELECT DISTINCT ip FROM sessions WHERE user_id = ?').bind(u.id).all(),
  ]);
  // other accounts seen on the same network ranges (/24 or /64)
  const ips = sess.results.map(r => r.ip).filter(Boolean).slice(0, 10);
  const linked = ips.length ? (await db.prepare(`SELECT DISTINCT u.name, u.marked FROM sessions s JOIN users u ON u.id = s.user_id WHERE s.ip IN (${ips.map(() => '?').join(',')}) AND u.id != ?`).bind(...ips, u.id).all()).results : [];
  return json({ user: u, ratings: ratings.results, games: games.results, notes: notes.results, actions: actions.results, reports: reps.results, linked });
}
// note · warn · mark · unmark · close · reopen · reset (ratings) · role · flair · dismiss (report) · void (game)
export async function action(req, env) {
  const me = await requireMod(req, env); const b = await body(req); const db = env.DB;
  const reason = String(b.reason || '').slice(0, 300);
  if (b.action === 'dismiss' || b.action === 'resolve') {
    await db.prepare(`UPDATE reports SET status = 'closed' WHERE id = ?`).bind(+b.report).run();
    await audit(env, me.id, null, b.action + ' report ' + b.report, reason); return json({ ok: true });
  }
  const u = await db.prepare('SELECT id, name, role, flair, marked, closed FROM users WHERE name_lc = ?').bind(String(b.target || '').toLowerCase()).first();
  if (!u) return bad('No such player', 404);
  if (u.role === 'admin' && me.role !== 'admin') return bad('Only an admin can act on an admin.', 403);
  const adminOnly = ['role', 'flair', 'close', 'reopen'];
  if (adminOnly.includes(b.action) && me.role !== 'admin') return bad('Admins only.', 403);
  switch (b.action) {
    case 'note': await db.prepare('INSERT INTO notes (target_id, actor_id, text, at) VALUES (?, ?, ?, ?)').bind(u.id, me.id, reason || '(empty)', now()).run(); break;
    case 'warn': break; // recorded in the audit log; shown to the player on their next visit
    case 'mark': await db.prepare('UPDATE users SET marked = 1 WHERE id = ?').bind(u.id).run(); break;
    case 'unmark': await db.prepare('UPDATE users SET marked = 0 WHERE id = ?').bind(u.id).run(); break;
    case 'close': await db.batch([db.prepare('UPDATE users SET closed = 1 WHERE id = ?').bind(u.id), db.prepare('DELETE FROM sessions WHERE user_id = ?').bind(u.id)]); break;
    case 'reopen': await db.prepare('UPDATE users SET closed = 0 WHERE id = ?').bind(u.id).run(); break;
    case 'reset': { const before = (await db.prepare('SELECT * FROM ratings WHERE user_id = ?').bind(u.id).all()).results; await db.prepare('DELETE FROM ratings WHERE user_id = ?').bind(u.id).run(); await audit(env, me.id, u.id, 'reset', reason, before, null); return json({ ok: true }); }
    case 'role': if (!['user', 'mod', 'admin'].includes(b.value)) return bad('Bad role'); await db.prepare('UPDATE users SET role = ? WHERE id = ?').bind(b.value, u.id).run(); break;
    case 'flair': if (b.value && !/^[a-z0-9-]{1,30}$/.test(b.value)) return bad('Bad flair'); await db.prepare('UPDATE users SET flair = ? WHERE id = ?').bind(b.value || null, u.id).run(); break;
    case 'void': await db.prepare('UPDATE games SET void = 1 WHERE id = ? AND user_id = ?').bind(String(b.game || ''), u.id).run(); break;
    default: return bad('Unknown action');
  }
  await audit(env, me.id, u.id, b.action + (b.value ? ':' + b.value : ''), reason, { role: u.role, flair: u.flair, marked: u.marked, closed: u.closed }, null);
  return json({ ok: true });
}
export async function auditLog(req, env) {
  await requireMod(req, env);
  const r = await env.DB.prepare(`SELECT m.action, m.reason, m.at, a.name AS actor, t.name AS target FROM mod_actions m JOIN users a ON a.id = m.actor_id LEFT JOIN users t ON t.id = m.target_id ORDER BY m.at DESC LIMIT 200`).all();
  return json({ log: r.results });
}
// anyone signed in can report a player
export async function report(req, env, me) {
  const b = await body(req);
  const u = await env.DB.prepare('SELECT id FROM users WHERE name_lc = ?').bind(String(b.target || '').toLowerCase()).first();
  if (!u) return bad('No such player', 404);
  await env.DB.prepare('INSERT INTO reports (target_id, game_id, kind, score, source, detail, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)')
    .bind(u.id, b.game ? String(b.game).slice(0, 40) : null, ['cheat', 'abuse', 'other'].includes(b.kind) ? b.kind : 'other', 2, 'user:' + me.name, String(b.reason || '').slice(0, 500), now()).run();
  return json({ ok: true });
}
