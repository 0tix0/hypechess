// Hypechess — modes between friends: one room per link (AGPL-3.0-or-later)
// The rules live in site/js/shared/room.js and are the same ones the browser uses against the computer. This file only connects them:
// the first two people who open the link sit down, everyone after them watches, and the room stays open for as many rematches as they like.
// One more of these objects, called 'lobby', keeps the list of people who wait for whoever comes. A room that a party opened (party.js) has its
// two seats taken from the start, no rematch, and tells the party how it ended.
import { DurableObject } from 'cloudflare:workers';
import { Room, MODES, baseFor, fresh } from '../../site/js/shared/room.js';

const KEEP = 864e5; // a link that nobody uses any more is forgotten after a day
const send = (ws, m) => { try { ws.send(typeof m === 'string' ? m : JSON.stringify(m)); } catch (e) { /* closed */ } };
const FLOOD = new WeakMap(); // a small message at a time, and no more than 40 a second from one connection
function parse(ws, raw) {
  if (typeof raw !== 'string' || raw.length > 400) return null; const t = Date.now(), f = FLOOD.get(ws) || { t, n: 0 }; if (t - f.t > 5000) { f.t = t; f.n = 0; } f.n++; FLOOD.set(ws, f); if (f.n > 200) { if (f.n === 201) try { ws.close(1008); } catch (e) { /* gone */ } return null; }
  try { const m = JSON.parse(raw); return m && typeof m === 'object' ? m : null; } catch (e) { return null; }
}

export class ModeRoom extends DurableObject {
  constructor(ctx, env) { super(ctx, env); this.r = null; this.timer = 0; this.listed = null; }
  async load() { if (!this.r) { const s = await this.ctx.storage.get('s'); if (s && MODES[s.mode]) this.r = new Room(s); } return this.r; }
  // say what there is to say, keep what has to survive, and come back when the next thing happens
  async flush() {
    const r = this.r, all = this.ctx.getWebSockets(); for (const [to, m] of r.out.splice(0)) { const text = JSON.stringify(m); for (const ws of all) { const a = ws.deserializeAttachment() || {}; if (to === '*' || a.seat === to) send(ws, text); } }
    if (r.dirty) { r.dirty = false; await this.ctx.storage.put('s', r.s); }
    if (r.s.opt && r.s.opt.open) { const want = r.s.phase === 'wait' && r.s.here.a && !r.s.here.b; if (want !== this.listed) { this.listed = want; this.lobby(want ? 'on' : 'off', { id: r.s.id, mode: r.s.mode, base: r.s.opt.base, name: r.s.names.a, uid: r.s.uid.a }).catch(() => {}); } }
    if (r.s.opt && r.s.opt.party && r.s.phase === 'over' && !r.s.told) { r.s.told = true; await this.ctx.storage.put('s', r.s); await this.env.PARTY.get(this.env.PARTY.idFromName(r.s.opt.party)).fetch('https://p/over', { method: 'POST', body: JSON.stringify({ id: r.s.id, win: r.s.win, why: r.s.why }) }).catch(e => console.error('party result', e)); }
    clearTimeout(this.timer); const d = r.due(); if (d != null) this.timer = setTimeout(() => this.beat().catch(() => {}), Math.max(5, d - Date.now()));
  }
  lobby(what, m) { return this.env.MODE.get(this.env.MODE.idFromName('lobby')).fetch('https://m/' + what, { method: 'POST', body: JSON.stringify(m || {}) }); }
  // ---------- the list of people waiting (only the object called 'lobby') ----------
  async desk(what, m) {
    this.open ||= (await this.ctx.storage.get('open')) || []; const now = Date.now(), n = this.open.length; this.open = this.open.filter(o => now - o.at < 1800e3);
    if (what === 'on') { this.open = this.open.filter(o => o.id !== m.id && o.uid !== m.uid); this.open.push({ ...m, at: now }); } else if (what === 'off') this.open = this.open.filter(o => o.id !== m.id);
    else if (what === 'find') { const i = this.open.findIndex(o => o.mode === m.mode && o.uid !== m.uid); if (i >= 0) { const [o] = this.open.splice(i, 1); await this.ctx.storage.put('open', this.open); return { id: o.id, found: true }; } const id = m.id; await this.env.MODE.get(this.env.MODE.idFromName(id)).fetch('https://m/init', { method: 'POST', body: JSON.stringify({ id, mode: m.mode, opt: { base: m.base, open: true } }) }); return { id, found: false }; }
    if (what !== 'open' || n !== this.open.length) await this.ctx.storage.put('open', this.open); return { open: this.open.slice(0, 40).map(o => ({ id: o.id, mode: o.mode, base: o.base, name: o.name, at: o.at })) };
  }
  async beat() { if (!(await this.load())) return; this.r.tick(Date.now()); await this.flush(); }
  async fetch(req) {
    const url = new URL(req.url);
    if (url.pathname === '/init' && req.method === 'POST') { const b = await req.json(); this.r = new Room(fresh(b.id, b.mode, Date.now(), { base: baseFor(b.mode, b.opt && b.opt.base), ...(b.opt && b.opt.open ? { open: true } : {}), ...(b.opt && b.opt.party && b.seats ? { party: b.opt.party } : {}) })); if (this.r.s.opt.party) for (const x of ['a', 'b']) { this.r.s.uid[x] = b.seats[x].uid; this.r.s.names[x] = b.seats[x].name; } await this.ctx.storage.put('s', this.r.s); await this.ctx.storage.setAlarm(Date.now() + KEEP); return Response.json({ ok: true }); }
    if (/^\/(on|off|find|open)$/.test(url.pathname) && req.method === 'POST') return Response.json(await this.desk(url.pathname.slice(1), await req.json()));
    if (!(await this.load())) return new Response('no room', { status: 404 });
    if (url.pathname === '/info') { const s = this.r.s; return Response.json({ mode: s.mode, names: s.names, full: !!(s.uid.a && s.uid.b), here: s.here, phase: s.phase }); }
    if (url.pathname === '/void' && this.r.s.opt.party) { clearTimeout(this.timer); for (const ws of this.ctx.getWebSockets()) { send(ws, { t: 'gone' }); try { ws.close(1000); } catch (e) { /* gone */ } } this.r = null; await this.ctx.storage.deleteAll(); return Response.json({ ok: true }); } // somebody did not come: the party finds both a new game
    if (url.pathname === '/ws') {
      const uid = +(req.headers.get('x-user') || 0), name = req.headers.get('x-name') || 'Guest', s = this.r.s, seat = uid && s.uid.a === uid ? 'a' : uid && s.uid.b === uid ? 'b' : uid && !s.uid.a ? 'a' : uid && !s.uid.b ? 'b' : 's';
      if (this.ctx.getWebSockets().length >= 60) return new Response('Full', { status: 503 });
      const pair = new WebSocketPair(); this.ctx.acceptWebSocket(pair[1]); pair[1].serializeAttachment({ seat }); this.r.tick(Date.now());
      if (seat === 's') send(pair[1], this.r.view('s', Date.now())); else this.r.sit(seat, uid, s.opt.party ? s.names[seat] : name, Date.now()); await this.flush(); return new Response(null, { status: 101, webSocket: pair[0] });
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
