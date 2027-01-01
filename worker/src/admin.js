// hypechess — the owner's dashboard: people, messages, settings and a log of everything that was done (AGPL-3.0-or-later)
import { json, bad, body, HttpError, now, limit, sha256 } from './lib.js';
import { requireUser, validName, erase } from './auth.js';
import { getConfig, saveConfig } from './config.js';
import { knock } from './ping.js';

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

// accounts by day in the owner's own time zone, how many there are, and what waits for an answer
export async function overview(req, env, url) {
  await requireMod(req, env);
  const db = env.DB, tz = Math.max(-840, Math.min(840, +url.searchParams.get('tz') || 0)) * 60e3, days = 90, day0 = Math.floor((now() + tz) / DAY) - days + 1, from = day0 * DAY - tz, one = (q, ...a) => db.prepare(q).bind(...a).first().then(r => r.n);
  const [made, accounts, guests, training, hour, today, unread] = await Promise.all([
    db.prepare(`SELECT CAST((created_at + ?) / ${DAY} AS INTEGER) - ? AS d, COUNT(*) AS n FROM users WHERE created_at >= ? AND guest = 0 GROUP BY d`).bind(tz, day0, from).all(),
    one('SELECT COUNT(*) AS n FROM users WHERE closed = 0 AND guest = 0'), one('SELECT COUNT(*) AS n FROM users WHERE guest = 1'), one(`SELECT COUNT(DISTINCT user_id) AS n FROM saves WHERE k LIKE 'train:%' AND at > ?`, now() - 7 * DAY),
    one('SELECT COUNT(*) AS n FROM users WHERE last_seen > ?', now() - 3600e3), one('SELECT COUNT(*) AS n FROM users WHERE last_seen > ?', Math.floor((now() + tz) / DAY) * DAY - tz), one('SELECT COUNT(*) AS n FROM messages WHERE seen = 0')]);
  const row = Array(days).fill(0); for (const x of made.results) if (x.d >= 0 && x.d < days) row[x.d] = x.n;
  return json({ day0, made: row, accounts, guests, training, hour, today, unread });
}
// ---- messages: anyone can write to the owner, only the owner reads them ----
export async function message(req, env, who) {
  const b = await body(req), text = String(b.text || '').trim().slice(0, 2000), contact = String(b.contact || '').trim().slice(0, 120), page = String(b.page || '').slice(0, 80);
  if (text.length < 3) return bad('Write a few words first.'); const ip = req.headers.get('cf-connecting-ip') || '?'; await limit(env, 'msg:' + (await sha256(ip)).slice(0, 16), 6, 3600); await limit(env, 'msg', 300, 86400);
  await env.DB.prepare('INSERT INTO messages (at, text, contact, page, name) VALUES (?, ?, ?, ?, ?)').bind(now(), text, contact || null, page || null, who && !who.guest ? who.name : null).run(); await knock(env, 'message', `New message on hypechess: ${text.slice(0, 500)}\nhttps://hypechess.pro/admin/messages`, 20); return json({ ok: true });
}
export async function messages(req, env) {
  const me = await requireMod(req, env); if (me.role !== 'admin') return bad('Only for the owner', 403);
  if (req.method === 'POST') { const b = await body(req); if (b.remove) await env.DB.prepare('DELETE FROM messages WHERE id = ?').bind(+b.remove).run(); else if (b.seen) await env.DB.prepare('UPDATE messages SET seen = 1 WHERE id = ?').bind(+b.seen).run(); return json({ ok: true }); }
  return json({ messages: (await env.DB.prepare('SELECT id, at, text, contact, page, name, seen FROM messages ORDER BY at DESC LIMIT 200').all()).results });
}

