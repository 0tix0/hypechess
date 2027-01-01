// hypechess — the site on http://localhost:8810 as Cloudflare would serve it, and /api from your own computer (AGPL-3.0-or-later)
// Run node tools/local-api.mjs next to it: the real server with an empty database in memory. An account named "boss" is the owner there
import http from 'node:http'; import fs from 'node:fs'; import path from 'node:path'; import { fileURLToPath } from 'node:url';
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../site'), TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.json': 'application/json', '.mp3': 'audio/mpeg', '.wasm': 'application/wasm', '.png': 'image/png', '.mjs': 'text/javascript', '.onnx': 'application/octet-stream', '.jpg': 'image/jpeg' };
// app addresses come from site/_redirects, as on Cloudflare: one that is missing there answers 404 here too
const moved = u => { const p = decodeURIComponent(u); for (const l of fs.readFileSync(path.join(ROOT, '_redirects'), 'utf8').split('\n')) { const [a, to, c] = l.trim().split(/\s+/); if (c !== '301' || !a || a[0] !== '/') continue; if (a.endsWith('/*') ? p.startsWith(a.slice(0, -1)) : p === a) return to.replace(':splat', encodeURI(p.slice(a.length - 1))); } };
const listed = u => { const p = decodeURIComponent(u).replace(/(.)\/$/, '$1'); return fs.readFileSync(path.join(ROOT, '_redirects'), 'utf8').split('\n').some(l => { const [a, , c] = l.trim().split(/\s+/); return a && a[0] === '/' && c === '200' && (a.endsWith('/*') ? p.startsWith(a.slice(0, -1)) || p === a.slice(0, -2) : p === a); }); };
const srv = http.createServer((req, res) => {
  if (req.url.startsWith('/api/')) {
    const p = http.request({ host: '127.0.0.1', port: 8787, path: req.url, method: req.method, headers: { ...req.headers, host: 'localhost:8787' } }, r => { res.writeHead(r.statusCode, r.headers); r.pipe(res); });
    req.pipe(p); p.on('error', e => { res.writeHead(502); res.end(String(e)); }); return;
  }
  const at = req.url.split('?')[0], to = listed(at) ? '' : moved(at); if (to) { res.writeHead(301, { location: to }); return res.end(); }
  let f = path.join(ROOT, decodeURIComponent(at)); if (f.endsWith('/')) f += 'index.html';
  // like Cloudflare Pages: /privacy → privacy.html, app pages (no extension) → index.html
  const tries = [f, f + '.html', path.join(f, 'index.html')]; if (listed(req.url.split('?')[0])) tries.push(path.join(ROOT, 'index.html'));
  f = tries.find(x => { try { return fs.statSync(x).isFile(); } catch (e) { return false; } }) || f;
  fs.readFile(f, (e, d) => { if (e) { res.writeHead(404, { 'content-type': 'text/html' }); return res.end(path.extname(f) ? '' : fs.readFileSync(path.join(ROOT, '404.html'))); } res.writeHead(200, { 'cross-origin-opener-policy': 'same-origin', 'cross-origin-embedder-policy': 'credentialless', 'cache-control': 'no-cache', 'content-type': TYPES[path.extname(f)] || 'application/octet-stream' }); res.end(d); });
});
srv.listen(8810, () => console.log('http://localhost:8810'));
