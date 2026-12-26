// hypechess — moderation and site health, for admins and mods only (AGPL-3.0-or-later)
import { json, bad, body, HttpError, now, limit, sha256 } from './lib.js';
import { requireUser, validName } from './auth.js';
import { getConfig, saveConfig as saveCfg } from './config.js';
import { knock } from './ping.js';
import { rate } from '../../site/js/shared/glicko2.js';

const DAY = 864e5;
export async function requireMod(req, env) {
  const s = await requireUser(req, env);
  if (s.role !== 'admin' && s.role !== 'mod') throw new HttpError(403, 'Moderators only');
  return s;
}
export async function audit(env, actor, target, action, reason, before, after) {
  await env.DB.prepare('INSERT INTO mod_actions (actor_id, target_id, action, reason, before, after, at) VALUES (?, ?, ?, ?, ?, ?, ?)')
    .bind(actor, target, action, reason || null, before ? JSON.stringify(before) : null, after ? JSON.stringify(after) : null, now()).run();
}

// numbers for the owner: accounts, games and puzzles, by day in the owner's own time zone
export async function overview(req, env, url) {
  await requireMod(req, env);
  const db = env.DB, tz = Math.max(-840, Math.min(840, +url.searchParams.get('tz') || 0)) * 60e3, days = 90, day0 = Math.floor((now() + tz) / DAY) - days + 1, from = day0 * DAY - tz, by = (t, c, w = '1') => db.prepare(`SELECT CAST((${c} + ?) / ${DAY} AS INTEGER) - ? AS d, COUNT(*) AS n FROM ${t} WHERE ${c} >= ? AND ${w} GROUP BY d`).bind(tz, day0, from).all(), one = (q, ...a) => db.prepare(q).bind(...a).first().then(r => r.n);
  const [accounts, guests, bots, people, puzzles, nAccounts, nGuests, inGame, hour, today, open, unread, biggest] = await Promise.all([
    by('users', 'created_at', 'guest = 0'), by('users', 'created_at', 'guest = 1'), by('games', 'created_at'), by('pvp_games', 'created_at'), by('puzzle_log', 'at'),
    one('SELECT COUNT(*) AS n FROM users WHERE closed = 0 AND guest = 0'), one('SELECT COUNT(*) AS n FROM users WHERE guest = 1'),
    one('SELECT COUNT(*) AS n FROM live_games WHERE started_at > ?', now() - 30 * 60e3), one('SELECT COUNT(*) AS n FROM users WHERE last_seen > ?', now() - 3600e3), one('SELECT COUNT(*) AS n FROM users WHERE last_seen > ?', Math.floor((now() + tz) / DAY) * DAY - tz),
    one(`SELECT COUNT(*) AS n FROM reports WHERE status = 'open'`), one('SELECT COUNT(*) AS n FROM messages WHERE seen = 0'), one('SELECT COUNT(*) AS n FROM games')]);
  const row = r => { const a = Array(days).fill(0); for (const x of r.results) if (x.d >= 0 && x.d < days) a[x.d] = x.n; return a; };
  return json({ day0, accounts: row(accounts), guests: row(guests), bots: row(bots), people: row(people), puzzles: row(puzzles), total: { accounts: nAccounts, guests: nGuests, games: biggest }, now: { inGame, hour, today }, open, unread });
}
// ---- messages: anyone can write to the owner, only the owner reads them ----
export async function message(req, env, who) {
  const b = await body(req), text = String(b.text || '').trim().slice(0, 2000), contact = String(b.contact || '').trim().slice(0, 120), page = String(b.page || '').slice(0, 80);
  if (text.length < 3) return bad('Write a few words first.'); const ip = req.headers.get('cf-connecting-ip') || '?'; await limit(env, 'msg:' + (await sha256(ip)).slice(0, 16), 6, 3600); await limit(env, 'msg', 300, 86400);
  await env.DB.prepare('INSERT INTO messages (at, text, contact, page, name) VALUES (?, ?, ?, ?, ?)').bind(now(), text, contact || null, page || null, who && !who.guest ? who.name : null).run(); await knock(env, 'message', `New message on Hypechess: ${text.slice(0, 500)}\nhttps://hypechess.pro/admin/messages`, 20); return json({ ok: true });
}
export async function messages(req, env) {
  const me = await requireMod(req, env); if (me.role !== 'admin') return bad('Only for the owner', 403);
  if (req.method === 'POST') { const b = await body(req); if (b.remove) await env.DB.prepare('DELETE FROM messages WHERE id = ?').bind(+b.remove).run(); else if (b.seen) await env.DB.prepare('UPDATE messages SET seen = 1 WHERE id = ?').bind(+b.seen).run(); return json({ ok: true }); }
  return json({ messages: (await env.DB.prepare('SELECT id, at, text, contact, page, name, seen FROM messages ORDER BY at DESC LIMIT 200').all()).results });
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
  const u = await db.prepare('SELECT id, name, email, lichess_id, chesscom, role, flair, marked, closed, banned_until, ban_reason, created_at, last_seen, guest FROM users WHERE name_lc = ?').bind(String(name).toLowerCase()).first();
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
  const linked = ips.length ? (await db.prepare(`SELECT DISTINCT u.name, u.marked FROM auth_events e JOIN users u ON u.id = e.user_id WHERE e.ip IN (${ips.map(() => '?').join(',')}) AND u.id != ? AND u.guest = 0 LIMIT 30`).bind(...ips, u.id).all()).results : [];
  const ipb = ips.length ? (await db.prepare(`SELECT prefix FROM ip_bans WHERE prefix IN (${ips.map(() => '?').join(',')})`).bind(...ips).all()).results.map(r => r.prefix) : [];
  return json({ user: u, ratings: ratings.results, games: games.results, notes: notes.results, actions: actions.results, reports: reps.results, linked, networks: ips, bannedNetworks: ipb });
}
// note · warn · mark · unmark · close · reopen · reset (ratings) · role · flair · dismiss (report) · void (game)
const USER_COLS = 'id, name, name_lc, email, email_lc, chesscom, role, flair, marked, closed, banned_until, ban_reason';
const UNDOABLE_USER = ['ban', 'unban', 'mark', 'unmark', 'close', 'reopen', 'rename', 'role', 'flair', 'setemail', 'setchesscom'];
const ADMIN_ONLY = ['role', 'flair', 'close', 'reopen', 'ipban', 'rename', 'setrating', 'delete', 'setemail', 'setchesscom'];