// ---- people ----
// newest first. Guests only show up when asked for, or when their name is typed
export async function users(req, env, url) {
  await requireMod(req, env);
  const q = (url.searchParams.get('q') || '').toLowerCase().replace(/[^a-z0-9_-]/g, '').slice(0, 30), f = url.searchParams.get('f') || '', before = +url.searchParams.get('before') || 0, where = ['1 = 1'], args = [];
  if (q) { where.push(`u.name_lc LIKE ? ESCAPE '\\'`); args.push(q.replace(/_/g, '\\_') + '%'); }
  if (f === 'guests') where.push('u.guest = 1'); else if (!q) where.push('u.guest = 0');
  if (f === 'banned') { where.push('(u.banned_until = -1 OR u.banned_until > ?)'); args.push(now()); } if (f === 'staff') where.push(`u.role != 'user'`); if (f === 'closed') where.push('u.closed = 1');
  if (before) { where.push('u.id < ?'); args.push(before); }
  const r = await env.DB.prepare(`SELECT u.id, u.name, u.role, u.closed, u.banned_until, u.created_at, u.last_seen, u.chesscom, u.guest, (SELECT MAX(at) FROM saves WHERE user_id = u.id AND k LIKE 'train:%') AS trained
    FROM users u WHERE ${where.join(' AND ')} ORDER BY u.id DESC LIMIT 100`).bind(...args).all();
  return json({ users: r.results });
}
export async function player(req, env, name) {
  const me = await requireMod(req, env), db = env.DB;
  const u = await db.prepare('SELECT id, name, email, lichess_id, chesscom, role, closed, banned_until, ban_reason, created_at, last_seen, guest FROM users WHERE name_lc = ?').bind(String(name).toLowerCase()).first();
  if (!u) return bad('No such player', 404); if (me.role !== 'admin') u.email = u.email ? 'hidden' : null;
  const [notes, actions, nets, trained] = await Promise.all([
    db.prepare('SELECT n.text, n.at, a.name AS by FROM notes n LEFT JOIN users a ON a.id = n.actor_id WHERE n.target_id = ? ORDER BY n.at DESC').bind(u.id).all(),
    db.prepare(`SELECT m.action, m.reason, m.at, a.name AS by FROM mod_actions m LEFT JOIN users a ON a.id = m.actor_id WHERE m.target_id = ? AND m.action != 'note' ORDER BY m.at DESC, m.id DESC LIMIT 50`).bind(u.id).all(),
    db.prepare('SELECT ip FROM sessions WHERE user_id = ? UNION SELECT ip FROM auth_events WHERE user_id = ?').bind(u.id, u.id).all(),
    db.prepare(`SELECT MAX(at) AS at FROM saves WHERE user_id = ? AND k LIKE 'train:%'`).bind(u.id).first(),
  ]);
  // other accounts seen on the same network ranges (/24 or /64)
  const ips = nets.results.map(r => r.ip).filter(Boolean).slice(0, 10), q = ips.map(() => '?').join(',');
  const linked = ips.length ? (await db.prepare(`SELECT DISTINCT u.name FROM auth_events e JOIN users u ON u.id = e.user_id WHERE e.ip IN (${q}) AND u.id != ? AND u.guest = 0 LIMIT 30`).bind(...ips, u.id).all()).results.map(r => r.name) : [];
  const blocked = ips.length ? (await db.prepare(`SELECT prefix FROM ip_bans WHERE prefix IN (${q})`).bind(...ips).all()).results.map(r => r.prefix) : [];
  return json({ user: u, trained: trained ? trained.at : null, notes: notes.results, actions: actions.results, linked, networks: ips, blocked });
}

// what an action changes in the row of a player. Taking it back puts exactly these back: the whole old row would also undo a ban or a role given since
const COLS = { ban: ['banned_until', 'ban_reason'], unban: ['banned_until', 'ban_reason'], close: ['closed'], reopen: ['closed'], rename: ['name', 'name_lc'], role: ['role'],
  mark: ['marked'], unmark: ['marked'], flair: ['flair'], setemail: ['email', 'email_lc'], setchesscom: ['chesscom'] }; // the last five: only in old entries of the log
