// Hypechess — the link of a clone battle, with both names and the score in the preview (AGPL-3.0-or-later)
import { page } from '../../previews/page.js';
export async function onRequestGet(cx) {
  const id = String(cx.params.id || ''); let t = null; try { if (/^[0-9a-z]{8,12}$/.test(id)) { const r = await cx.env.API.fetch(new Request(new URL('/api/league/b/' + id, cx.request.url))); if (r.ok) t = await r.json(); } } catch (e) { /* the ordinary preview is fine */ }
  const n = x => (x % 1 ? `${Math.floor(x) || ''}½` : String(x)); return page(cx, '/p/battle', t && [['Clone battle: your clone against a friend’s', `${t.a.n}’s clone ${n(t.sc[0])}–${n(t.sc[1])} ${t.b.n}’s clone`], ['Two names, two clones, ten games at once. Over in half a minute, with a link to send.', 'Ten games at once between two clones, made from their real games. Watch them, then battle with your own.']]);
}
