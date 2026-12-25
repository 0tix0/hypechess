// Hypechess — is anything broken? Run on GitHub after every change (.github/workflows/publish.yml), or by hand: node tools/check/check.mjs (AGPL-3.0-or-later)
// Finds what would stop a page: a file that cannot be read by a browser, a file that is imported but not there, an address Cloudflare does not know, bad JSON.
import fs from 'node:fs'; import path from 'node:path'; import { spawnSync } from 'node:child_process'; import { fileURLToPath } from 'node:url';
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..'), bad = [], walk = d => fs.readdirSync(path.join(root, d), { withFileTypes: true }).flatMap(e => (e.name === 'node_modules' || e.name === '.wrangler' ? [] : e.isDirectory() ? walk(d + '/' + e.name) : [d + '/' + e.name]));
const js = [...walk('site/js'), ...walk('worker/src'), 'site/sw.js'].filter(f => /\.m?js$/.test(f));
for (const f of js) {
  const text = fs.readFileSync(path.join(root, f), 'utf8'), classic = f === 'site/sw.js' || f === 'site/js/host.js', r = spawnSync(process.execPath, [...(classic ? [] : ['--input-type=module']), '--check', ...(classic ? [path.join(root, f)] : [])], { input: classic ? undefined : text, encoding: 'utf8' });
  if (r.status) { const m = (r.stderr || '').match(/:(\d+)\n([^\n]*)[^]*?\n(SyntaxError: [^\n]*)/); bad.push(`${f}${m ? ` line ${m[1]}: ${m[3].replace('SyntaxError: ', '')}` : ' cannot be read'}`); continue; }
  if (!classic) for (const [, q] of text.matchAll(/(?:from\s*|import\s*\(?\s*)['"](\.{1,2}\/[^'"$`]+)['"]/g)) if (!fs.existsSync(path.resolve(root, path.dirname(f), q))) bad.push(`${f} needs ${q}, which is not there`);
}
for (const f of walk('site').filter(f => f.endsWith('.json') && fs.statSync(path.join(root, f)).size < 3e6)) try { JSON.parse(fs.readFileSync(path.join(root, f), 'utf8')); } catch (e) { bad.push(`${f}: ${e.message}`); }
const a = spawnSync(process.execPath, [path.join(root, 'tools/check-addresses.mjs')], { encoding: 'utf8' }); if (a.status) bad.push((a.stderr || a.stdout).trim());
if (bad.length) { console.error(bad.join('\n')); process.exit(1); } console.log(`${js.length} files, nothing broken`);
