// hypechess — GameRoom: the server referee for one rated game vs a bot (AGPL-3.0-or-later)
//
// The server owns the clocks and the rules. The bot's move is computed in the player's browser from a
// seed the server hands out (Stockfish can't run inside a Worker), but the server decides how long the
// bot "thinks" (same seed), charges the bot's clock itself, and starts the player's clock when the bot's
// think time is up, whether or not the browser has delivered the move. Rated games keep the seed, so a
// nightly check can replay the bot's moves and void games where the browser was tampered with.
//
// Lag compensation follows Lichess's quota idea: a little network delay is forgiven per move, steady
// high lag burns through the quota.
import { DurableObject } from 'cloudflare:workers';
import { Chess } from 'chess.js';
import { thinkMs } from '../../site/js/shared/botcore.js';
import { rate } from '../../site/js/shared/glicko2.js';
import { freeMove } from '../../site/js/shared/freemove.js';
import { getConfig } from './config.js';

const LAG = { 15: [150, 450, 1050, 300], 30: [250, 750, 1750, 400], 60: [350, 1050, 2450, 500], 120: [450, 1350, 3150, 600], 180: [500, 1500, 3500, 700], 182: [500, 1500, 3500, 700], 300: [550, 1650, 3850, 800] };
const lagOf = s => LAG[s.tcId] || LAG[s.base] || LAG[60]; // gain, start, max, per-move cap (ms)
const FIRST_MOVE_MS = 15000, BOT_RD = 60;
const day = t => new Date(t).toISOString().slice(0, 10);

export class GameRoom extends DurableObject {
  constructor(ctx, env) { super(ctx, env); this.s = null; this.ch = null; }
  async load() {
    if (!this.s) { this.s = await this.ctx.storage.get('g'); if (this.s) { this.ch = new Chess(); for (const m of this.s.moves) this.ch.move({ from: m.slice(0, 2), to: m.slice(2, 4), promotion: m[4] }); } }
    return this.s;
  }
  save() { return this.ctx.storage.put('g', this.s); }
  send(msg) { for (const ws of this.ctx.getWebSockets()) { try { ws.send(JSON.stringify(msg)); } catch (e) {} } }
  pub() { const s = this.s; return { t: 'state', id: s.id, fen: this.ch.fen(), moves: s.moves, me: s.me, founder: !!s.founder, sandbox: !!s.sandbox, fen0: s.sandbox ? this.ch.fen() : undefined, base: s.base, tc: s.tcId || s.base, inc: s.inc || 0, botR: s.botR, rated: s.rated, clocks: this.clocks(), turn: this.turn(), status: s.status, seed: s.seed, knob: s.knob, botDueIn: s.botDue ? Math.max(0, s.botDue - Date.now()) : null, result: s.result, reason: s.reason, rating: s.rating || null, ply: s.moves.length }; }
  turn() { return this.ch.turn() === this.s.me ? 'me' : 'bot'; }
  // clocks as of now (ms), counting the running side
  clocks() {
    const s = this.s, t = Date.now(), c = { me: s.clk.me, bot: s.clk.bot };
    if (s.status === 'playing' && s.started) { if (this.turn() === 'me' && t > s.turnStart) c.me = Math.max(0, c.me - (t - s.turnStart)); }
    return c;
  }

  async fetch(req) {
    const url = new URL(req.url);
    if (url.pathname === '/init') {
      if (await this.load()) return Response.json({ error: 'exists' }, { status: 409 });
      const o = await req.json();
      this.s = { ...o, moves: [], clk: { me: o.base * 1000, bot: o.base * 1000 }, status: 'playing', started: false, quota: (LAG[o.tcId] || LAG[o.base] || LAG[60])[1], tcId: o.tcId || o.base, inc: o.inc || 0, turnStart: Date.now(), botDue: null, thinks: [], clocksLog: [], created: Date.now() };
      this.ch = new Chess();
      await this.save();
      await this.ctx.storage.setAlarm(Date.now() + FIRST_MOVE_MS + 5000); // abort if nobody shows up
      return Response.json({ ok: true });
    }
    if (url.pathname === '/ws') {
      if (!(await this.load())) return new Response('No game', { status: 404 });
      if (req.headers.get('x-user') !== String(this.s.userId)) return new Response('Not your game', { status: 403 });
      const pair = new WebSocketPair(); this.ctx.acceptWebSocket(pair[1]);
      pair[1].send(JSON.stringify(this.pub()));
      if (this.s.status === 'playing' && this.turn() === 'bot' && !this.s.botDue) await this.botTurn();
      if (this.s.status === 'playing' && this.turn() === 'me' && !this.s.started) { this.s.turnStart = Date.now(); await this.save(); await this.ctx.storage.setAlarm(Date.now() + FIRST_MOVE_MS); }
      return new Response(null, { status: 101, webSocket: pair[0] });
    }
    if (url.pathname === '/state') { if (!(await this.load())) return new Response('No game', { status: 404 }); return Response.json(this.pub()); }
    return new Response('Not found', { status: 404 });
  }

