// Hypechess — the link of a clone in the league: its name, its place and its rating in the preview (AGPL-3.0-or-later)
import { page } from '../../previews/page.js';
export async function onRequestGet(cx) {
  const k = String(cx.params.name || '').toLowerCase(); let t = null; try { if (/^(li:)?[a-z0-9_-]{2,30}$/.test(k)) { const r = await cx.env.API.fetch(new Request(new URL('/api/league/clone', cx.request.url), { method: 'POST', headers: { 'content-type': 'application/json', origin: new URL(cx.request.url).origin }, body: JSON.stringify({ k }) })); if (r.ok) t = await r.json(); } } catch (e) { /* the ordinary preview is fine */ }
  return page(cx, '/p/league', t && [['The Clone League: your clone plays while you sleep', `${t.c.n}’s clone: number ${t.at} in the Clone League`], ['Type your chess.com or Lichess name. Your clone learns from your games and then plays other people’s clones by itself, day and night, in a league with a table.', `Rating ${t.c.r}, ${t.c.w} won, ${t.c.d} drawn, ${t.c.l} lost, all by itself. Put your own clone in the league and see who is better.`]]);
}
