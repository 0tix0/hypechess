// Hypechess — the Clone League on the server: one object that keeps the table, plays the games and answers the site (AGPL-3.0-or-later)
// Every minute an alarm closes the games that are over and starts new ones. A whole game takes our small engine about a hundredth of a second,
// so it is played at once and then shown in real time. The rules are in league-core.js.
import { DurableObject } from 'cloudflare:workers';
import { core, dec } from '../../site/js/brain/flash-core.js';
import { League, MIN, BASE, fromLichess, keyOf, tune } from './league-core.js';
import { json, bad, body, limit, ipPrefix, HttpError, randomB64, safeEqual, b64u } from './lib.js';
import { requireMod, audit } from './admin.js';
import WASM from '../engine/league.wasm';
import NET from '../../site/models/flash-2.bin';
import PEOPLE from '../engine/people.bin';

const DIARY = 60, GAMES = 14000, WHO = 16000, PV = 2, un64 = s => Uint8Array.from(atob(String(s).replace(/-/g, '+').replace(/_/g, '/')), c => c.charCodeAt(0));
// the players we bring ourselves: the masters and the house clones (tools/flash/people.py)
const HL = new DataView(PEOPLE).getUint32(0, true), HOUSE = JSON.parse(new TextDecoder().decode(new Uint8Array(PEOPLE, 4, HL))), OURS = new Map(HOUSE.map(m => [m.k, m]));
let ENGINE = null; const engine = () => (ENGINE ||= core(WASM, NET).catch(e => { ENGINE = null; throw e; }));
const packed = g => { const n = g.n, u = new Uint8Array(5 * n); u.set(new Uint8Array(g.mv.buffer, 0, 2 * n)); u.set(new Uint8Array(g.cs.buffer, 0, 2 * n), 2 * n); u.set(g.w.subarray(0, n), 4 * n); return u; };
const looks = c => { const m = OURS.get(c.k); return m ? { ...c, x: m.t === 'h' ? m.x : '', man: m.man || '', id: m.id || '' } : c; };

export class LeagueRoom extends DurableObject {
  constructor(ctx, env) {
    super(ctx, env); const q = this.sql = ctx.storage.sql; q.exec('CREATE TABLE IF NOT EXISTS roster (p INTEGER PRIMARY KEY, j TEXT)'); q.exec('CREATE TABLE IF NOT EXISTS person (i INTEGER PRIMARY KEY, who BLOB, diary TEXT, own TEXT, seen INTEGER)'); q.exec('CREATE TABLE IF NOT EXISTS game (g INTEGER PRIMARY KEY, j TEXT, b BLOB)'); q.exec('CREATE TABLE IF NOT EXISTS battle (b INTEGER PRIMARY KEY, j TEXT, d BLOB)');
    const t = [...q.exec('SELECT j FROM roster ORDER BY p')].map(r => r.j).join(''), s = t ? JSON.parse(t) : null; this.L = new League(s); this.L.pause = +env.LEAGUE_PAUSE || 40; this.parts = Math.ceil(t.length / 1e6); this.pv = s ? s.pv : 0; if (this.pv !== PV) this.seed();
    ctx.blockConcurrencyWhile(async () => { if (!(await ctx.storage.getAlarm())) await ctx.storage.setAlarm(Date.now() + 500); });
  }
  seed() { const now = Date.now(); for (const m of HOUSE) { const c = this.L.find(m.k); if (c) Object.assign(c, { n: m.n, s: m.r }); else this.L.add({ k: m.k, n: m.n, t: m.t, s: m.r, ti: m.t === 'm' ? m.x : '' }, now); } this.pv = PV; this.save(); }
  save() { const t = JSON.stringify({ ...this.L.state(), pv: this.pv }), n = Math.ceil(t.length / 1e6); for (let i = 0; i < n; i++) this.sql.exec('INSERT OR REPLACE INTO roster (p, j) VALUES (?, ?)', i, t.slice(i * 1e6, (i + 1) * 1e6)); if (n < this.parts) this.sql.exec('DELETE FROM roster WHERE p >= ?', n); this.parts = n; }
  row(i, what) { const r = [...this.sql.exec(`SELECT ${what} FROM person WHERE i = ?`, i)][0]; return r || null; }
  who(c) { const m = OURS.get(c.k); if (m) return new Uint8Array(PEOPLE, 4 + HL + m.at, m.len); const r = this.row(c.i, 'who'); return r && r.who ? new Uint8Array(r.who) : null; }
  diary(c) { const r = this.row(c.i, 'diary'); return r && r.diary ? JSON.parse(r.diary) : []; }
  strength(c) { return c.t === 'u' ? c.q || c.s : (OURS.get(c.k) || {}).q || c.s; } // q: a habit can make a house clone stronger or weaker than its rating; this evens it out

