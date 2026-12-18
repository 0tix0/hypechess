// hypechess — public profiles: bio and profile picture (AGPL-3.0-or-later)
// Pictures are resized to 256×256 in the browser before upload, stored in D1 (64 KB max) and served from
// /api/avatar/<name>?v=<version> with a long cache. Only PNG/JPEG/WebP are accepted; never SVG (scripts).
import { json, bad, body, now } from './lib.js';
import { requireUser } from './auth.js';

const MIMES = { 'image/webp': [0x52, 0x49, 0x46, 0x46], 'image/png': [0x89, 0x50, 0x4e, 0x47], 'image/jpeg': [0xff, 0xd8, 0xff] };
const clean = s => String(s || '').replace(/[\u0000-\u0008\u000b-\u001f\u007f]/g, '').trim();

export async function setProfile(req, env) {
  const s = await requireUser(req, env), b = await body(req);
  const bio = clean(b.bio).slice(0, 300), country = /^[A-Z]{2}$/.test(String(b.country || '')) ? b.country : null;
  await env.DB.prepare('UPDATE users SET bio = ?, country = ? WHERE id = ?').bind(bio || null, country, s.id).run();
  return json({ ok: true });
}
export async function setAvatar(req, env) {
  const s = await requireUser(req, env), b = await body(req, 100000); // pictures are ~10-88 KB of base64; the default 8 KB cap rejected them
  if (b.remove) { await env.DB.batch([env.DB.prepare('DELETE FROM avatars WHERE user_id = ?').bind(s.id), env.DB.prepare('UPDATE users SET avatar_v = NULL WHERE id = ?').bind(s.id)]); return json({ ok: true }); }
  const sig = MIMES[b.mime]; if (!sig) return bad('Use a PNG, JPEG or WebP image.');
  if (typeof b.data !== 'string' || b.data.length > 90000) return bad('That picture is too big (64 KB max after resizing).');
  let bytes; try { bytes = Uint8Array.from(atob(b.data), c => c.charCodeAt(0)); } catch (e) { return bad('Bad image data.'); }
  if (!sig.every((x, i) => bytes[i] === x)) return bad('That file is not the image type it claims to be.');
  const last = await env.DB.prepare('SELECT updated_at FROM avatars WHERE user_id = ?').bind(s.id).first();
  if (last && now() - last.updated_at < 10e3) return bad('Wait a few seconds before changing your picture again.', 429);
  const v = now();
  await env.DB.batch([
    env.DB.prepare('INSERT OR REPLACE INTO avatars (user_id, mime, data, updated_at) VALUES (?, ?, ?, ?)').bind(s.id, b.mime, b.data, v),
    env.DB.prepare('UPDATE users SET avatar_v = ? WHERE id = ?').bind(v, s.id),
  ]);
  return json({ ok: true, v });
}
export async function serveAvatar(req, env, name) {
  const r = await env.DB.prepare('SELECT a.mime, a.data FROM avatars a JOIN users u ON u.id = a.user_id WHERE u.name_lc = ? AND u.closed = 0').bind(name.toLowerCase()).first();
  if (!r) return new Response('not found', { status: 404 });
  return new Response(Uint8Array.from(atob(r.data), c => c.charCodeAt(0)), { headers: { 'content-type': r.mime, 'cache-control': 'public, max-age=31536000, immutable', 'x-content-type-options': 'nosniff', 'content-security-policy': "default-src 'none'" } });
}
