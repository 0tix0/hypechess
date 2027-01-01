// hypechess — who visits, for the owner's dashboard (AGPL-3.0-or-later)
// One row per visit: where it came from, what was opened, how long it lasted. There is no name, no account and no network address in it.
// The place (country, city) is what Cloudflare tells about a connection; the visit's number is made up by the browser and gone with the tab.
// All of it sits in one Durable Object with its own small database. It works only when a page calls and keeps no timers, so it costs next to nothing.
import { DurableObject } from 'cloudflare:workers';
import { json, bad, body, HttpError } from './lib.js';
import { requireMod } from './admin.js';

const DAY = 864e5, KEEP = 400; // rows are kept for 400 days
const ROBOT = /bot\b|bot\/|crawl|spider|slurp|headless|lighthouse|pagespeed|preview|python|curl|wget|axios|node-fetch|monitor|uptime|phantom|scrap|mediapartners/i;
const CLOUD = /amazon|aws|google cloud|google llc|microsoft|azure|digitalocean|hetzner|ovh|linode|akamai|oracle|vultr|choopa|contabo|leaseweb|alibaba|tencent|scaleway|cloudflare/i; // computers in data centres: a visit from there counts once somebody touched the page
const ACTS = new Set(['name', 'bot', 'game', 'friend', 'clone', 'train', 'puzzle', 'blunder', 'review', 'league', 'battle', 'daily', 'share', 'signup', 'login']); // and 'mode:<which>'
const cut = (s, n) => String(s ?? '').replace(/[\u0000-\u001f]/g, ' ').slice(0, n), int = (v, a, b) => Math.max(a, Math.min(b, Math.round(+v || 0)));

// ---------- a browser's description of itself, in words ----------
export function browserOf(ua, w = 0) {
  const os = /iPhone|iPad|iPod/.test(ua) || (/Macintosh/.test(ua) && w && w < 1100 && /Mobile/.test(ua)) ? 'iOS' : /Android/.test(ua) ? 'Android' : /Windows/.test(ua) ? 'Windows' : /CrOS/.test(ua) ? 'ChromeOS' : /Mac OS X|Macintosh/.test(ua) ? 'macOS' : /Linux/.test(ua) ? 'Linux' : 'Other';
  const br = /Edg(A|iOS)?\//.test(ua) ? 'Edge' : /OPR\/|Opera/.test(ua) ? 'Opera' : /SamsungBrowser/.test(ua) ? 'Samsung' : /Firefox|FxiOS/.test(ua) ? 'Firefox' : /TikTok|musical_ly|BytedanceWebview/i.test(ua) ? 'TikTok app' : /Instagram/.test(ua) ? 'Instagram app' : /FBAN|FBAV/.test(ua) ? 'Facebook app' : /Discord/.test(ua) ? 'Discord app' : /CriOS|Chrome\//.test(ua) ? 'Chrome' : /Safari\//.test(ua) ? 'Safari' : 'Other';
  return { os, br, dev: /iPad|Tablet/.test(ua) || (/Android/.test(ua) && !/Mobile/.test(ua)) ? 'Tablet' : /Mobi|iPhone|iPod/.test(ua) ? 'Phone' : 'Computer' };
}
// where a visit came from: a tagged link first (?from=…), then the page that linked here
const KNOWN = [[/(^|\.)google\./, 'Google'], [/bing\.com$/, 'Bing'], [/duckduckgo/, 'DuckDuckGo'], [/yandex/, 'Yandex'], [/yahoo/, 'Yahoo'], [/reddit\.com$|redd\.it$/, 'Reddit'], [/youtube\.com$|youtu\.be$/, 'YouTube'], [/tiktok/, 'TikTok'], [/instagram/, 'Instagram'], [/facebook|fb\.(com|me)$/, 'Facebook'], [/^t\.co$|twitter|(^|\.)x\.com$/, 'X'], [/discord/, 'Discord'], [/chess\.com$/, 'chess.com'], [/lichess/, 'Lichess'], [/github/, 'GitHub'], [/chatgpt|openai/, 'ChatGPT'], [/claude\.ai$/, 'Claude'], [/perplexity/, 'Perplexity'], [/whatsapp|wa\.me/, 'WhatsApp'], [/t\.me$|telegram/, 'Telegram'], [/twitch/, 'Twitch'], [/producthunt/, 'Product Hunt'], [/news\.ycombinator/, 'Hacker News']];
export function sourceOf(from, ref) {
  if (from) return cut(from, 30).toLowerCase().replace(/[^a-z0-9 ._-]/g, '') || 'Direct';
  let u; try { u = new URL(ref); } catch (e) { return 'Direct'; } const host = u.hostname.replace(/^www\./, '');
  if (/(^|\.)hypechess\.(pro|pages\.dev)$/.test(host) || host === 'localhost') return 'Direct'; for (const [r, n] of KNOWN) if (r.test(host)) return n; return cut(host, 60);
}

