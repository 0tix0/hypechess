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
import { PVP_TCS, TCS } from '../../site/js/shared/config.js';
import { freeMove } from '../../site/js/shared/freemove.js';

export const CHAT = ['Hello', 'Good luck', 'Have fun!', 'You too!', 'Good game', 'Well played', 'Thank you', "I've got to go", 'Bye!'];
const CHALLENGE_MS = 120000, DECLINE_WINDOW = 600000, DECLINE_BLOCK = 600000;
const newId = () => [...crypto.getRandomValues(new Uint8Array(16))].map(x => 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_'[x & 63]).join('');
const fast = tc => TCS[tc] && (TCS[tc].pool === 'hyper' || TCS[tc].pool === 'bullet');
const firstMoveMs = tc => (fast(tc) ? 15000 : 30000);
const goneMs = tc => (fast(tc) ? 10000 : 30000);
const other = c => (c === 'w' ? 'b' : 'w');
const send = (ws, m) => { try { ws.send(JSON.stringify(m)); } catch (e) { /* closed */ } };

// ---------------- Lobby ----------------
export class Lobby extends DurableObject {
  constructor(ctx, env) { super(ctx, env); this.mem = null; }
  async st() {
    if (!this.mem) this.mem = { ch: (await this.ctx.storage.get('ch')) || {}, playing: (await this.ctx.storage.get('playing')) || {}, games: (await this.ctx.storage.get('games')) || {}, dec: (await this.ctx.storage.get('dec')) || {} };
    return this.mem;
  }
  async save() { const m = this.mem; await this.ctx.storage.put({ ch: m.ch, playing: m.playing, games: m.games, dec: m.dec }); }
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
      const pair = new WebSocketPair(); this.ctx.acceptWebSocket(pair[1], ['u:' + uid]);
      pair[1].serializeAttachment({ uid, name, flair });
      const isNew = this.socks(uid).length === 1;
      send(pair[1], { t: 'hello', list: this.online(), games: this.games(), challenges: this.mine(uid), playing: this.mem.playing[uid] || null });
      if (isNew) this.pushOnline();
      return new Response(null, { status: 101, webSocket: pair[0] });
    }
    if (url.pathname === '/games') return Response.json({ games: this.games(), online: this.online().length });
    if (url.pathname === '/playing' && req.method === 'POST') { // from PvpRoom: a game started or ended
      const b = await req.json();
      if (b.game) { this.mem.games[b.game.id] = b.game; for (const u of b.uids) this.mem.playing[u] = b.game.id; }
      if (b.ended) { delete this.mem.games[b.ended]; for (const u of b.uids) if (this.mem.playing[u] === b.ended) delete this.mem.playing[u]; }
      await this.save(); this.pushOnline(); return Response.json({ ok: true });
    }
    return new Response('not found', { status: 404 });
  }

  async webSocketMessage(ws, raw) {
    let m; try { m = JSON.parse(raw); } catch (e) { return; }
    const me = ws.deserializeAttachment(); if (!me) return; await this.st();
    const err = text => send(ws, { t: 'err', text });
    if (m.t === 'ping') return send(ws, { t: 'pong' });
    if (m.t === 'challenge') {
      const tc = String(m.tc); if (!PVP_TCS.includes(tc)) return err('Unknown time control');
      const target = this.online().find(p => p.name.toLowerCase() === String(m.to || '').toLowerCase());
      if (!target) return err('That player is not online any more.');
      const toUid = this.ctx.getWebSockets().map(w => w.deserializeAttachment()).find(a => a && a.name === target.name).uid;
      if (toUid === me.uid) return err("You can't challenge yourself.");
      if (this.mem.playing[toUid]) return err(`${target.name} is playing a game.`);
      if (this.mem.playing[me.uid]) return err('Finish your game first.');
      const blk = this.mem.dec[`b:${toUid}:${me.uid}`]; if (blk && blk > Date.now()) return err(`${target.name} is not taking challenges from you right now.`);
      for (const c of Object.values(this.mem.ch)) if (c.from.uid === me.uid) await this.drop(c, 'cancelled');
      const c = { id: newId().slice(0, 8), from: { uid: me.uid, name: me.name, flair: me.flair }, to: { uid: toUid, name: target.name }, tc, colour: ['w', 'b'].includes(m.colour) ? m.colour : 'r', at: Date.now() };
      this.mem.ch[c.id] = c; await this.save();
      this.toUser(toUid, { t: 'challenge', c }); this.toUser(me.uid, { t: 'sent', c });
      await this.ctx.storage.setAlarm(Date.now() + CHALLENGE_MS + 500);
      return;
    }
    const c = m.id && this.mem.ch[m.id];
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
      if (this.mem.playing[c.from.uid] || this.mem.playing[me.uid]) { await this.drop(c, 'playing'); await this.save(); return err('One of you is already playing.'); }
      const fromCol = c.colour === 'r' ? (crypto.getRandomValues(new Uint8Array(1))[0] & 1 ? 'w' : 'b') : c.colour;
      const A = c.from, B = { uid: me.uid, name: me.name, flair: me.flair };
      const w = fromCol === 'w' ? A : B, b = fromCol === 'w' ? B : A;
      const id = newId();
      const r = await this.env.PVP.get(this.env.PVP.idFromName(id)).fetch('https://g/init', { method: 'POST', body: JSON.stringify({ id, w, b, tc: c.tc }) });
      if (!r.ok) return err('Could not start the game.');
      // every other challenge from or to either player is gone
      for (const x of Object.values(this.mem.ch)) if ([x.from.uid, x.to.uid].some(u => u === A.uid || u === B.uid)) await this.drop(x, x.id === c.id ? 'accepted' : 'playing');
      this.mem.games[id] = { id, w: { name: w.name, flair: w.flair || null }, b: { name: b.name, flair: b.flair || null }, tc: c.tc, at: Date.now() };
      this.mem.playing[A.uid] = id; this.mem.playing[B.uid] = id;
      await this.save();
      this.toUser(A.uid, { t: 'start', id }); this.toUser(B.uid, { t: 'start', id });
      this.pushOnline(); return;
    }
  }
  async webSocketClose(ws) {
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
  // founder free moves are stored with a trailing '!' and replayed without the rules
  rebuild() { this.ch = new Chess(); this.s.moves.forEach((u, i) => { if (u.endsWith('!')) freeMove(this.ch, u.slice(0, -1), i % 2 ? 'w' : 'b'); else this.ch.move({ from: u.slice(0, 2), to: u.slice(2, 4), promotion: u[4] || 'q' }); }); }
  save() { return this.ctx.storage.put('g', this.s); }
  all(m) { for (const ws of this.ctx.getWebSockets()) send(ws, m); }
  turn() { return this.s.moves.length % 2 === 0 ? 'w' : 'b'; }
  started() { return this.s.moves.length >= 2; }
  clocks() { const s = this.s, c = { ...s.clk }; if (s.status === 'playing' && this.started()) c[this.turn()] = Math.max(0, c[this.turn()] - (Date.now() - s.turnStart)); return c; }
  here() { const r = { w: false, b: false, spec: 0 }; for (const ws of this.ctx.getWebSockets()) { const a = ws.deserializeAttachment() || {}; if (a.role === 'w' || a.role === 'b') r[a.role] = true; else r.spec++; } return r; }
  pub(role, founder = false) {
    const s = this.s, h = this.here();
    return { t: 'state', id: s.id, you: role, youFounder: !!founder && (role === 'w' || role === 'b'), free: !!s.free, w: s.w.name, b: s.b.name, wf: s.w.flair || null, bf: s.b.flair || null, tc: s.tcId, base: s.base, inc: s.inc, moves: s.moves, clocks: this.clocks(), turn: this.turn(),
      started: this.started(), status: s.status, winner: s.winner || null, reason: s.reason || null, offers: s.offers, gone: s.gone, here: h, chat: s.chat.slice(-40),
      firstLeft: !this.started() && s.status === 'playing' ? Math.max(0, s.turnStart + firstMoveMs(s.tcId) - Date.now()) : null, goneMs: goneMs(s.tcId), rematch: s.rematchId || null, presets: CHAT };
  }
  async fetch(req) {
    const url = new URL(req.url);
    if (url.pathname === '/init' && req.method === 'POST') {
      const b = await req.json(), t = TCS[b.tc];
      this.s = { id: b.id, w: b.w, b: b.b, tcId: b.tc, base: t.base, inc: t.inc, moves: [], clk: { w: t.base * 1000, b: t.base * 1000 }, quota: { w: QUOTA0, b: QUOTA0 }, turnStart: Date.now(),
        status: 'playing', winner: null, reason: null, offers: { draw: null, takeback: null, rematch: null }, gone: { w: null, b: null }, chat: [], clocksLog: [], created: Date.now(), ended: null, rematchId: null, prev: b.prev || null };
      this.ch = new Chess(); await this.save(); await this.ctx.storage.setAlarm(Date.now() + firstMoveMs(b.tc) + 50);
      await this.env.LOBBY.get(this.env.LOBBY.idFromName('lobby')).fetch('https://l/playing', { method: 'POST', body: JSON.stringify({ uids: [b.w.uid, b.b.uid], game: { id: b.id, w: { name: b.w.name, flair: b.w.flair || null }, b: { name: b.b.name, flair: b.b.flair || null }, tc: b.tc, at: Date.now() } }) }).catch(() => {});
      return Response.json({ ok: true });
    }
    if (!(await this.load())) return new Response('no game', { status: 404 });
    if (url.pathname === '/state') return Response.json(this.pub(null));
    if (url.pathname === '/ws') {
      const uid = +(req.headers.get('x-user') || 0), s = this.s;
      const role = uid && uid === s.w.uid ? 'w' : uid && uid === s.b.uid ? 'b' : 's';
      const founder = req.headers.get('x-founder') === '1';
      const pair = new WebSocketPair(); this.ctx.acceptWebSocket(pair[1], [role]); pair[1].serializeAttachment({ role, uid, founder });
      if (role !== 's' && s.gone[role]) { s.gone[role] = null; await this.save(); }
      send(pair[1], this.pub(role, founder));
      this.all({ t: 'crowd', here: this.here(), gone: s.gone });
      return new Response(null, { status: 101, webSocket: pair[0] });
    }
    return new Response('not found', { status: 404 });
  }
  async webSocketMessage(ws, raw) {
    let m; try { m = JSON.parse(raw); } catch (e) { return; }
    const a = ws.deserializeAttachment() || {}; if (!(await this.load())) return;
    const s = this.s, me = a.role;
    if (m.t === 'ping') return send(ws, { t: 'pong', at: m.at, clocks: this.clocks(), ply: s.moves.length });
    if (m.t === 'sync') return send(ws, this.pub(a.role === 'w' || a.role === 'b' ? a.role : null, a.founder));
    if (me !== 'w' && me !== 'b') return; // spectators only listen
    const op = other(me), playing = s.status === 'playing';
    switch (m.t) {
      case 'move': {
        if (!playing || this.turn() !== me || m.ply !== s.moves.length) return send(ws, this.pub(me, a.founder));
        const u = String(m.uci || '').slice(0, 5), free = !!m.free; let mv = null;
        if (free) { if (!a.founder) return send(ws, this.pub(me, false)); mv = freeMove(this.ch, u, op); if (mv) mv.san = u.slice(0, 2) + '-' + u.slice(2, 4) + '!'; }
        else { try { mv = this.ch.move({ from: u.slice(0, 2), to: u.slice(2, 4), promotion: u[4] || 'q' }); } catch (e) {} }
        if (!mv) { this.rebuild(); return send(ws, this.pub(me, a.founder)); }
        const t = Date.now();
        if (this.started()) { // the clock was running for this move
          const spent = t - s.turnStart, comp = Math.min(Math.max(0, +m.lag || 0), LAGCAP, s.quota[me], spent);
          s.quota[me] = Math.min(QUOTA_MAX, s.quota[me] - comp + QUOTA_GAIN);
          s.clk[me] -= spent - comp;
          if (s.clk[me] <= 0) { this.rebuild(); s.clk[me] = 0; return this.flag(me); }
          s.clk[me] += s.inc * 1000;
        }
        s.moves.push(free ? mv.from + mv.to + '!' : mv.from + mv.to + (mv.promotion || '')); if (free) s.free = true;
        s.clocksLog.push(Math.round(s.clk[me] / 10)); s.turnStart = t;
        if (s.offers.draw === op) s.offers.draw = null; if (s.offers.takeback) s.offers.takeback = null;
        this.all({ t: 'move', uci: s.moves.at(-1), san: mv.san, ply: s.moves.length, clocks: this.clocks(), offers: s.offers, started: this.started(),
          firstLeft: !this.started() ? firstMoveMs(s.tcId) : null, free: free || undefined, fen: free ? this.ch.fen() : undefined });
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
      case 'tb-offer': if (!playing || s.moves.length < (me === 'w' ? 1 : 2) || s.offers.takeback) return; s.offers.takeback = me; break;
      case 'tb-no': if (!s.offers.takeback) return; s.offers.takeback = null; break;
      case 'tb-yes': {
        if (!playing || s.offers.takeback !== op) return;
        // undo back to the proposer's turn
        const n = this.turn() === op ? 2 : 1; for (let i = 0; i < n && s.moves.length; i++) { s.moves.pop(); s.clocksLog.pop(); } this.rebuild();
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
        if (playing || s.rematchId) return;
        if (s.offers.rematch === op) return this.rematch();
        s.offers.rematch = me; break;
      }
      case 'rematch-no': if (!s.offers.rematch) return; s.offers.rematch = null; break;
      default: return;
    }
    await this.save();
    this.all({ t: 'offers', offers: s.offers });
  }
  async rematch() {
    const s = this.s, id = newId();
    s.rematchId = id; s.offers.rematch = null; await this.save();
    const r = await this.env.PVP.get(this.env.PVP.idFromName(id)).fetch('https://g/init', { method: 'POST', body: JSON.stringify({ id, w: s.b, b: s.w, tc: s.tcId, prev: s.id }) });
    if (r.ok) this.all({ t: 'rematch', id });
  }
  async webSocketClose(ws) {
    const a = ws.deserializeAttachment() || {}; if (!(await this.load())) return;
    const s = this.s;
    if ((a.role === 'w' || a.role === 'b') && s.status === 'playing' && !this.ctx.getWebSockets(a.role).filter(x => x !== ws).length) { s.gone[a.role] = Date.now(); await this.save(); }
    this.all({ t: 'crowd', here: this.here(), gone: s.gone });
  }
  async webSocketError(ws) { return this.webSocketClose(ws); }
  // next deadline: first-move limit, or the flag of the side to move
  async arm() {
    const s = this.s; if (s.status !== 'playing') return this.ctx.storage.deleteAlarm();
    const at = this.started() ? s.turnStart + s.clk[this.turn()] : s.turnStart + firstMoveMs(s.tcId);
    await this.ctx.storage.setAlarm(at + 30);
  }
  async alarm() {
    if (!(await this.load()) || this.s.status !== 'playing') return;
    const s = this.s, t = Date.now();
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
    if (this.started()) { const side = this.turn(); s.clk[side] = Math.max(0, s.clk[side] - (Date.now() - s.turnStart)); }
    s.status = 'over'; s.winner = winner; s.reason = reason; s.ended = Date.now(); s.offers.draw = null; s.offers.takeback = null;
    await this.ctx.storage.deleteAlarm(); await this.save();
    this.all({ t: 'end', winner, reason, clocks: { ...s.clk } });
    if (winner) await this.env.DB.prepare('INSERT OR REPLACE INTO pvp_games (id, white_id, black_id, tc, moves, clocks, result, reason, created_at, ended_at, chat) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)')
      .bind(s.id, s.w.uid, s.b.uid, +s.tcId, s.moves.join(' '), s.clocksLog.join(' '), winner, s.free ? reason + ' • founder free moves' : reason, s.created, s.ended, JSON.stringify(s.chat)).run().catch(e => console.error(e));
    await this.env.LOBBY.get(this.env.LOBBY.idFromName('lobby')).fetch('https://l/playing', { method: 'POST', body: JSON.stringify({ uids: [s.w.uid, s.b.uid], ended: s.id }) }).catch(() => {});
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
