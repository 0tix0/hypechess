// hypechess — accounts: email/password ("server relief"), Sign in with Lichess (OAuth2 PKCE), sessions (AGPL-3.0-or-later)
import { json, bad, body, HttpError, cookies, cookie, ipPrefix, randomB64, sha256, hmac, b64u, hashPassword, checkPassword, keys, limit, limitCheck, limitAdd, now, safeEqual } from './lib.js';
import { G2 } from '../../site/js/shared/glicko2.js';
import { getConfig } from './config.js';
import { publicView, activeScheduled } from '../../site/js/shared/config.js';

const SESSION = '__Host-hc_s', OAUTH = '__Host-hc_o', DAY = 864e5;
const NAME_RE = /^[A-Za-z][A-Za-z0-9_-]{2,19}$/;
const RESERVED = new Set(['admin', 'administrator', 'mod', 'moderator', 'hypechess', 'system', 'support', 'help', 'root', 'anonymous', 'deleted', 'bot', 'lichess', 'chesscom', 'stockfish', 'null', 'undefined', 'api', 'about', 'settings', 'profile']);
export const POOLS = { hyper: [15, 30], bullet: [60, 120] };

export function validName(n, env, cfg) {
  if (!NAME_RE.test(n) || /__|--|_-|-_/.test(n)) return 'Username: 3–20 letters, numbers, _ or -, starting with a letter.';
  const lc = n.toLowerCase();
  if (RESERVED.has(lc) || /^bot\d/.test(lc) || lc.startsWith('deleted-')) return 'That username is reserved.';
  if (cfg && cfg.accounts.reserved.includes(lc)) return 'That username is reserved.';
  if (lc === String(env.OWNER_NAME || '').toLowerCase() || /^guest([-_]?\d|$)/.test(lc)) return 'That username is reserved.';
  return null;
}
async function nameFree(db, n) { return !(await db.prepare('SELECT 1 FROM users WHERE name_lc = ?').bind(n.toLowerCase()).first()); }

// ---- sessions ----
export async function session(req, env) {
  const t = cookies(req)[SESSION]; if (!t || t.length > 100) return null;
  const row = await env.DB.prepare(`SELECT u.id, u.name, u.role, u.flair, u.marked, u.closed, u.banned_until, u.ban_reason, u.last_seen, u.lichess_id, u.email, u.chesscom, u.avatar_v, u.bio, u.country, u.guest, u.card, s.expires_at, s.created_at AS s_created
    FROM sessions s JOIN users u ON u.id = s.user_id WHERE s.hash = ?`).bind(await sha256(t)).first();
  if (!row || row.expires_at < now() || row.closed) return null;
  row.token = t; return row;
}
async function startSession(req, env, userId) {
  const t = randomB64(32), h = await sha256(t), exp = now() + 30 * DAY;
  await env.DB.batch([
    env.DB.prepare('INSERT INTO sessions (hash, user_id, created_at, expires_at, ua, ip) VALUES (?, ?, ?, ?, ?, ?)').bind(h, userId, now(), exp, (req.headers.get('user-agent') || '').slice(0, 160), ipPrefix(req)),
    env.DB.prepare('INSERT INTO auth_events (user_id, kind, ip, at) VALUES (?, ?, ?, ?)').bind(userId, 'login', ipPrefix(req), now()),
  ]);
  return cookie(SESSION, t, 30 * 86400);
}
// sliding expiry: refresh the session weekly
export async function touch(env, s) {
  if (s && s.expires_at < now() + 23 * DAY) {
    await env.DB.prepare('UPDATE sessions SET expires_at = ? WHERE hash = ?').bind(now() + 30 * DAY, await sha256(s.token)).run();
    return { 'set-cookie': cookie(SESSION, s.token, 30 * 86400) }; // the browser's copy must live longer too, or it still signs you out after 30 days
  }
  return {};
}
export const isBanned = u => u && u.banned_until && (u.banned_until === -1 || u.banned_until > now());
const banText = u => `Banned${u.banned_until === -1 ? '' : ' until ' + new Date(u.banned_until).toISOString().slice(0, 10)}${u.ban_reason ? ': ' + u.ban_reason : ''}`;
export async function requireUser(req, env) { const s = await session(req, env); if (!s) throw new HttpError(401, 'Sign in first'); if (isBanned(s)) throw new HttpError(403, banText(s)); return s; }
export async function ipBanned(req, env) {
  const r = await env.DB.prepare('SELECT reason, until FROM ip_bans WHERE prefix = ?').bind(ipPrefix(req)).first();
  if (r && (!r.until || r.until > now())) throw new HttpError(403, 'Your network is blocked' + (r.reason ? ': ' + r.reason : '') + '.');
}
async function createUser(env, { name, email = null, pw = null, saltC = null, lichessId = null }) {
  const owner = name.toLowerCase() === String(env.OWNER_NAME || '').toLowerCase();
  const r = await env.DB.prepare(`INSERT INTO users (name, name_lc, email, email_lc, pw, salt_c, lichess_id, role, flair, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?) RETURNING id`)
    .bind(name, name.toLowerCase(), email, email ? email.toLowerCase() : null, pw, saltC, lichessId, owner ? 'admin' : 'user', owner ? 'founder' : null, now()).first();
  return r.id;
}

