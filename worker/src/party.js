// hypechess — parties: one object per link. The rules are in site/js/shared/party.js, the games are ordinary mode rooms (mode.js) that report here (AGPL-3.0-or-later)
import { DurableObject } from 'cloudflare:workers';
import { Desk, freshParty, KINDS } from '../../site/js/shared/party.js';
import { MODES, baseFor } from '../../site/js/shared/room.js';

const KEEP = 864e5, ABC = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnpqrstuvwxyz23456789', newId = () => [...crypto.getRandomValues(new Uint8Array(8))].map(x => ABC[x % 56]).join('');
const send = (ws, t) => { try { ws.send(typeof t === 'string' ? t : JSON.stringify(t)); } catch (e) { /* closed */ } }, FLOOD = new WeakMap();
export const playable = m => m === 'mix' || (Object.hasOwn(MODES, String(m)) && !MODES[m].race);
const timeFor = (m, b) => baseFor(m === 'mix' ? 'traitor' : m, b);

export class Party extends DurableObject {
  constructor(ctx, env) { super(ctx, env); this.d = null; this.busy = false; }
  async load() { if (!this.d) { const s = await this.ctx.storage.get('s'); if (s) this.d = new Desk(s, { newId }); } return this.d; }
  room(id, what, m) { return this.env.MODE.get(this.env.MODE.idFromName(id)).fetch('https://m/' + what, { method: 'POST', body: JSON.stringify(m || {}) }); }
  // open rooms, ask rooms, close rooms; then keep the state, tell everybody, and set the next alarm
  async flush() {
    if (this.busy) return; this.busy = true; const d = this.d; try {
      while (d.out.length) { const [what, o] = d.out.shift(); try { if (what === 'open') await this.room(o.id, 'init', { id: o.id, mode: o.mode, opt: { base: o.base, party: d.s.id }, seats: { a: o.a, b: o.b } }); else if (what === 'void') await this.room(o.id, 'void'); else if (what === 'check') { const r = await this.room(o.id, 'info'), i = r.ok ? await r.json() : { here: {}, phase: 'gone' }; d.sat(o.id, i.here || {}, i.phase !== 'wait' && i.phase !== 'gone', Date.now()); } } catch (e) { console.error('party', what, e); if (what === 'open') d.sat(o.id, { a: true, b: true }, false, Date.now()); } }
      if (d.dirty) { d.dirty = false; await this.ctx.storage.put('s', d.s); const t = JSON.stringify(d.view(Date.now())); for (const ws of this.ctx.getWebSockets()) send(ws, t); if (d.s.over && !d.s.told && d.s.id.startsWith('friday')) { d.s.told = true; await this.ctx.storage.put('s', d.s); await this.crown().catch(e => console.error('friday', e)); } }
    } finally { this.busy = false; } if (d.out.length || d.dirty) return this.flush(); const t = d.due(Date.now()); await this.ctx.storage.setAlarm(Math.max(Date.now() + 60, t ?? Math.max(d.s.at, d.s.ends || 0) + KEEP));
  }
  // the first three of a Traitor Friday go into the book
  async crown() { const v = this.d.view(Date.now()), top = v.people.filter(p => p[2] > 0).slice(0, 3).map(p => [p[1], p[2], p[3]]); if (top.length) await this.env.DB.prepare('INSERT OR REPLACE INTO fridays (day, top, n, at) VALUES (?, ?, ?, ?)').bind(v.id.slice(7), JSON.stringify(top), v.people.length, Date.now()).run(); }
  async fetch(req) {
    const url = new URL(req.url), p = url.pathname, now = Date.now();
    if (p === '/init') { const b = await req.json(); if (!(await this.load())) { this.d = new Desk(freshParty(b.id, now, { ...b, base: timeFor(b.mode, +b.base) }), { newId }); this.d.dirty = true; await this.flush(); } return Response.json({ id: this.d.s.id }); }
    if (!(await this.load())) return new Response('no party', { status: 404 }); const d = this.d, s = d.s;
    if (p === '/info') return Response.json({ id: s.id, name: s.name, mode: s.mode, base: s.base, kind: s.kind, starts: s.starts, ends: s.ends, over: s.over, people: Object.values(s.people).filter(x => x.on).length });
    if (p === '/over') { const b = await req.json(); d.result(b.id, b.win, b.why, now); await this.flush(); return Response.json({ ok: true }); }
    if (p === '/ws') {
      const uid = +(req.headers.get('x-user') || 0), name = req.headers.get('x-name') || 'Guest', play = uid && req.headers.get('x-play') === '1'; if (this.ctx.getWebSockets().length >= 260) return new Response('Full', { status: 503 });
      const pair = new WebSocketPair(); this.ctx.acceptWebSocket(pair[1]); d.tick(now); const me = play && !s.over ? d.join(uid, name, now) : s.people[uid]; pair[1].serializeAttachment({ uid: me ? uid : 0, host: uid && uid === s.host, u: uid });
      send(pair[1], { t: 'you', k: me ? me.k : 0, host: !!uid && uid === s.host, out: !!(me && me.out) }); send(pair[1], d.view(now)); await this.flush(); return new Response(null, { status: 101, webSocket: pair[0] });
    }
    return new Response('not found', { status: 404 });
  }
  async webSocketMessage(ws, raw) {
    if (typeof raw !== 'string' || raw.length > 300 || !(await this.load())) return; const now = Date.now(), f = FLOOD.get(ws) || { t: now, n: 0 }; if (now - f.t > 5000) { f.t = now; f.n = 0; } f.n++; FLOOD.set(ws, f); if (f.n > 60) return; let m; try { m = JSON.parse(raw); } catch (e) { return; } if (!m || typeof m !== 'object') return;
    const a = ws.deserializeAttachment() || {}, d = this.d, s = d.s; if (m.t === 'ping') return send(ws, { t: 'pong', at: m.at, now }); if (m.t === 'sync') return send(ws, d.view(now)); if (s.over) return;
    if (a.uid) { if (m.t === 'rest') d.rest(a.uid, !!m.on, now); else if (m.t === 'next') d.next(a.uid, now); }
    if (a.host) { if (m.t === 'set') d.set({ mode: playable(m.mode) ? m.mode : null, base: m.base || m.mode ? timeFor(playable(m.mode) ? m.mode : s.mode, +m.base || s.base) : null, kind: Object.hasOwn(KINDS, String(m.kind)) ? m.kind : null }, now); else if (m.t === 'end') d.finish(now); else if (m.t === 'kick') { const u = Object.keys(s.people).find(x => s.people[x].k === +m.k); if (u) { d.kick(+u, now); for (const w of this.ctx.getWebSockets()) if ((w.deserializeAttachment() || {}).uid === +u) { send(w, { t: 'you', k: 0, out: true }); try { w.close(1000); } catch (e) { /* gone */ } } } } }
    if (d.dirty || d.out.length) await this.flush();
  }
  async webSocketClose(ws, code) {
    try { ws.close(code === 1005 || code === 1006 || !code ? 1000 : code); } catch (e) { /* already closed */ } if (!(await this.load())) return; const { uid } = ws.deserializeAttachment() || {};
    if (uid && !this.ctx.getWebSockets().some(x => x !== ws && (x.deserializeAttachment() || {}).uid === uid)) { this.d.leave(uid, Date.now()); await this.flush(); }
  }
  async webSocketError(ws) { return this.webSocketClose(ws); }
  async alarm() {
    if (!(await this.load())) return; const d = this.d, now = Date.now(); if (d.due(now) == null && now >= Math.max(d.s.at, d.s.ends || 0) + KEEP - 5000) { if (this.ctx.getWebSockets().length && !d.s.over) return this.ctx.storage.setAlarm(now + KEEP / 4); this.d = null; return this.ctx.storage.deleteAll(); }
    d.tick(now); await this.flush();
  }
}

// ---------- Traitor Friday: every Friday 18:00 to 19:00 UTC, opened by the first person who looks ----------
const DAY = 864e5, HOUR = 36e5, FIRST = Date.UTC(2027, 0, 1); // Friday, 1 January 2027
export function nextFriday(now) { const d = new Date(now), start = t => { const x = new Date(t); return Date.UTC(x.getUTCFullYear(), x.getUTCMonth(), x.getUTCDate(), 18); }; let t = start(now); while (new Date(t).getUTCDay() !== 5 || t + HOUR + 6e5 < +d || t < FIRST) t += DAY; return t; }
export const fridayId = t => 'friday' + new Date(t).toISOString().slice(0, 10);
