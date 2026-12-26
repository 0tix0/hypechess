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
const VIEWS = { '': 'front', play: 'lobby', train: 'train', modes: 'modes', daily: 'daily', party: 'party', w: 'watch', friday: 'friday', clone: 'clone', duel: 'duel', cup: 'cup', analysis: 'board', puzzles: 'puzzles', blunders: 'blunders', profile: 'user', member: 'user', settings: 'settings', review: 'review', about: 'about', new: 'new', login: 'login', signup: 'login', admin: 'admin', friend: 'friend' };
const need = Object.fromEntries([...new Set(Object.values(VIEWS))].map(v => [v, own(v).map(p => p.slice(4, -3))]));
save('js/host.js', text('js/host.js').replace(/\/\*need\*\/[^]*?\/\*end\*\//, `/*need*/${JSON.stringify([VIEWS, need])}/*end*/`));
save('index.html', text('index.html').replace(/<!--core-->[^]*?<!--end-->/, `<!--core-->${core.map(p => `<link rel="modulepreload" href="${p}">`).join('')}<!--end-->`));

// ---------- what a shared link and a search engine see of a page: its own title, words and picture ----------
// site/p/*.html are copies of index.html that only differ in that; site/_redirects sends each address to its copy
const FREE = 'Free, no account needed.', modes = [...text('js/shared/room.js').matchAll(/^  '([\w-]+)': \{ name: '([^']+)', line: '([^']+)'(.*)$/gm)].filter(m => !/race:/.test(m[4])), CARDS = [ // address, file, title, words, picture
  ['/train/points', 'points', 'What costs you rating points in your own games', `Type your chess.com or Lichess name. Your habits next to players you want to beat, each with its price in rating points. ${FREE}`, ''],
  ['/train/*', 'train', '', '', ''], ['/clone/*', 'clone', '', '', ''],
  ['/train', 'train', 'Train on your own chess mistakes', `Type your chess.com or Lichess name. Then moments from your own games, one after another. In half of them you went wrong, and you are not told which. ${FREE}`, 'train'],
  ['/clone', 'clone', 'Play a clone of anyone on chess.com or Lichess', `Type a name and play a computer with their openings, their speed and their mistakes. A friend, a rival, or yourself. ${FREE}`, 'clone'],
  ['/cup', 'cup', 'The clone cup: eight clones, one winner', `Pick a clone of a famous player and lead it through three rounds. If it gets into trouble, you take over. ${FREE}`, 'clone'],
  ['/duel', 'duel', 'Clone duel: two famous players, who wins?', `Two computer players made from the public games of famous players meet at the board. Say who wins, watch, and take over for either of them at any moment. ${FREE}`, 'clone'], ['/duel/*', 'duel', '', '', ''],
  ['/daily', 'daily', 'Find the traitor: a new chess game every day', `One of your pieces works for the other side, all the others play well. Watch the moves and find it. Three guesses, a new game every day. ${FREE}`, 'daily'], ['/daily/*', 'daily', '', '', ''],
  ['/party', 'party', 'Open a chess party: one link for everybody', `For friends, a club, a class or a stream. People get their next game by themselves, and a table keeps score. ${FREE}`, 'party'], ['/party/*', 'invite-party', 'You are invited to a chess party', 'Open the link, type a name and play. You get your next game by itself, and a table keeps score. No account needed.', 'party'],
  ['/friday', 'friday', 'Traitor Friday: one hour of Traitor every week', `Every Friday at 18:00 UTC. You play again and again, against whoever is free, and the best one is the champion of the week. ${FREE}`, 'friday'],
  ['/play', 'play', 'Play fast chess against five characters', `The Pawn is new here, the Rook goes straight ahead, the King trusts nobody. 15 seconds to 3 minutes, from easy to very hard, or a friend with a link. ${FREE}`, ''],
  ['/puzzles', 'puzzles', 'Chess puzzles picked for your level', `Puzzles from real games, one after another, at your level. ${FREE}`, ''],
  ['/analysis', 'analysis', 'Free chess analysis board and game review', `Stockfish on every move: the evaluation, the best lines, and every mistake in your chess.com and Lichess games. As often as you like. ${FREE}`, ''],
  ['/blunders', 'blunders', 'Your blunders, one by one, until you find the right move', `Taken from your own chess.com or Lichess games. ${FREE}`, 'train'],
  ['/about', 'about', 'About Hypechess', 'A free chess site where one of their pieces works for you: who makes it, what you can count on, how the clones and the trainer work, and where the numbers come from.', ''],
  ['/new', 'new', 'What’s new on Hypechess', 'New modes, new pages and everything else that changed lately, by day.', ''],
  ['/friend/*', 'invite', 'You are invited to a game of chess', 'Open the link and play. No account needed.', 'friend'],
  ...modes.flatMap(([, k, name, line]) => [[`/modes/${k}`, k, `${name}: chess with a twist`, `${line} Against a friend, the computer or anyone. ${FREE}`, k], [`/modes/${k}/*`, 'invite-' + k, `You are invited to a game of ${name}`, `${line} Open the link and play, no account needed.`, k]]),
  ...modes.filter(m => /^(traitor|level-up)$/.test(m[1])).map(([, k, name, line]) => [`/w/${k}/*`, 'watch-' + k, `Watch this game of ${name}`, `${line} See how it ended, then play it yourself. ${FREE}`, k]),
  ['/modes', 'modes', 'Seven opponents, one of their pieces works for you', `Traitor, Level up and No turns: chess with one thing changed. Beat the Pawn, meet the Rook, and find out who is last. Or play a friend with a link. ${FREE}`, 'traitor'],
];
// Google's rule for its ad code: not on pages with little text of our own. So it is on the front page, About and the research, and on nothing else
const noAds = s => s.replace(/\s*<script async src="https:\/\/pagead2\.googlesyndication\.com[^]*?<\/script>/, '');
// the app's own screens: nothing to read there for a search engine
const SCREENS = ['/login', '/login/*', '/signup', '/forgot', '/recover', '/reset', '/reset/*', '/settings', '/settings/*', '/profile', '/admin', '/admin/*', '/play/*', '/analysis/*', '/puzzles/*', '/blunders/*', '/review', '/review/*', '/game/*', '/member', '/member/*', '/u/*', '/friend', '/w'];
{ for (const p of walk('/p')) fs.rmSync(path.join(ROOT, p)); const base = text('index.html'), esc = t => t.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;'), put = (s, from, to) => { if (!from.test(s)) throw new Error('index.html has changed: ' + from); return s.replace(from, () => to); }; fs.mkdirSync(path.join(ROOT, 'p'), { recursive: true });
  for (const [at, file, title, words, pic] of CARDS) { if (!title) continue; const t = esc(title), d = esc(words), u = 'https://hypechess.pro' + at.replace('/*', ''); if (pic && !fs.existsSync(path.join(ROOT, `img/og/${pic}.jpg`))) throw new Error('no picture for ' + at); let s = base;
    s = put(s, /<title>[^<]*<\/title>/, `<title>${t} · Hypechess</title>`); s = put(s, /<meta name="description" content="[^"]*">/, `<meta name="description" content="${d}">`); s = put(s, /<link rel="canonical" href="[^"]*">/, `<link rel="canonical" href="${u}">`); s = put(s, /<meta property="og:title" content="[^"]*">/, `<meta property="og:title" content="${t}">`);
    s = put(s, /<meta property="og:description" content="[^"]*">/, `<meta property="og:description" content="${d}">`); s = put(s, /<meta property="og:url" content="[^"]*">/, `<meta property="og:url" content="${u}">`); if (pic) s = put(s, /\/img\/og\.jpg\?v=\d+/, `/img/og/${pic}.jpg?v=8`); s = put(s, /<h1>[^<]*<\/h1>\n<p>[^<]*<\/p>/, `<h1>${t}</h1>\n<p>${d}</p>`);
    fs.writeFileSync(path.join(ROOT, `p/${file}.html`), file === 'about' ? s : noAds(s)); }
  fs.writeFileSync(path.join(ROOT, 'p/screen.html'), put(noAds(base), /<link rel="canonical" href="[^"]*">/, '<meta name="robots" content="noindex">'));
  save('_redirects', text('_redirects').replace(/# --- previews[^]*?# --- end\n/, '').replace(/^(#.*\n)?/, a => a + `# --- previews: written by tools/files.mjs\n${[...CARDS, ...SCREENS.map(at => [at, 'screen'])].map(([at, f]) => `${at.padEnd(26)} /p/${f}  200\n`).join('')}# --- end\n`)); }

// ---------- guides, privacy, terms and "not found" are plain pages, with the same menu, footer and styles as the app ----------
{ const base = text('index.html'), get = r => { const m = base.match(r); if (!m) throw new Error('index.html has changed: ' + r); return m[0]; }, head = get(/<header id="top">[^]*?<\/header>/).replace(/ class="active"/g, ''), foot = get(/<footer id="foot">[^]*?<\/footer>/), css = get(/<link rel="stylesheet" href="\/css\/app\.css[^]*?ui\.css\?v=\d+">/), icons = get(/<link rel="icon" href="\/favicon\.ico[^\n]*/);
  for (const p of ['/404.html', '/privacy.html', '/terms.html', '/film.html', '/ar.html', ...walk('/learn'), ...walk('/rules'), ...walk('/research')].filter(p => p.endsWith('.html'))) save(p, (p.startsWith('/research/') ? x => x : noAds)(text(p)).replace(/<html[^>]*>/, `<html lang="${p === '/ar.html' ? 'ar' : 'en'}" data-theme="dark" data-page="plain">`).replace(/<body class="(static|plain)">/, '<body class="plain">').replace(/<link rel="icon" href="\/favicon\.ico[^\n]*/, () => icons).replace(/<header id="top">[^]*?<\/header>/, () => head).replace(/<footer id="foot">[^]*?<\/footer>/, () => foot).replace(/<link rel="stylesheet" href="\/css\/app\.css[^>]*>(\s*<link rel="stylesheet" href="\/css\/(themes|ui)\.css[^>]*>)*/, () => css)); }

// ---------- the list ----------
const f = { '/': hash(read('index.html')) }; for (const d of ['js', 'css', 'font', 'img', 'piece', 'sound', 'texture', 'board', 'flair']) for (const p of walk('/' + d)) if (!/\.(txt|md|json)$/i.test(p) && !p.startsWith('/img/flags/')) f[p] = hash(read(p));
const keep = Object.keys(f).filter(p => (p.startsWith('/js/') && p !== '/js/views/admin.js' && !p.startsWith('/js/admin/')) || (p.startsWith('/css/') && p !== '/css/admin.css') || ['/', '/font/instrument-latin.woff2', '/img/logo.svg', '/img/nopic.svg'].includes(p));
fs.writeFileSync(path.join(ROOT, 'files.json'), JSON.stringify({ v: text('version.txt').trim(), s: hash(read('_headers')).slice(0, 6), core: keep, f }));
// every address of the app has to be known to sw.js, or it would open from the server only
const APP = new RegExp(text('sw.js').match(/const APP = \/(.*)\/;/)[1]), lost = text('_redirects').split('\n').map(l => l.trim().split(/\s+/)).filter(l => l[0] && l[0][0] === '/' && l[2] === '200' && !APP.test(l[0].replace('*', 'x')));
if (lost.length) { console.error('sw.js does not know: ' + lost.map(l => l[0]).join(' ')); process.exit(1); }
console.log(`${Object.keys(f).length} files, ${core.length} for every page, ${keep.length} kept from the start`);
