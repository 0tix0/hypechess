// hypechess — live site settings for the server (AGPL-3.0-or-later)
import { clean } from '../../site/js/shared/config.js';
let cache = null, at = 0;
// read from the database at most every 15 seconds per server instance
export async function getConfig(env) {
  if (cache && Date.now() - at < 15000) return cache;
  let r; try { r = await env.DB.prepare(`SELECT v FROM meta WHERE k = 'config'`).first(); } catch (e) { console.error('config', e); return cache || clean({}); } // the database is away: what was known last, asked again next time
  let raw = {}; try { if (r) raw = JSON.parse(r.v); } catch (e) { console.error('config', e); }
  cache = clean(raw); at = Date.now(); return cache;
}
export async function saveConfig(env, c) {
  const v = clean(c);
  await env.DB.prepare(`INSERT OR REPLACE INTO meta (k, v) VALUES ('config', ?)`).bind(JSON.stringify(v)).run();
  cache = v; at = Date.now(); return v;
}
