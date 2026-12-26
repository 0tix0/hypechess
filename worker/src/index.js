// Hypechess API Worker (AGPL-3.0-or-later)
// Reached through the Pages site at /api/* (same origin, so session cookies are first-party).
import * as TX from './texts.js';
import * as PZ from './puzzle.js';
import { json, bad, body, HttpError, now, limit, ipPrefix } from './lib.js';
import { ensureSchema } from './schema.js';
import * as A from './auth.js';
import * as M from './admin.js';
import * as PR from './profile.js';
import * as SV from './saves.js';
import { getConfig, saveConfig } from './config.js';
import { TCS, publicView } from '../../site/js/shared/config.js';
import { G2 } from '../../site/js/shared/glicko2.js';
export { GameRoom } from './game.js';
export { Lobby, PvpRoom } from './pvp.js';
import { isMode } from './mode.js';
export { ModeRoom } from './mode.js';
import { playable, nextFriday, fridayId } from './party.js';
export { Party } from './party.js';
import * as ST from './stats.js';
import * as SU from './studio.js';
import { knock, settings as pingSettings } from './ping.js';
export { Stats } from './stats.js';
export { KeyStore, RateLimiter } from './lib.js';

const POOL_OF = Object.fromEntries(Object.entries(TCS).map(([k, v]) => [k, v.pool]));