const ADMIN_ONLY = ['role', 'close', 'reopen', 'ipban', 'rename', 'delete'], NOT_SELF = ['ban', 'close', 'delete', 'role', 'ipban'];
export async function action(req, env) {
  const me = await requireMod(req, env), b = await body(req), db = env.DB, reason = String(b.reason || '').trim().slice(0, 300), value = String(b.value ?? '').trim(), no = (t, s = 400) => bad(t, s);
  if (b.action === 'announce') {
    if (me.role !== 'admin') return no('Admins only.', 403); const old = await db.prepare(`SELECT v FROM meta WHERE k = 'announce'`).first(), v = value.slice(0, 300);
    if (v) await db.prepare(`INSERT OR REPLACE INTO meta (k, v) VALUES ('announce', ?)`).bind(v).run(); else await db.prepare(`DELETE FROM meta WHERE k = 'announce'`).run();
    await audit(env, me.id, null, 'announce:' + (v || 'off'), reason, { meta: { k: 'announce', v: old ? old.v : null } }); return json({ ok: true });
  }
  if (b.action === 'unipban') {
    if (me.role !== 'admin') return no('Admins only.', 403); const old = await db.prepare('SELECT * FROM ip_bans WHERE prefix = ?').bind(value).first(); if (!old) return no('This network is not blocked.');
    await db.prepare('DELETE FROM ip_bans WHERE prefix = ?').bind(value).run(); await audit(env, me.id, null, 'unipban ' + value, reason, { ipban: old }); return json({ ok: true });
  }
  const u = await db.prepare('SELECT id, name, name_lc, role, closed, banned_until, ban_reason FROM users WHERE name_lc = ?').bind(String(b.target || '').toLowerCase()).first();
  if (!u) return no('No such player.', 404);
  if (u.id === me.id && NOT_SELF.includes(b.action)) return no('Not on your own account.');
  if (u.role !== 'user' && me.role !== 'admin' && u.id !== me.id) return no('Only an admin can act on staff.', 403);
  if (ADMIN_ONLY.includes(b.action) && me.role !== 'admin') return no('Admins only.', 403);
  const before = COLS[b.action] ? { user: Object.fromEntries(['id', ...COLS[b.action]].map(k => [k, u[k]])) } : null, signOut = db.prepare('DELETE FROM sessions WHERE user_id = ?').bind(u.id); let after = null;
  switch (b.action) {
    case 'note': if (!reason) return no('Write a note first.'); await db.prepare('INSERT INTO notes (target_id, actor_id, text, at) VALUES (?, ?, ?, ?)').bind(u.id, me.id, reason, now()).run(); break;
    case 'ban': { const days = Math.max(0, Math.round(+value || 0)); await db.batch([db.prepare('UPDATE users SET banned_until = ?, ban_reason = ? WHERE id = ?').bind(days ? now() + days * DAY : -1, reason || null, u.id), signOut]); break; }
    case 'unban': await db.prepare('UPDATE users SET banned_until = NULL, ban_reason = NULL WHERE id = ?').bind(u.id).run(); break;
    case 'close': await db.batch([db.prepare('UPDATE users SET closed = 1 WHERE id = ?').bind(u.id), signOut]); break;
    case 'reopen': await db.prepare('UPDATE users SET closed = 0 WHERE id = ?').bind(u.id).run(); break;
    case 'signout': await signOut.run(); break;
    case 'role': if (!['user', 'mod', 'admin'].includes(value)) return no('Bad role.'); if (u.role === value) return json({ ok: true }); await db.prepare('UPDATE users SET role = ? WHERE id = ?').bind(value, u.id).run(); break;
    case 'rename': { const err = validName(value, env, await getConfig(env)); if (err) return no(err); if (await db.prepare('SELECT 1 FROM users WHERE name_lc = ? AND id != ?').bind(value.toLowerCase(), u.id).first()) return no('That username is taken.');
      await db.prepare('UPDATE users SET name = ?, name_lc = ? WHERE id = ?').bind(value, value.toLowerCase(), u.id).run(); break; }
    case 'ipban': { const nets = value ? [value] : (await db.prepare('SELECT ip FROM sessions WHERE user_id = ? UNION SELECT ip FROM auth_events WHERE user_id = ?').bind(u.id, u.id).all()).results.map(r => r.ip).filter(Boolean); if (!nets.length) return no('No network is known for this player.');
      const had = new Set((await db.prepare('SELECT prefix FROM ip_bans').all()).results.map(r => r.prefix)), list = nets.filter(n => !had.has(n)); if (!list.length) return no('Already blocked.');
      await db.batch([...list.map(n => db.prepare('INSERT OR REPLACE INTO ip_bans (prefix, reason, until, at) VALUES (?, ?, NULL, ?)').bind(n, reason || null, now())), signOut]); after = { prefixes: list }; break; }
    case 'delete': if (value.toLowerCase() !== u.name_lc) return no('Type the username to confirm.'); if (u.role !== 'user') return no('Take the role away first.');
      await db.batch(erase(env, u)); await audit(env, me.id, null, 'delete', reason); return json({ ok: true });
    default: return no('Unknown action.');
  }
  await audit(env, me.id, u.id, b.action + (value && b.action !== 'note' ? ':' + value : ''), reason, before, after);
  return json({ ok: true });
}

