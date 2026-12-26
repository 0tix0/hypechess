// hypechess — the link to a finished game, with the names of the two players (AGPL-3.0-or-later)
import { page, nameIn } from '../../../previews/page.js';
export async function onRequestGet(cx) { const mode = String(cx.params.mode).replace(/[^a-z-]/g, ''), [, , , , a, b] = String(cx.params.code).split('.'), w = nameIn(a), k = nameIn(b), r = await page(cx, '/p/watch-' + mode, w && k ? [['Watch this game of', `${w} against ${k}: a game of`]] : null); return r.ok ? r : page(cx, '/p/modes'); }
