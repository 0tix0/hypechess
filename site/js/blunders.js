// Hypechess — your own blunders, turned into positions to fix (AGPL-3.0-or-later)
// Reads your newest games, finds the moves that threw something away, and works out in advance every move that would
// have been fine. So when you answer, right or wrong is known at once: nothing is ever played out against an engine.
// Each speed is its own set, because they need different things. In hyperbullet and bullet only mistakes you can see at a
// glance are kept (something hangs, something is free, mate in one, a fork); a deep tactic can't be found in a second.
import { kv, prefs, wp, sleep, tick, liveGames } from './util.js';
import { S, recentGames, playerId, isLi, nameOf } from './data.js';
import { ME } from './account.js';
import { Chess } from './chesslib.js';
import { Pool } from './engine.js';
import { risk, bestGrab, mateIn1, squares, see, idx, attackers, V, colorOf } from './tactics.js';

const SCAN = 14000, CHECK = 160000;        // engine nodes: a quick look at a move, a real look at the suspects
const DAY = 864e5, GAP = [0, DAY, 3 * DAY, 7 * DAY, 21 * DAY, 60 * DAY];
const win = t => (t ? (t.mate != null ? (t.mate > 0 ? 1 : 0) : wp(t.cp)) : null);

// whose games: your linked account, or the name you typed here. '' = only games played on Hypechess
export function myId() {
  const p = prefs.get('me', null); if (p && p.user) return (p.site === 'lc' ? 'li:' : '') + p.user;
  if (ME.user && ME.user.chesscom) return ME.user.chesscom;
  return '';
}
export function setMyId(text, site) { const id = playerId(text, site); prefs.set('me', id ? { site: isLi(id) ? 'lc' : 'cc', user: nameOf(id) } : null); return id; }
// the four speeds: seconds on the clock at the start of the game, and how long you get per position here
export const GROUPS = { hyper: { name: '15–30 sec', up: 45, limit: 3 }, bullet: { name: '1–2 min', up: 179, limit: 4 }, blitz: { name: '3–5 min', up: 599, limit: 10 }, rapid: { name: '10 min +', up: Infinity, limit: 25 } };
export const groupOf = tc => { const b = parseInt(tc, 10) || 60; return Object.keys(GROUPS).find(k => b <= GROUPS[k].up); };
export const WHY = { hang: 'Left a piece hanging', free: 'Missed a free piece', mate: 'Allowed mate in 1', missmate: 'Missed mate in 1', fork: 'Allowed a fork', deep: 'Missed a tactic' };
const PIECE = { p: 'pawn', n: 'knight', b: 'bishop', r: 'rook', q: 'queen' };

const boxKey = id => 'blunders2:' + (id ? id.toLowerCase() : 'here');
export async function loadBox(id) { return { cards: [], done: {}, games: {}, ...(await kv.get(boxKey(id), {})) }; }
const save = (id, B) => kv.set(boxKey(id), B);

// the next card: missed ones that are due again first, then new ones (newest games first), then anything due
export function pickCard(B, { group = null, kind = null, skip = [] } = {}) {
  const t = Date.now(), open = B.cards.filter(c => (!group || c.g === group) && (!kind || c.why === kind) && !skip.includes(c.id));
  const due = open.filter(c => c.due && c.due <= t).sort((a, b) => a.due - b.due), fresh = open.filter(c => !c.due).sort((a, b) => b.end - a.end || a.ply - b.ply);
  return due.find(c => !c.box) || fresh[0] || due[0] || null;
}
// right and quick moves two steps up; a miss comes back in a few minutes
export async function answer(id, B, c, ok, quick = false) { c.box = ok ? Math.min(5, (c.box || 0) + (quick ? 2 : 1)) : 0; c.due = Date.now() + (ok ? GAP[c.box] : 4 * 60e3); c.n = (c.n || 0) + 1; if (ok) c.ok = (c.ok || 0) + 1; await save(id, B); }