export default {
  async fetch(req, env, ctx) {
    const url = new URL(req.url), p = url.pathname, m = req.method;
    if (url.hostname === 'www.hypechess.pro') return new Response(null, { status: 301, headers: { location: 'https://hypechess.pro' + p + url.search, 'cache-control': 'public, max-age=86400' } }); // the route in wrangler.jsonc: http://www… used to end in an error page
    try {
      // every state-changing request must come from the site itself
      if (m !== 'GET' && m !== 'HEAD' && !(env.ORIGINS || env.ORIGIN).split(',').includes(req.headers.get('origin'))) return bad('Bad origin', 403);
      // sockets carry the sign-in cookie too, so they may only be opened from the site
      if (req.headers.get('upgrade') === 'websocket' && !(env.ORIGINS || env.ORIGIN).split(',').includes(req.headers.get('origin'))) return bad('Bad origin', 403);
      await ensureSchema(env.DB);
      if (p === '/api/health') return json({ ok: true });
      if (p === '/api/config') return json(publicView(await getConfig(env)), 200, { 'cache-control': 'public, max-age=30' });
      if (p === '/api/admin/config' && m === 'POST') return await M.setConfig(req, env, saveConfig);
      if (p === '/api/admin/config') return await M.getFullConfig(req, env, getConfig);
      if (p === '/api/me') return await A.me(req, env);
      if (p === '/api/auth/salt') return await A.salt(req, env, url);
      if (p === '/api/auth/signup' && m === 'POST') return await A.signup(req, env);
      if (p === '/api/auth/guest' && m === 'POST') return await A.guest(req, env);
      if (p === '/api/auth/login' && m === 'POST') return await A.login(req, env);
      if (p === '/api/auth/logout' && m === 'POST') return await A.logout(req, env);
      if (p === '/api/auth/logout-all' && m === 'POST') return await A.logout(req, env, true);
      if (p === '/api/auth/password' && m === 'POST') return await A.changePassword(req, env);
      if (p === '/api/auth/forgot' && m === 'POST') return await A.forgot(req, env);
      if (p === '/api/auth/reset' && m === 'POST') return await A.reset(req, env);
      if (p === '/api/auth/recover' && m === 'POST') return await A.recover(req, env);
      if (p === '/api/account/recovery' && m === 'POST') return await A.newRecovery(req, env);
      if (p === '/api/save') return m === 'POST' ? await SV.put(req, env) : await SV.list(req, env, url);
      if (p === '/api/used' && m === 'POST') return json({ ok: true }); // pages from before 25 December 2026 still call this
      if (p === '/api/visit' && m === 'POST') return await ST.visit(req, env);
      if (p === '/api/studio/main.js') return await SU.serve(req, env);
      if (p === '/api/admin/ping') return await pingSettings(req, env);
      if (p === '/api/admin/stats') return await ST.dashboard(req, env, url);
      if (p === '/api/admin/live') return await ST.dashboard(req, env, url, 'live');
      if (p === '/api/admin/visits') return await ST.dashboard(req, env, url, 'list');
      if (p === '/api/admin/fault' && m === 'POST') return await ST.dashboard(req, env, url, 'fault');
      if (p === '/api/account/email' && m === 'POST') return await A.setEmail(req, env);
      if (p === '/api/auth/lichess') return await A.lichessStart(req, env);
      if (p === '/api/auth/lichess/callback') return await A.lichessCallback(req, env, url);
      if (p === '/api/account/export') return await A.exportData(req, env);
      if (p === '/api/account/delete' && m === 'POST') return await A.deleteAccount(req, env);
      if (p === '/api/account/chesscom' && m === 'POST') return await A.setChesscom(req, env);
      if (p === '/api/me/profile' && m === 'POST') return await PR.setProfile(req, env);
      if (p === '/api/me/avatar' && m === 'POST') return await PR.setAvatar(req, env);
      if (p === '/api/me/card' && m === 'POST') return await PR.setCard(req, env);
      if (p === '/api/account/devices') return m === 'POST' ? await A.dropDevice(req, env) : await A.devices(req, env);
      if (p === '/api/puzzle/result' && m === 'POST') return await PZ.puzzleResult(req, env);
      if (p === '/api/puzzle/seen') return await PZ.puzzleSeen(req, env);
      if (p === '/api/puzzle/run' && m === 'POST') return await PZ.puzzleRun(req, env);
      if (p === '/api/daily' && m === 'POST') return await daily(req, env);
      if (p === '/api/texts') return await TX.texts(req, env);
      if (p === '/api/admin/text' && m === 'POST') return await TX.setText(req, env);
      if (p === '/api/game/new' && m === 'POST') return await newGame(req, env);
      if (p === '/api/cast/new' && m === 'POST') return await newCast(req, env);
      if (p === '/api/mode/new' && m === 'POST') return await newMode(req, env, ctx);
      if (p === '/api/mode/find' && m === 'POST') return await newMode(req, env, ctx, true);
      if (p === '/api/mode/open' && m === 'GET') { const r = await env.MODE.get(env.MODE.idFromName('lobby')).fetch('https://m/open', { method: 'POST', body: '{}' }); return json(await r.json()); }
      if (p === '/api/party/new' && m === 'POST') return await newParty(req, env, ctx);
      if (p === '/api/friday') return await friday(env);
      let x;
      if ((x = p.match(/^\/api\/party\/([A-Za-z0-9]{8}|friday\d{4}-\d\d-\d\d)(\/ws)?$/))) return x[2] ? await partySocket(req, env, x[1]) : await partyInfo(env, x[1]);
      if ((x = p.match(/^\/api\/game\/([A-Za-z0-9_-]{16})\/ws$/))) return await gameSocket(req, env, x[1]);
      if ((x = p.match(/^\/api\/game\/([A-Za-z0-9_-]{16})$/))) return await gameInfo(req, env, x[1]);
      if ((x = p.match(/^\/api\/mode\/([A-Za-z0-9]{8})(\/ws)?$/))) return x[2] ? await modeSocket(req, env, x[1]) : await modeInfo(env, x[1]);
      if (p === '/api/lobby/ws') return await lobbySocket(req, env);
      if (p === '/api/lobby/games') return env.LOBBY.get(env.LOBBY.idFromName('lobby')).fetch('https://l/games');
      if ((x = p.match(/^\/api\/live\/([A-Za-z0-9_-]{16})\/ws$/))) return await liveSocket(req, env, x[1]);
      if ((x = p.match(/^\/api\/live\/([A-Za-z0-9_-]{16})$/))) return await liveInfo(req, env, x[1]);
      if ((x = p.match(/^\/api\/lichess\/([A-Za-z0-9_-]{2,30})$/))) return await lichessGames(req, env, x[1], url);
      if (p === '/api/leaderboard') return await leaderboard(req, env, url, ctx);
      if ((x = p.match(/^\/api\/user\/([A-Za-z0-9_-]{3,30})$/))) return await profile(req, env, x[1]);
      if ((x = p.match(/^\/api\/avatar\/([A-Za-z0-9_-]{3,30})$/))) return await PR.serveAvatar(req, env, x[1]);
      if (p === '/api/report' && m === 'POST') { const s = await A.requireUser(req, env); return await M.report(req, env, s); }
      if (p === '/api/message' && m === 'POST') return await M.message(req, env, await A.session(req, env));
      if (p === '/api/admin/messages') return await M.messages(req, env);
      if (p === '/api/admin/overview') return await M.overview(req, env, url);
      if (p === '/api/admin/reports') return await M.reports(req, env, url);
      if ((x = p.match(/^\/api\/admin\/user\/([A-Za-z0-9_-]{3,30})$/))) return await M.player(req, env, x[1]);
      if (p === '/api/admin/action' && m === 'POST') return await M.action(req, env);
      if (p === '/api/admin/audit') return await M.auditLog(req, env);
      if (p === '/api/admin/users') return await M.users(req, env, url);
      if (p === '/api/admin/bulk' && m === 'POST') return await M.bulk(req, env);
      if (p === '/api/admin/undo' && m === 'POST') return await M.undo(req, env);
      if (p === '/api/admin/games') return await M.liveGames(req, env);
      if ((x = p.match(/^\/api\/admin\/game\/([A-Za-z0-9_-]{16})$/))) return await M.gameFull(req, env, x[1]);
      if (p === '/api/admin/flairs') return await M.flairs(req, env);
      if (p === '/api/admin/flair' && m === 'POST') return await M.flairUpload(req, env);
      if (p === '/api/admin/flair/delete' && m === 'POST') return await M.flairDelete(req, env);
      if ((x = p.match(/^\/api\/flair\/([a-z0-9-]{1,30})$/))) return await M.flairServe(env, x[1]);
      return bad('Not found', 404);
    } catch (e) {
      if (e instanceof HttpError) return bad(e.message, e.status);
      console.error(e); return bad('Server error', 500);
    }
  },
};

