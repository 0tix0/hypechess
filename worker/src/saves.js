// Hypechess — training progress kept with the account, so it is there on every device (AGPL-3.0-or-later)
// The browser merges; the server only keeps the newest copy of each part and refuses a write that was made without seeing it.
import { json, bad, body, limit, now, sha256 } from './lib.js';
import { requireUser } from './auth.js';
const KEY = /^(me|look|streak|day|train|race|modes|met|odds|clonescore|drills|league|revenge|duel|cups|(blunders2|weak2):[a-z0-9:_-]{1,40})$/, MAX = 700e3, KEYS = 24;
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