// ---- the log ----
// What can be taken back is decided here, in one place: the dashboard shows the button only where the server will do it. Old entries were written by other versions, one of them (text edits) not even as JSON
const parse = t => { try { const v = JSON.parse(t); return v && typeof v === 'object' ? v : null; } catch (e) { return null; } };
function wayBack(a) {
  if (a.undone) return null; const kind = a.action.split(/[: ]/)[0], before = parse(a.before), after = parse(a.after);
  if (COLS[kind] && before && before.user && COLS[kind].every(k => k in before.user)) return { user: before.user, cols: COLS[kind] };
  if (kind === 'ipban' && after && Array.isArray(after.prefixes)) return { unblock: after.prefixes }; if (kind === 'unipban' && before && before.ipban) return { block: before.ipban };
  if (kind === 'announce' && before && before.meta) return { announce: before.meta.v || '' }; if (kind === 'config' && before && before.config) return { config: before.config }; return null;
}
export async function auditLog(req, env) {
  const me = await requireMod(req, env);
  const r = await env.DB.prepare('SELECT m.id, m.action, m.reason, m.at, m.undone, m.before, m.after, m.actor_id, a.name AS actor, t.name AS target FROM mod_actions m LEFT JOIN users a ON a.id = m.actor_id LEFT JOIN users t ON t.id = m.target_id ORDER BY m.at DESC, m.id DESC LIMIT 200').all();
  return json({ log: r.results.map(({ before, after, actor_id, ...x }) => ({ ...x, can: (me.role === 'admin' || actor_id === me.id) && !!wayBack({ ...x, before, after }) })) });
}
export async function undo(req, env) {
  const me = await requireMod(req, env), b = await body(req), db = env.DB, a = await db.prepare('SELECT * FROM mod_actions WHERE id = ?').bind(+b.id || 0).first();
  if (!a) return bad('No such action.', 404); if (a.undone) return bad('Already taken back.'); if (me.role !== 'admin' && a.actor_id !== me.id) return bad('Only an admin can take back what somebody else did.', 403);
  const w = wayBack(a); if (!w) return bad('This can not be taken back.');
  if (w.user) {
    const u = await db.prepare('SELECT id, role FROM users WHERE id = ?').bind(w.user.id).first(); if (!u) return bad('That player is gone.', 404); if (me.role !== 'admin' && u.role !== 'user') return bad('Only an admin can act on staff.', 403);
    for (const k of ['name_lc', 'email_lc']) if (w.cols.includes(k) && w.user[k] && await db.prepare(`SELECT 1 FROM users WHERE ${k} = ? AND id != ?`).bind(w.user[k], u.id).first()) return bad(k === 'name_lc' ? 'The old username is taken now.' : 'The old email is used by another account now.');
    await db.prepare(`UPDATE users SET ${w.cols.map(k => k + ' = ?').join(', ')} WHERE id = ?`).bind(...w.cols.map(k => w.user[k] ?? null), u.id).run();
  } else if (w.unblock) { if (w.unblock.length) await db.batch(w.unblock.map(p => db.prepare('DELETE FROM ip_bans WHERE prefix = ?').bind(p))); }
  else if (w.block) await db.prepare('INSERT OR REPLACE INTO ip_bans (prefix, reason, until, at) VALUES (?, ?, ?, ?)').bind(w.block.prefix, w.block.reason ?? null, w.block.until ?? null, w.block.at || now()).run();
  else if (w.announce != null) { if (w.announce) await db.prepare(`INSERT OR REPLACE INTO meta (k, v) VALUES ('announce', ?)`).bind(w.announce).run(); else await db.prepare(`DELETE FROM meta WHERE k = 'announce'`).run(); }
  else if (w.config) await saveConfig(env, w.config);
  await db.prepare('UPDATE mod_actions SET undone = 1 WHERE id = ?').bind(a.id).run();
  await audit(env, me.id, a.target_id, `undo #${a.id} (${a.action})`, ''); return json({ ok: true });
}

// ---- site settings ----
export async function getFullConfig(req, env) { await requireMod(req, env); const a = await env.DB.prepare(`SELECT v FROM meta WHERE k = 'announce'`).first(); return json({ config: await getConfig(env), announce: a ? a.v : '' }); }
export async function setConfig(req, env) {
  const me = await requireMod(req, env); if (me.role !== 'admin') return bad('Admins only.', 403);
  const b = await body(req, 65536), old = await getConfig(env), saved = await saveConfig(env, b.config || {});
  await audit(env, me.id, null, 'config', 'Site settings', { config: old }); return json({ ok: true, config: saved });
}