  // ---------- the clock of the league ----------
  async alarm() { const now = Date.now(); await this.ctx.storage.setAlarm(now + MIN); try { this.close(now); this.L.dawn(now); const E = await engine(), A = this.L.arrange(now); A.forEach(([w, b], i) => this.start(E, w, b, now + 1500 + Math.round(i * 56e3 / A.length))); this.sql.exec('DELETE FROM game WHERE g < ?', this.L.gid - GAMES); if (now % (60 * MIN) < MIN) this.sql.exec('DELETE FROM battle WHERE b < ?', Math.floor(now / 1000 - 150 * 86400) * 2 ** 20); } catch (e) { console.error('league', e); } this.save(); }
  start(E, w, b, at) { const S = c => ({ r: this.strength(c), who: this.who(c) }); let g; try { g = E.game({ white: S(w), black: S(b), base: BASE }); } catch (e) { console.error('league', w.k, b.k, e); g = E.game({ white: { r: this.strength(w) }, black: { r: this.strength(b) }, base: BASE }); } const o = this.L.begin(w, b, g, at); this.sql.exec('INSERT INTO game (g, j, b) VALUES (?, ?, ?)', o.g, JSON.stringify({ at, end: o.end, w: looks(this.L.pub(w)), b: looks(this.L.pub(b)), res: g.res, how: g.how }), packed(g)); return o; }
  close(now) { let n = 0; for (const o of this.L.over(now)) { n++; for (const [c, line] of this.L.close(o)) { const D = [line, ...this.diary(c)].slice(0, DIARY); this.sql.exec('INSERT INTO person (i, diary) VALUES (?, ?) ON CONFLICT (i) DO UPDATE SET diary = excluded.diary', c.i, JSON.stringify(D)); } } return n; }