// one action on one player; returns null on success or an error message. Shared by single and bulk actions.
async function doAction(env, me, b, cfg) {
  const db = env.DB, reason = String(b.reason || '').slice(0, 300);
  const u = await db.prepare(`SELECT ${USER_COLS} FROM users WHERE name_lc = ?`).bind(String(b.target || '').toLowerCase()).first();
  if (!u) return 'No such player: ' + b.target;
  if (u.id === me.id && ['ban', 'close', 'delete', 'role', 'mark', 'ipban'].includes(b.action)) return 'Not on your own account.';
  if (u.role === 'admin' && me.role !== 'admin') return 'Only an admin can act on an admin.';
  if (u.role === 'mod' && me.role !== 'admin' && u.id !== me.id && b.action !== 'note') return 'Only an admin can act on a moderator.';
  if (ADMIN_ONLY.includes(b.action) && me.role !== 'admin') return 'Admins only.';
  let before = { user: u }, after = null;
  switch (b.action) {
    case 'note': await db.prepare('INSERT INTO notes (target_id, actor_id, text, at) VALUES (?, ?, ?, ?)').bind(u.id, me.id, reason || '(empty)', now()).run(); before = null; break;
    case 'warn': before = null; break;
    case 'mark': await db.prepare('UPDATE users SET marked = 1 WHERE id = ?').bind(u.id).run(); break;
    case 'unmark': await db.prepare('UPDATE users SET marked = 0 WHERE id = ?').bind(u.id).run(); break;
    case 'close': await db.batch([db.prepare('UPDATE users SET closed = 1 WHERE id = ?').bind(u.id), db.prepare('DELETE FROM sessions WHERE user_id = ?').bind(u.id)]); break;
    case 'reopen': await db.prepare('UPDATE users SET closed = 0 WHERE id = ?').bind(u.id).run(); break;
    case 'reset': before = { ratings: (await db.prepare('SELECT * FROM ratings WHERE user_id = ?').bind(u.id).all()).results }; await db.prepare('DELETE FROM ratings WHERE user_id = ?').bind(u.id).run(); break;
    case 'setrating': { const pool = b.pool === 'bullet' ? 'bullet' : 'hyper', r = +b.value; if (!(r >= 100 && r <= 3500)) return 'Rating 100–3500';
      before = { ratings: (await db.prepare('SELECT * FROM ratings WHERE user_id = ?').bind(u.id).all()).results };
      await db.prepare(`INSERT INTO ratings (user_id, pool, r, rd, vol, games, last_at) VALUES (?, ?, ?, 150, 0.06, 0, ?) ON CONFLICT (user_id, pool) DO UPDATE SET r = excluded.r, rd = 150`).bind(u.id, pool, r, now()).run(); break; }
    case 'role': if (!['user', 'mod', 'admin'].includes(b.value)) return 'Bad role'; await db.prepare('UPDATE users SET role = ? WHERE id = ?').bind(b.value, u.id).run(); break;
    case 'flair': if (b.value && !/^[a-z0-9-]{1,30}$/.test(b.value)) return 'Bad flair'; await db.prepare('UPDATE users SET flair = ? WHERE id = ?').bind(b.value || null, u.id).run(); break;
    case 'ban': { const days = +b.value || 0; const until = days > 0 ? now() + days * DAY : -1;
      await db.batch([db.prepare('UPDATE users SET banned_until = ?, ban_reason = ? WHERE id = ?').bind(until, reason || null, u.id), db.prepare('DELETE FROM sessions WHERE user_id = ?').bind(u.id)]); break; }
    case 'unban': await db.prepare('UPDATE users SET banned_until = NULL, ban_reason = NULL WHERE id = ?').bind(u.id).run(); break;
    case 'ipban': { const nets = (await db.prepare('SELECT ip FROM sessions WHERE user_id = ? UNION SELECT ip FROM auth_events WHERE user_id = ?').bind(u.id, u.id).all()).results.map(r => r.ip).filter(Boolean);
      const list = b.value ? [String(b.value)] : nets; for (const n of list) await db.prepare('INSERT OR REPLACE INTO ip_bans (prefix, reason, until, at) VALUES (?, ?, NULL, ?)').bind(n, reason || null, now()).run();
      before = null; after = { prefixes: list }; break; }
    case 'rename': { const n = String(b.value || '').trim(); const err = validName(n, env, cfg); if (err) return err;
      if (await db.prepare('SELECT 1 FROM users WHERE name_lc = ? AND id != ?').bind(n.toLowerCase(), u.id).first()) return 'That username is taken.';
      await db.prepare('UPDATE users SET name = ?, name_lc = ? WHERE id = ?').bind(n, n.toLowerCase(), u.id).run(); break; }
    case 'setemail': { const e = String(b.value || '').trim().slice(0, 120); if (e && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e)) return 'That email does not look right.';
      if (e && await db.prepare('SELECT 1 FROM users WHERE email_lc = ? AND id != ?').bind(e.toLowerCase(), u.id).first()) return 'That email is already used.';
      await db.prepare('UPDATE users SET email = ?, email_lc = ? WHERE id = ?').bind(e || null, e ? e.toLowerCase() : null, u.id).run(); break; }
    case 'setchesscom': { const n = String(b.value || '').trim(); if (n && !/^[A-Za-z0-9_-]{3,25}$/.test(n)) return 'Bad chess.com username';
      await db.prepare('UPDATE users SET chesscom = ? WHERE id = ?').bind(n || null, u.id).run(); break; }
    case 'clearprofile': before = null; await db.batch([db.prepare('UPDATE users SET bio = NULL, avatar_v = NULL WHERE id = ?').bind(u.id), db.prepare('DELETE FROM avatars WHERE user_id = ?').bind(u.id)]); break;
    case 'signout': await db.prepare('DELETE FROM sessions WHERE user_id = ?').bind(u.id).run(); before = null; break;
    case 'delete': { if (!b.bulk && String(b.value || '').toLowerCase() !== u.name.toLowerCase()) return 'Type the username to confirm.';
      await db.batch(['sessions', 'ratings', 'activity', 'notes', 'auth_events', 'live_games'].map(t => db.prepare(`DELETE FROM ${t} WHERE ${t === 'notes' ? 'target_id' : 'user_id'} = ?`).bind(u.id)).concat([
        db.prepare('DELETE FROM games WHERE user_id = ?').bind(u.id), db.prepare('DELETE FROM reports WHERE target_id = ?').bind(u.id), db.prepare('DELETE FROM users WHERE id = ?').bind(u.id)]));
      await audit(env, me.id, null, 'delete ' + u.name, reason); return null; }
    case 'void': { const g = String(b.game || ''); await db.prepare('UPDATE games SET void = 1 WHERE id = ? AND user_id = ?').bind(g, u.id).run(); before = null; after = { game: g }; break; }
    default: return 'Unknown action';
  }
  await audit(env, me.id, u.id, b.action + (b.value != null && b.value !== '' && b.action !== 'delete' ? ':' + b.value : ''), reason, before, after);
  return null;
}

