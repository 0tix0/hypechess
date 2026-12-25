// Hypechess — training progress kept with the account, so it is there on every device (AGPL-3.0-or-later)
// The browser merges; the server only keeps the newest copy of each part and refuses a write that was made without seeing it.
import { json, bad, body, limit, now, sha256 } from './lib.js';
import { requireUser } from './auth.js';
const KEY = /^(me|look|streak|day|race|modes|odds|clonescore|drills|(blunders2|weak2):[a-z0-9:_-]{1,40})$/, MAX = 700e3, KEYS = 20;
export async function list(req, env, url) {
  const s = await requireUser(req, env); if (s.guest) return json({ rows: [] });
  const since = Math.max(0, +url.searchParams.get('since') || 0);
  return json({ rows: (await env.DB.prepare('SELECT k, v, at FROM saves WHERE user_id = ? AND at > ? ORDER BY at').bind(s.id, since).all()).results });
}
// base: the version this copy was made from (0: never seen one). Somebody else wrote in between: here is theirs, merge and send again
export async function put(req, env) {
  const s = await requireUser(req, env); if (s.guest) return bad('Create an account first.', 403);
  const b = await body(req, MAX + 2000), k = String(b.k || ''), v = String(b.v || ''), base = Math.max(0, +b.base || 0);
  if (!KEY.test(k) || !v || v.length > MAX) return bad('Bad data');
  await limit(env, 'save:' + s.id, 900, 3600);
  const at = now(), old = await env.DB.prepare('SELECT v, at FROM saves WHERE user_id = ? AND k = ?').bind(s.id, k).first();
  if (old && old.at !== base) return json({ error: 'changed', k, v: old.v, at: old.at }, 409);
  if (!old && (await env.DB.prepare('SELECT COUNT(*) AS n FROM saves WHERE user_id = ?').bind(s.id).first()).n >= KEYS) await env.DB.prepare('DELETE FROM saves WHERE user_id = ? AND k = (SELECT k FROM saves WHERE user_id = ? AND k LIKE \'%:%\' ORDER BY at LIMIT 1)').bind(s.id, s.id).run();
  await env.DB.prepare('INSERT INTO saves (user_id, k, v, at) VALUES (?, ?, ?, ?) ON CONFLICT (user_id, k) DO UPDATE SET v = excluded.v, at = excluded.at').bind(s.id, k, v, at).run();
  return json({ ok: true, at });
}
// which parts of the site get used: one row per day, part and kind of visitor, nothing about who
const PARTS = new Set(['play', 'train', 'today', 'drill', 'blunders', 'puzzles', 'modes', 'clone', 'clone-game', 'analysis', 'review', 'fix', 'named', 'daydone', 'warmup']);
export async function used(req, env, ctx) {
  const b = await body(req); const P = Array.isArray(b.p) ? [...new Set(b.p)].filter(x => PARTS.has(x)).slice(0, 14) : []; if (!P.length) return json({ ok: true });
  await limit(env, 'used:' + (await sha256(req.headers.get('cf-connecting-ip') || '')).slice(0, 16), 60, 3600);
  const day = new Date().toISOString().slice(0, 10); await env.DB.batch(P.map(x => env.DB.prepare('INSERT INTO used (day, part, n) VALUES (?, ?, 1) ON CONFLICT (day, part) DO UPDATE SET n = n + 1').bind(day, x)));
  return json({ ok: true });
}