  // ---------- answers ----------
  async fetch(req) {
    const url = new URL(req.url), p = url.pathname, now = Date.now(), L = this.L, b = req.method === 'POST' ? await req.json() : {}; if (L.over(now).length && this.close(now)) this.save();
    if (p === '/table') { const T = L.table(); return Response.json({ now, n: T.length, people: T.filter(c => c.t === 'u').length, played: L.played, live: L.open.filter(o => o.at <= now + 4000 && o.end > now).map(o => this.show(o)).filter(Boolean), soon: L.open.filter(o => o.at > now + 4000).map(o => o.at), top: T.slice(0, 200).map(c => looks(L.pub(c))) }); }
    if (p === '/people') return Response.json({ n: L.all.size, played: L.played, no: [...L.no], people: L.table().filter(c => c.t === 'u').slice(0, 500).map(c => L.pub(c)) });
    if (p === '/allow') { L.no.delete(b.k); this.save(); return Response.json({ ok: true }); }
    if (p === '/clone') { const c = L.find(b.k); if (!c) return Response.json({ error: 'gone' }, { status: 404 }); const T = L.table(), at = T.indexOf(c), o = L.playing(c.i), r = this.row(c.i, 'diary, own, seen'), mine = !!(r && r.own && b.own && safeEqual(r.own, b.own)); if (mine && now - (r.seen || 0) > 36e5) { this.sql.exec('UPDATE person SET seen = ? WHERE i = ?', now, c.i); c.sn = now; } return Response.json({ now, c: looks(L.pub(c)), n: T.length, at: at + 1, home: L.home(c), next: c.nx, live: o ? this.show(o) : null, diary: r && r.diary ? JSON.parse(r.diary) : [], near: T.slice(Math.max(0, at - 3), at + 4).map(x => looks(L.pub(x))), mine }); }
    if (p === '/game') { const r = [...this.sql.exec('SELECT j, b FROM game WHERE g = ?', +b.g)][0]; if (!r) return Response.json({ error: 'gone' }, { status: 404 }); const u = new Uint8Array(r.b); return Response.json({ now, id: +b.g, ...JSON.parse(r.j), n: u.length / 5, b64: b64u(u) }); }
    if (p === '/join') { let c = L.find(b.k); if (c) { if (c.t !== 'u') return Response.json({ there: true, k: c.k }); const r = this.row(c.i, 'own, seen'); if (r && r.own && now - (r.seen || 0) < 21 * 864e5) return Response.json({ there: true, k: c.k }); } if (L.no.has(b.k)) return Response.json({ error: 'This name is not in the league on request of its owner.' }, { status: 403 }); const w = un64(b.who), E = await engine(); if (!E.check(w)) return Response.json({ error: 'Bad data' }, { status: 400 }); const q = tune(E, w, b.s); if (c) c.q = q; else c = L.add({ q, k: b.k, n: b.n, t: 'u', cc: b.cc, s: b.s, a: b.a, ti: b.ti }, now); const own = randomB64(16); this.sql.exec('INSERT INTO person (i, who, own, seen) VALUES (?, ?, ?, ?) ON CONFLICT (i) DO UPDATE SET who = excluded.who, own = excluded.own, seen = excluded.seen', c.i, w, own, now); c.sn = now; L.rank = null; await this.first(c, now); this.save(); return Response.json({ k: c.k, own }); }
    const c = L.find(b.k), r = c && c.t === 'u' ? this.row(c.i, 'own') : null, mine = !!(r && r.own && b.own && safeEqual(r.own, b.own));
    if (p === '/drop') { if (!c || c.t !== 'u' || !(mine || b.force)) return Response.json({ error: 'gone' }, { status: 404 }); this.forget(c); if (b.block) L.no.add(c.k); this.save(); return Response.json({ ok: true }); }
    if (p === '/battle') return this.battle(b, now);
    if (p === '/battled') { const x = [...this.sql.exec('SELECT j, d FROM battle WHERE b = ?', +b.id)][0]; return x ? Response.json({ id: b.name, ...JSON.parse(x.j), b64: b64u(x.d) }) : Response.json({ error: 'gone' }, { status: 404 }); }
    if (!mine) return Response.json({ error: 'This clone belongs to somebody else.' }, { status: 403 });
    if (p === '/learn') { const w = un64(b.who), E = await engine(); if (!E.check(w)) return Response.json({ error: 'Bad data' }, { status: 400 }); c.sn = now; Object.assign(c, { q: tune(E, w, b.s), s: b.s, a: b.a, ti: b.ti, cc: b.cc || c.cc }); this.sql.exec('UPDATE person SET who = ?, seen = ? WHERE i = ?', w, now, c.i); this.save(); return Response.json({ ok: true }); }
    // you step in: the result waits for you, six minutes at most
    if (p === '/take') { const o = L.playing(c.i); if (!o || o.g !== +b.g || o.took || o.hold || o.end - 1500 < now) return Response.json({ error: 'This game is over already.' }, { status: 409 }); o.hold = now + 6 * MIN; this.save(); const x = L.all.get(o.w === c.i ? o.b : o.w), w = this.who(x); return Response.json({ ok: true, r: this.strength(x), who: w ? b64u(w) : '' }); }
    if (p === '/took') return this.took(c, b, now);
    return new Response('not found', { status: 404 });
  }
  // somebody leaves: their clone, its games, and its name in the diaries of the others
  forget(c) { const foes = new Set(this.diary(c).map(x => x[2])); for (const k of foes) { const f = this.L.find(k); if (!f) continue; const D = this.diary(f), K = D.filter(x => x[2] !== c.k); if (K.length < D.length) this.sql.exec('UPDATE person SET diary = ? WHERE i = ?', JSON.stringify(K), f.i); } const like = `%"k":"${c.k}"%`; this.sql.exec('DELETE FROM game WHERE j LIKE ?', like); this.sql.exec('DELETE FROM battle WHERE j LIKE ?', like); this.sql.exec('DELETE FROM person WHERE i = ?', c.i); this.L.drop(c); this.L.rank = null; }
  show(o) { const s = this.L.show(o); return s ? { ...s, w: looks(s.w), b: looks(s.b) } : null; }
  // somebody new does not have to wait: the first game begins at once
  async first(c, now) { const E = await engine(), f = this.L.foe(c, new Set(this.L.open.flatMap(g => [g.w, g.b])), now); if (!f) return; const pair = Math.random() < .5 ? [c, f] : [f, c]; for (const [x, y] of [[c, f], [f, c]]) x.lo = [y.i, ...x.lo].slice(0, 3); c.nx = now + Math.min(12, this.L.pause) * MIN; this.start(E, pair[0], pair[1], now + 5000); }
  // the game went on with you at the board: check it, then it counts instead of what the clone would have done
  async took(c, b, now) {
    const o = this.L.playing(c.i); if (!o || o.g !== +b.g || !o.hold) return Response.json({ error: 'gone' }, { status: 409 }); const r = [...this.sql.exec('SELECT j, b FROM game WHERE g = ?', o.g)][0], u = new Uint8Array(r.b), n = u.length / 5, had = new Uint16Array(u.slice(0, 2 * n).buffer), E = await engine(), mv = E.read(String(b.san || '').slice(0, 4000)), cs = Array.isArray(b.cs) ? b.cs.map(x => Math.max(0, Math.min(65535, x | 0))) : [], from = +b.from | 0, HOW = ['mate', 'time', 'resign', 'stalemate', 'repetition', 'fifty', 'material'];
    if (!mv || mv.length < from || cs.length !== mv.length || mv.length > 700 || from < 1 || from >= n || ![0, .5, 1].includes(b.res) || !HOW.includes(b.how)) return Response.json({ error: 'bad' }, { status: 400 }); for (let i = 0; i < from; i++) if (mv[i] !== had[i]) return Response.json({ error: 'bad' }, { status: 400 });
    const g = { n: mv.length, res: b.res, how: b.how, left: [+b.left[0] || 0, +b.left[1] || 0], mv: Uint16Array.from(mv), cs: Uint16Array.from(cs), w: new Uint8Array(mv.length) }, j = JSON.parse(r.j); Object.assign(o, { res: g.res, how: g.how, n: g.n, took: from, hold: now - 1, x: [50, 50, Math.round(10 * g.left[0]) / 10, Math.round(10 * g.left[1]) / 10] }); this.sql.exec('UPDATE game SET j = ?, b = ? WHERE g = ?', JSON.stringify({ ...j, res: g.res, how: g.how, took: from, by: o.w === c.i ? 'w' : 'b' }), packed(g), o.g); this.close(now); this.save(); return Response.json({ ok: true });
  }
  // ten games at once between two clones, five with each colour. Kept, so a link always shows the same games
  async battle(b, now) {
    const E = await engine(), side = x => { const c = x.k ? this.L.find(x.k) : null; if (c) return { who: this.who(c), r: this.strength(c), p: looks(this.L.pub(c)) }; if (!x.who) throw new HttpError(404, 'gone'); const w = un64(x.who); if (!E.check(w)) throw new HttpError(400, 'Bad data'); return { who: w, r: tune(E, w, x.s), p: { k: x.k2, n: x.n, t: 'g', cc: x.cc || '', r: x.s, a: x.a || '', ti: x.ti || '' } }; }; let A, Z; try { A = side(b.a); Z = side(b.b); } catch (e) { return Response.json({ error: 'gone' }, { status: 404 }); }
    const G = [], bits = []; let sa = 0; for (let i = 0; i < 10; i++) { const aw = i % 2 === 0, g = E.game({ white: aw ? A : Z, black: aw ? Z : A, base: BASE }); sa += aw ? g.res : 1 - g.res; G.push({ aw: aw ? 1 : 0, n: g.n, res: g.res, how: g.how }); bits.push(packed(g)); }
    const id = Math.floor(now / 1000) * 2 ** 20 + Math.floor(Math.random() * 2 ** 20), all = new Uint8Array(bits.reduce((n, x) => n + x.length, 0)); let at = 0; for (const x of bits) { all.set(x, at); at += x.length; } this.sql.exec('INSERT INTO battle (b, j, d) VALUES (?, ?, ?)', id, JSON.stringify({ at: now, a: A.p, b: Z.p, sc: [sa, 10 - sa], g: G }), all); return Response.json({ id: id.toString(36) });
  }
}

