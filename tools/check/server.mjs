// hypechess — goes through the server the way people do: accounts, saved training, the dashboard (AGPL-3.0-or-later)
// node tools/check/server.mjs   No network and no Cloudflare needed (tools/local-api.mjs)
import assert from 'node:assert/strict'; import { server } from '../local-api.mjs';

const ORIGIN = 'http://localhost:8810', { env, call } = await server(ORIGIN), db = env.DB.raw, hash = c => c.repeat(64), salt = 's'.repeat(22); let n = 0;
// one browser on one network, with its own cookies
function browser(ip = `198.51.${++n}.7`) {
  const jar = new Map(); return async (path, body, { raw, origin = ORIGIN } = {}) => {
    const r = await call(new Request('https://x/api' + path, { method: body ? 'POST' : 'GET', headers: { origin, 'content-type': 'application/json', 'user-agent': 'Mozilla/5.0 (Windows NT 10.0) Chrome/130.0', 'cf-connecting-ip': ip, cookie: [...jar].map(x => x.join('=')).join('; ') }, body: body ? JSON.stringify(body) : undefined, redirect: 'manual' }));
    for (const c of r.headers.getSetCookie()) { const [k, v] = c.split(';')[0].split(/=(.*)/s); if (/Max-Age=0/.test(c)) jar.delete(k); else jar.set(k, v); } if (raw) return r; return { status: r.status, ...(await r.json()) };
  };
}
const made = async (name, more = {}) => { const b = browser(); const r = await b('/auth/signup', { name, hash: hash('a'), salt, ...more }); assert.equal(r.status, 200, name + ': ' + r.error); return b; }, tests = {};
// every table that says something about a person
const TABLES = db.prepare(`SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite%'`).all().map(t => t.name), left = id => TABLES.filter(t => { const c = db.prepare(`PRAGMA table_info(${t})`).all().map(x => x.name); return ['user_id', 'target_id', 'white_id', 'black_id'].some(k => c.includes(k) && db.prepare(`SELECT COUNT(*) n FROM ${t} WHERE ${k} = ?`).get(id).n) || (t === 'users' && db.prepare('SELECT COUNT(*) n FROM users WHERE id = ?').get(id).n); }), idOf = name => db.prepare('SELECT id FROM users WHERE name_lc = ?').get(name.toLowerCase())?.id;

