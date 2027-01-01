// hypechess API: accounts, saved training, visits and the owner's dashboard (AGPL-3.0-or-later)
// Reached through the Pages site at /api/* (same origin, so session cookies are first-party).
import { json, bad, HttpError, limit, ipPrefix } from './lib.js';
import { ensureSchema } from './schema.js';
import * as A from './auth.js';
import * as M from './admin.js';
import * as SV from './saves.js';
import * as ST from './stats.js';
import { getConfig } from './config.js';
import { publicView } from '../../site/js/shared/config.js';
import { settings as pingSettings } from './ping.js';
export { Stats } from './stats.js';
export { KeyStore, RateLimiter } from './lib.js';
export { GameRoom, Lobby, PvpRoom, ModeRoom, Party, LeagueRoom } from './retired.js';

const GET = {
  '/api/health': () => json({ ok: true }),
  '/api/config': async (req, env) => json(publicView(await getConfig(env)), 200, { 'cache-control': 'public, max-age=30' }),
  '/api/me': A.me, '/api/auth/salt': A.salt, '/api/auth/lichess': A.lichessStart, '/api/auth/lichess/callback': A.lichessCallback,
  '/api/save': SV.list, '/api/account/export': A.exportData, '/api/account/devices': A.devices,
  '/api/admin/overview': M.overview, '/api/admin/users': M.users, '/api/admin/audit': M.auditLog, '/api/admin/messages': M.messages, '/api/admin/config': M.getFullConfig, '/api/admin/ping': pingSettings,
  '/api/admin/stats': ST.dashboard, '/api/admin/live': (req, env, url) => ST.dashboard(req, env, url, 'live'), '/api/admin/visits': (req, env, url) => ST.dashboard(req, env, url, 'list'),
};
const POST = {
  '/api/auth/signup': A.signup, '/api/auth/login': A.login, '/api/auth/logout': (req, env) => A.logout(req, env), '/api/auth/logout-all': (req, env) => A.logout(req, env, true),
  '/api/auth/password': A.changePassword, '/api/auth/forgot': A.forgot, '/api/auth/reset': A.reset, '/api/auth/recover': A.recover,
  '/api/account/recovery': A.newRecovery, '/api/account/email': A.setEmail, '/api/account/chesscom': A.setChesscom, '/api/account/devices': A.dropDevice, '/api/account/delete': A.deleteAccount,
  '/api/save': SV.put, '/api/visit': ST.visit, '/api/message': async (req, env) => M.message(req, env, await A.session(req, env)),
  '/api/admin/action': M.action, '/api/admin/undo': M.undo, '/api/admin/messages': M.messages, '/api/admin/config': M.setConfig, '/api/admin/ping': pingSettings, '/api/admin/fault': (req, env, url) => ST.dashboard(req, env, url, 'fault'),
};

export default {
  async fetch(req, env) {
    const url = new URL(req.url), p = url.pathname, m = req.method === 'HEAD' ? 'GET' : req.method;
    if (url.hostname === 'www.hypechess.pro') return new Response(null, { status: 301, headers: { location: 'https://hypechess.pro' + p + url.search, 'cache-control': 'public, max-age=86400' } }); // the route in wrangler.jsonc: http://www… used to end in an error page
    try {
      // every state-changing request must come from the site itself
      if (m !== 'GET' && !(env.ORIGINS || env.ORIGIN).split(',').includes(req.headers.get('origin'))) return bad('Bad origin', 403);
      const f = m === 'GET' ? GET[p] : m === 'POST' ? POST[p] : null; let x;
      if (f) { await ensureSchema(env.DB); return await f(req, env, url); }
      if (m === 'GET' && (x = p.match(/^\/api\/lichess\/([A-Za-z0-9_-]{2,30})$/))) return await lichessGames(req, env, x[1], url);
      if (m === 'GET' && (x = p.match(/^\/api\/admin\/user\/([A-Za-z0-9_-]{3,30})$/))) { await ensureSchema(env.DB); return await M.player(req, env, x[1]); }
      return bad('Not found', 404);
    } catch (e) {
      if (e instanceof HttpError) return bad(e.message, e.status);
      console.error(e); return bad('Server error', 500);
    }
  },
};

// Lichess's list of games, through this server so a browser's own limit is not used up
async function lichessGames(req, env, name, url) {
  await limit(env, 'li:' + ipPrefix(req), 20, 3600);
  const since = Math.max(0, Math.round(+url.searchParams.get('since') || 0));
  const r = await fetch(`https://lichess.org/api/games/user/${name}?max=${Math.max(1, Math.min(1000, Math.round(+url.searchParams.get('max') || 1000)))}&since=${since}&perfType=ultraBullet,bullet,blitz,rapid,classical&clocks=true&opening=true`,
    { headers: { accept: 'application/x-ndjson', 'user-agent': 'hypechess.pro (contact@hypechess.pro)' } });
  if (!r.ok) return bad(r.status === 429 ? 'Lichess is busy. Try again in a minute.' : r.status === 404 ? 'Player not found on Lichess' : 'Lichess did not answer', r.status === 429 || r.status === 404 ? r.status : 502);
  return new Response(r.body, { headers: { 'content-type': 'application/x-ndjson', 'cache-control': 'no-store' } });
}