// ---- guests ----
// Everyone who opens the site gets a guest session, so every feature works without signing up. A guest is a normal
// player with a made-up name; signing up later turns the same player into an account and keeps their games.
const BOT_UA = /bot|crawl|spider|slurp|preview|lighthouse|facebookexternalhit|embed/i;
export async function guest(req, env) {
  const cur = await session(req, env); if (cur) return json({ ok: true, name: cur.name });
  if (BOT_UA.test(req.headers.get('user-agent') || 'bot')) return bad('No guest session for robots.', 403);
  await ipBanned(req, env); await limit(env, 'guest:' + ipPrefix(req), 250, 86400); // a whole school can sit behind one address
  let id = 0, name = '';
  for (let i = 0; i < 6 && !id; i++) {
    name = 'Guest-' + String(crypto.getRandomValues(new Uint32Array(1))[0] % (i < 3 ? 9000 : 900000) + (i < 3 ? 1000 : 100000));
    const r = await env.DB.prepare('INSERT OR IGNORE INTO users (name, name_lc, role, guest, last_seen, created_at) VALUES (?, ?, ?, 1, ?, ?) RETURNING id').bind(name, name.toLowerCase(), 'user', now(), now()).first(); id = r ? r.id : 0;
  }
  if (!id) return bad('Try again in a moment.', 503);
  if (Math.random() < 0.1) await dropOldGuests(env).catch(e => console.error('guests', e));
  return json({ ok: true, name }, 200, { 'set-cookie': await startSession(req, env, id) });
}
// guests not seen for a month are removed with everything they did (games against people stay, like a closed account)
async function dropOldGuests(env) {
  const old = (await env.DB.prepare(`SELECT id FROM users WHERE guest = 1 AND last_seen < ? AND id NOT IN (SELECT white_id FROM pvp_games UNION SELECT black_id FROM pvp_games) LIMIT 40`).bind(now() - 31 * DAY).all()).results.map(r => r.id);
  if (!old.length) return; const q = old.map(() => '?').join(',');
  await env.DB.batch([...['sessions', 'auth_events', ...OWNED].map(t => env.DB.prepare(`DELETE FROM ${t} WHERE user_id IN (${q})`).bind(...old)), env.DB.prepare(`DELETE FROM users WHERE id IN (${q})`).bind(...old)]);
}
const OWNED = ['avatars', 'games', 'live_games', 'ratings', 'activity', 'puzzle_ratings', 'puzzle_log', 'puzzle_best', 'reset_tokens', 'saves', 'recovery'];

