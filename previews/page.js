// hypechess — a shared link says who it is about: "Play a clone of Hikaru", "Anna invites you to a game of Traitor" (AGPL-3.0-or-later)
// The page itself is the ready one from site/p/; only its title and its words change. If anything goes wrong, the ready one is served as it is.
const NAME = /^[A-Za-z0-9_.-]{2,30}$/;
export const nameIn = t => { let n = ''; try { n = decodeURIComponent(String(t || '')).replace(/^(li|lichess|cc):/i, ''); } catch (e) { /* not a name */ } return NAME.test(n) ? n : null; };
export const info = async (env, path) => { try { const r = await env.API.fetch(new Request('https://hypechess.pro/api' + path)); return r.ok ? await r.json() : null; } catch (e) { return null; } };
export async function page({ request, env }, file, swaps) { // swaps: [[text in the ready page, text instead], …]
  const r = await env.ASSETS.fetch(new Request(new URL(file, request.url), { headers: { accept: 'text/html' } })); if (!r.ok || !swaps || !swaps.length) return r;
  let t = await r.text(); for (const [a, b] of swaps) t = t.replaceAll(a, b); const h = new Headers(r.headers); for (const k of ['content-length', 'etag', 'last-modified']) h.delete(k); h.set('cache-control', 'public, max-age=60'); return new Response(t, { status: 200, headers: h });
}
