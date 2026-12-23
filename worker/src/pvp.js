// Hypechess — live games between people (AGPL-3.0-or-later)
//
// Lobby (one Durable Object for the whole site): who is online, who is playing, and challenges between them.
// Every signed-in tab keeps a socket open to it, so a challenge reaches you on any page (Lichess-style).
//
// PvpRoom (one per game): the referee. It owns the clocks and the rules, and follows Lichess for everything
// around the moves: no clock until both sides have moved, a time limit on the first move (else the game is
// aborted), abort until both have moved, draw offers, takebacks, claiming the game when the opponent leaves,
// preset chat, rematch. Anyone can open the game to watch it.
import { DurableObject } from 'cloudflare:workers';
import { Chess } from 'chess.js';
import { PREMOVE_MS, PVP_TCS, TCS } from '../../site/js/shared/config.js';
import { applyToken, replay } from '../../site/js/shared/replay.js';

export const CHAT = ['Hello', 'Good luck', 'Have fun!', 'You too!', 'Good game', 'Well played', 'Thank you', "I've got to go", 'Bye!'];
const CHALLENGE_MS = 120000, DECLINE_WINDOW = 600000, DECLINE_BLOCK = 600000;
const newId = () => [...crypto.getRandomValues(new Uint8Array(16))].map(x => 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_'[x & 63]).join('');
const fast = tc => TCS[tc] && (TCS[tc].pool === 'hyper' || TCS[tc].pool === 'bullet');
const firstMoveMs = tc => (fast(tc) ? 15000 : 30000);
const goneMs = tc => (fast(tc) ? 10000 : 30000);
const other = c => (c === 'w' ? 'b' : 'w');
const hangUp = (ws, code) => { try { ws.close(code === 1005 || code === 1006 || !code ? 1000 : code); } catch (e) { /* already closed */ } };
const send = (ws, m) => { try { ws.send(JSON.stringify(m)); } catch (e) { /* closed */ } };

// a message from a browser: small, a plain object, and at most 100 in ten seconds from one connection
const FLOOD = new WeakMap(), own = (o, k) => (typeof k === 'string' && Object.hasOwn(o, k) ? o[k] : null);
function parse(ws, raw) {
  if (typeof raw !== 'string' || raw.length > 12000) return null;
  const t = Date.now(), f = FLOOD.get(ws) || { t, n: 0 }; if (t - f.t > 10000) { f.t = t; f.n = 0; } f.n++; FLOOD.set(ws, f); if (f.n > 100) { if (f.n === 101) hangUp(ws, 1008); return null; }
  try { const m = JSON.parse(raw); return m && typeof m === 'object' ? m : null; } catch (e) { return null; }
}

// ---------------- Lobby ----------------
const INVITE_MS = 60 * 60e3; // a friend link works for an hour, while the one who made it is on the site
export class Lobby extends DurableObject {
  constructor(ctx, env) { super(ctx, env); this.mem = null; }
  async st() {
    if (!this.mem) this.mem = { ch: (await this.ctx.storage.get('ch')) || {}, playing: (await this.ctx.storage.get('playing')) || {}, games: (await this.ctx.storage.get('games')) || {}, dec: (await this.ctx.storage.get('dec')) || {}, inv: (await this.ctx.storage.get('inv')) || {} };
    return this.mem;
  }
  async save() { const m = this.mem; await this.ctx.storage.put({ ch: m.ch, playing: m.playing, games: m.games, dec: m.dec, inv: m.inv }); }
  socks(uid) { return this.ctx.getWebSockets('u:' + uid); }
  toUser(uid, m) { for (const ws of this.socks(uid)) send(ws, m); }
  all(m) { for (const ws of this.ctx.getWebSockets()) send(ws, m); }
  online() {
    const seen = new Map();
    for (const ws of this.ctx.getWebSockets()) { const a = ws.deserializeAttachment(); if (a && !seen.has(a.uid)) seen.set(a.uid, { name: a.name, flair: a.flair || null, playing: this.mem.playing[a.uid] || null }); }
    return [...seen.values()].sort((x, y) => (!!x.playing - !!y.playing) || x.name.localeCompare(y.name));
  }
  games() { return Object.values(this.mem.games).sort((a, b) => b.at - a.at); }
  pushOnline() { const list = this.online(); this.all({ t: 'online', list, games: this.games() }); }
  // the game this player is in right now, or null. Asks the game itself, so a leftover entry can never lock anyone out.
  async active(uid) {
    const id = this.mem.playing[uid]; if (!id) return null;
    const g = this.mem.games[id];
    if (g && Date.now() - g.at < 5000) return { id, kind: g.kind || 'pvp' }; // just being created
    let alive = false;
    if (g) { try { const ns = g.kind === 'bot' ? this.env.GAME : this.env.PVP, r = await ns.get(ns.idFromName(id)).fetch('https://g/state'); alive = r.ok && (await r.json()).status === 'playing'; } catch (e) { alive = true; } }
    if (alive) return { id, kind: g.kind || 'pvp' };
    this.forget(id); await this.save(); this.pushOnline(); return this.mem.playing[uid] ? this.active(uid) : null;
  }
  forget(id) { delete this.mem.games[id]; for (const [u, x] of Object.entries(this.mem.playing)) if (x === id) delete this.mem.playing[u]; }
  mine(uid) { return Object.values(this.mem.ch).filter(c => c.from.uid === uid || c.to.uid === uid); }
  async drop(c, why, notify = 'both') {
    delete this.mem.ch[c.id];
    if (notify !== 'from') this.toUser(c.to.uid, { t: 'gone', id: c.id, why });
    if (notify !== 'to') this.toUser(c.from.uid, { t: 'gone', id: c.id, why });
  }

  async fetch(req) {
    const url = new URL(req.url); await this.st();
    if (url.pathname === '/ws') {
      const uid = +req.headers.get('x-user'), name = req.headers.get('x-name'), flair = req.headers.get('x-flair') || null;
      if (this.socks(uid).length >= 30) return new Response('Too many tabs', { status: 429 });
      const pair = new WebSocketPair(); this.ctx.acceptWebSocket(pair[1], ['u:' + uid]);
      pair[1].serializeAttachment({ uid, name, flair });
      const isNew = this.socks(uid).length === 1;
      send(pair[1], { t: 'hello', list: this.online(), games: this.games(), challenges: this.mine(uid), playing: this.mem.playing[uid] || null });
      if (isNew) this.pushOnline();
      return new Response(null, { status: 101, webSocket: pair[0] });
    }
    if (url.pathname === '/games') return Response.json({ games: this.games(), online: this.online().length });
    // one game at a time: a new game (bot, clone or rematch) must claim its players first
    if (url.pathname === '/claim' && req.method === 'POST') {
      const b = await req.json();
      for (const u of b.uids) { let cur = await this.active(u);
        // a clone game runs in the player's own tab: after a refresh its room is still closing, and that must not block the next game
        if (cur && cur.kind === 'clone' && b.uids.length === 1) { this.forget(cur.id); cur = null; }
        if (cur) return Response.json({ busy: { uid: u, ...cur } }); }
      if (b.uids.some(u => this.mem.playing[u])) return Response.json({ busy: { uid: 0 } }); // taken while we were asking
      this.mem.games[b.game.id] = { ...b.game, at: Date.now() }; for (const u of b.uids) this.mem.playing[u] = b.game.id;
      for (const u of b.uids) for (const c of this.mine(u)) await this.drop(c, 'playing');
      await this.save(); this.pushOnline(); return Response.json({ ok: true });
    }
    if (url.pathname === '/ended' && req.method === 'POST') { const b = await req.json(); this.forget(b.id); await this.save(); this.pushOnline(); return Response.json({ ok: true }); }
    return new Response('not found', { status: 404 });
  }

  async webSocketMessage(ws, raw) {
    const m = parse(ws, raw); if (!m) return;
    const me = ws.deserializeAttachment(); if (!me) return; await this.st();
    const err = text => send(ws, { t: 'err', text });
    if (m.t === 'ping') return send(ws, { t: 'pong' });
    if (m.t === 'challenge') {
      const tc = String(m.tc); if (!PVP_TCS.includes(tc)) return err('Unknown time control');
      const target = this.online().find(p => p.name.toLowerCase() === String(m.to || '').toLowerCase());
      if (!target) return err('That player is not online any more.');
      const toUid = this.ctx.getWebSockets().map(w => w.deserializeAttachment()).find(a => a && a.name === target.name).uid;
      if (toUid === me.uid) return err("You can't challenge yourself.");
      if (await this.active(toUid)) return err(`${target.name} is playing a game.`);
      if (await this.active(me.uid)) return err('Finish your game first.');
      const blk = this.mem.dec[`b:${toUid}:${me.uid}`]; if (blk && blk > Date.now()) return err(`${target.name} is not taking challenges from you right now.`);
      for (const c of Object.values(this.mem.ch)) if (c.from.uid === me.uid) await this.drop(c, 'cancelled');
      const c = { id: newId().slice(0, 8), from: { uid: me.uid, name: me.name, flair: me.flair }, to: { uid: toUid, name: target.name }, tc, colour: ['w', 'b'].includes(m.colour) ? m.colour : 'r', at: Date.now() };
      this.mem.ch[c.id] = c; await this.save();
      this.toUser(toUid, { t: 'challenge', c }); this.toUser(me.uid, { t: 'sent', c });
      await this.ctx.storage.setAlarm(Date.now() + CHALLENGE_MS + 500);
      return;
    }
    // ---- play a friend: a link anyone can open ----
    if (m.t === 'invite') {
      const tc = String(m.tc); if (!PVP_TCS.includes(tc)) return err('Unknown time control');
      if (await this.active(me.uid)) return err('Finish your game first.');
      const inv = this.mem.inv, now = Date.now(); for (const [k, x] of Object.entries(inv)) if (x.from.uid === me.uid || now - x.at > INVITE_MS) delete inv[k];
      const c = { id: newId().slice(0, 8), from: { uid: me.uid, name: me.name, flair: me.flair }, tc, colour: ['w', 'b'].includes(m.colour) ? m.colour : 'r', at: now };
      inv[c.id] = c; await this.save(); return send(ws, { t: 'invite', id: c.id, tc });
    }
    if (m.t === 'uninvite') { for (const [k, x] of Object.entries(this.mem.inv)) if (x.from.uid === me.uid) delete this.mem.inv[k]; return this.save(); }
    if (m.t === 'peek' || m.t === 'join') {
      const c = own(this.mem.inv, m.id), gone = !c || Date.now() - c.at > INVITE_MS;
      if (gone || (c.from.uid !== me.uid && !this.socks(c.from.uid).length)) return send(ws, { t: 'invited', id: m.id, gone: true });
      if (m.t === 'peek' || c.from.uid === me.uid) return send(ws, { t: 'invited', id: c.id, from: c.from.name, tc: c.tc, colour: c.colour, mine: c.from.uid === me.uid });
      if (await this.active(c.from.uid) || await this.active(me.uid)) return err('One of you is already playing.');
      delete this.mem.inv[c.id]; return this.begin(c, me, err);
    }
    const c = own(this.mem.ch, m.id);
    if (m.t === 'cancel') { if (c && c.from.uid === me.uid) { await this.drop(c, 'cancelled'); await this.save(); } return; }
    if (m.t === 'decline') {
      if (!c || c.to.uid !== me.uid) return;
      const reason = ['later', 'tc', 'casual', 'generic'].includes(m.reason) ? m.reason : 'generic';
      delete this.mem.ch[c.id];
      this.toUser(c.from.uid, { t: 'declined', id: c.id, by: me.name, reason }); this.toUser(me.uid, { t: 'gone', id: c.id, why: 'declined' });
      // three declines in ten minutes: their challenges stop reaching you for ten minutes
      const k = `d:${me.uid}:${c.from.uid}`, now = Date.now(), list = (this.mem.dec[k] || []).filter(t => now - t < DECLINE_WINDOW); list.push(now); this.mem.dec[k] = list;
      if (list.length >= 3) { this.mem.dec[`b:${me.uid}:${c.from.uid}`] = now + DECLINE_BLOCK; this.mem.dec[k] = []; }
      for (const key of Object.keys(this.mem.dec)) { const v = this.mem.dec[key]; if (key.startsWith('b:') ? v < now : !v.length) delete this.mem.dec[key]; }
      await this.save(); return;
    }
    if (m.t === 'accept') {
      if (!c || c.to.uid !== me.uid) return err('That challenge is no longer open.');
      if (!this.socks(c.from.uid).length) { await this.drop(c, 'left'); await this.save(); return err(`${c.from.name} has left.`); }
      if (await this.active(c.from.uid) || await this.active(me.uid)) { await this.drop(c, 'playing'); await this.save(); return err('One of you is already playing.'); }
      return this.begin(c, me, err);
    }
  }
  // both agreed: open the room and send both players there
  async begin(c, me, err) {
      const fromCol = c.colour === 'r' ? (crypto.getRandomValues(new Uint8Array(1))[0] & 1 ? 'w' : 'b') : c.colour;
      const A = c.from, B = { uid: me.uid, name: me.name, flair: me.flair };
      const w = fromCol === 'w' ? A : B, b = fromCol === 'w' ? B : A;
      const id = newId();
      const r = await this.env.PVP.get(this.env.PVP.idFromName(id)).fetch('https://g/init', { method: 'POST', body: JSON.stringify({ id, w, b, tc: c.tc }) });
      if (!r.ok) return err('Could not start the game.');
      // every other challenge from or to either player is gone
      for (const x of Object.values(this.mem.ch)) if ([x.from.uid, x.to.uid].some(u => u === A.uid || u === B.uid)) await this.drop(x, x.id === c.id ? 'accepted' : 'playing');
      this.mem.games[id] = { id, kind: 'pvp', w: { name: w.name, flair: w.flair || null }, b: { name: b.name, flair: b.flair || null }, tc: c.tc, at: Date.now() };
      this.mem.playing[A.uid] = id; this.mem.playing[B.uid] = id;
      await this.save();
      this.toUser(A.uid, { t: 'start', id }); this.toUser(B.uid, { t: 'start', id });
      this.pushOnline();
  }
  async webSocketClose(ws, code) {
    hangUp(ws, code);
    const a = ws.deserializeAttachment(); if (!a) return; await this.st();
    if (this.socks(a.uid).filter(x => x !== ws).length) return;
    // gone from the site: their open challenges go too
    let changed = false; for (const c of this.mine(a.uid)) { await this.drop(c, 'left'); changed = true; }
    if (changed) await this.save();
    this.pushOnline();
  }
  async webSocketError(ws) { return this.webSocketClose(ws); }
  async alarm() {
    await this.st(); const t = Date.now(); let next = 0;
    for (const c of Object.values(this.mem.ch)) { if (t - c.at >= CHALLENGE_MS) await this.drop(c, 'expired'); else next = Math.max(next, c.at + CHALLENGE_MS + 500); }
    await this.save(); if (next) await this.ctx.storage.setAlarm(next);
  }
}

// ---------------- PvpRoom ----------------
const LAGCAP = 500, QUOTA0 = 1500, QUOTA_GAIN = 150, QUOTA_MAX = 3000; // network delay forgiven per move (Lichess-style quota)

export class PvpRoom extends DurableObject {
  constructor(ctx, env) { super(ctx, env); this.s = null; this.ch = null; this.lastChat = {}; }
  async load() {
    if (!this.s) { this.s = await this.ctx.storage.get('g'); if (this.s) this.rebuild(); }
    return this.s;
  }
  // by: who played each move (a founder can move out of turn, so counting moves is not enough)
  rebuild() { const r = replay(Chess, this.s.moves); this.ch = r.ch; this.by = r.list.map(m => m.by); }
  save() { return this.ctx.storage.put('g', this.s); }
  all(m) { for (const ws of this.ctx.getWebSockets()) send(ws, m); }
  turn() { return this.ch.turn(); }
  started() { return this.s.cast || (this.by.includes('w') && this.by.includes('b')); }
  clocks() { const s = this.s, c = { ...s.clk }; if (s.status === 'playing' && this.started()) c[this.turn()] = Math.max(0, c[this.turn()] - (Date.now() - s.turnStart)); return c; }
  here(gone = null) { const r = { w: false, b: false, spec: 0 }; for (const ws of this.ctx.getWebSockets()) { if (ws === gone) continue; const a = ws.deserializeAttachment() || {}; if (a.role === 'w' || a.role === 'b') r[a.role] = true; else r.spec++; } return r; }
  pub(role, founder = false) {
    const s = this.s, h = this.here();
    return { t: 'state', id: s.id, you: role, youFounder: !!founder && (role === 'w' || role === 'b'), free: !!s.free, w: s.w.name, b: s.b.name, bot: s.cast ? other(s.cast) : null, label: s.label || null, wf: s.w.flair || null, bf: s.b.flair || null, tc: s.tcId, base: s.base, inc: s.inc, moves: s.moves, clocks: this.clocks(), turn: this.turn(),
      started: this.started(), status: s.status, winner: s.winner || null, reason: s.reason || null, offers: s.offers, gone: s.gone, here: h, chat: s.chat.slice(-40),
      firstLeft: !this.started() && s.status === 'playing' ? Math.max(0, s.turnStart + firstMoveMs(s.tcId) - Date.now()) : null, goneMs: goneMs(s.tcId), rematch: s.rematchId || null, presets: CHAT, now: Date.now() };
  }
  async fetch(req) {
    const url = new URL(req.url);
    if (url.pathname === '/init' && req.method === 'POST') {
      const b = await req.json(), t = b.cast ? { base: b.base, inc: b.inc } : TCS[b.tc];
      this.s = { id: b.id, w: b.w, b: b.b, tcId: b.tc, base: t.base, inc: t.inc, moves: [], clk: { w: t.base * 1000, b: t.base * 1000 }, quota: { w: QUOTA0, b: QUOTA0 }, turnStart: Date.now(),
        cast: b.cast || null, label: b.label || null, status: 'playing', winner: null, reason: null, offers: { draw: null, takeback: null, rematch: null }, gone: { w: null, b: null }, chat: [], clocksLog: [], created: Date.now(), ended: null, rematchId: null, prev: b.prev || null };
      this.rebuild(); await this.save(); await this.ctx.storage.setAlarm(Date.now() + (b.cast ? 30000 : firstMoveMs(b.tc) + 50));
      return Response.json({ ok: true });
    }
    if (!(await this.load())) return new Response('no game', { status: 404 });
    if (url.pathname === '/state') return Response.json(this.pub(null));
    if (url.pathname === '/ws') {
      const uid = +(req.headers.get('x-user') || 0), s = this.s;
      const role = uid && uid === s.w.uid ? 'w' : uid && uid === s.b.uid ? 'b' : 's';
      const founder = req.headers.get('x-founder') === '1' && !s.cast;
      if (role === 's' && this.ctx.getWebSockets('s').length >= 300) return new Response('Full', { status: 503 });
      const pair = new WebSocketPair(); this.ctx.acceptWebSocket(pair[1], [role]); pair[1].serializeAttachment({ role, uid, founder });
      if (role !== 's' && s.gone[role]) { s.gone[role] = null; await this.save(); }
      send(pair[1], this.pub(role, founder));
      this.all({ t: 'crowd', here: this.here(), gone: s.gone, now: Date.now() });
      return new Response(null, { status: 101, webSocket: pair[0] });
    }
    return new Response('not found', { status: 404 });
  }
  async webSocketMessage(ws, raw) {
    const m = parse(ws, raw); if (!m) return;
    const a = ws.deserializeAttachment() || {}; if (!(await this.load())) return;
    const s = this.s, me = a.role;
    if (m.t === 'ping') return send(ws, { t: 'pong', at: m.at, clocks: this.clocks(), ply: s.moves.length });
    if (m.t === 'sync') return send(ws, this.pub(a.role === 'w' || a.role === 'b' ? a.role : null, a.founder));
    if (me !== 'w' && me !== 'b') return; // spectators only listen
    if (s.cast) return this.castMessage(m);
    const op = other(me), playing = s.status === 'playing';
    switch (m.t) {
      case 'move': {
        const u = String(m.uci || '').slice(0, 5), free = !!m.free, refuse = () => send(ws, { ...this.pub(me, a.founder), refused: true });
        if (!playing || (free && !a.founder) || !/^[a-h][1-8][a-h][1-8][qrbn]?$/.test(u)) return refuse();
        const mine = this.turn() === me, n = s.moves.length;
        if (!free && !mine) return refuse();
        // sent from an older position: fine if only founder free moves came in between and it is still legal
        if (m.ply !== n && !(m.ply >= 0 && m.ply < n && s.moves.slice(m.ply).every(x => x.includes('!')))) return refuse();
        const mv = applyToken(this.ch, free ? u + '!' + op : u);
        if (!mv) { this.rebuild(); return refuse(); }
        const t = Date.now(), wasStarted = this.started();
        if (mine) {
          if (wasStarted) { // the clock was running for this move
            // a premove costs exactly 0.1 s, like on chess.com, and no move costs less; the network delay on top is forgiven from the same quota as always
            const spent = t - s.turnStart, comp = Math.min(m.pre ? Math.max(0, spent - PREMOVE_MS) : Math.max(0, +m.lag || 0), LAGCAP, s.quota[me], spent);
            s.quota[me] = Math.min(QUOTA_MAX, s.quota[me] - comp + QUOTA_GAIN);
            s.clk[me] -= Math.max(PREMOVE_MS, spent - comp);
            if (s.clk[me] <= 0) { this.rebuild(); s.clk[me] = 0; return this.flag(me); }
            s.clk[me] += s.inc * 1000;
          }
          s.turnStart = t;
        } // out of turn (founder): the opponent's clock just keeps running
        s.moves.push(mv.uci); this.by.push(mv.by); if (free) s.free = true;
        if (!wasStarted && this.started()) s.turnStart = t;
        s.clocksLog.push(Math.round(s.clk[me] / 10));
        if (s.offers.draw === op) s.offers.draw = null; if (s.offers.takeback) s.offers.takeback = null;
        this.sendMove(mv);
        if (mv.captured === 'k') return this.end(me, 'King captured'); // only possible after a free move
        if (await this.checkEnd()) return;
        await this.save(); return this.arm();
      }
      case 'abort': if (playing && !this.started()) return this.end(null, 'Game aborted'); return;
      case 'resign': if (playing) return this.started() ? this.end(op, (me === 'w' ? 'White' : 'Black') + ' resigned') : this.end(null, 'Game aborted'); return;
      case 'draw-offer':
        if (!playing || !this.started()) return;
        if (s.offers.draw === op) return this.end('d', 'Draw by agreement');
        s.offers.draw = me; break;
      case 'draw-no': if (s.offers.draw === op) s.offers.draw = null; else if (s.offers.draw === me) s.offers.draw = null; else return; break;
      case 'tb-offer': if (!playing || !this.by.includes(me) || s.offers.takeback) return; s.offers.takeback = me; break;
      case 'tb-no': if (!s.offers.takeback) return; s.offers.takeback = null; break;
      case 'tb-yes': {
        if (!playing || s.offers.takeback !== op) return;
        // undo back to the proposer's turn
        while (s.moves.length) { s.moves.pop(); s.clocksLog.pop(); if (this.by.pop() === op) break; } this.rebuild();
        s.offers.takeback = null; s.turnStart = Date.now(); await this.save(); await this.arm();
        for (const w of this.ctx.getWebSockets()) { const x = w.deserializeAttachment() || {}; send(w, this.pub(x.role, x.founder)); }
        return;
      }
      case 'claim': {
        if (!playing || !s.gone[op] || Date.now() - s.gone[op] < goneMs(s.tcId)) return;
        return m.draw ? this.end('d', 'Draw: opponent left') : this.end(me, (op === 'w' ? 'White' : 'Black') + ' left the game');
      }
      case 'chat': {
        // free text (Lichess-style limits) or one of the quick phrases
        const text = m.i != null ? CHAT[+m.i] : cleanChat(m.text); if (!text) return;
        const t = Date.now(), log = (this.lastChat[me] ||= []).filter(x => t - x < 30000);
        if (log.length && t - log.at(-1) < 700 || log.length >= 12) return send(ws, { t: 'chat-slow' });
        log.push(t); this.lastChat[me] = log;
        const line = { by: me, text, at: t }; s.chat.push(line); s.chat = s.chat.slice(-100); await this.save();
        return this.all({ t: 'chat', line });
      }
      case 'rematch': {
        if (playing) return;
        if (s.rematchId) return send(ws, { t: 'rematch', id: s.rematchId });
        if (s.offers.rematch === op) return this.rematch();
        s.offers.rematch = me; break;
      }
      case 'rematch-no': if (!s.offers.rematch) return; s.offers.rematch = null; break;
      default: return;
    }
    await this.save();
    this.all({ t: 'offers', offers: s.offers });
  }
  sendMove(mv) {
    const s = this.s;
    this.all({ t: 'move', uci: mv.uci, san: mv.san, ply: s.moves.length, clocks: this.clocks(), offers: s.offers, started: this.started(), firstLeft: !this.started() ? Math.max(0, s.turnStart + firstMoveMs(s.tcId) - Date.now()) : null, free: mv.free || undefined, fen: mv.fen });
  }
  lobby(path, body) { return this.env.LOBBY.get(this.env.LOBBY.idFromName('lobby')).fetch('https://l' + path, { method: 'POST', body: JSON.stringify(body) }).then(r => r.json()); }
  // both agreed: the same game with colours swapped. Nothing is marked as done until the new game really exists.
  async rematch() {
    const s = this.s, id = newId(), w = s.b, b = s.w, pl = x => ({ name: x.name, flair: x.flair || null });
    s.offers.rematch = null;
    const fail = async text => { await this.save(); this.all({ t: 'offers', offers: s.offers }); this.all({ t: 'err', text }); };
    try {
      const c = await this.lobby('/claim', { uids: [w.uid, b.uid], game: { id, kind: 'pvp', w: pl(w), b: pl(b), tc: s.tcId } });
      if (c.busy) return fail(`${c.busy.uid === w.uid ? w.name : c.busy.uid === b.uid ? b.name : 'One of you'} is already in another game.`);
      const r = await this.env.PVP.get(this.env.PVP.idFromName(id)).fetch('https://g/init', { method: 'POST', body: JSON.stringify({ id, w, b, tc: s.tcId, prev: s.id }) });
      if (!r.ok) throw new Error('init');
    } catch (e) { console.error(e); await this.lobby('/ended', { id }).catch(() => {}); return fail('Could not start the rematch. Try again.'); }
    s.rematchId = id; await this.save(); this.all({ t: 'rematch', id });
  }
  // a clone game runs in the player's browser; it reports its moves here so others can watch
  async castMessage(m) {
    const s = this.s; if (s.status !== 'playing') return;
    if (m.t === 'cast' && Array.isArray(m.moves) && m.moves.length <= 600 && m.clocks) {
      const ms = v => Math.max(0, Math.min(36e5, Math.round(+v || 0)));
      if (s.moves.some((u, i) => m.moves[i] !== u)) return;
      for (const u of m.moves.slice(s.moves.length)) {
        const mv = /^[a-h][1-8][a-h][1-8][qrbn]?$/.test(u) ? applyToken(this.ch, u) : null; if (!mv) { this.rebuild(); break; }
        s.moves.push(mv.uci); this.by.push(mv.by); s.clk = { w: ms(m.clocks.w), b: ms(m.clocks.b) }; s.turnStart = Date.now(); this.sendMove(mv);
      }
      await this.save(); return this.arm();
    }
    if (m.t === 'cast-end') { s.turnStart = Date.now(); return this.end(['w', 'b', 'd'].includes(m.winner) ? m.winner : null, String(m.reason || '').replace(/[^\w •½-]/g, '').slice(0, 40)); }
  }
  async webSocketClose(ws, code) {
    hangUp(ws, code);
    const a = ws.deserializeAttachment() || {}; if (!(await this.load())) return;
    const s = this.s, player = a.role === 'w' || a.role === 'b';
    if (player && !this.ctx.getWebSockets(a.role).filter(x => x !== ws).length) {
      if (s.status === 'playing') { s.gone[a.role] = Date.now(); await this.save(); if (s.cast) await this.ctx.storage.setAlarm(Date.now() + 8000); }
      else if (s.offers.rematch === a.role) { s.offers.rematch = null; await this.save(); this.all({ t: 'offers', offers: s.offers }); }
    }
    this.all({ t: 'crowd', here: this.here(ws), gone: s.gone, now: Date.now() });
  }
  async webSocketError(ws) { return this.webSocketClose(ws); }
  // next deadline: first-move limit, or the flag of the side to move
  async arm() {
    const s = this.s; if (s.status !== 'playing') return this.ctx.storage.deleteAlarm();
    if (s.cast) return this.ctx.storage.setAlarm(Date.now() + 20 * 60000);
    const at = this.started() ? s.turnStart + s.clk[this.turn()] : s.turnStart + firstMoveMs(s.tcId);
    await this.ctx.storage.setAlarm(at + 30);
  }
  async alarm() {
    if (!(await this.load()) || this.s.status !== 'playing') return;
    const s = this.s, t = Date.now();
    if (s.cast) { const idle = t - s.turnStart > 19 * 60000; if (idle || !this.ctx.getWebSockets(s.cast).length) return this.end(null, 'Player left'); return this.arm(); }
    if (!this.started()) { if (t >= s.turnStart + firstMoveMs(s.tcId)) return this.end(null, 'Game aborted'); return this.arm(); }
    const side = this.turn();
    if (t >= s.turnStart + s.clk[side]) { s.clk[side] = 0; return this.flag(side); }
    return this.arm();
  }
  // time out: the other side wins, unless it cannot possibly mate (draw)
  flag(side) { const win = other(side); return mating(this.ch, win) ? this.end(win, 'Time out') : this.end('d', 'Time out • Insufficient material'); }
  async checkEnd() {
    const c = this.ch, mover = other(this.turn());
    if (c.isCheckmate()) { await this.end(mover, 'Checkmate'); return true; }
    if (c.isStalemate()) { await this.end('d', 'Stalemate'); return true; }
    if (c.isInsufficientMaterial()) { await this.end('d', 'Insufficient material'); return true; }
    if (c.isThreefoldRepetition()) { await this.end('d', 'Threefold repetition'); return true; }
    if (c.isDraw()) { await this.end('d', 'Fifty moves rule'); return true; }
    return false;
  }
  // winner: 'w' | 'b' | 'd' (draw) | null (aborted)
  async end(winner, reason) {
    const s = this.s; if (s.status !== 'playing') return;
    if (this.started() && !s.cast) { const side = this.turn(); s.clk[side] = Math.max(0, s.clk[side] - (Date.now() - s.turnStart)); }
    s.status = 'over'; s.winner = winner; s.reason = reason; s.ended = Date.now(); s.offers.draw = null; s.offers.takeback = null;
    await this.ctx.storage.deleteAlarm(); await this.save();
    this.all({ t: 'end', winner, reason, clocks: { ...s.clk } });
    if (winner && !s.cast) await this.env.DB.prepare('INSERT OR REPLACE INTO pvp_games (id, white_id, black_id, tc, moves, clocks, result, reason, created_at, ended_at, chat) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)')
      .bind(s.id, s.w.uid, s.b.uid, +s.tcId, s.moves.join(' '), s.clocksLog.join(' '), winner, s.free ? reason + ' • founder free moves' : reason, s.created, s.ended, JSON.stringify(s.chat)).run().catch(e => console.error(e));
    await this.lobby('/ended', { id: s.id }).catch(() => {});
  }
}
// chat: one line, at most 140 characters, no links, a few words masked
const MASK = /\b(fuck(?:ing|er|ed)?|cunt|nigg(?:er|a)s?|fag(?:got)?s?|retard(?:ed)?|kys|whore|slut|bitch(?:es)?|dick(?:head)?)\b/gi;
function cleanChat(v) {
  let t = String(v || '').replace(/[\u0000-\u001f\u007f\u200b-\u200f\u202a-\u202e]/g, '').replace(/\s+/g, ' ').trim().slice(0, 140);
  if (!t) return '';
  if (/(https?:\/\/|www\.|\b[a-z0-9-]+\.(com|net|org|io|gg|ru|xyz|me|tv|ly)\b|discord\.gg)/i.test(t)) return '[link removed]';
  return t.replace(MASK, w => w[0] + '*'.repeat(w.length - 1)).replace(/(.)\1{6,}/g, '$1$1$1');
}
function mating(ch, color) {
  const all = ch.board().flat().filter(Boolean);
  const mine = all.filter(p => p.color === color && p.type !== 'k'), theirs = all.filter(p => p.color !== color && p.type !== 'k');
  if (!mine.length) return false;
  if (mine.length === 1 && (mine[0].type === 'n' || mine[0].type === 'b') && !theirs.length) return false;
  return true;
}