// ---- password accounts ----
export async function salt(req, env, url) {
  const n = (url.searchParams.get('name') || '').toLowerCase().slice(0, 40);
  const u = await env.DB.prepare('SELECT salt_c FROM users WHERE name_lc = ? AND pw IS NOT NULL').bind(n).first();
  // unknown names get a stable fake salt, so this endpoint does not reveal which accounts exist
  const s = u ? u.salt_c : (await hmac((await keys(env)).session, 'salt:' + n)).slice(0, 22);
  return json({ salt: s, alg: 'argon2id', m: 19456, t: 2, p: 1 });
}
export async function signup(req, env) {
  const ip = ipPrefix(req);
  await ipBanned(req, env);
  const cfg = await getConfig(env);
  if (!cfg.accounts.signups) return bad('New sign-ups are closed right now.', 403);
  await limit(env, 'signup:' + ip, cfg.safety.signupsPerIp, 86400);
  const b = await body(req);
  const name = String(b.name || '').trim(), email = b.email ? String(b.email).trim().slice(0, 120) : null;
  const isOwner = name.toLowerCase() === String(env.OWNER_NAME || '').toLowerCase();
  // the owner's username is reserved; it can only be claimed with the OWNER_CODE secret set in Cloudflare
  if (isOwner) { if (!env.OWNER_CODE || !safeEqual(String(b.owner || ''), String(env.OWNER_CODE))) return bad('That username is reserved.'); }
  else { const err = validName(name, env, cfg); if (err) return bad(err); }
  if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return bad('That email does not look right.');
  if (!/^[0-9a-f]{64}$/.test(b.hash || '') || !/^[A-Za-z0-9_-]{16,32}$/.test(b.salt || '')) return bad('Bad password data.');
  if (!(await nameFree(env.DB, name))) return bad('That username is taken.');
  if (email && await env.DB.prepare('SELECT 1 FROM users WHERE email_lc = ?').bind(email.toLowerCase()).first()) return bad('That email is already used.');
  const pw = await hashPassword(b.hash, (await keys(env)).pepper);
  // a guest who signs up keeps their games, puzzles and rating: the same player gets a name and a password
  const g = await session(req, env); let id = 0;
  if (g && g.guest && !isOwner) { await env.DB.prepare('UPDATE users SET name = ?, name_lc = ?, email = ?, email_lc = ?, pw = ?, salt_c = ?, guest = 0, created_at = ? WHERE id = ? AND guest = 1').bind(name, name.toLowerCase(), email, email ? email.toLowerCase() : null, pw, b.salt, now(), g.id).run(); id = g.id; }
  else id = await createUser(env, { name, email, pw, saltC: b.salt });
  const h = new Headers({ 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' });
  h.append('set-cookie', await startSession(req, env, id)); h.append('set-cookie', await deviceCookie(await keys(env), name.toLowerCase()));
  return new Response(JSON.stringify({ ok: true, name }), { status: 200, headers: h });
}
// "this browser has signed in to this account before": the account name, signed with the server's key, kept a year
const DEVICE = '__Host-hc_d', FAIL_ALL = 30;
const deviceCookie = async (k, n) => cookie(DEVICE, n + '.' + await hmac(k.session, 'device:' + n), 365 * 86400);
async function knownDevice(req, k, n) {
  const v = cookies(req)[DEVICE]; if (!v || v.length > 200) return false;
  const i = v.lastIndexOf('.'); if (v.slice(0, i) !== n) return false;
  return safeEqual(v.slice(i + 1), await hmac(k.session, 'device:' + n));
}
export async function login(req, env) {
  const b = await body(req); const n = String(b.name || '').toLowerCase().slice(0, 40);
  const cfg = await getConfig(env);
  // Password guessing is slowed down without letting a stranger lock the real owner out:
  //  · each network gets loginPerIp tries an hour (any account);
  //  · only WRONG passwords count against an account, and per network: someone spamming your name from
  //    their connection blocks themselves, not you;
  //  · a cap on wrong passwords from everywhere stops guessing spread over many networks, and a browser
  //    that has signed in to this account before (device cookie) is never held back by it.
  const ip = ipPrefix(req), k = await keys(env);
  await limit(env, 'loginip:' + ip, cfg.safety.loginPerIp, 3600);
  await limitCheck(env, 'loginfail:' + n + ':' + ip, cfg.safety.loginPerAccount, 900);
  const known = await knownDevice(req, k, n);
  if (!known) await limitCheck(env, 'loginfailall:' + n, FAIL_ALL, 3600);
  await ipBanned(req, env);
  const u = await env.DB.prepare('SELECT id, pw, closed, banned_until, ban_reason FROM users WHERE name_lc = ?').bind(n).first();
  const ok = u && !u.closed && u.pw && /^[0-9a-f]{64}$/.test(b.hash || '') && await checkPassword(b.hash, u.pw, k.pepper);
  if (!ok) {
    await Promise.all([limitAdd(env, 'loginfail:' + n + ':' + ip, cfg.safety.loginPerAccount, 900).catch(() => {}), known ? null : limitAdd(env, 'loginfailall:' + n, FAIL_ALL, 3600).catch(() => {})]);
    await env.DB.prepare('INSERT INTO auth_events (user_id, kind, ip, at) VALUES (?, ?, ?, ?)').bind(u ? u.id : null, 'login_fail', ip, now()).run();
    return bad('Wrong username or password.', 401);
  }
  if (isBanned(u)) return bad(banText(u), 403);
  const h = new Headers({ 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' });
  h.append('set-cookie', await startSession(req, env, u.id)); h.append('set-cookie', await deviceCookie(k, n));
  return new Response(JSON.stringify({ ok: true }), { status: 200, headers: h });
}
export async function logout(req, env, all = false) {
  const s = await session(req, env);
  if (s) await env.DB.prepare(all ? 'DELETE FROM sessions WHERE user_id = ?' : 'DELETE FROM sessions WHERE hash = ?').bind(all ? s.id : await sha256(s.token)).run();
  return json({ ok: true }, 200, { 'set-cookie': cookie(SESSION, '', 0) });
}
export async function changePassword(req, env) {
  const s = await requireUser(req, env); const b = await body(req);
  if (s.guest) return bad('Create an account first.', 403); // a guest signs up; it never sets a password through this path
  await limit(env, 'pwchange:' + s.id, 5, 900); // its own counter, so it can't be used to block the account's sign-ins
  const u = await env.DB.prepare('SELECT pw FROM users WHERE id = ?').bind(s.id).first();
  const pep = (await keys(env)).pepper;
  if (u.pw && !(await checkPassword(String(b.old || ''), u.pw, pep))) return bad('Current password is wrong.', 401);
  if (!/^[0-9a-f]{64}$/.test(b.hash || '') || !/^[A-Za-z0-9_-]{16,32}$/.test(b.salt || '')) return bad('Bad password data.');
  await env.DB.batch([
    env.DB.prepare('UPDATE users SET pw = ?, salt_c = ? WHERE id = ?').bind(await hashPassword(b.hash, pep), b.salt, s.id),
    env.DB.prepare('DELETE FROM sessions WHERE user_id = ?').bind(s.id),
    env.DB.prepare('DELETE FROM reset_tokens WHERE user_id = ?').bind(s.id), // an old reset link must not undo this
  ]);
  return json({ ok: true }, 200, { 'set-cookie': await startSession(req, env, s.id) });
}

// ---- Sign in with Lichess (OAuth2 + PKCE, no client secret, no scopes) ----
export async function lichessStart(req, env) {
  if (!(await getConfig(env)).accounts.lichessLogin) return new Response(null, { status: 302, headers: { location: env.ORIGIN + '/login?e=lichessoff' } });
  const verifier = randomB64(32), state = randomB64(16);
  const challenge = b64u(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(verifier)));
  const k = await keys(env), payload = `${state}.${verifier}.${now()}`;
  const signed = payload + '.' + await hmac(k.session, 'oauth:' + payload);
  const u = new URL('https://lichess.org/oauth');
  u.search = new URLSearchParams({ response_type: 'code', client_id: 'hypechess', redirect_uri: env.ORIGIN + '/api/auth/lichess/callback', code_challenge_method: 'S256', code_challenge: challenge, state }).toString();
  return new Response(null, { status: 302, headers: { location: u.toString(), 'set-cookie': `${OAUTH}=${encodeURIComponent(signed)}; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=600` } });
}
export async function lichessCallback(req, env, url) {
  const back = (hash, extra = {}) => new Response(null, { status: 302, headers: { location: env.ORIGIN + '/' + hash, 'set-cookie': `${OAUTH}=; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=0`, ...extra } });
  const raw = cookies(req)[OAUTH] || ''; const [state, verifier, t, sig] = raw.split('.');
  const k = await keys(env);
  if (!state || !sig || !safeEqual(sig, await hmac(k.session, `oauth:${state}.${verifier}.${t}`)) || now() - +t > 600e3 || url.searchParams.get('state') !== state) return back('login?e=oauth');
  const code = url.searchParams.get('code'); if (!code) return back('login?e=cancelled');
  const tok = await fetch('https://lichess.org/api/token', { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ grant_type: 'authorization_code', code, code_verifier: verifier, redirect_uri: env.ORIGIN + '/api/auth/lichess/callback', client_id: 'hypechess' }) });
  if (!tok.ok) return back('login?e=lichess');
  const { access_token } = await tok.json();
  const acc = await (await fetch('https://lichess.org/api/account', { headers: { authorization: 'Bearer ' + access_token } })).json();
  await fetch('https://lichess.org/api/token', { method: 'DELETE', headers: { authorization: 'Bearer ' + access_token } }).catch(() => {}); // we never need it again
  if (!acc || !acc.id) return back('login?e=lichess');
  const cur = await session(req, env);
  let u = await env.DB.prepare('SELECT id, closed FROM users WHERE lichess_id = ?').bind(acc.id).first();
  if (u && u.closed) return back('login?e=closed');
  if (!u && cur) { await env.DB.prepare('UPDATE users SET lichess_id = ? WHERE id = ?').bind(acc.id, cur.id).run(); return back('profile?linked=1'); }
  if (!u) {
    let name = acc.username;
    const cfg = await getConfig(env);
    if (!cfg.accounts.signups) return back('login?e=closedsignups');
    if (validName(name, env, cfg) || !(await nameFree(env.DB, name))) { for (let i = 2; i < 99; i++) { const c = (acc.username.slice(0, 16) + '_' + i); if (!validName(c, env, cfg) && await nameFree(env.DB, c)) { name = c; break; } } }
    await limit(env, 'signup:' + ipPrefix(req), cfg.safety.signupsPerIp, 86400);
    u = { id: await createUser(env, { name, lichessId: acc.id }) };
  }
  return back('profile', { 'set-cookie': await startSession(req, env, u.id) });
}

// ---- me, export, delete ----
export async function me(req, env) {
  const meta = await env.DB.prepare(`SELECT k, v FROM meta WHERE k IN ('announce', 'maintenance')`).all();
  const site = Object.fromEntries(meta.results.map(r => [r.k, r.v]));
  const cfg = await getConfig(env); if (!site.announce) { const sch = activeScheduled(cfg); if (sch) site.announce = sch; }
  const s = await session(req, env); if (!s) return json({ user: null, site });
  if (isBanned(s)) return json({ user: null, banned: banText(s), site });
  const fresh = await touch(env, s);
  if (!s.last_seen || now() - s.last_seen > 600e3) await env.DB.prepare('UPDATE users SET last_seen = ? WHERE id = ?').bind(now(), s.id).run();
  const R = await env.DB.prepare('SELECT pool, r, rd, vol, games, last_at, peak FROM ratings WHERE user_id = ?').bind(s.id).all();
  const ratings = {}; for (const r of R.results) ratings[r.pool] = r;
  for (const p of Object.keys(POOLS)) ratings[p] ||= { pool: p, r: cfg.accounts.startRating, rd: G2.rd, vol: G2.vol, games: 0 };
  return json({ user: { name: s.name, guest: !!s.guest, role: s.role, flair: s.flair, lichess: !!s.lichess_id, email: !!s.email, chesscom: s.chesscom, marked: !!s.marked, avatar: s.avatar_v || null, bio: s.bio || '', country: s.country || null, card: s.card || '', ratings }, site }, 200, fresh);
}
// where you are signed in, and signing one of them out
export async function devices(req, env) {
  const s = await requireUser(req, env), me = await sha256(s.token);
  const L = (await env.DB.prepare('SELECT hash, ua, created_at FROM sessions WHERE user_id = ? AND expires_at > ? ORDER BY created_at DESC LIMIT 40').bind(s.id, now()).all()).results;
  return json({ rows: L.map(r => ({ id: r.hash.slice(0, 16), ua: r.ua || '', at: r.created_at, here: r.hash === me })) });
}
export async function dropDevice(req, env) {
  const s = await requireUser(req, env), b = await body(req), id = String(b.id || ''); if (!/^[0-9a-f]{16}$/.test(id)) return bad('Bad data');
  await env.DB.prepare('DELETE FROM sessions WHERE user_id = ? AND substr(hash, 1, 16) = ? AND hash != ?').bind(s.id, id, await sha256(s.token)).run(); return json({ ok: true });
}
export async function exportData(req, env) {
  const s = await requireUser(req, env);
  const u = await env.DB.prepare('SELECT name, email, chesscom, role, flair, created_at FROM users WHERE id = ?').bind(s.id).first();
  const r = await env.DB.prepare('SELECT * FROM ratings WHERE user_id = ?').bind(s.id).all();
  const g = await env.DB.prepare('SELECT id, pool, tc, colour, bot_r, moves, clocks, result, reason, rated, r_before, r_after, created_at FROM games WHERE user_id = ? ORDER BY created_at').bind(s.id).all();
  return json({ user: u, ratings: r.results, games: g.results, training: (await env.DB.prepare('SELECT k, v, at FROM saves WHERE user_id = ?').bind(s.id).all()).results }, 200, { 'content-disposition': 'attachment; filename="hypechess-export.json"' });
}
export async function deleteAccount(req, env) {
  const s = await requireUser(req, env); const b = await body(req);
  if (String(b.confirm || '').toLowerCase() !== s.name.toLowerCase()) return bad('Type your username to confirm.');
  const anon = 'deleted-' + randomB64(4).toLowerCase().replace(/[^a-z0-9]/g, 'x');
  await env.DB.batch([
    env.DB.prepare(`UPDATE users SET name = ?, name_lc = ?, email = NULL, email_lc = NULL, pw = NULL, salt_c = NULL, lichess_id = NULL, chesscom = NULL, flair = NULL, bio = NULL, country = NULL, avatar_v = NULL, card = NULL, closed = 1 WHERE id = ?`).bind(anon, anon, s.id),
    ...OWNED.map(t => env.DB.prepare(`DELETE FROM ${t} WHERE user_id = ?`).bind(s.id)),
    env.DB.prepare('DELETE FROM sessions WHERE user_id = ?').bind(s.id),
    env.DB.prepare('DELETE FROM auth_events WHERE user_id = ?').bind(s.id),
    env.DB.prepare('UPDATE mod_actions SET before = NULL WHERE target_id = ?').bind(s.id), // these copies held the old name and email
  ]);
  return json({ ok: true }, 200, { 'set-cookie': cookie(SESSION, '', 0) });
}
export async function setChesscom(req, env) {
  const s = await requireUser(req, env); const b = await body(req);
  const n = String(b.name || '').trim(); if (n && !/^[A-Za-z0-9_-]{3,25}$/.test(n)) return bad('That chess.com username does not look right.');
  await env.DB.prepare('UPDATE users SET chesscom = ? WHERE id = ?').bind(n || null, s.id).run();
  return json({ ok: true });
}

// ---- forgot password: email a single-use link (30 minutes) through Resend ----
async function sendMail(env, to, subject, text, html, key) {
  if (!env.RESEND_API_KEY) throw new HttpError(503, 'Password reset emails are not set up yet. Ask on Discord @benthecreatord.');
  const r = await fetch('https://api.resend.com/emails', { method: 'POST',
    headers: { authorization: 'Bearer ' + env.RESEND_API_KEY, 'content-type': 'application/json', 'idempotency-key': key },
    body: JSON.stringify({ from: env.MAIL_FROM || 'Hypechess <onboarding@resend.dev>', to: [to], subject, text, html }) });
  if (!r.ok) { console.error('resend', r.status, await r.text()); throw new HttpError(502, 'Could not send the email. Try again in a minute.'); }
}
export async function forgot(req, env) {
  // checked first, so the answer never depends on whether the account exists
  if (!env.RESEND_API_KEY) return bad('Password reset emails are not set up yet. Ask on Discord @benthecreatord.', 503);
  await ipBanned(req, env);
  await limit(env, 'forgotip:' + ipPrefix(req), (await getConfig(env)).safety.forgotPerIp, 3600);
  const b = await body(req); const q = String(b.who || '').trim().toLowerCase().slice(0, 120);
  if (!q) return bad('Enter your username or email.');
  const u = await env.DB.prepare('SELECT id, name, email, closed, banned_until FROM users WHERE name_lc = ? OR email_lc = ?').bind(q, q).first();
  // same answer whether or not the account exists, so this can't be used to find accounts
  const ok = json({ ok: true, msg: 'If that account has an email, a reset link is on its way. Check spam too.' });
  if (!u || !u.email || u.closed || isBanned(u)) return ok;
  try { await limit(env, 'forgot:' + u.id, 3, 3600); } catch (e) { return ok; } // saying "too many" here would reveal that the account exists
  const t = randomB64(32);
  await env.DB.batch([
    env.DB.prepare('DELETE FROM reset_tokens WHERE user_id = ? OR expires_at < ?').bind(u.id, now()),
    env.DB.prepare('INSERT INTO reset_tokens (hash, user_id, expires_at) VALUES (?, ?, ?)').bind(await sha256(t), u.id, now() + 30 * 60e3),
  ]);
  const link = `${env.ORIGIN}/reset/${t}`;
  await sendMail(env, u.email, 'Reset your Hypechess password',
    `Hi ${u.name},\n\nReset your Hypechess password here (valid for 30 minutes):\n${link}\n\nIf you did not ask for this, ignore this email.\n\nhypechess`,
    `<p>Hi ${u.name},</p><p><a href="${link}">Reset your Hypechess password</a> (valid for 30 minutes).</p><p>If you did not ask for this, ignore this email.</p><p>Hypechess</p>`,
    'reset-' + u.id + '-' + Math.floor(now() / 60e3));
  await env.DB.prepare('INSERT INTO auth_events (user_id, kind, ip, at) VALUES (?, ?, ?, ?)').bind(u.id, 'reset_sent', ipPrefix(req), now()).run();
  return ok;
}
export async function reset(req, env) {
  await limit(env, 'resetip:' + ipPrefix(req), 10, 3600);
  const b = await body(req);
  if (!/^[A-Za-z0-9_-]{40,50}$/.test(b.token || '')) return bad('This reset link is not valid.');
  if (!/^[0-9a-f]{64}$/.test(b.hash || '') || !/^[A-Za-z0-9_-]{16,32}$/.test(b.salt || '')) return bad('Bad password data.');
  const h = await sha256(b.token);
  const row = await env.DB.prepare('SELECT user_id, expires_at, used FROM reset_tokens WHERE hash = ?').bind(h).first();
  if (!row || row.used || row.expires_at < now()) return bad('This reset link has expired. Ask for a new one.');
  const pw = await hashPassword(b.hash, (await keys(env)).pepper);
  await env.DB.batch([
    env.DB.prepare('UPDATE users SET pw = ?, salt_c = ? WHERE id = ?').bind(pw, b.salt, row.user_id),
    env.DB.prepare('UPDATE reset_tokens SET used = 1 WHERE hash = ?').bind(h),
    env.DB.prepare('DELETE FROM sessions WHERE user_id = ?').bind(row.user_id),
    env.DB.prepare('INSERT INTO auth_events (user_id, kind, ip, at) VALUES (?, ?, ?, ?)').bind(row.user_id, 'reset_done', ipPrefix(req), now()),
  ]);
  return json({ ok: true }, 200, { 'set-cookie': await startSession(req, env, row.user_id) });
}
// ---- recovery code: the way back into an account without an email ----
// Shown once, kept only as a hash. Asking for a new one replaces it, and using it uses it up.
const ABC = '23456789abcdefghjkmnpqrstuvwxyz', plain = c => String(c || '').toLowerCase().replace(/[^a-z0-9]/g, '');
export async function newRecovery(req, env) {
  const s = await requireUser(req, env); if (s.guest) return bad('Create an account first.', 403);
  await limit(env, 'recnew:' + s.id, 6, 3600); const had = await env.DB.prepare('SELECT at FROM recovery WHERE user_id = ?').bind(s.id).first();
  // replacing a code (or making one long after signing up) needs the password: an open browser is not enough to take the account
  const u = await env.DB.prepare('SELECT pw, created_at FROM users WHERE id = ?').bind(s.id).first(), b = await body(req);
  if (u.pw && (had || now() - u.created_at > 15 * 60e3) && !(await checkPassword(String(b.old || ''), u.pw, (await keys(env)).pepper))) return bad('That password is wrong.', 401);
  const code = [...crypto.getRandomValues(new Uint8Array(400))].filter(x => x < 248).slice(0, 20).map(x => ABC[x % 31]).join('');
  await env.DB.prepare('INSERT INTO recovery (user_id, hash, at) VALUES (?, ?, ?) ON CONFLICT (user_id) DO UPDATE SET hash = excluded.hash, at = excluded.at').bind(s.id, await sha256('rec:' + s.id + ':' + code), now()).run();
  return json({ code: code.match(/.{5}/g).join('-') });
}
export async function recover(req, env) {
  await ipBanned(req, env); await limit(env, 'recip:' + ipPrefix(req), 8, 3600);
  const b = await body(req), n = String(b.name || '').trim().toLowerCase().slice(0, 40), code = plain(b.code); await limit(env, 'recname:' + n, 12, 3600);
  if (!/^[0-9a-f]{64}$/.test(b.hash || '') || !/^[A-Za-z0-9_-]{16,32}$/.test(b.salt || '')) return bad('Bad password data.');
  const u = await env.DB.prepare('SELECT u.id, u.closed, u.banned_until, u.ban_reason, r.hash FROM users u LEFT JOIN recovery r ON r.user_id = u.id WHERE u.name_lc = ?').bind(n).first();
  if (!u || u.closed || !u.hash || code.length !== 20 || !safeEqual(u.hash, await sha256('rec:' + u.id + ':' + code))) return bad('That name and code do not belong together.', 401);
  if (isBanned(u)) return bad(banText(u), 403);
  const pw = await hashPassword(b.hash, (await keys(env)).pepper);
  await env.DB.batch([
    env.DB.prepare('UPDATE users SET pw = ?, salt_c = ? WHERE id = ?').bind(pw, b.salt, u.id), env.DB.prepare('DELETE FROM recovery WHERE user_id = ?').bind(u.id), env.DB.prepare('DELETE FROM sessions WHERE user_id = ?').bind(u.id),
    env.DB.prepare('INSERT INTO auth_events (user_id, kind, ip, at) VALUES (?, ?, ?, ?)').bind(u.id, 'recovered', ipPrefix(req), now()) ]);
  return json({ ok: true }, 200, { 'set-cookie': await startSession(req, env, u.id) });
}
// players can add or change their email from Profile (needed for resets)
export async function setEmail(req, env) {
  const s = await requireUser(req, env); const b = await body(req);
  if (s.guest) return bad('Create an account first.', 403);
  // the email can reset the password, so changing it needs the password: an open browser is not enough to take the account
  await limit(env, 'setemail:' + s.id, 5, 900);
  const cur = await env.DB.prepare('SELECT pw FROM users WHERE id = ?').bind(s.id).first();
  if (cur.pw && !(await checkPassword(String(b.old || ''), cur.pw, (await keys(env)).pepper))) return bad('That password is wrong.', 401);
  const e = String(b.email || '').trim().slice(0, 120);
  if (e && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e)) return bad('That email does not look right.');
  if (e && await env.DB.prepare('SELECT 1 FROM users WHERE email_lc = ? AND id != ?').bind(e.toLowerCase(), s.id).first()) return bad('That email is already used.');
  await env.DB.batch([env.DB.prepare('UPDATE users SET email = ?, email_lc = ? WHERE id = ?').bind(e || null, e ? e.toLowerCase() : null, s.id), env.DB.prepare('DELETE FROM reset_tokens WHERE user_id = ?').bind(s.id)]);
  return json({ ok: true });
}
