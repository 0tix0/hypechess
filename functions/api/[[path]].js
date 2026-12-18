// hypechess — Pages → API Worker proxy (AGPL-3.0-or-later)
// Keeps the API on the site's own origin (first-party cookies, simple CSP). WebSockets pass through.
export async function onRequest({ request, env }) {
  if (!env.API) return new Response(JSON.stringify({ error: 'Server not connected yet' }), { status: 503, headers: { 'content-type': 'application/json' } });
  return env.API.fetch(request);
}
