// Hypechess — the founder's live text editor: any text on the site can be replaced without a deploy (AGPL-3.0-or-later)
// Stored as original text → new text. The key "__css" holds extra CSS the founder adds to the whole site.
import { json, bad, body, now } from './lib.js';
import { requireUser } from './auth.js';
import { HttpError } from './lib.js';

export async function texts(req, env) {
  const r = await env.DB.prepare('SELECT k, v FROM site_text').all();
  const map = {}; let css = '';
  for (const x of r.results) { if (x.k === '__css') css = x.v; else map[x.k] = x.v; }
  return json({ map, css }, 200, { 'cache-control': 'no-store' });
}
export async function setText(req, env) {
  const s = await requireUser(req, env);
  if (s.role !== 'admin') throw new HttpError(403, 'Only the founder can edit site text.');
  const b = await body(req, 120000);
  const k = typeof b.k === 'string' ? b.k : '', v = typeof b.v === 'string' ? b.v : '';
  const max = k === '__css' ? 100000 : 4000;
  if (!k || k.length > 800 || v.length > max) return bad('That text is too long.');
  const old = await env.DB.prepare('SELECT v FROM site_text WHERE k = ?').bind(k).first();
  if (!v.trim() && k !== '__css') await env.DB.prepare('DELETE FROM site_text WHERE k = ?').bind(k).run();
  else await env.DB.prepare('INSERT INTO site_text (k, v, updated_at) VALUES (?, ?, ?) ON CONFLICT(k) DO UPDATE SET v = excluded.v, updated_at = excluded.updated_at').bind(k, v, now()).run();
  await env.DB.prepare('INSERT INTO mod_actions (actor_id, target_id, action, reason, before, after, at) VALUES (?, NULL, ?, ?, ?, ?, ?)')
    .bind(s.id, 'text', k.slice(0, 200), old ? old.v.slice(0, 2000) : null, v.slice(0, 2000), now()).run();
  return json({ ok: true });
}
