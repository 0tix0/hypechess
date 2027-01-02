// hypechess — run before every publish (GitHub does it by itself, .github/workflows/publish.yml) (AGPL-3.0-or-later)
//  1. copies of index.html for shared links and search engines, each with its own title and words (site/p)
//  2. the addresses of the app and where old addresses lead now (site/_redirects)
//  3. privacy, terms and "page not found" as plain pages, from content/pages
//  4. a fingerprint for every file (site/files.json), which site/sw.js uses to keep files on the device
import fs from 'node:fs'; import path from 'node:path'; import crypto from 'node:crypto'; import { fileURLToPath } from 'node:url';
const HERE = path.dirname(fileURLToPath(import.meta.url)), ROOT = path.resolve(HERE, '../site'), URL_ = 'https://hypechess.pro';
const read = p => fs.readFileSync(path.join(ROOT, p)), text = p => read(p).toString('utf8').replace(/\r\n/g, '\n'), hash = b => crypto.createHash('sha256').update(b).digest('hex').slice(0, 12);
// Helpers that run beside the page only start when they carry the rules in _headers, and the server keeps handing out an unchanged file with the
// rules of the day it was stored. So each helper names the rules it goes with: new rules make a new file
for (const p of ['js/brain/clone-build-worker.js', 'js/brain/flash-worker.js', 'js/brain/hype-worker.js']) { const was = text(p), now = was.replace(/\r?\n\/\/ rules [0-9a-f]+\s*$/, '').trimEnd() + '\n// rules ' + hash(text('_headers').replace(/\r/g, '')) + '\n'; if (now !== was.replace(/\r/g, '')) fs.writeFileSync(path.join(ROOT, p), now); }
const walk = d => (fs.existsSync(path.join(ROOT, d)) ? fs.readdirSync(path.join(ROOT, d), { withFileTypes: true }).flatMap(e => (e.isDirectory() ? walk(d + '/' + e.name) : [d + '/' + e.name])) : []);
const save = (p, s) => { const f = path.join(ROOT, p); if (!fs.existsSync(f) || text(p) !== s) { fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, s); } };
const esc = t => t.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;'), put = (s, from, to) => { if (!from.test(s)) throw new Error('index.html has changed: ' + from); return s.replace(from, () => to); };

