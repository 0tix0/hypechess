// hypechess — a knock on the owner's door: a line on Discord when somebody looks for an opponent, opens a party or writes a message (AGPL-3.0-or-later)
// The owner pastes the address of a Discord webhook in Admin, Site. It is only ever read here, and only Discord's own addresses are accepted.
import { json, bad, body, limit } from './lib.js';
import { requireUser } from './auth.js';
const HOOK = /^https:\/\/(?:ptb\.|canary\.)?discord(?:app)?\.com\/api\/webhooks\/\d{10,25}\/[A-Za-z0-9_-]{40,120}$/;
const hook = async env => { const r = await env.DB.prepare(`SELECT v FROM meta WHERE k = 'ping'`).first(); return r && HOOK.test(r.v) ? r.v : null; };
const say = (url, text) => fetch(url, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ username: 'Hypechess', content: text.slice(0, 1800), allowed_mentions: { parse: [] } }) });
// at most one of a kind in `gap` seconds, and it never holds up or breaks what the visitor is doing
export async function knock(env, kind, text, gap = 120) { try { const url = await hook(env); if (!url) return; await limit(env, 'ping:' + kind, 1, gap); await say(url, text); } catch (e) { /* too many, or Discord is away */ } }
export async function settings(req, env) {
  const s = await requireUser(req, env); if (s.role !== 'admin') return bad('Only for the owner', 403); if (req.method !== 'POST') return json({ on: !!(await hook(env)) }); const b = await body(req);
  if (b.test) { const url = await hook(env); if (!url) return bad('Paste the address first.'); const r = await say(url, 'It works. From now on you hear when somebody looks for an opponent on Hypechess.').catch(() => null); return r && r.ok ? json({ ok: true }) : bad('Discord did not take it. Is the webhook still there?'); }
  const url = String(b.url || '').trim(); if (!url) { await env.DB.prepare(`DELETE FROM meta WHERE k = 'ping'`).run(); return json({ on: false }); } if (!HOOK.test(url)) return bad('This is not the address of a Discord webhook.');
  await env.DB.prepare(`INSERT OR REPLACE INTO meta (k, v) VALUES ('ping', ?)`).bind(url).run(); return json({ on: true });
}
