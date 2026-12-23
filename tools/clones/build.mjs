// Paused: still written for the old clone (persona5.js, see git history); move it to persona6.js before using it again.
// Ready-made clones for the site: node --import ./hook.mjs build.mjs <lichess name> "<shown name>" <title> [k]
// k < 1 squeezes old games into the one-year window (players who rarely play now).
import { M, SF, games, J } from './lib.mjs'; import fs from 'fs';
const P5 = await import(J + 'brain/persona5.js'), { costs, LOOK_NODES, LOOK_K } = await import(J + 'brain/look.js'), { speedCounts } = await import(J + 'brain/persona.js');
class Eye { constructor() { this.s = [new SF(), new SF()]; this.q = []; this.b = [0, 0]; } go(fen, k) { return new Promise(r => { this.q.push([fen, k, r]); this.f(); }); } f() { for (let i = 0; i < 2; i++) if (!this.b[i] && this.q.length) { this.b[i] = 1; const [f, k, r] = this.q.shift(); this.s[i].go(f, { nodes: LOOK_NODES, k }).then(m => { this.b[i] = 0; r(m); this.f(); }); } } async cost(fen, u) { return costs(await this.go(fen, Math.min(LOOK_K, u.length)), u); } end() {} }
const [name, shown, title] = process.argv.slice(2), OUT = '/home/claude/hypechess/site/data/clones/', id = 'li:' + name;
let G = games(name); const n1 = G.at(-1).end, span = n1 - G[0].end; if (G.filter(g => n1 - g.end < 365 * 86400).length < 400 && span > 365 * 86400) G.forEach(g => { g.end = n1 - (n1 - g.end) * 360 * 86400 / span; });
const counts = speedCounts(G), sp = {}, file = name.toLowerCase();
for (const cls of ['bullet', 'blitz', 'rapid']) { if (counts[cls].n < 60) continue; const t = Date.now(), P = await P5.buildPersona5(id, G, () => {}, { cls, M, look: new Eye() });
  fs.writeFileSync(`${OUT}${file}-${cls}.json`, JSON.stringify(P)); sp[cls] = counts[cls]; console.log(name, cls, counts[cls].n, 'rating', P.rating, 'loss', JSON.stringify(P.loss), 'match', P.check.cloneTop1, (Date.now() - t) / 1000 | 0, 's', fs.statSync(`${OUT}${file}-${cls}.json`).size); }
const L = JSON.parse(fs.readFileSync(OUT + 'list.json')).filter(x => x.id !== id); L.push({ id, name: shown, title: title || null, file, speeds: sp }); fs.writeFileSync(OUT + 'list.json', JSON.stringify(L)); process.exit(0);
