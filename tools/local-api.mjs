// hypechess — the server (worker/src) on your own computer, without Cloudflare (AGPL-3.0-or-later)
// node tools/local-api.mjs → http://localhost:8787, and tools/dev-server.mjs sends /api there. Everything is in memory and gone when it stops.
// An account named "boss" is the admin. Emails are printed here instead of being sent. Needs Node 24 (node:sqlite).
import http from 'node:http'; import { registerHooks } from 'node:module'; import { DatabaseSync } from 'node:sqlite'; import { pathToFileURL } from 'node:url';

registerHooks({
  resolve: (s, c, next) => (s === 'cloudflare:workers' ? { url: 'cloudflare:workers', shortCircuit: true } : next(s, c)),
  load: (u, c, next) => (u === 'cloudflare:workers' ? { format: 'module', shortCircuit: true, source: 'export class DurableObject { constructor(ctx, env) { this.ctx = ctx; this.env = env; } }' } : next(u, c.format ? c : { ...c, format: 'module' })),
});
const plain = r => (r ? { ...r } : null), value = v => { if (v === undefined) throw new Error('D1 does not take undefined'); return typeof v === 'boolean' ? +v : v; };
// Cloudflare's database, as far as the site uses it
export function d1(db = new DatabaseSync(':memory:')) {
  const st = (q, args = []) => ({ bind: (...a) => st(q, a.map(value)), first: async () => plain(db.prepare(q).get(...args)), all: async () => ({ results: db.prepare(q).all(...args).map(plain) }), run: async () => { const r = db.prepare(q).run(...args); return { meta: { changes: Number(r.changes), last_row_id: Number(r.lastInsertRowid) } }; }, now: () => db.prepare(q).run(...args) });
  return { prepare: q => st(q), batch: async l => { db.exec('BEGIN'); try { const out = l.map(s => ({ meta: { changes: Number(s.now().changes) } })); db.exec('COMMIT'); return out; } catch (e) { db.exec('ROLLBACK'); throw e; } }, raw: db };
}
// an object with its own storage, one for each name
function room(Class, env) {
  const all = new Map();
  return { idFromName: n => n, get: n => {
    if (!all.has(n)) { const kv = new Map(), db = new DatabaseSync(':memory:'); let alarm = null;
      all.set(n, new Class({ storage: { get: async k => structuredClone(kv.get(k)), put: async (k, v) => { for (const [a, b] of typeof k === 'object' ? Object.entries(k) : [[k, v]]) kv.set(a, structuredClone(b)); }, deleteAll: async () => kv.clear(), getAlarm: async () => alarm, setAlarm: async t => { alarm = t; },
        sql: { exec: (q, ...a) => { if (!a.length && /;\s*\S/.test(q)) { db.exec(q); return []; } const s = db.prepare(q), rows = s.columns().length ? s.all(...a.map(value)).map(plain) : (s.run(...a.map(value)), []); return Object.assign(rows, { toArray: () => rows }); } } } }, env)); }
    return { fetch: (u, o) => all.get(n).fetch(u instanceof Request ? u : new Request(u, o)) };
  } };
}
export async function server(origin = 'http://localhost:8810') {
  const W = await import('../worker/src/index.js'), env = { DB: d1(), ORIGIN: origin, ORIGINS: origin, OWNER_NAME: '' }; env.LIMIT = room(W.RateLimiter, env); env.KEYS = room(W.KeyStore, env); env.STATS = room(W.Stats, env);
  await (await import('../worker/src/schema.js')).ensureSchema(env.DB); for (const on of ['INSERT', 'UPDATE OF name_lc']) env.DB.raw.exec(`CREATE TRIGGER boss_${on[0]} AFTER ${on} ON users WHEN NEW.name_lc = 'boss' BEGIN UPDATE users SET role = 'admin' WHERE id = NEW.id; END`);
  return { env, call: req => W.default.fetch(req, env) };
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const s = await server(), net = globalThis.fetch; s.env.RESEND_API_KEY = 'local'; globalThis.fetch = (u, o) => (String(u).startsWith('https://api.resend.com') ? (console.log('An email would say:\n' + JSON.parse(o.body).text), Promise.resolve(Response.json({ id: 1 }))) : net(u, o));
  http.createServer(async (q, r) => {
    const parts = []; for await (const x of q) parts.push(x); const h = new Headers(); for (const [k, v] of Object.entries(q.headers)) h.set(k, String(v)); if (!h.has('cf-connecting-ip')) h.set('cf-connecting-ip', '192.0.2.1'); h.set('cf-ipcountry', 'EG');
    const a = await s.call(new Request('http://localhost:8787' + q.url, { method: q.method, headers: h, body: parts.length && q.method !== 'GET' ? Buffer.concat(parts) : undefined, redirect: 'manual' })), out = {}; for (const [k, v] of a.headers) if (k !== 'set-cookie') out[k] = v; if (a.headers.getSetCookie().length) out['set-cookie'] = a.headers.getSetCookie();
    r.writeHead(a.status, out); r.end(Buffer.from(await a.arrayBuffer()));
  }).listen(8787, () => console.log('api on 8787, the admin is "boss"'));
}
