// hypechess — live site settings in the browser (AGPL-3.0-or-later)
import { clean } from './shared/config.js';
import { bus } from './util.js';
export const CFG = { v: clean({}) };
export const ready = fetch('/api/config').then(r => (r.ok ? r.json() : {})).catch(() => ({})).then(j => { CFG.v = clean(j); bus.emit('config', CFG.v); return CFG.v; });
// built-in flairs ship with the site; uploaded ones come from the server
export const flairSrc = id => (['founder', 'mod'].includes(id) ? `flair/${id}.svg` : `/api/flair/${encodeURIComponent(id)}`);
export const botName = r => { const b = CFG.v.play.bots.find(x => x.r === +r); return b ? b.name : 'Bot ' + r; };
