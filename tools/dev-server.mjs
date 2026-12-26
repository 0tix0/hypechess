// Hypechess local dev server (AGPL-3.0-or-later): serves site/ on http://localhost:8810 and forwards /api to
// the API running locally with: cd worker && npx wrangler dev --local --port 8787   (WebSockets included)
import http from 'node:http'; import net from 'node:net'; import fs from 'node:fs'; import path from 'node:path'; import { fileURLToPath } from 'node:url';
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../site'), TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.json': 'application/json', '.mp3': 'audio/mpeg', '.wasm': 'application/wasm', '.png': 'image/png', '.mjs': 'text/javascript', '.onnx': 'application/octet-stream', '.jpg': 'image/jpeg' };
// app addresses come from site/_redirects, as on Cloudflare: one that is missing there answers 404 here too
const listed = u => { const p = decodeURIComponent(u).replace(/(.)\/$/, '$1'); return fs.readFileSync(path.join(ROOT, '_redirects'), 'utf8').split('\n').some(l => { const [a, , c] = l.trim().split(/\s+/); return a && a[0] === '/' && c === '200' && (a.endsWith('/*') ? p.startsWith(a.slice(0, -1)) || p === a.slice(0, -2) : p === a); }); };
const srv = http.createServer((req, res) => {
  if (req.url.startsWith('/api/')) {
    const p = http.request({ host: '127.0.0.1', port: 8787, path: req.url, method: req.method, headers: { ...req.headers, host: 'localhost:8787' } }, r => { res.writeHead(r.statusCode, r.headers); r.pipe(res); });
    req.pipe(p); p.on('error', e => { res.writeHead(502); res.end(String(e)); }); return;
  }
  let f = path.join(ROOT, decodeURIComponent(req.url.split('?')[0])); if (f.endsWith('/')) f += 'index.html';
  // like Cloudflare Pages: /privacy → privacy.html, /learn → learn/index.html, app pages (no extension) → index.html
  const tries = [f, f + '.html', path.join(f, 'index.html')]; if (listed(req.url.split('?')[0])) tries.push(path.join(ROOT, 'index.html'));
  f = tries.find(x => { try { return fs.statSync(x).isFile(); } catch (e) { return false; } }) || f;
  fs.readFile(f, (e, d) => { if (e) { res.writeHead(404, { 'content-type': 'text/html' }); return res.end(path.extname(f) ? '' : fs.readFileSync(path.join(ROOT, '404.html'))); } res.writeHead(200, { 'content-type': TYPES[path.extname(f)] || 'application/octet-stream' }); res.end(d); });
});
srv.on('upgrade', (req, sock, head) => {
  const up = net.connect(8787, '127.0.0.1', () => {
    up.write(`${req.method} ${req.url} HTTP/1.1\r\n` + Object.entries({ ...req.headers, host: 'localhost:8787' }).map(([k, v]) => `${k}: ${v}`).join('\r\n') + '\r\n\r\n'); up.write(head);
    sock.pipe(up).pipe(sock);
  });
  up.on('error', () => sock.destroy()); sock.on('error', () => up.destroy()); // a closed tab must not take the server down
});
srv.listen(8810, () => console.log('proxy on 8810'));