const FILTER = { country: 'country', city: 'city', source: 'src', ref: 'ref', device: 'dev', browser: 'br', system: 'os', language: 'lang', first: 'first' };
const played = k => /^(bot|game|friend|clone|mode:)/.test(k), trained = k => /^(train|puzzle|blunder|review|daily)$/.test(k); // the names of features that are gone stay, for the visits from before January 2027

export class Stats extends DurableObject {
  constructor(ctx, env) {
    super(ctx, env); this.sql = ctx.storage.sql; this.conn = new Map(); this.min = { at: 0, n: 0 }; this.every = 60;
    this.sql.exec(`CREATE TABLE IF NOT EXISTS visits (id TEXT PRIMARY KEY, at INTEGER NOT NULL, last INTEGER NOT NULL, bye INTEGER NOT NULL DEFAULT 0, secs INTEGER NOT NULL DEFAULT 0, hits INTEGER NOT NULL DEFAULT 1, prev INTEGER NOT NULL DEFAULT 0, n INTEGER NOT NULL DEFAULT 1,
        country TEXT, region TEXT, city TEXT, lat REAL, lon REAL, zone TEXT, dev TEXT, os TEXT, br TEXT, w INTEGER, lang TEXT, src TEXT, ref TEXT, first TEXT, pages INTEGER NOT NULL DEFAULT 1, path TEXT, acts TEXT, ms INTEGER, member INTEGER NOT NULL DEFAULT 0, own INTEGER NOT NULL DEFAULT 0, robot INTEGER NOT NULL DEFAULT 0) WITHOUT ROWID;
      CREATE INDEX IF NOT EXISTS visits_at ON visits(at);
      CREATE TABLE IF NOT EXISTS faults (k TEXT PRIMARY KEY, msg TEXT, page TEXT, spot TEXT, br TEXT, n INTEGER NOT NULL, first INTEGER NOT NULL, last INTEGER NOT NULL, ver TEXT, done INTEGER NOT NULL DEFAULT 0) WITHOUT ROWID;
      CREATE TABLE IF NOT EXISTS versions (v TEXT PRIMARY KEY, at INTEGER NOT NULL) WITHOUT ROWID;`);
  }
  // no more than 240 messages in ten minutes from one connection. Only counted in memory, never written down
  busy(ip, now) { const h = this.conn.get(ip); if (!h || now - h.at > 600e3) { if (this.conn.size > 5000) this.conn.clear(); this.conn.set(ip, { at: now, n: 1 }); return false; } return ++h.n > 240; }
  async fetch(req) {
    const p = new URL(req.url).pathname, m = await req.json();
    if (p === '/hit') return Response.json(this.hit(m)); if (p === '/view') return Response.json(this.view(m)); if (p === '/live') return Response.json(this.now(m)); if (p === '/list') return Response.json(this.list(m));
    if (p === '/fault') { this.sql.exec('UPDATE faults SET done = ? WHERE k = ?', m.done ? 1 : 0, String(m.k)); return Response.json({ ok: true }); }
    return new Response('no', { status: 404 });
  }