  async webSocketMessage(ws, raw) {
    if (!(await this.load()) || typeof raw !== 'string' || raw.length > 300) return;
    let m; try { m = JSON.parse(raw); } catch (e) { return; }
    const s = this.s;
    if (m.t === 'ping') return ws.send(JSON.stringify({ t: 'pong', clocks: this.clocks(), at: m.at }));
    if (s.status !== 'playing') return ws.send(JSON.stringify(this.pub()));
    if (m.t === 'resign') return this.end(s.moves.length < 2 ? 'abort' : 'loss', s.moves.length < 2 ? 'Aborted' : 'Resigned');
    if (m.t === 'move' && this.turn() === 'me') return this.userMove(m);
    if (m.t === 'bot' && this.turn() === 'bot') return this.botMove(m);
  }
  async webSocketClose() {}

  apply(uci) {
    let mv = null; try { mv = this.ch.move({ from: uci.slice(0, 2), to: uci.slice(2, 4), promotion: uci[4] || 'q' }); } catch (e) {}
    if (mv) this.s.moves.push(mv.from + mv.to + (mv.promotion || ''));
    return mv;
  }
  async userMove(m) {
    const s = this.s, t = Date.now();
    if (typeof m.uci !== 'string' || !/^[a-h][1-8][a-h][1-8][qrbn]?$/.test(m.uci) || m.ply !== s.moves.length) return;
    let charge = 0;
    if (s.started) {
      const elapsed = Math.max(0, t - s.turnStart);
      const clientThink = m.pre ? 0 : Math.max(0, Math.min(elapsed, +m.think || 0));
      const [gain, , max, cap] = lagOf(s);
      const comp = Math.min(Math.max(0, elapsed - clientThink), s.quota, cap);
      charge = elapsed - comp; s.quota = Math.min(max, s.quota - comp + gain);
      if (s.clk.me - charge <= 0) { s.clk.me = 0; return this.flag('me'); }
    }
    let mv;
    if (m.free && s.founder) { mv = freeMove(this.ch, m.uci, s.me === 'w' ? 'b' : 'w'); if (mv) { s.moves.push(m.uci.slice(0, 4) + '!'); s.sandbox = true; } }
    else mv = this.apply(m.uci);
    if (!mv) return this.send(this.pub());
    s.clk.me -= charge; if (s.started && s.inc) s.clk.me += s.inc * 1000; s.thinks.push(m.pre ? -1 : Math.round(charge)); s.clocksLog.push(s.clk.me);
    s.started = true;
    this.send({ t: 'moved', by: 'me', uci: s.moves.at(-1).replace('!', ''), free: !!mv.free, fen: mv.free ? this.ch.fen() : undefined, ply: s.moves.length, clocks: { me: s.clk.me, bot: s.clk.bot } });
    if (await this.checkEnd()) return;
    await this.botTurn();
  }
  async botTurn() {
    const s = this.s, ply = s.moves.length, last = this.ch.history({ verbose: true }).at(-1);
    const legal = this.ch.moves({ verbose: true });
    const ms = thinkMs(s.seed, { ply, legal: legal.length, recapture: !!(last && last.captured && legal.some(x => x.to === last.to)), clockMs: s.clk.bot, baseS: s.base, R: s.botR });
    s.botThink = ms; s.botDue = Date.now() + ms;
    // the player's clock starts when the bot's think time is up; if the browser never delivers the bot
    // move, the player's own clock runs out (no stalling by withholding it)
    await this.save();
    await this.ctx.storage.setAlarm(s.botDue + (s.started ? s.clk.me : FIRST_MOVE_MS) + 50);
    this.send({ t: 'botTurn', ply, dueIn: ms, clocks: { me: s.clk.me, bot: s.clk.bot } });
  }
  async botMove(m) {
    const s = this.s;
    if (typeof m.uci !== 'string' || m.ply !== s.moves.length || !s.botDue) return;
    const mv = this.apply(m.uci); if (!mv) return this.send(this.pub());
    s.clk.bot -= s.botThink;
    if (s.clk.bot <= 0) { s.clk.bot = 0; s.moves.pop(); this.ch.undo(); return this.flag('bot'); }
    if (s.inc) s.clk.bot += s.inc * 1000;
    s.clocksLog.push(s.clk.bot);
    s.turnStart = s.started ? s.botDue : Math.max(Date.now(), s.botDue);
    s.botDue = null;
    this.send({ t: 'moved', by: 'bot', uci: s.moves.at(-1), ply: s.moves.length, clocks: { me: s.clk.me, bot: s.clk.bot }, showIn: Math.max(0, s.turnStart - Date.now()) });
    if (await this.checkEnd()) return;
    await this.save();
    await this.ctx.storage.setAlarm(s.turnStart + (s.started ? s.clk.me : FIRST_MOVE_MS) + 50);
  }
  async alarm() {
    if (!(await this.load()) || this.s.status !== 'playing') return;
    const s = this.s, t = Date.now();
    if (!s.started) return this.end('abort', 'No first move');
    if (this.turn() === 'me' && t >= s.turnStart + s.clk.me) { s.clk.me = 0; return this.flag('me'); }
    if (this.turn() === 'bot' && s.botDue && t >= s.botDue + s.clk.me) { s.clk.me = 0; return this.end('loss', 'Disconnected'); }
    await this.ctx.storage.setAlarm(this.turn() === 'me' ? s.turnStart + s.clk.me + 50 : s.botDue + s.clk.me + 50);
  }
  // timeout: the side that flags loses, unless the other side cannot possibly mate (draw)
  flag(side) {
    const winner = side === 'me' ? (this.s.me === 'w' ? 'b' : 'w') : this.s.me;
    const can = mating(this.ch, winner);
    return this.end(!can ? 'draw' : side === 'me' ? 'loss' : 'win', side === 'me' ? 'Time' : 'Bot flagged');
  }
  async checkEnd() {
    const c = this.ch;
    if (c.isCheckmate()) { await this.end(c.turn() === this.s.me ? 'loss' : 'win', 'Checkmate'); return true; }
    if (c.isStalemate()) { await this.end('draw', 'Stalemate'); return true; }
    if (c.isInsufficientMaterial()) { await this.end('draw', 'Insufficient material'); return true; }
    if (c.isThreefoldRepetition()) { await this.end('draw', 'Repetition'); return true; }
    if (c.isDraw()) { await this.end('draw', '50-move rule'); return true; }
    return false;
  }
  async end(result, reason) {
    const s = this.s; if (s.status !== 'playing') return;
    s.status = 'over'; s.result = result; s.reason = reason; s.ended = Date.now();
    await this.ctx.storage.deleteAlarm();
    const db = this.env.DB;
    let rating = null;
    if (result !== 'abort') {
      const score = result === 'win' ? 1 : result === 'draw' ? 0.5 : 0;
      if (s.rated) {
        const cfg = await getConfig(this.env);
        const cur = await db.prepare('SELECT r, rd, vol, games, last_at, peak FROM ratings WHERE user_id = ? AND pool = ?').bind(s.userId, s.pool).first() || { r: cfg.accounts.startRating, rd: 350, vol: 0.06, games: 0, peak: null };
        let nx = rate(cur, { r: s.botR, rd: BOT_RD }, score);
        // anti-farming: gains against the same bot shrink after 3 rated games in a UTC day, stop after 7
        const same = await db.prepare('SELECT COUNT(*) AS n FROM games WHERE user_id = ? AND bot_r = ? AND rated = 1 AND created_at >= ?').bind(s.userId, s.botR, Date.parse(day(Date.now()))).first();
        const mult = same.n >= cfg.ratings.farmZeroAfter ? 0 : same.n >= cfg.ratings.farmHalfAfter ? 0.5 : 1;
        if (nx.r > cur.r) nx.r = cur.r + (nx.r - cur.r) * mult;
        rating = { before: Math.round(cur.r), after: Math.round(nx.r), delta: Math.round(nx.r) - Math.round(cur.r), rd: Math.round(nx.rd), provisional: nx.rd > 110 };
        await db.prepare(`INSERT INTO ratings (user_id, pool, r, rd, vol, games, last_at, peak) VALUES (?, ?, ?, ?, ?, 1, ?, ?)
          ON CONFLICT (user_id, pool) DO UPDATE SET r = excluded.r, rd = excluded.rd, vol = excluded.vol, games = games + 1, last_at = excluded.last_at, peak = MAX(COALESCE(peak, 0), excluded.peak)`)
          .bind(s.userId, s.pool, nx.r, nx.rd, nx.vol, s.ended, nx.rd < 110 ? nx.r : null).run();
      }
      s.rating = rating;
      await db.batch([
        db.prepare(`INSERT INTO games (id, user_id, pool, tc, colour, bot_r, seed, moves, clocks, thinks, result, reason, rated, r_before, r_after, created_at, ended_at, void) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`)
          .bind(s.id, s.userId, s.pool, s.tcId || s.base, s.me, s.botR, s.seed, s.moves.join(' '), s.clocksLog.map(c => Math.round(c / 10)).join(' '), s.thinks.join(' '), result, reason, s.rated ? 1 : 0, rating ? rating.before : null, rating ? rating.after : null, s.created, s.ended, s.sandbox ? 1 : 0),
        db.prepare('INSERT OR IGNORE INTO activity (user_id, day) VALUES (?, ?)').bind(s.userId, day(s.ended)),
      ]);
      await flags(db, s, rating, await getConfig(this.env));
    }
    await this.env.DB.prepare('DELETE FROM live_games WHERE id = ?').bind(s.id).run().catch(() => {});
    await this.save();
    this.send({ t: 'end', result, reason, rating, clocks: { me: s.clk.me, bot: s.clk.bot } });
    for (const ws of this.ctx.getWebSockets()) { try { ws.close(1000, 'over'); } catch (e) {} }
  }
}
// can `color` still deliver mate? A bare king, or a lone knight/bishop against a bare king, cannot.
function mating(ch, color) {
  const all = ch.board().flat().filter(Boolean);
  const mine = all.filter(p => p.color === color && p.type !== 'k'), theirs = all.filter(p => p.color !== color && p.type !== 'k');
  if (!mine.length) return false;
  if (mine.length === 1 && (mine[0].type === 'n' || mine[0].type === 'b') && !theirs.length) return false;
  return true;
}
// automatic flags for the moderator: inhuman timing, impossible jumps
async function flags(db, s, rating, cfg) {
  const F = cfg.safety;
  const th = s.thinks.filter(x => x > 0).slice(3);
  const out = [];
  if (th.length >= 20) {
    const m = th.reduce((a, b) => a + b, 0) / th.length, sd = Math.sqrt(th.reduce((a, b) => a + (b - m) ** 2, 0) / th.length);
    if (sd / m < F.flagTimingCv && s.result === 'win') out.push(['timing', 3 + (F.flagTimingCv - sd / m) * 10, `very regular move times (CV ${(sd / m).toFixed(2)})`]);
  }
  if (rating && rating.delta > 0 && s.result === 'win' && s.botR - rating.before >= F.flagUpsetGap) out.push(['upset', 2, `beat Bot ${s.botR} at ${rating.before}`]);
  if (rating) {
    const r = await db.prepare('SELECT MIN(r_before) AS lo FROM games WHERE user_id = ? AND pool = ? AND rated = 1 AND created_at > ?').bind(s.userId, s.pool, Date.now() - 864e5).first();
    if (r && r.lo != null && rating.after - r.lo >= F.flagVelocity) out.push(['velocity', 3, `+${Math.round(rating.after - r.lo)} in 24 hours`]);
  }
  for (const [kind, score, detail] of out)
    await db.prepare('INSERT INTO reports (target_id, game_id, kind, score, source, detail, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)').bind(s.userId, s.id, kind, score, 'auto', detail, Date.now()).run();
}