// ---------- the doors: /api/league/… ----------
const room = env => env.LEAGUE.get(env.LEAGUE.idFromName('main')), ask = async (env, p, b) => { const r = await room(env).fetch('https://league' + p, b ? { method: 'POST', body: JSON.stringify(b) } : undefined), j = await r.json(); return { ok: r.ok, status: r.status, j }; }, pass = r => json(r.j, r.status), UA = { headers: { 'user-agent': 'Hypechess (hypechess.pro)' } }, NAME = /^[A-Za-z0-9_-]{2,30}$/, KEY = /^(li:)?[a-z0-9_-]{2,30}$|^house:[a-z0-9]{2,30}$/;
const last = x => (x && x.last ? x.last.rating : null), get = async u => { const r = await fetch(u, UA); if (r.status === 404 || r.status === 410) throw new HttpError(404, 'Nobody has that name there.'); if (!r.ok) throw new HttpError(502, `${new URL(u).hostname.replace('api.', '')} did not answer. Try again in a minute.`); return r.json(); };
// who is this, and how strong? Asked from the source, not taken from the browser
async function whois(env, name, li) { const CC = env.CHESSCOM || 'https://api.chess.com', LI = env.LICHESS || 'https://lichess.org';
  if (!NAME.test(name)) throw new HttpError(400, 'That is not a name.'); const n = encodeURIComponent(name.toLowerCase());
  if (li) { const u = await get(LI + '/api/user/' + n); if (!u.id || u.disabled) throw new HttpError(404, 'Nobody has that name there.'); const f = u.perfs || {}, r = k => (f[k] && f[k].games ? f[k].rating : null), x = r('bullet') || r('blitz') || r('rapid') || 1500, fl = (u.profile && (u.profile.flag || u.profile.country)) || ''; return { k: keyOf(u.username, true), n: u.username, s: fromLichess(x), cc: /^[A-Z]{2}$/.test(fl) ? fl : '', a: u.flair && /^[\w.-]+$/.test(u.flair) ? `https://lichess1.org/assets/flair/img/${u.flair}.webp` : '', ti: u.title || '' }; }
  const [p, s] = await Promise.all([get(CC + '/pub/player/' + n), get(`${CC}/pub/player/${n}/stats`).catch(() => null)]); if (/closed/.test(p.status || '')) throw new HttpError(404, 'That account is closed.'); const x = last(s && s.chess_bullet) || last(s && s.chess_blitz) || (last(s && s.chess_rapid) || 1000) - 150, nm = (p.url || '').split('/').pop() || p.username || name; return { k: keyOf(nm, false), n: nm, s: Math.max(150, Math.min(3400, Math.round(x))), cc: ((p.country || '').match(/\/([A-Z]{2})$/) || [])[1] || '', a: /^https:\/\/images\.chesscomfiles\.com\/[\w./-]+$/.test(p.avatar || '') ? p.avatar : '', ti: p.title || '' };
}
const person = b => { const w = String(b.who || ''); if (w.length < 1000 || w.length > WHO * 1.4 || !/^[\w-]+$/.test(w)) throw new HttpError(400, 'Bad data'); return w; };
const BIG = 60000, asKey = k => { k = String(k || '').toLowerCase(); if (!KEY.test(k)) throw new HttpError(400, 'That is not a name.'); return k; };
let TABLE = { at: 0, v: null };
export async function leagueApi(req, env, p) {
  const m = req.method, ip = ipPrefix(req);
  if (p === '' && m === 'GET') { const t = Date.now(); if (!TABLE.v || t - TABLE.at > 6000) TABLE = { at: t, v: (await ask(env, '/table')).j }; return json({ ...TABLE.v, now: Date.now() }); }
  if (m === 'GET') { let x; if ((x = p.match(/^\/g\/(\d{1,12})$/))) { const r = await ask(env, '/game', { g: +x[1] }); return json(r.j, r.status, r.ok ? { 'cache-control': 'public, max-age=40' } : {}); } if ((x = p.match(/^\/b\/([0-9a-z]{8,12})$/))) { const r = await ask(env, '/battled', { id: parseInt(x[1], 36), name: x[1] }); return json(r.j, r.status, r.ok ? { 'cache-control': 'public, max-age=3600' } : {}); } return bad('Not found', 404); }
  if (p === '/clone') { const b = await body(req); return pass(await ask(env, '/clone', { k: asKey(b.k), own: String(b.own || '') })); }
  if (p === '/join') { const b = await body(req, BIG); await limit(env, 'league:' + ip, 12, 3600); const w = await whois(env, String(b.name || ''), !!b.li); return pass(await ask(env, '/join', { ...w, who: person(b) })); }
  if (p === '/learn') { const b = await body(req, BIG), k = asKey(b.k); await limit(env, 'leaguel:' + k, 12, 86400); const li = k.startsWith('li:'), w = await whois(env, k.replace(/^li:/, ''), li); return pass(await ask(env, '/learn', { ...w, k, own: String(b.own || ''), who: person(b) })); }
  if (p === '/leave') { const b = await body(req); return pass(await ask(env, '/drop', { k: asKey(b.k), own: String(b.own || '') })); }
  if (p === '/battle') { const b = await body(req, 2 * BIG); await limit(env, 'battle:' + ip, 40, 3600); const side = async x => { if (!x || typeof x !== 'object') throw new HttpError(400, 'Bad data'); if (x.k) return { k: asKey(x.k) }; const w = await whois(env, String(x.name || ''), !!x.li); return { ...w, k: '', k2: w.k, who: person(x) }; }, [A, Z] = await Promise.all([side(b.a), side(b.b)]); return pass(await ask(env, '/battle', { a: A, b: Z })); }
  if (p === '/take' || p === '/took') { const b = await body(req, BIG); return pass(await ask(env, p, { ...b, k: asKey(b.k), own: String(b.own || '') })); }
  return bad('Not found', 404);
}
// for the admin page: who is in, take a clone out (and keep the name out), let a name in again
export async function leagueAdmin(req, env) {
  const me = await requireMod(req, env); if (req.method !== 'POST') return pass(await ask(env, '/people')); const b = await body(req), k = asKey(b.k); if (b.allow) return pass(await ask(env, '/allow', { k })); const r = await ask(env, '/drop', { k, force: true, block: !!b.block }); if (r.ok) await audit(env, me.id, null, `league ${b.block ? 'block' : 'remove'} ${k}`, '', null, null); return pass(r);
}
void dec;