  // ---------- a message from a page ----------
  hit({ b, cf, ip }) {
    const now = Date.now(), id = cut(b.v, 16); if (this.busy(ip, now) || !/^[a-z0-9]{8,16}$/.test(id)) return { ok: false };
    // when it gets busy the pages report less often, so the free allowance lasts all day
    if (now - this.min.at > 60e3) { const n = this.min.n; this.every = n > 100 ? 300 : n > 45 ? 120 : 60; this.min = { at: now, n: 0 }; } this.min.n++;
    if (b.e) { this.fault(b, cf, now); return { ok: true }; }
    const page = cut(b.p, 60) || '/', act = b.a && (ACTS.has(b.a) || /^mode:[a-z-]{3,20}$/.test(b.a)) ? b.a : '', old = this.sql.exec('SELECT at, last, bye, secs, pages, path, acts, ms, own, robot, member FROM visits WHERE id = ?', id).toArray()[0];
    if (!old) {
      const w = browserOf(cf.ua, b.w), hide = !!b.g; // a browser that asks not to be tracked gives its country only
      this.sql.exec('INSERT INTO visits (id, at, last, prev, n, country, region, city, lat, lon, zone, dev, os, br, w, lang, src, ref, first, path, acts, member, own, robot) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)', id, now, now, int(b.q, 0, now), int(b.n, 1, 99999), cf.country || '', hide ? '' : cf.region || '', hide ? '' : cf.city || '', hide ? null : cf.lat ?? null, hide ? null : cf.lon ?? null, hide ? '' : cf.zone || '', w.dev, w.os, w.br, int(b.w, 0, 9999), cut(b.l, 12).slice(0, 2).toLowerCase(), sourceOf(b.f, b.r), b.r ? cut(b.r, 160) : '', page, JSON.stringify([[page, 0]]), act ? JSON.stringify([[act, 1]]) : '[]', b.m ? 1 : 0, b.o ? 1 : 0, CLOUD.test(cf.org || '') && !b.h ? 1 : 0);
      if (/^\d{14}$/.test(b.x || '') && this.ver !== b.x) { this.ver = b.x; this.sql.exec('INSERT OR IGNORE INTO versions (v, at) VALUES (?, ?)', b.x, now); }
      if (!this.swept || now - this.swept > DAY) { this.swept = now; this.sql.exec('DELETE FROM visits WHERE at < ?', now - KEEP * DAY); this.sql.exec('DELETE FROM faults WHERE last < ?', now - 60 * DAY); }
      return { ok: true, every: this.every, ...(b.o ? { from: [cf.city, cf.country].filter(Boolean).join(', ') } : {}) };
    }
    const path = JSON.parse(old.path || '[]'), acts = JSON.parse(old.acts || '[]'), gone = now - old.last; let pages = old.pages;
    if (b.p && (path.at(-1) || [])[0] !== page) { pages++; path.push([page, Math.round((now - old.at) / 1000)]); if (path.length > 40) path.splice(20, 1); }
    if (act) { const q = acts.find(a => a[0] === act); if (q) q[1]++; else if (acts.length < 40) acts.push([act, 1]); }
    // time counts while the page is in front: not the time it was hidden, nor a gap longer than two reports
    this.sql.exec('UPDATE visits SET last = ?, bye = ?, secs = ?, hits = hits + 1, pages = ?, path = ?, acts = ?, ms = ?, own = ?, robot = ?, member = ? WHERE id = ?', now, b.z ? 1 : 0, old.secs + (old.bye || gone > this.every * 2e3 + 3e4 ? 0 : Math.round(gone / 1000)), pages, JSON.stringify(path), JSON.stringify(acts), old.ms ?? (b.t ? int(b.t, 1, 60000) : null), old.own || b.o ? 1 : 0, old.robot && !b.h ? 1 : 0, old.member || b.m ? 1 : 0, id);
    return { ok: true, every: this.every };
  }
  fault(b, cf, now) { const msg = cut(b.e, 220), spot = cut(b.at, 120), w = browserOf(cf.ua); this.sql.exec('INSERT INTO faults (k, msg, page, spot, br, n, first, last, ver) VALUES (?, ?, ?, ?, ?, 1, ?, ?, ?) ON CONFLICT (k) DO UPDATE SET n = n + 1, last = excluded.last, ver = excluded.ver, page = excluded.page, done = 0', (msg + '|' + spot).slice(0, 300), msg, cut(b.p, 60), spot, `${w.br} on ${w.os}`, now, now, cut(b.x, 14)); }

