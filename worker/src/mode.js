// Hypechess — modes between friends: one room per link (AGPL-3.0-or-later)
// The rules live in site/js/shared/room.js and are the same ones the browser uses against the computer. This file only connects them:
// the first two people who open the link sit down, everyone after them watches, and the room stays open for as many rematches as they like.
import { DurableObject } from 'cloudflare:workers';
import { Chess } from 'chess.js';
import { Room, MODES, fresh } from '../../site/js/shared/room.js';

const KEEP = 864e5; // a link that nobody uses any more is forgotten after a day
const send = (ws, m) => { try { ws.send(typeof m === 'string' ? m : JSON.stringify(m)); } catch (e) { /* closed */ } };
const FLOOD = new WeakMap(); // a small message at a time, and no more than 40 a second from one connection
function parse(ws, raw) {
  if (typeof raw !== 'string' || raw.length > 400) return null; const t = Date.now(), f = FLOOD.get(ws) || { t, n: 0 }; if (t - f.t > 5000) { f.t = t; f.n = 0; } f.n++; FLOOD.set(ws, f); if (f.n > 200) { if (f.n === 201) try { ws.close(1008); } catch (e) { /* gone */ } return null; }
  try { const m = JSON.parse(raw); return m && typeof m === 'object' ? m : null; } catch (e) { return null; }
}

export class ModeRoom extends DurableObject {
  constructor(ctx, env) { super(ctx, env); this.r = null; this.timer = 0; }
  async load() { if (!this.r) { const s = await this.ctx.storage.get('s'); if (s) this.r = new Room(s, { Chess }); } return this.r; }
  // say what there is to say, keep what has to survive, and come back when the next thing happens
  async flush() {
    const r = this.r, all = this.ctx.getWebSockets(); for (const [to, m] of r.out.splice(0)) { const text = JSON.stringify(m); for (const ws of all) { const a = ws.deserializeAttachment() || {}; if (to === '*' || a.seat === to) send(ws, text); } }
    if (r.dirty) { r.dirty = false; await this.ctx.storage.put('s', r.s); }
    clearTimeout(this.timer); const d = r.due(); if (d != null) this.timer = setTimeout(() => this.beat().catch(() => {}), Math.max(5, d - Date.now()));
  }
  async beat() { if (!(await this.load())) return; this.r.tick(Date.now()); await this.flush(); }
  async fetch(req) {
    const url = new URL(req.url);
    if (url.pathname === '/init' && req.method === 'POST') { const b = await req.json(); this.r = new Room(fresh(b.id, b.mode, Date.now()), { Chess }); await this.ctx.storage.put('s', this.r.s); await this.ctx.storage.setAlarm(Date.now() + KEEP); return Response.json({ ok: true }); }
    if (!(await this.load())) return new Response('no room', { status: 404 });
    if (url.pathname === '/info') { const s = this.r.s; return Response.json({ mode: s.mode, names: s.names, full: !!(s.uid.a && s.uid.b), here: s.here }); }
    if (url.pathname === '/ws') {
      const uid = +(req.headers.get('x-user') || 0), name = req.headers.get('x-name') || 'Guest', s = this.r.s, seat = uid && s.uid.a === uid ? 'a' : uid && s.uid.b === uid ? 'b' : uid && !s.uid.a ? 'a' : uid && !s.uid.b ? 'b' : 's';
      if (this.ctx.getWebSockets().length >= 60) return new Response('Full', { status: 503 });
      const pair = new WebSocketPair(); this.ctx.acceptWebSocket(pair[1]); pair[1].serializeAttachment({ seat }); this.r.tick(Date.now());
      if (seat === 's') send(pair[1], this.r.view('s', Date.now())); else this.r.sit(seat, uid, name, Date.now()); await this.flush(); return new Response(null, { status: 101, webSocket: pair[0] });
    }
    return new Response('not found', { status: 404 });
  }
  async webSocketMessage(ws, raw) {
    const m = parse(ws, raw); if (!m || !(await this.load())) return; const { seat } = ws.deserializeAttachment() || {}, now = Date.now();
    if (m.t === 'ping') { this.r.tick(now); send(ws, { t: 'pong', at: m.at, now }); return this.r.out.length ? this.flush() : undefined; }
    if (m.t === 'sync') { send(ws, this.r.view(seat, now)); return; }
    this.r.msg(seat, m, now); await this.flush();
  }
  async webSocketClose(ws, code) {
    try { ws.close(code === 1005 || code === 1006 || !code ? 1000 : code); } catch (e) { /* already closed */ } if (!(await this.load())) return; const { seat } = ws.deserializeAttachment() || {};
    if ((seat === 'a' || seat === 'b') && !this.ctx.getWebSockets().some(x => x !== ws && (x.deserializeAttachment() || {}).seat === seat)) { this.r.leave(seat, Date.now()); await this.flush(); }
  }
  async webSocketError(ws) { return this.webSocketClose(ws); }
  async alarm() { if (this.ctx.getWebSockets().length) return this.ctx.storage.setAlarm(Date.now() + KEEP); clearTimeout(this.timer); this.r = null; await this.ctx.storage.deleteAll(); }
}
export const isMode = m => Object.hasOwn(MODES, String(m));