// ---------- the first page load is told which files it will need, so they are fetched together ----------
const deps = p => [...text(p).matchAll(/(?:^|\n|;)\s*(?:import|export)\s*(?:[^'"();]*?\sfrom\s*)?['"](\.[^'"]+)['"]/g)].map(m => path.posix.join(path.posix.dirname(p), m[1]));
const all = (p, seen = new Set()) => { if (!seen.has(p)) { seen.add(p); for (const d of deps(p)) all(d, seen); } return seen; }, core = [...all('/js/app.js')];
save('index.html', put(text('index.html'), /<!--core-->[^]*?<!--end-->/, `<!--core-->${core.map(p => `<link rel="modulepreload" href="${p}">`).join('')}<!--end-->`));
const base = text('index.html');

// ---------- pages with their own words, and the app's own screens, where a search engine finds nothing to read ----------
const CARDS = {
  chair: ['Sit in the chair of a real chess game', 'Take over any chess.com or Lichess game at any move, with the real position and the real clocks, and finish it against a clone of the player who sat there.'],
  train: ['Mouse speed trainer for bullet chess', 'Make the marked move, as many as you can in thirty seconds. The moves come from real bullet games. Free, no account needed.'],
  analysis: ['Chess preparation and analysis', 'Over a million tournament games, master games, opening book, opponent reports, game review and the newest Stockfish. Free, no account needed.'],
  about: ['About Hypechess', 'Free and open source. How the clones work, who makes it, and the licence of everything it is built with.'],
};
const head = (t, d, at) => { let s = base; for (const [from, to] of [[/<title>[^<]*<\/title>/, `<title>${esc(t)} - Hypechess</title>`], [/<meta name="description" content="[^"]*">/, `<meta name="description" content="${esc(d)}">`], [/<link rel="canonical" href="[^"]*">/, at ? `<link rel="canonical" href="${URL_}/${at}">` : '<meta name="robots" content="noindex">'], [/<meta property="og:title" content="[^"]*">/, `<meta property="og:title" content="${esc(t)}">`], [/<meta property="og:description" content="[^"]*">/, `<meta property="og:description" content="${esc(d)}">`], [/<meta property="og:url" content="[^"]*">/, `<meta property="og:url" content="${URL_}/${at}">`]]) s = put(s, from, to); return s; };
for (const p of walk('/p')) if (!p.endsWith('/screen.html') && !Object.hasOwn(CARDS, path.basename(p, '.html'))) fs.rmSync(path.join(ROOT, p));
for (const [k, [t, d]] of Object.entries(CARDS)) save(`p/${k}.html`, head(t, d, k));
save('p/screen.html', put(base, /<link rel="canonical" href="[^"]*">/, '<meta name="robots" content="noindex">'));

// ---------- addresses ----------
const app = text('js/app.js'), ROUTES = [...app.slice(app.indexOf('const ROUTES = {'), app.indexOf('\n};', app.indexOf('const ROUTES = {'))).matchAll(/^\s*'([^']+)':/gm)].map(m => m[1]), LEGACY = new Function(`return {${app.match(/const LEGACY = \{([^]*?)\};/)[1]}}`)();
const GONE = ['learn', 'rules', 'research', 'film', 'ar'], line = (a, b, c) => `${a.padEnd(20)} ${b.padEnd(18)} ${c}\n`, rules = []; // GONE: pages that were files, not part of the app
for (const k of ROUTES) { rules.push(k === 'clone' ? line('/clone', '/', 301) : line('/' + k, Object.hasOwn(CARDS, k) ? '/p/' + k : '/p/screen', 200)); if (k !== 'about') rules.push(line(`/${k}/*`, '/p/screen', 200)); }
rules.push(line('/review/cc/*', '/analysis/:splat', 301)); for (const [k, to] of [...Object.entries(LEGACY).filter(([k]) => k !== 'review/cc'), ...GONE.map(k => [k, ''])]) rules.push(line('/' + k, '/' + to, 301), line(`/${k}/*`, '/' + to, 301));
save('_redirects', `# Written by tools/files.mjs from the list of pages in js/app.js. 200: the app opens and the address stays. 301: an address of an older version\n${rules.join('')}`);

// ---------- plain pages: the same bar and footer as the app, and the text ----------
const inline = t => esc(t).replace(/&quot;/g, '"').replace(/\*\*([^*]+)\*\*/g, '<b>$1</b>').replace(/\*([^*]+)\*/g, '<i>$1</i>').replace(/\[([^\]]+)\]\(([^)]+)\)/g, '<a href="$2">$1</a>');
const md = s => s.trim().split(/\n\s*\n/).map(b => (/^#+ /.test(b) ? `<h2>${inline(b.replace(/^#+ /, ''))}</h2>` : /^- /.test(b) ? `<ul>\n${b.split(/\n(?=- )/).map(l => `<li>${inline(l.slice(2).replace(/\s*\n\s*/g, ' '))}</li>`).join('\n')}\n</ul>` : `<p>${inline(b.replace(/\n/g, ' '))}</p>`)).join('\n');
const plain = (s, body) => put(put(put(s, /\n<!--core-->[^]*?<!--end-->/, ''), /\n<script type="module"[^\n]*/, ''), /<main id="main">[^]*?<\/main>/, `<main id="main"><div class="box text">\n${body}\n</div></main>`);
for (const k of ['privacy', 'terms']) { const raw = fs.readFileSync(path.join(HERE, `../content/pages/${k}.md`), 'utf8').replace(/\r\n/g, '\n'), cut = raw.indexOf('\n\n'), H = Object.fromEntries(raw.slice(0, cut).split('\n').map(l => l.split(/:\s*(.*)/s).slice(0, 2))); save(`${k}.html`, plain(head(H.title, H.description, k), `<h1>${esc(H.title)}</h1>\n${md(raw.slice(cut))}`)); }
save('404.html', plain(head('Page not found', 'There is nothing at this address.', ''), '<h1>Page not found</h1>\n<p>There is nothing at this address.</p>\n<p><a href="/">Go to the front page</a></p>'));

// ---------- the list ----------
const f = { '/': hash(text('index.html')), '/data/moves.json': hash(text('data/moves.json')) }; for (const d of ['js', 'css', 'font', 'img', 'piece', 'sound', 'vendor/lib']) for (const p of walk('/' + d)) if (!/\.(txt|md|json)$/i.test(p) && !/permission/i.test(p)) f[p] = hash(/\.(js|css|svg)$/.test(p) ? text(p) : read(p)); // text(): Windows keeps other line ends on disk than the site serves
const keep = Object.keys(f).filter(p => (p.startsWith('/js/') && p !== '/js/views/admin.js') || p.startsWith('/css/') || p.startsWith('/vendor/lib/chess') || p.startsWith('/piece/cburnett/') || ['/', '/data/moves.json', '/font/noto-latin.woff2', '/font/archivo-latin.woff2', '/img/logo.svg'].includes(p));
fs.writeFileSync(path.join(ROOT, 'files.json'), JSON.stringify({ v: text('version.txt').trim(), s: hash(text('_headers')).slice(0, 6), core: keep, f }));
// every address of the app has to be known to sw.js, or it would open from the server only
const APP = new RegExp(text('sw.js').match(/const APP = \/(.*)\/;/)[1]), lost = ROUTES.filter(k => !APP.test('/' + k)); if (lost.length) { console.error('sw.js does not know: ' + lost.join(' ')); process.exit(1); }
console.log(`${Object.keys(f).length} files, ${core.length} for every page, ${keep.length} kept from the start`);