  // ---------- what the dashboard asks ----------
  row(r) { return { id: r.id, at: r.at, last: r.last, secs: r.secs, n: r.n, back: r.n > 1, country: r.country, region: r.region, city: r.city, lat: r.lat, lon: r.lon, zone: r.zone, dev: r.dev, os: r.os, br: r.br, w: r.w, lang: r.lang, src: r.src, ref: r.ref, pages: r.pages, path: JSON.parse(r.path || '[]'), acts: JSON.parse(r.acts || '[]'), member: r.member, own: r.own, robot: r.robot }; }
  now({ own = false } = {}) { const t = Date.now(), lim = this.every * 2e3 + 3e4; return { t, live: this.sql.exec('SELECT * FROM visits WHERE at > ? AND last > ? AND bye = 0 AND robot = 0 ORDER BY at DESC LIMIT 200', t - 12 * 3600e3, t - lim).toArray().filter(r => own || !r.own).map(r => this.row(r)) }; }
  // does a visit pass the chosen filters?
  passes(r, f, P, A) { for (const [k, c] of Object.entries(FILTER)) if (f[k] != null && f[k] !== '' && String(r[c] ?? '') !== String(f[k])) return false; if (f.kind && f.kind !== (r.n > 1 ? 'back' : 'new')) return false; if (f.page && !P.some(x => x[0] === f.page)) return false; if (f.act) { const q = f.act; if (!(q === 'played' ? A.some(a => played(a[0])) : q === 'trained' ? A.some(a => trained(a[0])) : q === 'member' ? r.member : A.some(a => a[0] === q))) return false; } if (f.day != null && f.day !== '' && +f.day !== r._d) return false; if (f.hour != null && f.hour !== '' && +f.hour !== r._h) return false; return true; }
  // the visits one by one, newest first
  list({ from, to, tz = 0, f = {}, own = false, before = 0, n = 60 }) { const out = []; for (const r of this.sql.exec('SELECT * FROM visits WHERE at >= ? AND at < ? ORDER BY at DESC', from, before || to)) { if ((r.own && !own) || r.robot) continue; this.when(r, tz); if (!this.passes(r, f, JSON.parse(r.path || '[]'), JSON.parse(r.acts || '[]'))) continue; out.push(this.row(r)); if (out.length >= n) break; } return { visits: out }; }
  when(r, tz) { const t = r.at + tz * 60e3; r._h = Math.floor(t / 3600e3) % 24; r._d = (Math.floor(t / DAY) + 3) % 7; }
  // everything else in one go over the rows of the period and of the one before it
  view({ from, to, tz = 0, f = {}, own = false }) {
    const len = to - from, step = len > 110 * DAY ? 7 * DAY : len > 3 * DAY ? DAY : 3600e3, off = tz * 60e3 + (len > 110 * DAY ? 3 * DAY : 0), // weeks start on Monday
      blank = () => ({ visits: 0, people: 0, pages: 0, secs: 0, quick: 0, fresh: 0, played: 0, trained: 0, did: 0, named: 0, back: 0, members: 0 }), edge = to > Date.now() ? Date.now() - len : to, S = { now: blank(), before: blank() };
    const T = Object.fromEntries(['country', 'src', 'ref', 'dev', 'br', 'os', 'lang', 'first', 'page', 'act'].map(k => [k, new Map()])), city = new Map(), line = new Map(), old = new Map(), hours = Array.from({ length: 7 }, () => Array(24).fill(0)), ms = [], add = (m, k, s = 0) => { if (!k) return; const o = m.get(k) || [0, 0]; o[0]++; o[1] += s; m.set(k, o); }; let robots = 0, mine = 0, hits = 0;
    for (const r of this.sql.exec('SELECT * FROM visits WHERE at >= ? AND at < ?', from - len, to)) {
      const cur = r.at >= from; if (r.robot) { if (cur) robots++; continue; } if (r.own) { if (cur) mine++; if (!own) continue; } const P = JSON.parse(r.path || '[]'), A = JSON.parse(r.acts || '[]'); this.when(r, tz); if (!this.passes(r, f, P, A)) continue;
      // a period that is still running is compared with the same stretch of the one before
      const s = cur ? S.now : r.at < edge ? S.before : blank(), one = !r.prev || r.prev < (cur ? from : from - len); s.visits++; if (one) s.people++; s.pages += r.pages; s.secs += r.secs; if (r.pages === 1 && r.secs < 20 && !A.length) s.quick++; if (r.n === 1) s.fresh++; else s.back++; if (A.some(a => a[0] === 'name')) s.named++; const pl = A.some(a => played(a[0])), tr = A.some(a => trained(a[0])); if (pl) s.played++; if (tr) s.trained++; if (pl || tr) s.did++; if (r.member) s.members++;
      const k = Math.floor((r.at + off) / step), L = cur ? line : old, o = L.get(k) || [0, 0, 0, 0]; o[0]++; if (!r.prev || Math.floor((r.prev + off) / step) < k) o[1]++; o[2] += r.pages; if (r.n === 1) o[3]++; L.set(k, o); if (!cur) continue;
      hits += r.hits; add(T.country, r.country, r.secs); add(T.src, r.src, r.secs); if (r.ref && r.src !== 'Direct') add(T.ref, r.ref, r.secs); add(T.dev, r.dev, r.secs); add(T.br, r.br, r.secs); add(T.os, r.os, r.secs); add(T.lang, r.lang, r.secs); add(T.first, r.first, r.secs); for (const x of new Set(P.map(x => x[0]))) add(T.page, x); for (const [x, n] of A) add(T.act, x, n); if (r.ms) ms.push(r.ms); hours[r._d][r._h]++;
      if (r.city) { const c = r.city + '|' + r.country, q = city.get(c) || { k: r.city, c: r.country, lat: r.lat, lon: r.lon, n: 0 }; q.n++; city.set(c, q); }
    }
    const top = (k, n = 60) => [...T[k]].sort((a, b) => b[1][0] - a[1][0]).slice(0, n).map(([x, [c, s]]) => ({ k: x, n: c, s: Math.round(s / c) })), lay = m => [...m].sort((a, b) => a[0] - b[0]).map(([k, v]) => [k, ...v]); ms.sort((a, b) => a - b); const pc = x => (ms.length ? ms[Math.min(ms.length - 1, Math.floor(ms.length * x))] : null), q = (s, ...a) => this.sql.exec(s, ...a).toArray();
    return { ...S, step, k0: Math.floor((from + off) / step), k1: Math.floor((to - 1 + off) / step), line: lay(line), old: lay(old), shift: Math.round(len / step), countries: top('country', 250), cities: [...city.values()].sort((a, b) => b.n - a.n).slice(0, 300), sources: top('src'), refs: top('ref', 40), devices: top('dev'), browsers: top('br'), systems: top('os'), langs: top('lang', 40), first: top('first', 40), pages: top('page', 80), acts: [...T.act].sort((a, b) => b[1][0] - a[1][0]).map(([k, [n, t]]) => ({ k, n, t })), hours, speed: { mid: pc(.5), slow: pc(.9), n: ms.length }, robots, mine, hits,
      faults: q('SELECT * FROM faults WHERE done = 0 ORDER BY last DESC LIMIT 40'), versions: q('SELECT v, at FROM versions WHERE at >= ? AND at < ? ORDER BY at', from, to), since: (q('SELECT MIN(at) a FROM visits')[0] || {}).a || null, today: (q('SELECT COALESCE(SUM(hits), 0) h FROM visits WHERE at >= ?', Math.floor(Date.now() / DAY) * DAY)[0] || {}).h || 0, live: this.now({ own }).live.length };
  }
}

