// hypechess — the owner's film studio: kept locked in studio.bin, opened with a key from the database, and given to the owner only (AGPL-3.0-or-later)
import locked from './studio.bin';
import { bad } from './lib.js';
import { session } from './auth.js';

let open = null; // the opened program, kept while this copy of the server lives
export async function serve(req, env) {
  const s = await session(req, env); if (!s || s.role !== 'admin') return bad('Not found', 404); const r = await env.DB.prepare(`SELECT v FROM meta WHERE k = 'studio'`).first(); if (!r) return bad('Not found', 404);
  if (!open || open.k !== r.v) { const raw = new Uint8Array(locked), key = await crypto.subtle.importKey('raw', Uint8Array.from(atob(r.v), c => c.charCodeAt(0)), 'AES-GCM', false, ['decrypt']); open = { k: r.v, js: await new Response(new Response(await crypto.subtle.decrypt({ name: 'AES-GCM', iv: raw.slice(0, 12) }, key, raw.slice(12))).body.pipeThrough(new DecompressionStream('gzip'))).text() }; }
  return new Response(open.js, { headers: { 'content-type': 'text/javascript; charset=utf-8', 'cache-control': 'private, no-cache', 'x-content-type-options': 'nosniff' } });
}
