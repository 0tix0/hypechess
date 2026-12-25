// Hypechess — run before every publish: names each file of the site with a fingerprint (site/files.json, used by site/sw.js),
// and tells the first page load which files it will need, so they are fetched together instead of one after the other (AGPL-3.0-or-later)
import fs from 'node:fs'; import path from 'node:path'; import crypto from 'node:crypto'; import { fileURLToPath } from 'node:url';
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../site'), read = p => fs.readFileSync(path.join(ROOT, p)), text = p => read(p).toString('utf8'), hash = b => crypto.createHash('sha256').update(b).digest('hex').slice(0, 12);
const walk = d => fs.readdirSync(path.join(ROOT, d), { withFileTypes: true }).flatMap(e => (e.isDirectory() ? walk(d + '/' + e.name) : [d + '/' + e.name]));
const save = (p, s) => { if (text(p) !== s) fs.writeFileSync(path.join(ROOT, p), s); };

// ---------- which files a page needs: everything it imports, and everything that imports ----------
const code = new Map(), deps = p => { if (!code.has(p)) code.set(p, [...text(p).matchAll(/(?:^|\n|;)\s*(?:import|export)\s*(?:[^'"();]*?\sfrom\s*)?['"](\.[^'"]+)['"]/g)].map(m => path.posix.join(path.posix.dirname(p), m[1]))); return code.get(p); };
const all = (p, seen = new Set()) => { if (seen.has(p)) return seen; seen.add(p); for (const d of deps(p)) all(d, seen); return seen; };
const core = [...all('/js/boot.js')], own = v => [...all(`/js/views/${v}.js`)].filter(p => !core.includes(p));
const VIEWS = { '': 'lobby', play: 'lobby', train: 'train', modes: 'modes', clone: 'clone', analysis: 'home', puzzles: 'puzzles', blunders: 'blunders', profile: 'user', member: 'user', settings: 'settings', review: 'review', about: 'about', login: 'login', signup: 'login', admin: 'admin', friend: 'friend' };
const need = Object.fromEntries([...new Set(Object.values(VIEWS))].map(v => [v, own(v).map(p => p.slice(4, -3))]));
save('js/host.js', text('js/host.js').replace(/\/\*need\*\/[^]*?\/\*end\*\//, `/*need*/${JSON.stringify([VIEWS, need])}/*end*/`));
save('index.html', text('index.html').replace(/<!--core-->[^]*?<!--end-->/, `<!--core-->${core.map(p => `<link rel="modulepreload" href="${p}">`).join('')}<!--end-->`));

// ---------- the list ----------
const f = { '/': hash(read('index.html')) }; for (const d of ['js', 'css', 'font', 'img', 'piece', 'sound', 'texture', 'board', 'flair']) for (const p of walk('/' + d)) if (!/\.(txt|md|json)$/i.test(p) && !p.startsWith('/img/flags/')) f[p] = hash(read(p));
const keep = Object.keys(f).filter(p => (p.startsWith('/js/') && p !== '/js/views/admin.js' && !p.startsWith('/js/admin/')) || (p.startsWith('/css/') && p !== '/css/admin.css') || ['/', '/font/noto-latin.woff2', '/img/logo.svg', '/img/nopic.svg'].includes(p));
fs.writeFileSync(path.join(ROOT, 'files.json'), JSON.stringify({ v: text('version.txt').trim(), s: hash(read('_headers')).slice(0, 6), core: keep, f }));
// every address of the app has to be known to sw.js, or it would open from the server only
const APP = new RegExp(text('sw.js').match(/const APP = \/(.*)\/;/)[1]), lost = text('_redirects').split('\n').map(l => l.trim().split(/\s+/)).filter(l => l[0] && l[0][0] === '/' && l[2] === '200' && !APP.test(l[0].replace('*', 'x')));
if (lost.length) { console.error('sw.js does not know: ' + lost.map(l => l[0]).join(' ')); process.exit(1); }
console.log(`${Object.keys(f).length} files, ${core.length} for every page, ${keep.length} kept from the start`);
