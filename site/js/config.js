// hypechess — the site's settings in the browser (AGPL-3.0-or-later)
import { clean } from './shared/config.js';
import { prefs } from './util.js';
export const CFG = { v: clean(prefs.get('cfgNow', {})) };
export const ready = fetch('/api/config').then(r => (r.ok ? r.json() : Promise.reject())).then(j => { prefs.set('cfgNow', j); CFG.v = clean(j); }).catch(() => { /* the last ones known, else the defaults */ });