// start a game vs a bot; rated when signed in and the bot is within ±400 of your rating
async function newGame(req, env) {
  const s = await A.requireUser(req, env); const b = await body(req);
  await limit(env, 'newgame:' + s.id, 300, 3600);
  const tc = +b.tc, botR = +b.bot;
  if (!POOL_OF[tc]) return bad('Unknown time control');
  const { base, inc } = TCS[tc];
  const cfg = await getConfig(env);
  if (!cfg.play.timeControls[tc]) return bad('That time control is switched off.');
  if (!cfg.play.bots.some(x => x.r === botR)) return bad('Unknown bot');
  const pool = POOL_OF[tc];
  const mt = await env.DB.prepare(`SELECT v FROM meta WHERE k = 'maintenance'`).first();
  if (mt && mt.v === 'on') return bad('Games are paused for maintenance. Back soon.', 503);
  const cur = await env.DB.prepare('SELECT r, rd FROM ratings WHERE user_id = ? AND pool = ?').bind(s.id, pool).first() || { r: cfg.accounts.startRating, rd: G2.rd };
  const rated = cfg.play.rated && b.rated !== false && !s.marked && (cur.rd > 110 || Math.abs(botR - cur.r) <= cfg.ratings.ratedRange);
  const me = b.colour === 'w' || b.colour === 'b' ? b.colour : (crypto.getRandomValues(new Uint8Array(1))[0] & 1 ? 'w' : 'b');
  const id = [...crypto.getRandomValues(new Uint8Array(16))].map(x => 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_'[x & 63]).join('');
  const seed = crypto.getRandomValues(new Uint32Array(1))[0];
  const knob = 0; // calibration step per bot, tuned from results later
  // one game at a time
  const you = { name: s.name, flair: s.flair || null }, bot = { bot: true, botR };
  const c = await claim(env, s.id, { id, kind: 'bot', w: me === 'w' ? you : bot, b: me === 'w' ? bot : you, tc: String(tc) });
  if (c.busy) return json({ error: "You're already in a game.", playing: c.busy }, 409);
  const stub = env.GAME.get(env.GAME.idFromName(id));
  const r = await stub.fetch('https://game/init', { method: 'POST', body: JSON.stringify({ id, userId: s.id, name: s.name, flair: s.flair || null, pool, base, inc, tcId: tc, botR, me, seed, knob, rated: rated && s.role !== 'admin', founder: s.role === 'admin' }) });
  if (!r.ok) { await lobby(env, '/ended', { id }); return bad('Could not start the game', 500); }
  await env.DB.prepare('INSERT OR REPLACE INTO live_games (id, user_id, pool, tc, bot_r, rated, started_at) VALUES (?, ?, ?, ?, ?, ?, ?)').bind(id, s.id, pool, tc, botR, rated ? 1 : 0, now()).run();
  return json({ id, rated, me, seed, knob });
}
// Find the traitor: how many found it at the first, second and third guess, and how many did not. Counts only, nobody's name
async function daily(req, env) {
  const b = await body(req), d = Math.round(+b.d), r = Math.round(+b.r), today = Math.floor((Date.now() - Date.UTC(2026, 11, 26)) / 864e5) + 1; if (!(d >= 1 && Math.abs(d - today) <= 1) || !(r >= 0 && r <= 3)) return bad('Bad result');
  await limit(env, 'daily:' + ipPrefix(req), 12, 86400); const col = ['r0', 'r1', 'r2', 'r3'][r];
  await env.DB.prepare(`INSERT INTO daily (day, ${col}) VALUES (?, 1) ON CONFLICT(day) DO UPDATE SET ${col} = ${col} + 1`).bind(d).run(); const x = await env.DB.prepare('SELECT r0, r1, r2, r3 FROM daily WHERE day = ?').bind(d).first();
  return json({ n: [x.r1, x.r2, x.r3, x.r0] });
}
const lobby = (env, path, body) => env.LOBBY.get(env.LOBBY.idFromName('lobby')).fetch('https://l' + path, { method: 'POST', body: JSON.stringify(body) }).then(r => r.json());
const claim = (env, uid, game) => lobby(env, '/claim', { uids: [uid], game });
// a clone game runs in the browser; this opens a room it reports its moves to, so it can be watched like any other
async function newCast(req, env) {
  const s = await A.requireUser(req, env), b = await body(req);
  await limit(env, 'newgame:' + s.id, 300, 3600);
  const opp = String(b.opp || ''), base = Math.round(+b.base), inc = Math.round(+b.inc || 0), me = b.colour === 'b' ? 'b' : 'w';
  if (!/^[\w-]{1,30}$/.test(opp) || !(base >= 5 && base <= 3600) || !(inc >= 0 && inc <= 60)) return bad('Bad game');
  const id = [...crypto.getRandomValues(new Uint8Array(16))].map(x => 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_'[x & 63]).join('');
  const label = base < 60 ? base + 's' : `${+(base / 60).toFixed(1)}+${inc}`;
  const you = { uid: s.id, name: s.name, flair: s.flair || null }, bot = { uid: 0, name: opp + ' (clone)' }, w = me === 'w' ? you : bot, bl = me === 'w' ? bot : you;
  const pl = x => ({ name: x.name, flair: x.flair || null, bot: !x.uid });
  const c = await claim(env, s.id, { id, kind: 'clone', w: pl(w), b: pl(bl), tc: 'c', label });
  if (c.busy) return json({ error: "You're already in a game.", playing: c.busy }, 409);
  const r = await env.PVP.get(env.PVP.idFromName(id)).fetch('https://g/init', { method: 'POST', body: JSON.stringify({ id, w, b: bl, tc: 'c', cast: me, label, base, inc }) });
  if (!r.ok) { await lobby(env, '/ended', { id }); return bad('Could not start', 500); }
  return json({ id });
}
// a mode with somebody else: a room and a link to it, or a seat with whoever waits for the same mode (see mode.js)
const modeName = m => (m === 'mix' ? 'a different mode every game' : m.replace(/-/g, ' ').replace(/^./, c => c.toUpperCase()));
async function newMode(req, env, ctx, find = false) {
  const s = await A.requireUser(req, env), b = await body(req); await limit(env, 'newmode:' + s.id, 60, 3600); if (!isMode(b.mode)) return bad('Unknown mode');
  const id = [...crypto.getRandomValues(new Uint8Array(8))].map(x => 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnpqrstuvwxyz23456789'[x % 56]).join('');
  if (find) { const r = await env.MODE.get(env.MODE.idFromName('lobby')).fetch('https://m/find', { method: 'POST', body: JSON.stringify({ id, mode: b.mode, base: +b.base || 60, uid: s.id }) }); if (!r.ok) return bad('Could not look for an opponent', 500); const j = await r.json(); if (!j.found && s.role !== 'admin') ctx.waitUntil(knock(env, 'seek', `Somebody is looking for a game of ${modeName(b.mode)}. Sit down: https://hypechess.pro/modes/${b.mode}/${j.id}`)); return json(j); }
  const r = await env.MODE.get(env.MODE.idFromName(id)).fetch('https://m/init', { method: 'POST', body: JSON.stringify({ id, mode: b.mode, opt: { base: +b.base || 60 } }) }); return r.ok ? json({ id }) : bad('Could not open the room', 500);
}
// a party: one link for as many people as want to come (see party.js)
const partyOf = (env, id) => env.PARTY.get(env.PARTY.idFromName(id));
async function newParty(req, env, ctx) {
  const s = await A.requireUser(req, env), b = await body(req); await limit(env, 'newparty:' + s.id, 20, 3600); if (!playable(b.mode)) return bad('Unknown mode'); const id = [...crypto.getRandomValues(new Uint8Array(8))].map(x => 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnpqrstuvwxyz23456789'[x % 56]).join(''), nick = nickOf(s, b.name);
  const r = await partyOf(env, id).fetch('https://p/init', { method: 'POST', body: JSON.stringify({ id, name: `${nick}${/s$/i.test(nick) ? '’' : '’s'} party`, host: s.id, mode: b.mode, base: +b.base || 180, kind: String(b.kind) }) }); if (r.ok && s.role !== 'admin') ctx.waitUntil(knock(env, 'party', `${nick} opened a party (${modeName(b.mode)}): https://hypechess.pro/party/${id}`)); return r.ok ? json({ id }) : bad('Could not open the party', 500);
}
async function partyInfo(env, id) { const r = await partyOf(env, id).fetch('https://p/info'); return r.ok ? json(await r.json()) : bad('This party is over.', 404); }
const nickOf = (s, nick) => (s && s.guest && /^[A-Za-z0-9_-]{2,25}$/.test(nick || '') ? nick : s ? s.name : 'Guest'); // a visitor may bring a name, an account has its own
async function partySocket(req, env, id) {
  if (req.headers.get('upgrade') !== 'websocket') return bad('WebSocket only', 426); const s = await A.session(req, env).catch(() => null), ok = s && !A.isBanned(s), q = new URL(req.url).searchParams, h = new Headers(req.headers);
  h.set('x-user', String(ok ? s.id : 0)); h.set('x-name', nickOf(ok ? s : null, q.get('n'))); h.set('x-play', ok && q.get('play') === '1' ? '1' : '0'); return partyOf(env, id).fetch(new Request('https://p/ws', { headers: h }));
}
// Traitor Friday: the next one (or the one that runs), and who won the last ones
async function friday(env) {
  const now = Date.now(), t = nextFriday(now), id = fridayId(t); if (t - now < 7 * 864e5) await partyOf(env, id).fetch('https://p/init', { method: 'POST', body: JSON.stringify({ id, name: 'Traitor Friday', host: 0, mode: 'traitor', base: 180, kind: 'all', starts: t, ends: t + 36e5 }) });
  const won = (await env.DB.prepare('SELECT day, top, n FROM fridays ORDER BY day DESC LIMIT 12').all()).results.map(r => ({ day: r.day, top: JSON.parse(r.top), n: r.n })); return json({ id, starts: t, ends: t + 36e5, now, won }, 200, { 'cache-control': 'public, max-age=20' });
}
async function modeInfo(env, id) { const r = await env.MODE.get(env.MODE.idFromName(id)).fetch('https://m/info'); return r.ok ? json(await r.json()) : bad('This link is not open any more.', 404); }
async function modeSocket(req, env, id) {
  if (req.headers.get('upgrade') !== 'websocket') return bad('WebSocket only', 426);
  const s = await A.session(req, env).catch(() => null), ok = s && !A.isBanned(s), h = new Headers(req.headers), nick = new URL(req.url).searchParams.get('n') || ''; h.set('x-user', String(ok ? s.id : 0));
  h.set('x-name', ok && !(s.guest && /^[A-Za-z0-9_-]{2,25}$/.test(nick)) ? s.name : ok ? nick : 'Guest'); // a visitor may bring their chess name
  return env.MODE.get(env.MODE.idFromName(id)).fetch(new Request('https://m/ws', { headers: h }));
}
// Lichess only answers programs that say who they are. Most browsers can ask it directly; when one can't, the site asks
// for them, by name (one stream, public games only).
async function lichessGames(req, env, name, url) {
  await limit(env, 'li:' + ipPrefix(req), 20, 3600);
  const since = Math.max(0, Math.round(+url.searchParams.get('since') || 0));
  const r = await fetch(`https://lichess.org/api/games/user/${name}?max=${Math.max(1, Math.min(1000, Math.round(+url.searchParams.get('max') || 1000)))}&since=${since}&perfType=ultraBullet,bullet,blitz,rapid,classical&clocks=true&opening=true`,
    { headers: { accept: 'application/x-ndjson', 'user-agent': 'hypechess.pro (contact@hypechess.pro)' } });
  if (!r.ok) return bad(r.status === 429 ? 'Lichess is busy. Try again in a minute.' : r.status === 404 ? 'Player not found on Lichess' : 'Lichess did not answer', r.status === 429 || r.status === 404 ? r.status : 502);
  return new Response(r.body, { headers: { 'content-type': 'application/x-ndjson', 'cache-control': 'no-store' } });
}
async function gameSocket(req, env, id) {
  if (req.headers.get('upgrade') !== 'websocket') return bad('WebSocket only', 426);
  const s = await A.session(req, env).catch(() => null); // anyone can watch; the room knows whose game it is
  const h = new Headers(req.headers); h.set('x-user', String(s && !A.isBanned(s) ? s.id : 0));
  return env.GAME.get(env.GAME.idFromName(id)).fetch(new Request('https://game/ws', { headers: h }));
}
// live games between people (see pvp.js)
async function lobbySocket(req, env) {
  if (req.headers.get('upgrade') !== 'websocket') return bad('WebSocket only', 426);
  const s = await A.requireUser(req, env), h = new Headers(req.headers);
  h.set('x-user', String(s.id)); h.set('x-name', s.name); if (s.flair) h.set('x-flair', s.flair);
  return env.LOBBY.get(env.LOBBY.idFromName('lobby')).fetch(new Request('https://l/ws', { headers: h }));
}
async function liveSocket(req, env, id) {
  if (req.headers.get('upgrade') !== 'websocket') return bad('WebSocket only', 426);
  const s = await A.session(req, env).catch(() => null), h = new Headers(req.headers); // anyone can watch
  h.set('x-user', String(s && !A.isBanned(s) ? s.id : 0)); h.set('x-founder', s && s.role === 'admin' ? '1' : '0');
  return env.PVP.get(env.PVP.idFromName(id)).fetch(new Request('https://g/ws', { headers: h }));
}
async function liveInfo(req, env, id) {
  const r = await env.PVP.get(env.PVP.idFromName(id)).fetch('https://g/state');
  if (r.ok) return json(await r.json());
  const g = await env.DB.prepare('SELECT p.*, w.name AS w, b.name AS b FROM pvp_games p JOIN users w ON w.id = p.white_id JOIN users b ON b.id = p.black_id WHERE p.id = ?').bind(id).first();
  return g ? json({ archived: g }) : bad('No such game', 404);
}
async function gameInfo(req, env, id) {
  const g = await env.DB.prepare('SELECT g.id, g.pool, g.tc, g.colour, g.bot_r, g.moves, g.clocks, g.result, g.reason, g.rated, g.r_before, g.r_after, g.created_at, u.name FROM games g JOIN users u ON u.id = g.user_id WHERE g.id = ?').bind(id).first();
  if (g) return json({ game: g });
  const s = await A.session(req, env).catch(() => null);
  const r = await env.GAME.get(env.GAME.idFromName(id)).fetch('https://game/state', { headers: { 'x-user': String(s ? s.id : 0) } });
  return r.ok ? json({ live: await r.json() }) : bad('No such game', 404);
}
// Lichess-style eligibility: 30+ rated games, settled rating (RD < 80), played in the last 7 days, not marked
async function leaderboard(req, env, url, ctx) {
  const cfg = await getConfig(env);
  const pool = url.searchParams.get('pool') === 'bullet' ? 'bullet' : 'hyper';
  const board = url.searchParams.get('board') || 'rating';
  const cache = caches.default, key = new Request(`${env.ORIGIN}/api/leaderboard?pool=${pool}&board=${board}`);
  const hit = await cache.match(key); if (hit) return hit;
  let rows;
  if (board === 'today') {
    const t0 = Date.parse(new Date().toISOString().slice(0, 10));
    rows = (await env.DB.prepare(`SELECT u.name, u.flair, SUM(g.r_after - g.r_before) AS v, COUNT(*) AS n FROM games g JOIN users u ON u.id = g.user_id
      WHERE g.pool = ? AND g.rated = 1 AND g.void = 0 AND g.created_at >= ? AND u.marked = 0 AND u.closed = 0 GROUP BY g.user_id HAVING n >= 5 ORDER BY v DESC LIMIT 50`).bind(pool, t0).all()).results;
  } else if (board === 'streak') {
    rows = (await env.DB.prepare(`SELECT u.name, u.flair, COUNT(*) AS v FROM activity a JOIN users u ON u.id = a.user_id WHERE a.day >= ? AND u.marked = 0 AND u.closed = 0 GROUP BY a.user_id ORDER BY v DESC LIMIT 50`)
      .bind(new Date(Date.now() - 30 * 864e5).toISOString().slice(0, 10)).all()).results;
  } else {
    rows = (await env.DB.prepare(`SELECT u.name, u.flair, r.r AS v, r.games AS n FROM ratings r JOIN users u ON u.id = r.user_id
      WHERE r.pool = ? AND r.games >= ? AND r.rd < ? AND r.last_at > ? AND u.marked = 0 AND u.closed = 0 ORDER BY r.r DESC LIMIT 100`).bind(pool, cfg.ratings.lbMinGames, cfg.ratings.lbMaxRd, now() - cfg.ratings.lbActiveDays * 864e5).all()).results;
  }
  const res = json({ pool, board, rows }, 200, { 'cache-control': 'public, max-age=60' });
  ctx.waitUntil(cache.put(key, res.clone()));
  return res;
}
async function profile(req, env, name) {
  const u = await env.DB.prepare('SELECT id, name, flair, role, marked, closed, chesscom, created_at, bio, country, avatar_v, last_seen, guest, card FROM users WHERE name_lc = ?').bind(name.toLowerCase()).first();
  if (!u || u.closed) return bad('No such player', 404);
  const [r, g, a, pz, t, pv] = await Promise.all([
    env.DB.prepare('SELECT pool, r, rd, games, peak FROM ratings WHERE user_id = ?').bind(u.id).all(),
    env.DB.prepare("SELECT id, pool, tc, colour, bot_r, result, reason, rated, r_before, r_after, created_at, CASE WHEN moves IS NULL OR moves = '' THEN 0 ELSE LENGTH(moves) - LENGTH(REPLACE(moves, ' ', '')) + 1 END AS plies FROM games WHERE user_id = ? AND void = 0 ORDER BY created_at DESC LIMIT 60").bind(u.id).all(),
    env.DB.prepare('SELECT COUNT(*) AS n FROM activity WHERE user_id = ?').bind(u.id).first(),
    PZ.puzzleRating(env, u.id),
    env.DB.prepare("SELECT COUNT(*) AS n, SUM(result = 'win') AS w, SUM(result = 'draw') AS d, SUM(result = 'loss') AS l, SUM(result = 'win' AND reason IN ('Time', 'Bot flagged')) AS tw FROM games WHERE user_id = ? AND void = 0").bind(u.id).first(),
    env.DB.prepare(`SELECT p.id, p.tc, p.result, p.reason, p.created_at, p.white_id, w.name AS wn, b.name AS bn, CASE WHEN p.moves IS NULL OR p.moves = '' THEN 0 ELSE LENGTH(p.moves) - LENGTH(REPLACE(p.moves, ' ', '')) + 1 END AS plies
      FROM pvp_games p JOIN users w ON w.id = p.white_id JOIN users b ON b.id = p.black_id WHERE p.white_id = ? OR p.black_id = ? ORDER BY p.created_at DESC LIMIT 60`).bind(u.id, u.id).all().catch(() => ({ results: [] })),
  ]);
  const live = pv.results.map(x => { const c = x.white_id === u.id ? 'w' : 'b'; return { id: x.id, pvp: 1, tc: x.tc, colour: c, opp: c === 'w' ? x.bn : x.wn, result: x.result === 'd' ? 'draw' : x.result === c ? 'win' : 'loss', reason: x.reason, plies: x.plies, created_at: x.created_at }; });
  return json({ name: u.name, guest: !!u.guest, flair: u.flair, role: u.role === 'user' ? null : u.role, marked: !!u.marked, chesscom: u.chesscom, since: u.created_at, bio: u.bio || '', country: u.country, avatar: u.avatar_v || null, card: u.card || '', seen: u.last_seen || null, ratings: r.results, games: g.results, live, daysPlayed: a.n, puzzle: pz.n ? pz : null, record: { n: t.n || 0, w: t.w || 0, d: t.d || 0, l: t.l || 0, timeWins: t.tw || 0 } });
}
