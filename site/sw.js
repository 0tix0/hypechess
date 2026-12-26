// Hypechess — keeps the site's own files on your device: pages open at once, and the site still opens without a connection (AGPL-3.0-or-later)
// files.json (written by tools/files.mjs on every publish) names each file with a fingerprint of its content. A file is kept under that
// fingerprint, so an old one can never be taken for a new one. When a page opens, the server is asked one thing: which version is live.
const BOX = 'hypechess', LIST = '/files.json', KEPT = /^\/(js|css|font|img|piece|sound|texture|board|flair)\//;
// addresses that are the app itself; guides, privacy and terms are ordinary pages and always come from the server
const APP = /^\/(play|train|analysis|member|players|profile|settings|playbook|about|new|login|signup|forgot|recover|reset|admin|u|bullet|blunders|friend|puzzles|clone|duel|cup|league|battle|game|review|fix|drills|daily|party|friday|w|bots|games|openings|start|dash|@|convert|modes|today)?(\/|$)/;
let L = null, renewing = null;
const box = () => caches.open(BOX), wait = ms => new Promise(r => setTimeout(r, ms)), key = (p, M) => `${p}?h=${M.f[p]}.${M.s}`;
const list = async () => { if (L) return L; const r = await (await box()).match(LIST); if (r) L = await r.json(); return L; };
const sum = async b => [...new Uint8Array(await crypto.subtle.digest('SHA-256', b))].slice(0, 6).map(x => x.toString(16).padStart(2, '0')).join('');

// one file: from this device, else from the server, and kept only if it is the one the list means
async function take(p, M) {
  const c = await box(), had = await c.match(key(p, M)); if (had) return had;
  const r = await fetch(p, { cache: 'no-cache' }); if (!r.ok || r.redirected) return r;
  const copy = r.clone(); if (p === '/' || await sum(await r.clone().arrayBuffer()) === M.f[p]) await c.put(key(p, M), copy); return r;
}
// a new version is live: its list is all that is needed, unchanged files stay
const renew = v => (renewing ||= (async () => {
  const r = await fetch(LIST, { cache: 'no-store' }); if (!r.ok) return; const N = await r.clone().json(); if (N.off) return quit(); if (v && N.v !== v) return;
  await (await box()).put(LIST, r); L = N;
})().finally(() => { renewing = null; }));
async function page(req) {
  const M = await list(), live = fetch('/version.txt', { cache: 'no-store' }).then(r => (r.ok ? r.text() : '')).then(t => t.trim()).catch(() => ''), v = await Promise.race([live, wait(M ? 900 : 4000).then(() => '')]);
  if (v && (!M || M.v !== v)) await Promise.race([renew(v).catch(() => {}), wait(3000)]);
  if (L && (!v || L.v === v)) { try { const r = await take('/', L); if (r.ok) return r; } catch (e) { /* the server then */ } } return fetch(req);
}
// the rest of the site, quietly, and away with files no version uses any more
async function fill() {
  const M = await list(); if (!M) return; const c = await box(), have = new Set(), want = new Set([LIST, ...Object.keys(M.f).map(p => key(p, M))]);
  for (const k of await c.keys()) { const u = new URL(k.url), s = u.pathname + u.search; if (want.has(s)) have.add(s); else await c.delete(k); }
  for (const p of M.core) if (M === L && !have.has(key(p, M))) await take(p, M).catch(() => {});
}
async function quit() { await caches.delete(BOX); await registration.unregister(); } // "off" in files.json switches all of this off again

addEventListener('install', e => e.waitUntil(renew().catch(() => {}).then(() => skipWaiting())));
addEventListener('activate', e => e.waitUntil(clients.claim()));
addEventListener('message', e => { if (e.data === 'fill') e.waitUntil(fill().catch(() => {})); });
addEventListener('fetch', e => {
  const q = e.request, u = new URL(q.url), p = u.pathname; if (q.method !== 'GET' || u.origin !== location.origin) return;
  if (q.mode === 'navigate') { if (APP.test(p)) e.respondWith(page(q).catch(() => fetch(q))); return; }
  if (p === '/made/hold.css') { e.respondWith(wait(400).then(() => new Response('', { headers: { 'content-type': 'text/css' } }))); return; }
  if (p.startsWith('/made/')) { e.respondWith(caches.open('hypechess-made').then(c => c.match(p)).then(r => r || new Response('', { status: 404 }))); return; } // your own board, drawn earlier (js/skin.js)
  if (KEPT.test(p)) e.respondWith(list().then(M => (M && M.f[p] ? take(p, M) : fetch(q))).catch(() => fetch(q)));
});