// ---------- the addresses ----------
const room = env => env.STATS.get(env.STATS.idFromName('stats')), ask = async (env, p, m) => (await room(env).fetch('https://s' + p, { method: 'POST', body: JSON.stringify(m) })).json();
// every page says it is there (js/visits.js). Robots are not visitors
export async function visit(req, env) {
  const ua = req.headers.get('user-agent') || ''; if (!ua || ROBOT.test(ua)) return json({ ok: true }); const t = await req.text(); if (t.length > 1500) return bad('Too large', 413);
  let b; try { b = JSON.parse(t); } catch (e) { return bad('Bad JSON'); } if (!b || typeof b !== 'object') return bad('Bad JSON'); const c = req.cf || {}, two = v => (v == null || v === '' ? null : +(+v).toFixed(1));
  return json(await ask(env, '/hit', { b, ip: req.headers.get('cf-connecting-ip') || '?', cf: { ua, org: cut(c.asOrganization, 60), country: cut(c.country || req.headers.get('cf-ipcountry') || '', 2), region: cut(c.region, 60), city: cut(c.city, 60), lat: two(c.latitude), lon: two(c.longitude), zone: cut(c.timezone, 40) } }));
}
export async function dashboard(req, env, url, what) {
  const s = await requireMod(req, env); if (s.role !== 'admin') throw new HttpError(403, 'Only for the owner'); const P = url.searchParams, own = P.get('own') === '1';
  if (what === 'live') return json(await ask(env, '/live', { own })); if (what === 'fault') return json(await ask(env, '/fault', await body(req)));
  const to = Math.min(Date.now() + DAY, +P.get('to') || Date.now()), from = Math.max(to - 400 * DAY, +P.get('from') || to - 7 * DAY); let f = {}; try { f = JSON.parse(P.get('f') || '{}') || {}; } catch (e) { /* no filter */ }
  return json(await ask(env, what === 'list' ? '/list' : '/view', { from, to, tz: int(P.get('tz'), -840, 840), f, own, before: +P.get('before') || 0, n: int(P.get('n') || 50, 1, 100) }));
}