export async function action(req, env) {
  const me = await requireMod(req, env); const b = await body(req); const db = env.DB;
  const reason = String(b.reason || '').slice(0, 300);
  if (b.action === 'dismiss' || b.action === 'resolve') {
    await db.prepare(`UPDATE reports SET status = 'closed' WHERE id = ?`).bind(+b.report).run();
    await audit(env, me.id, null, b.action + ' report ' + b.report, reason); return json({ ok: true });
  }
  if (b.action === 'announce' || b.action === 'maintenance') {
    if (me.role !== 'admin') return bad('Admins only.', 403);
    const old = await db.prepare('SELECT v FROM meta WHERE k = ?').bind(b.action).first();
    const v = String(b.value || '').slice(0, 300);
    if (v) await db.prepare('INSERT OR REPLACE INTO meta (k, v) VALUES (?, ?)').bind(b.action, v).run(); else await db.prepare('DELETE FROM meta WHERE k = ?').bind(b.action).run();
    await audit(env, me.id, null, b.action + ':' + (v || 'off'), reason, { meta: { k: b.action, v: old ? old.v : null } }, null); return json({ ok: true });
  }
  if (b.action === 'unipban') { if (me.role !== 'admin') return bad('Admins only.', 403);
    const old = await db.prepare('SELECT * FROM ip_bans WHERE prefix = ?').bind(String(b.value || '')).first();
    await db.prepare('DELETE FROM ip_bans WHERE prefix = ?').bind(String(b.value || '')).run(); await audit(env, me.id, null, 'unipban ' + b.value, reason, old ? { ipban: old } : null, null); return json({ ok: true }); }
  const err = await doAction(env, me, b, await getConfig(env));
  return err ? bad(err, /Admins only|Only an admin/.test(err) ? 403 : 400) : json({ ok: true });
}
// the same action on many players at once (max 100); reports what failed
export async function bulk(req, env) {
  const me = await requireMod(req, env); const b = await body(req, 32768);
  const targets = (Array.isArray(b.targets) ? b.targets : []).map(String).slice(0, 100);
  if (!targets.length) return bad('Pick at least one player.');
  if (!['ban', 'unban', 'mark', 'unmark', 'close', 'reopen', 'signout', 'reset', 'delete', 'ipban'].includes(b.action)) return bad('That action can not be done in bulk.');
  if (b.action === 'delete' && String(b.confirm || '') !== 'DELETE ' + targets.length) return bad(`Type DELETE ${targets.length} to confirm.`);
  const cfg = await getConfig(env), failed = [];
  for (const t of targets) { const e = await doAction(env, me, { action: b.action, target: t, value: b.value, reason: b.reason, bulk: true }, cfg); if (e) failed.push(t + ': ' + e); }
  return json({ ok: true, done: targets.length - failed.length, failed });
}
// undo one entry from the audit log
export async function undo(req, env) {
  const me = await requireMod(req, env); const b = await body(req); const db = env.DB;
  const a = await db.prepare('SELECT * FROM mod_actions WHERE id = ?').bind(+b.id).first();
  if (!a) return bad('No such action', 404);
  if (a.undone) return bad('Already undone.');
  if (me.role !== 'admin' && a.actor_id !== me.id) return bad('Only an admin can undo someone else\'s action.', 403);
  const kind = a.action.split(/[: ]/)[0], before = a.before ? JSON.parse(a.before) : null, after = a.after ? JSON.parse(a.after) : null;
  if (UNDOABLE_USER.includes(kind) && before && before.user) {
    // put back only what this action changed. Restoring the whole old row would also bring back a role or lift a ban changed since
    const now_ = await db.prepare(`SELECT ${USER_COLS} FROM users WHERE id = ?`).bind(before.user.id).first(); if (!now_) return bad('That player is gone.', 404);
    if (me.role !== 'admin' && now_.role !== 'user') return bad('Only an admin can act on staff.', 403);
    const F = { ban: ['banned_until', 'ban_reason'], unban: ['banned_until', 'ban_reason'], mark: ['marked'], unmark: ['marked'], close: ['closed'], reopen: ['closed'], rename: ['name', 'name_lc'], role: ['role'], flair: ['flair'], setemail: ['email', 'email_lc'], setchesscom: ['chesscom'] }[kind];
    const u = { ...now_ }; for (const k of F) u[k] = before.user[k];
    const clash = await db.prepare('SELECT 1 FROM users WHERE name_lc = ? AND id != ?').bind(u.name_lc, u.id).first();
    if (clash) return bad('Can not undo: the old username is taken now.');
    await db.prepare('UPDATE users SET name = ?, name_lc = ?, email = ?, email_lc = ?, chesscom = ?, role = ?, flair = ?, marked = ?, closed = ?, banned_until = ?, ban_reason = ? WHERE id = ?')
      .bind(u.name, u.name_lc, u.email, u.email_lc, u.chesscom, u.role, u.flair, u.marked, u.closed, u.banned_until, u.ban_reason, u.id).run();
  } else if ((kind === 'reset' || kind === 'setrating') && before && before.ratings) {
    await db.prepare('DELETE FROM ratings WHERE user_id = ?').bind(a.target_id).run();
    for (const r of before.ratings) await db.prepare('INSERT INTO ratings (user_id, pool, r, rd, vol, games, last_at, peak) VALUES (?, ?, ?, ?, ?, ?, ?, ?)').bind(r.user_id, r.pool, r.r, r.rd, r.vol, r.games, r.last_at, r.peak).run();
  } else if (kind === 'void' && after && after.game) {
    await db.prepare('UPDATE games SET void = 0 WHERE id = ?').bind(after.game).run();
  } else if (kind === 'ipban' && after && after.prefixes) {
    for (const p of after.prefixes) await db.prepare('DELETE FROM ip_bans WHERE prefix = ?').bind(p).run();
  } else if (kind === 'unipban' && before && before.ipban) {
    const x = before.ipban; await db.prepare('INSERT OR REPLACE INTO ip_bans (prefix, reason, until, at) VALUES (?, ?, ?, ?)').bind(x.prefix, x.reason, x.until, x.at).run();
  } else if ((kind === 'announce' || kind === 'maintenance') && before && before.meta) {
    const m = before.meta; if (m.v) await db.prepare('INSERT OR REPLACE INTO meta (k, v) VALUES (?, ?)').bind(m.k, m.v).run(); else await db.prepare('DELETE FROM meta WHERE k = ?').bind(m.k).run();
  } else if (kind === 'config' && before && before.config) {
    await saveConfigRaw(env, before.config);
  } else return bad('This action can not be undone.');
  await db.prepare('UPDATE mod_actions SET undone = 1 WHERE id = ?').bind(a.id).run();
  await audit(env, me.id, a.target_id, 'undo #' + a.id + ' (' + a.action + ')', String(b.reason || ''));
  return json({ ok: true });
}
const saveConfigRaw = (env, c) => saveCfg(env, c);
// ---- site settings ----
export async function getFullConfig(req, env, getConfig_) { await requireMod(req, env); return json(await getConfig_(env)); }
export async function setConfig(req, env, saveConfig) {
  const me = await requireMod(req, env); if (me.role !== 'admin') return bad('Admins only.', 403);
  const b = await body(req, 65536); const old = await getConfig(env);
  const saved = await saveConfig(env, b.config || {});
  await audit(env, me.id, null, 'config', String(b.reason || 'site settings'), { config: old }, null);
  return json({ ok: true, config: saved });
}
// ---- games: live list, any game's moves for the viewer ----
export async function liveGames(req, env) {
  await requireMod(req, env);
  const r = await env.DB.prepare(`SELECT l.id, l.pool, l.tc, l.bot_r, l.rated, l.started_at, u.name FROM live_games l JOIN users u ON u.id = l.user_id WHERE l.started_at > ? ORDER BY l.started_at DESC LIMIT 100`).bind(now() - 30 * 60e3).all();
  const recent = await env.DB.prepare(`SELECT g.id, g.pool, g.tc, g.bot_r, g.result, g.reason, g.rated, g.created_at, g.void, u.name FROM games g JOIN users u ON u.id = g.user_id ORDER BY g.created_at DESC LIMIT 60`).all();
  const people = await env.DB.prepare(`SELECT p.id, p.tc, p.result, p.reason, p.created_at, w.name AS white, b.name AS black FROM pvp_games p LEFT JOIN users w ON w.id = p.white_id LEFT JOIN users b ON b.id = p.black_id ORDER BY p.created_at DESC LIMIT 40`).all();
  return json({ live: r.results, recent: recent.results, people: people.results });
}
export async function gameFull(req, env, id) {
  await requireMod(req, env);
  const g = await env.DB.prepare('SELECT g.*, u.name FROM games g JOIN users u ON u.id = g.user_id WHERE g.id = ?').bind(id).first();
  if (g) return json({ game: g });
  const r = await env.GAME.get(env.GAME.idFromName(id)).fetch('https://game/state?full=1');
  return r.ok ? json({ live: await r.json() }) : bad('No such game', 404);
}
// ---- flairs: upload, list, remove; served publicly at /api/flair/<id> ----
export async function flairs(req, env) {
  await requireMod(req, env);
  const r = await env.DB.prepare('SELECT f.id, f.name, f.mime, f.created_at, (SELECT COUNT(*) FROM users WHERE flair = f.id) AS used FROM flairs f ORDER BY f.created_at').all();
  return json({ flairs: r.results });
}
export async function flairUpload(req, env) {
  const me = await requireMod(req, env); if (me.role !== 'admin') return bad('Admins only.', 403);
  const b = await body(req, 300000);
  const id = String(b.id || '').toLowerCase(), name = String(b.name || '').trim().slice(0, 40), mime = String(b.mime || '');
  if (!/^[a-z0-9-]{2,30}$/.test(id) || ['founder', 'mod'].includes(id)) return bad('Flair id: 2–30 lowercase letters, numbers or -, not founder or mod.');
  if (!name) return bad('Give it a name.');
  if (!['image/svg+xml', 'image/png', 'image/webp'].includes(mime)) return bad('SVG, PNG or WebP only.');
  const data = String(b.data || ''); if (!/^[A-Za-z0-9+/=]+$/.test(data) || data.length > 270000) return bad('Image too big (200 KB max).');
  if (mime === 'image/svg+xml') { const t = atob(data); if (/<script|on[a-z]+\s*=|javascript:|<foreignObject|<iframe|<embed|<object|xlink:href\s*=\s*["']?(?!#)/i.test(t)) return bad('That SVG has scripts or links in it. Export a plain SVG.'); }
  await env.DB.prepare('INSERT OR REPLACE INTO flairs (id, name, mime, data, created_at) VALUES (?, ?, ?, ?, ?)').bind(id, name, mime, data, now()).run();
  await audit(env, me.id, null, 'flair-upload:' + id, name); return json({ ok: true });
}
export async function flairDelete(req, env) {
  const me = await requireMod(req, env); if (me.role !== 'admin') return bad('Admins only.', 403);
  const b = await body(req); const id = String(b.id || '');
  await env.DB.batch([env.DB.prepare('DELETE FROM flairs WHERE id = ?').bind(id), env.DB.prepare('UPDATE users SET flair = NULL WHERE flair = ?').bind(id)]);
  await audit(env, me.id, null, 'flair-delete:' + id, ''); return json({ ok: true });
}
export async function flairServe(env, id) {
  const f = await env.DB.prepare('SELECT mime, data FROM flairs WHERE id = ?').bind(id).first();
  if (!f) return new Response('Not found', { status: 404 });
  const bin = Uint8Array.from(atob(f.data), c => c.charCodeAt(0));
  return new Response(bin, { headers: { 'content-type': f.mime, 'cache-control': 'public, max-age=3600', 'content-security-policy': "default-src 'none'; style-src 'unsafe-inline'", 'x-content-type-options': 'nosniff' } });
}
export async function auditLog(req, env) {
  await requireMod(req, env);
  const r = await env.DB.prepare(`SELECT m.id, m.action, m.reason, m.at, m.undone, a.name AS actor, t.name AS target FROM mod_actions m JOIN users a ON a.id = m.actor_id LEFT JOIN users t ON t.id = m.target_id ORDER BY m.at DESC LIMIT 200`).all();
  return json({ log: r.results });
}
// anyone signed in can report a player
export async function report(req, env, me) {
  const b = await body(req);
  const u = await env.DB.prepare('SELECT id FROM users WHERE name_lc = ?').bind(String(b.target || '').toLowerCase()).first();
  if (!u) return bad('No such player', 404);
  if (u.id === me.id) return bad("You can't report yourself.");
  // no flooding the queue: 10 reports a day per player, 3 a minute, and one open report per player you report
  await limit(env, 'reportmin:' + me.id, 3, 60);
  const open = await env.DB.prepare("SELECT 1 FROM reports WHERE target_id = ? AND source = ? AND status = 'open' LIMIT 1").bind(u.id, 'user:' + me.name).first();
  if (open) return json({ ok: true, already: true });
  await limit(env, 'report:' + me.id, 10, 86400);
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
  if (f === 'guests') where.push('u.guest = 1'); else if (!q) where.push('u.guest = 0'); // guests only show up when asked for
  if (f === 'reported') where.push(`EXISTS (SELECT 1 FROM reports WHERE target_id = u.id AND status = 'open')`); if (f === 'banned') where.push('u.banned_until IS NOT NULL'); if (f === 'marked') where.push('u.marked = 1'); if (f === 'staff') where.push(`u.role != 'user'`); if (f === 'closed') where.push('u.closed = 1');
  const r = await env.DB.prepare(`SELECT u.name, u.role, u.flair, u.marked, u.closed, u.banned_until, u.created_at, u.last_seen, u.chesscom, u.guest, u.avatar_v,
      (SELECT r FROM ratings WHERE user_id = u.id AND pool = 'hyper') AS hyper, (SELECT r FROM ratings WHERE user_id = u.id AND pool = 'bullet') AS bullet,
      (SELECT COUNT(*) FROM games WHERE user_id = u.id) + (SELECT COUNT(*) FROM pvp_games WHERE white_id = u.id OR black_id = u.id) AS games
    FROM users u WHERE ${where.join(' AND ')} ORDER BY u.created_at DESC LIMIT 200`).bind(...args).all();
  return json({ users: r.results });
}