// the player's newest games, split by speed. Loaded once per visit
export async function loadGames(id, onStatus = () => {}) {
  let games = await kv.get('mygames', []);
  if (id) games = games.concat(S.user && (S.site === 'lc' ? 'li:' : '') + S.user.toLowerCase() === id.toLowerCase() && S.games.length ? S.games.slice(-600) : await recentGames(id, n => onStatus(`Getting ${nameOf(id)}'s newest games · ${n}`)));
  return games.filter(g => !g.init && g.san && g.san.length >= 16).sort((a, b) => b.end - a.end);
}
// go through one speed's games, newest first; onCard is called the moment a new position is ready
export async function findBlunders(id, B, games, group, { onCard = () => {}, onStatus = () => {}, stop = () => false, want = 40, maxGames = 80 } = {}) {
  games = games.filter(g => groupOf(g.tc) === group && !B.done[g.id]).slice(0, maxGames); if (!games.length) return;
  const fresh = () => B.cards.filter(c => c.g === group && !c.due).length, seen = new Set(B.cards.map(c => c.at.split(' ').slice(0, 2).join(' '))), pool = new Pool(); let i = 0;
  try {
    for (const g of games) {
      if (stop() || fresh() >= want) break; while (liveGames.n > 0 && !stop()) await sleep(500);
      onStatus(++i, games.length); const found = await scan(g, group, stop, seen, pool); if (stop()) return;
      if (found.length) B.games[g.id] = { opp: g.opp, r: g.r || null, or: g.or || null, s: g.s, how: g.how || '', end: g.end, tc: g.tc, c: g.c, n: g.san.length, url: g.url || null, clk: (g.clk || []).map(x => x == null ? null : +x.toFixed(1)) };
      for (const c of found) { B.cards.push(c); onCard(c); }
      B.done[g.id] = 1; if (B.cards.length > 600) { B.cards = B.cards.sort((a, b) => b.end - a.end).slice(0, 600); const keep = new Set(B.cards.map(c => c.gid)); for (const k in B.games) if (!keep.has(k)) delete B.games[k]; } await save(id, B);
    }
  } finally { pool.end(); }
}
// can they hit two things at once after this move? (a check plus a piece, or two pieces worth more than the attacker)
function forkAfter(ch) {
  const me = ch.turn(), opp = me === 'w' ? 'b' : 'w';
  for (const m of ch.moves({ verbose: true })) {
    if (m.piece === 'k' || m.piece === 'q') continue; const B = squares(m.after), t = idx(m.to); if (see(B, t, opp) > 0) continue; // it would just be taken
    let hits = 0; B.forEach((p, i) => { if (p && colorOf(p) === opp && attackers(B, i, me).includes(t) && (p.toLowerCase() === 'k' || V[p.toLowerCase()] > V[m.piece] || (V[p.toLowerCase()] >= 3 && see(B, i, me) >= 3))) hits++; }); if (hits >= 2) return m;
  }
  return null;
}
// what kind of mistake is this, seen without an engine? null = nothing you could see at a glance
function glance(fen, uci) {
  const ch = new Chess(fen), r = risk(fen, uci); if (r.ch.isCheckmate()) return null;
  if (r.mate) return { why: 'mate' };
  const m1 = mateIn1(ch); if (m1) return { why: 'missmate' };
  const g = bestGrab(ch), took = r.took;
  if (r.lose >= 2 && V[r.by.captured] >= 3) return { why: 'hang', pc: PIECE[r.by.captured] };
  if (g.gain >= 3 && took - Math.max(0, r.lose + took) < g.gain - 1) return { why: 'free', pc: PIECE[g.move.captured] };
  if (forkAfter(r.ch)) return { why: 'fork' };
  return null;
}
async function scan(g, group, stop, seen, pool) {
  const ch = new Chess(), mine = g.c === 'w' ? 0 : 1, F = [ch.fen()], U = [], fast = group === 'hyper' || group === 'bullet';
  for (const s of g.san) { let m; try { m = ch.move(s); } catch (e) { break; } U.push(m.from + m.to + (m.promotion || '')); F.push(ch.fen()); }
  const jobs = [];
  for (let i = 6; i < U.length; i++) {
    if (i % 2 !== mine) continue; if (stop()) return [];
    if (i % 6 < 2) await tick();
    const see1 = glance(F[i], U[i]); if (fast && !see1) continue;
    jobs.push(check(i, see1));
  }
  async function check(i, seen1) {
    if (!seen1) { // slower games: a quick look first, the suspects get the real one
      const a = await pool.go(F[i], { nodes: SCAN }), w0 = win(a.top); if (w0 == null || w0 < 0.3 || a.best === U[i]) return null;
      const b = await pool.go(F[i + 1], { nodes: SCAN }), w1 = b.top ? 1 - win(b.top) : new Chess(F[i + 1]).isCheckmate() ? 1 : 0.5; if (w0 - w1 < 0.15) return null;
    }
    const [d, e] = await Promise.all([pool.go(F[i], { nodes: CHECK }, 5), pool.go(F[i + 1], { nodes: CHECK / 3 })]);
    const L = Object.keys(d.pvs).sort((x, y) => x - y).map(k => d.pvs[k]), top = win(L[0]); if (top == null || top < 0.3 || L[0].move === U[i]) return null;
    const after = e.top ? 1 - win(e.top) : 0.5, loss = top - after; if (loss < 0.15) return null;
    const lim = Math.max(0.05, Math.min(0.08, loss / 3)), good = L.filter(l => top - win(l) <= lim).map(l => l.move); if (good.includes(U[i])) return null;
    const pun = e.best ? new Chess(F[i + 1]).move({ from: e.best.slice(0, 2), to: e.best.slice(2, 4), promotion: e.best[4] || 'q' }).san : null;
    return { id: g.id + ':' + i, gid: g.id, g: group, at: F[i], lead: { fen: F[Math.max(0, i - 3)], m: U.slice(Math.max(0, i - 3), i) }, played: U[i], san: g.san[i], good, more: good.length === L.length, top: +top.toFixed(3), punish: e.best, pun, why: seen1 ? seen1.why : 'deep', pc: seen1 && seen1.pc || null, loss: +loss.toFixed(2), clk: i > 1 && g.clk ? g.clk[i - 2] ?? null : null, n: 0, ply: i, end: g.end };
  }
  const out = []; for (const c of (await Promise.all(jobs)).filter(Boolean)) { const k = c.at.split(' ').slice(0, 2).join(' '); if (!seen.has(k)) { seen.add(k); out.push(c); } } return out;
}
// keep games played here, so they can be fixed too
export async function keepGame(g) { const l = await kv.get('mygames', []); if (l.some(x => x.id === g.id)) return; l.push(g); await kv.set('mygames', l.slice(-100)); }