tests['sign up, sign out, sign in'] = async () => {
  const a = await made('Anna_1'); assert.equal((await a('/me')).user.name, 'Anna_1'); await a('/auth/logout', {}); assert.equal((await a('/me')).user ?? null, null);
  assert.equal((await a('/auth/salt?name=anna_1')).salt, salt); assert.equal((await a('/auth/login', { name: 'anna_1', hash: hash('b') })).status, 401); assert.equal((await a('/auth/login', { name: 'ANNA_1', hash: hash('a') })).status, 200);
  const other = browser(); assert.equal((await other('/auth/signup', { name: 'anna_1', hash: hash('a'), salt })).status, 400); assert.equal((await other('/auth/signup', { name: 'x', hash: hash('a'), salt })).status, 400);
  assert.equal((await a('/auth/logout', {}, { origin: 'https://evil.example' })).status, 403);
};
tests['a visitor leaves nothing behind'] = async () => {
  const n = () => db.prepare('SELECT (SELECT COUNT(*) FROM users) + (SELECT COUNT(*) FROM sessions) AS n').get().n, before = n(), v = browser(); assert.equal((await v('/me')).user, null); assert.equal((await v('/auth/guest', {})).status, 404); assert.equal(n(), before);
  const old = Date.now() - 40 * 864e5; db.prepare("INSERT INTO users (name, name_lc, role, guest, last_seen, created_at) VALUES ('Guest-7', 'guest-7', 'user', 1, ?, ?)").run(old, old); for (let i = 0; i < 300 && n() > before; i++) await v('/me'); assert.equal(n(), before); // one from an older version, not seen for a month
};
tests['a failed sign-up does not use up the limit'] = async () => {
  const b = browser(); for (let i = 0; i < 12; i++) assert.equal((await b('/auth/signup', { name: 'anna_1', hash: hash('a'), salt })).status, 400); assert.equal((await b('/auth/signup', { name: 'Ben_22', hash: hash('a'), salt })).status, 200);
};
tests['too many wrong passwords'] = async () => { const b = browser(); let last = 0; for (let i = 0; i < 60 && last !== 429; i++) last = (await b('/auth/login', { name: 'ben_22', hash: hash('c') })).status; assert.equal(last, 429); assert.equal((await browser()('/auth/login', { name: 'ben_22', hash: hash('a') })).status, 200); };
tests['recovery code'] = async () => {
  const a = await made('Carl_3'), { code } = await a('/account/recovery', {}); assert.match(code, /^(\w{5}-){3}\w{5}$/); const b = browser(); assert.equal((await b('/auth/recover', { name: 'carl_3', code: 'x'.repeat(20), hash: hash('d'), salt })).status, 401);
  assert.equal((await b('/auth/recover', { name: 'carl_3', code, hash: hash('d'), salt })).status, 200); assert.equal((await b('/me')).user.name, 'Carl_3'); assert.equal((await b('/auth/recover', { name: 'carl_3', code, hash: hash('e'), salt })).status, 401); assert.equal((await a('/me')).user ?? null, null);
};
tests['a link by email sets a new password'] = async () => {
  await made('Dora_4', { email: 'dora@example.com' }); const sent = [], real = globalThis.fetch; env.RESEND_API_KEY = 'test'; globalThis.fetch = async (u, o) => { sent.push({ u: String(u), b: JSON.parse(o.body) }); return Response.json({ id: 1 }); };
  try { const b = browser(); assert.equal((await b('/auth/forgot', { who: 'dora_4' })).status, 200); for (let i = 0; i < 20 && !sent.length; i++) await new Promise(r => setTimeout(r, 10)); const token = JSON.stringify(sent[0].b).match(/\/reset\/([A-Za-z0-9_-]{40,50})/)[1];
    assert.equal((await b('/auth/reset', { token, hash: hash('f'), salt })).status, 200); assert.equal((await b('/me')).user.name, 'Dora_4'); assert.equal((await b('/auth/reset', { token, hash: hash('f'), salt })).status, 400); assert.equal((await browser()('/auth/login', { name: 'dora_4', hash: hash('f') })).status, 200); } finally { globalThis.fetch = real; delete env.RESEND_API_KEY; }
};
tests['training is kept online, and two devices do not overwrite each other'] = async () => {
  const a = await made('Emil_5'), b = browser(); await b('/auth/login', { name: 'emil_5', hash: hash('a') }); const one = await a('/save', { k: 'train:bus', v: 'j{"runs":[1]}', base: 0 }); assert.equal(one.status, 200);
  const clash = await b('/save', { k: 'train:bus', v: 'j{"runs":[2]}', base: 0 }); assert.equal(clash.status, 409); assert.equal((await b('/save', { k: 'train:bus', v: 'j{"runs":[1,2]}', base: one.at })).status, 200); const { rows } = await a('/save?since=0'); assert.equal(rows.length, 1); assert.equal(rows[0].v, 'j{"runs":[1,2]}');
  assert.equal((await a('/save', { k: 'leaks:bus', v: 'j1', base: 0 })).status, 400); assert.equal((await browser()('/save', { k: 'train:bus', v: 'j1', base: 0 })).status, 401);
};
tests['deleting your own account leaves nothing'] = async () => {
  const a = await made('Fred_6'); await a('/save', { k: 'train:x', v: 'j{}', base: 0 }); await a('/account/recovery', {}); const id = idOf('fred_6'); assert.ok(left(id).length > 2); assert.equal((await a('/account/delete', { confirm: 'wrong' })).status, 400); assert.equal((await a('/account/delete', { confirm: 'fred_6' })).status, 200); assert.deepEqual(left(id), []); assert.equal((await a('/me')).user ?? null, null);
};
const boss = await made('boss');
tests['only the owner sees the dashboard'] = async () => {
  const a = await made('Gina_7'); for (const p of ['overview', 'users', 'user/boss', 'audit', 'messages', 'config', 'ping', 'stats', 'live', 'visits']) { assert.ok([401, 403].includes((await a('/admin/' + p)).status), p); assert.ok([401, 403].includes((await browser()('/admin/' + p)).status), p); const r = await boss('/admin/' + p); assert.equal(r.status, 200, p + ': ' + r.error); }
  assert.ok([401, 403].includes((await a('/admin/action', { target: 'boss', action: 'close' })).status));
};
tests['ban, close, rename and take back'] = async () => {
  const a = await made('Hugo_8'), act = (action, value, reason) => boss('/admin/action', { target: 'hugo_8', action, value, reason }), last = async () => (await boss('/admin/audit')).log[0];
  assert.equal((await act('ban', '7', 'rude')).status, 200); assert.equal((await a('/me')).user ?? null, null); assert.equal((await browser()('/auth/login', { name: 'hugo_8', hash: hash('a') })).status, 403); let l = await last(); assert.equal(l.can, true); assert.equal((await boss('/admin/undo', { id: l.id })).status, 200); assert.equal((await browser()('/auth/login', { name: 'hugo_8', hash: hash('a') })).status, 200); assert.equal((await boss('/admin/undo', { id: l.id })).status, 400);
  await act('close'); assert.equal((await browser()('/auth/login', { name: 'hugo_8', hash: hash('a') })).status, 401); await act('reopen'); await act('rename', 'Hugo_88'); l = await last(); assert.equal((await boss('/admin/undo', { id: l.id })).status, 200); assert.ok(idOf('hugo_8')); await act('note', '', 'nice'); l = await last(); assert.equal(l.can, false); assert.equal((await boss('/admin/undo', { id: l.id })).status, 400); assert.equal((await boss('/admin/user/Hugo_8')).notes[0].text, 'nice');
  db.prepare(`INSERT INTO mod_actions (actor_id, target_id, action, before, at) VALUES (?, NULL, 'text', 'not json', ?)`).run(idOf('boss'), Date.now() + 5); l = await last(); assert.equal(l.can, false); assert.equal((await boss('/admin/undo', { id: l.id })).status, 400); // old entries do not break it
};
tests['delete for good'] = async () => {
  const a = await made('Ivan_9'); await a('/save', { k: 'train:x', v: 'j{}', base: 0 }); await boss('/admin/action', { target: 'ivan_9', action: 'note', reason: 'x' }); const id = idOf('ivan_9'), act = value => boss('/admin/action', { target: 'ivan_9', action: 'delete', value });
  assert.equal((await act('no')).status, 400); assert.equal((await act('ivan_9')).status, 200); assert.deepEqual(left(id), []); assert.equal((await boss('/admin/audit')).status, 200); assert.equal((await boss('/admin/users')).users.some(u => u.name === 'Ivan_9'), false); await made('Ivan_9');
  assert.equal((await boss('/admin/action', { target: 'boss', action: 'delete', value: 'boss' })).status, 400);
};
tests['settings, the line at the top, messages'] = async () => {
  const { config } = await boss('/admin/config'); assert.equal((await boss('/admin/config', { config: { ...config, accounts: { ...config.accounts, signups: false }, clones: { off: ['Hikaru', 'li:Tix'] } } })).status, 200); const pub = await browser()('/config'); assert.equal(pub.accounts.signups, false); assert.equal(pub.clones.off.length, 2); assert.equal(pub.safety, undefined);
  assert.equal((await browser()('/auth/signup', { name: 'Late_1', hash: hash('a'), salt })).status, 403); assert.equal((await boss('/admin/undo', { id: (await boss('/admin/audit')).log.find(x => x.action === 'config').id })).status, 200); assert.equal((await browser()('/config')).accounts.signups, true);
  await boss('/admin/action', { action: 'announce', value: 'Hello' }); assert.equal((await boss('/admin/config')).announce, 'Hello'); assert.equal((await browser()('/message', { text: 'A question', contact: '', page: '/about' })).status, 200); const m = (await boss('/admin/messages')).messages[0]; assert.equal(m.text, 'A question'); assert.equal((await boss('/admin/overview')).unread, 1); await boss('/admin/messages', { remove: m.id }); assert.equal((await boss('/admin/messages')).messages.length, 0);
};
tests['visits are counted'] = async () => {
  const b = browser(); await b('/visit', { v: 'abcdefgh12', p: '/', r: 'https://www.google.com/', w: 1200, l: 'en', n: 1, q: 0, h: 1 }); await b('/visit', { v: 'abcdefgh12', p: '/clone', a: 'clone' }); const s = await boss(`/admin/stats?from=${Date.now() - 864e5}&to=${Date.now() + 864e5}&tz=120`); assert.equal(s.now.people, 1); assert.equal(s.now.played, 1); assert.equal(s.sources[0].k, 'Google'); assert.equal((await boss('/admin/live')).live.length, 1);
};
tests['your data as a file, devices, retired addresses'] = async () => {
  const a = await made('Jana_10'), r = await a('/account/export', null, { raw: true }); assert.equal(r.status, 200); const t = await r.text(); assert.ok(t.includes('Jana_10') && !t.includes('v1$argon2id')); const b = browser(); await b('/auth/login', { name: 'jana_10', hash: hash('a') }); const { rows } = await a('/account/devices'); assert.equal(rows.length, 2); await a('/account/devices', { id: rows.find(x => !x.here).id }); assert.equal((await b('/me')).user ?? null, null); for (const p of ['/game', '/leaderboard', '/mode', '/party', '/daily']) assert.equal((await a(p)).status, 404);
};

let bad = 0; for (const [name, f] of Object.entries(tests)) { try { await f(); console.log('ok  ', name); } catch (e) { bad++; console.log('FAIL', name + '\n    ', e.stack.split('\n').slice(0, 12).join('\n     ')); } }
console.log(bad ? `${bad} failed` : 'the server is fine'); process.exit(bad ? 1 : 0);
