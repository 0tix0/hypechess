// hypechess — live site settings in the browser (AGPL-3.0-or-later)
import { clean } from './shared/config.js';
import { bus, prefs } from './util.js';
export const CFG = { v: clean(prefs.get('cfgNow', {})), offline: false }; // offline: the settings could not be read, these are the built-in ones
export const ready = fetch('/api/config').then(r => (r.ok ? r.json() : Promise.reject())).catch(() => { CFG.offline = true; return {}; }).then(j => { if (!CFG.offline) prefs.set('cfgNow', j); CFG.v = CFG.offline ? CFG.v : clean(j); bus.emit('config', CFG.v); return CFG.v; });
// built-in flairs ship with the site; uploaded ones come from the server
export const flairSrc = id => (['founder', 'mod'].includes(id) ? `flair/${id}.svg` : `/api/flair/${encodeURIComponent(id)}`);
// bots are shown as levels (Level 1 = weakest), like Lichess's AI levels; a custom name set in Admin still wins
const OLD_NAMES = new Set(['Beginner', 'Casual', 'Club', 'Expert', 'Master']);
export const botLevel = r => { const list = CFG.v.play.bots.slice().sort((a, b) => a.r - b.r); const i = list.findIndex(x => x.r === +r); return i < 0 ? null : i + 1; };
export const botName = r => { const b = CFG.v.play.bots.find(x => x.r === +r); if (!b) return 'Bot ' + r; return OLD_NAMES.has(b.name) || !b.name ? `Level ${botLevel(r)}` : b.name; };
