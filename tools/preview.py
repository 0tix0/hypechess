#!/usr/bin/env python3
"""Hypechess: see your own copy of the site while you change it (AGPL-3.0-or-later).

Opens http://localhost:8800 with the files of this folder. Save a file and the page follows by itself.
Accounts, games and everything stored come from the real server, so you can sign in and play here too.
Needs only Python. In VS Code: Ctrl+Shift+B, "See the site". Stop it with Ctrl+C or by closing the terminal.
"""
import http.client, http.server, json, mimetypes, os, posixpath, socket, ssl, sys, threading, time, urllib.parse, webbrowser

ROOT = os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), 'site')
LIVE, PORT = 'hypechess.pro', int(os.environ.get('PORT', 8800))
for ext, t in {'.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.json': 'application/json', '.woff2': 'font/woff2', '.webp': 'image/webp', '.wasm': 'application/wasm', '.mp3': 'audio/mpeg', '.html': 'text/html', '.txt': 'text/plain'}.items():
    mimetypes.add_type(t, ext)
# this runs in the page: ask what changed, swap a style sheet in place, load everything else again
FOLLOW = """<script>(async()=>{let t=0;for(;;){try{const r=await(await fetch('/__changed?t='+t,{cache:'no-store'})).json();if(t&&r.files.length){if(r.files.every(f=>f.endsWith('.css'))){document.querySelectorAll('link[rel=stylesheet]').forEach(l=>{const n=l.cloneNode();n.href=l.href.split('?')[0]+'?'+Date.now();n.onload=()=>l.remove();l.after(n)})}else{location.reload();return}}t=r.t}catch(e){await new Promise(r=>setTimeout(r,1500))}}})()</script>"""


def app_page(path):  # the addresses of the app, as listed for Cloudflare in site/_redirects
    with open(os.path.join(ROOT, '_redirects'), encoding='utf-8') as f:
        for line in f:
            p = line.split()
            if len(p) >= 3 and p[0].startswith('/') and p[2] == '200' and (p[0] == path or (p[0].endswith('*') and path.startswith(p[0][:-1]))):
                return True
    return False


def newest(since):
    out, top = [], since
    for d, dirs, files in os.walk(ROOT):
        dirs[:] = [x for x in dirs if x not in ('data', 'piece', 'sound', 'clones')]
        for n in files:
            try:
                m = os.path.getmtime(os.path.join(d, n))
            except OSError:
                continue
            if m > since:
                out.append(n)
                top = max(top, m)
    return top, out


class Page(http.server.BaseHTTPRequestHandler):
    protocol_version = 'HTTP/1.1'

    def log_message(self, *a):
        pass

    def reply(self, code, kind, data, extra=()):
        self.send_response(code)
        self.send_header('Content-Type', kind)
        self.send_header('Content-Length', str(len(data)))
        self.send_header('Cache-Control', 'no-store')
        for k, v in extra:
            self.send_header(k, v)
        self.end_headers()
        if self.command != 'HEAD':
            self.wfile.write(data)

    # ---- the real server answers for accounts, games and everything stored ----
    def ask_server(self):
        n = int(self.headers.get('Content-Length') or 0)
        body = self.rfile.read(n) if n else None
        if self.path.startswith('/api/visit'):  # your own preview is not a visit
            return self.reply(200, 'application/json', b'{"ok":true}')
        if (self.headers.get('Upgrade') or '').lower() == 'websocket':
            return self.tunnel()
        head = {k: v for k, v in self.headers.items() if k.lower() not in ('host', 'origin', 'referer', 'connection', 'accept-encoding', 'content-length')}
        head.update({'Host': LIVE, 'Origin': 'https://' + LIVE})
        try:
            c = http.client.HTTPSConnection(LIVE, timeout=25)
            c.request(self.command, self.path, body, head)
            r = c.getresponse()
            data = r.read()
            keep = [(k, v) for k, v in r.getheaders() if k.lower() in ('set-cookie', 'location', 'retry-after')]
            self.reply(r.status, r.getheader('Content-Type') or 'application/json', data, keep)
        except (OSError, http.client.HTTPException):
            self.reply(502, 'application/json', json.dumps({'error': 'The server does not answer. Is the internet on?'}).encode())

    def tunnel(self):  # live games
        try:
            up = ssl.create_default_context().wrap_socket(socket.create_connection((LIVE, 443), 15), server_hostname=LIVE)
        except OSError:
            return self.reply(502, 'text/plain', b'')
        head = [f'GET {self.path} HTTP/1.1', f'Host: {LIVE}', f'Origin: https://{LIVE}'] + [f'{k}: {v}' for k, v in self.headers.items() if k.lower() not in ('host', 'origin')]
        up.sendall(('\r\n'.join(head) + '\r\n\r\n').encode())
        up.settimeout(None)

        def pipe(a, b):
            try:
                while True:
                    d = a.recv(65536)
                    if not d:
                        break
                    b.sendall(d)
            except OSError:
                pass
            for s in (a, b):
                try:
                    s.shutdown(socket.SHUT_RDWR)
                except OSError:
                    pass
        t = threading.Thread(target=pipe, args=(up, self.connection), daemon=True)
        t.start()
        pipe(self.connection, up)
        t.join(2)
        self.close_connection = True

    # ---- your files ----
    def do_GET(self):
        url = urllib.parse.urlsplit(self.path)
        path = posixpath.normpath(urllib.parse.unquote(url.path))
        if self.path.startswith('/api/'):
            return self.ask_server()
        if path == '/__changed':
            t, end = float(urllib.parse.parse_qs(url.query).get('t', ['0'])[0]), time.time() + 25
            while True:
                top, files = newest(t)
                if not t or files or time.time() > end:
                    return self.reply(200, 'application/json', json.dumps({'t': top, 'files': files if t else []}).encode())
                time.sleep(.4)
        if path == '/files.json':  # the site's store of files on the device stays off here
            return self.reply(200, 'application/json', b'{"off":true}')
        base = os.path.join(ROOT, *[p for p in path.split('/') if p and p != '..'])
        for f in (base, base + '.html', os.path.join(base, 'index.html')):
            if os.path.isfile(f):
                break
        else:
            f = os.path.join(ROOT, 'index.html') if path == '/' or app_page(path) else None
        if not f:
            return self.reply(404, 'text/plain; charset=utf-8', b'Not here')
        with open(f, 'rb') as fh:
            data = fh.read()
        kind = mimetypes.guess_type(f)[0] or 'application/octet-stream'
        if kind == 'text/html':
            data = data.replace(b'</body>', FOLLOW.encode() + b'</body>') if b'</body>' in data else data + FOLLOW.encode()
        self.reply(200, kind + ('; charset=utf-8' if kind.startswith('text/') else ''), data)

    do_HEAD = do_GET

    def do_POST(self):
        self.ask_server()


class Server(http.server.ThreadingHTTPServer):
    daemon_threads = True

    def handle_error(self, request, client_address):
        pass  # a tab that was closed


if __name__ == '__main__':
    try:
        s = Server(('127.0.0.1', PORT), Page)
    except OSError:
        print(f'It is already running: http://localhost:{PORT}')
        webbrowser.open(f'http://localhost:{PORT}')
        sys.exit(0)
    print(f'Your copy of the site: http://localhost:{PORT}\nSave a file and the page follows. Ctrl+C stops it.', flush=True)
    if '--quiet' not in sys.argv:
        threading.Timer(.6, webbrowser.open, (f'http://localhost:{PORT}',)).start()
    try:
        s.serve_forever()
    except KeyboardInterrupt:
        print('Stopped.')
