// hypechess — moderation and site health, for admins and mods only (AGPL-3.0-or-later)
import { json, bad, body, HttpError, now } from './lib.js';
import { requireUser, validName } from './auth.js';
import { rate } from '../../site/js/shared/glicko2.js';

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
  const u = await db.prepare('SELECT id, name, email, lichess_id, chesscom, role, flair, marked, closed, banned_until, ban_reason, created_at FROM users WHERE name_lc = ?').bind(String(name).toLowerCase()).first();
  if (!u) return bad('No such player', 404);
  const [ratings, games, notes, actions, reps, sess] = await Promise.all([
    db.prepare('SELECT * FROM ratings WHERE user_id = ?').bind(u.id).all(),
    db.prepare('SELECT id, pool, tc, colour, bot_r, result, reason, rated, r_before, r_after, thinks, created_at, void FROM games WHERE user_id = ? ORDER BY created_at DESC LIMIT 60').bind(u.id).all(),
    db.prepare('SELECT n.text, n.at, a.name AS by FROM notes n JOIN users a ON a.id = n.actor_id WHERE n.target_id = ? ORDER BY n.at DESC').bind(u.id).all(),
    db.prepare('SELECT m.action, m.reason, m.at, a.name AS by FROM mod_actions m JOIN users a ON a.id = m.actor_id WHERE m.target_id = ? ORDER BY m.at DESC LIMIT 50').bind(u.id).all(),
    db.prepare('SELECT id, kind, score, detail, source, status, game_id, created_at FROM reports WHERE target_id = ? ORDER BY created_at DESC LIMIT 50').bind(u.id).all(),
    db.prepare('SELECT ip FROM sessions WHERE user_id = ? UNION SELECT ip FROM auth_events WHERE user_id = ?').bind(u.id, u.id).all(),
  ]);
  // other accounts seen on the same network ranges (/24 or /64)
  const ips = sess.results.map(r => r.ip).filter(Boolean).slice(0, 10);
  const linked = ips.length ? (await db.prepare(`SELECT DISTINCT u.name, u.marked FROM auth_events e JOIN users u ON u.id = e.user_id WHERE e.ip IN (${ips.map(() => '?').join(',')}) AND u.id != ?`).bind(...ips, u.id).all()).results : [];
  const ipb = ips.length ? (await db.prepare(`SELECT prefix FROM ip_bans WHERE prefix IN (${ips.map(() => '?').join(',')})`).bind(...ips).all()).results.map(r => r.prefix) : [];
  return json({ user: u, ratings: ratings.results, games: games.results, notes: notes.results, actions: actions.results, reports: reps.results, linked, networks: ips, bannedNetworks: ipb });
}
// note · warn · mark · unmark · close · reopen · reset (ratings) · role · flair · dismiss (report) · void (game)
export async function action(req, env) {
  const me = await requireMod(req, env); const b = await body(req); const db = env.DB;
  const reason = String(b.reason || '').slice(0, 300);
  if (b.action === 'dismiss' || b.action === 'resolve') {
    await db.prepare(`UPDATE reports SET status = 'closed' WHERE id = ?`).bind(+b.report).run();
    await audit(env, me.id, null, b.action + ' report ' + b.report, reason); return json({ ok: true });
  }
  if (b.action === 'announce' || b.action === 'maintenance') {
    if (me.role !== 'admin') return bad('Admins only.', 403);
    const v = String(b.value || '').slice(0, 300);
    if (v) await db.prepare('INSERT OR REPLACE INTO meta (k, v) VALUES (?, ?)').bind(b.action, v).run(); else await db.prepare('DELETE FROM meta WHERE k = ?').bind(b.action).run();
    await audit(env, me.id, null, b.action + ':' + (v || 'off'), reason); return json({ ok: true });
  }
  if (b.action === 'unipban') { if (me.role !== 'admin') return bad('Admins only.', 403); await db.prepare('DELETE FROM ip_bans WHERE prefix = ?').bind(String(b.value || '')).run(); await audit(env, me.id, null, 'unipban ' + b.value, reason); return json({ ok: true }); }
  const u = await db.prepare('SELECT id, name, role, flair, marked, closed, banned_until FROM users WHERE name_lc = ?').bind(String(b.target || '').toLowerCase()).first();
  if (!u) return bad('No such player', 404);
  if (u.id === me.id && ['ban', 'close', 'delete', 'role', 'mark'].includes(b.action)) return bad('Not on your own account.');
  if (u.role === 'admin' && me.role !== 'admin') return bad('Only an admin can act on an admin.', 403);
  const adminOnly = ['role', 'flair', 'close', 'reopen', 'ipban', 'rename', 'setrating', 'delete'];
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
    case 'ban': { const days = +b.value || 0; const until = days > 0 ? now() + days * DAY : -1;
      await db.batch([db.prepare('UPDATE users SET banned_until = ?, ban_reason = ? WHERE id = ?').bind(until, reason || null, u.id), db.prepare('DELETE FROM sessions WHERE user_id = ?').bind(u.id)]); break; }
    case 'unban': await db.prepare('UPDATE users SET banned_until = NULL, ban_reason = NULL WHERE id = ?').bind(u.id).run(); break;
    case 'ipban': { const nets = (await db.prepare('SELECT ip FROM sessions WHERE user_id = ? UNION SELECT ip FROM auth_events WHERE user_id = ?').bind(u.id, u.id).all()).results.map(r => r.ip).filter(Boolean);
      const list = b.value ? [String(b.value)] : nets; for (const n of list) await db.prepare('INSERT OR REPLACE INTO ip_bans (prefix, reason, until, at) VALUES (?, ?, NULL, ?)').bind(n, reason || null, now()).run(); break; }
    case 'rename': { const n = String(b.value || '').trim(); const err = validName(n, env); if (err) return bad(err);
      if (await db.prepare('SELECT 1 FROM users WHERE name_lc = ? AND id != ?').bind(n.toLowerCase(), u.id).first()) return bad('That username is taken.');
      await db.prepare('UPDATE users SET name = ?, name_lc = ? WHERE id = ?').bind(n, n.toLowerCase(), u.id).run(); break; }
    case 'setrating': { const pool = b.pool === 'bullet' ? 'bullet' : 'hyper', r = +b.value; if (!(r >= 100 && r <= 3500)) return bad('Rating 100–3500');
      await db.prepare(`INSERT INTO ratings (user_id, pool, r, rd, vol, games, last_at) VALUES (?, ?, ?, 150, 0.06, 0, ?) ON CONFLICT (user_id, pool) DO UPDATE SET r = excluded.r, rd = 150`).bind(u.id, pool, r, now()).run(); break; }
    case 'signout': await db.prepare('DELETE FROM sessions WHERE user_id = ?').bind(u.id).run(); break;
    case 'delete': { if (String(b.value || '').toLowerCase() !== u.name.toLowerCase()) return bad('Type the username to confirm.');
      await db.batch(['sessions', 'ratings', 'activity', 'notes', 'auth_events'].map(t => db.prepare(`DELETE FROM ${t} WHERE ${t === 'notes' ? 'target_id' : 'user_id'} = ?`).bind(u.id)).concat([
        db.prepare('DELETE FROM games WHERE user_id = ?').bind(u.id), db.prepare('DELETE FROM reports WHERE target_id = ?').bind(u.id), db.prepare('DELETE FROM users WHERE id = ?').bind(u.id)]));
      await audit(env, me.id, null, 'delete ' + u.name, reason); return json({ ok: true }); }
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

// everyone, newest first, with search: name, role, status, ratings
export async function users(req, env, url) {
  await requireMod(req, env);
  const q = (url.searchParams.get('q') || '').toLowerCase().replace(/[%_]/g, '').slice(0, 30);
  const f = url.searchParams.get('f') || '';
  const where = ['1 = 1'], args = [];
  if (q) { where.push('u.name_lc LIKE ?'); args.push(q + '%'); }
  if (f === 'banned') where.push('u.banned_until IS NOT NULL'); if (f === 'marked') where.push('u.marked = 1'); if (f === 'staff') where.push(`u.role != 'user'`); if (f === 'closed') where.push('u.closed = 1');
  const r = await env.DB.prepare(`SELECT u.name, u.role, u.flair, u.marked, u.closed, u.banned_until, u.created_at,
      (SELECT r FROM ratings WHERE user_id = u.id AND pool = 'hyper') AS hyper, (SELECT r FROM ratings WHERE user_id = u.id AND pool = 'bullet') AS bullet,
      (SELECT COUNT(*) FROM games WHERE user_id = u.id) AS games
    FROM users u WHERE ${where.join(' AND ')} ORDER BY u.created_at DESC LIMIT 200`).bind(...args).all();
  return json({ users: r.results });
}
