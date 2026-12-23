// Hypechess — your own blunders, turned into positions to fix (AGPL-3.0-or-later)
// Reads your newest games, finds the moves that threw something away, and works out in advance every move that would
// have been fine. So when you answer, right or wrong is known at once: nothing is ever played out against an engine.
import { kv, prefs, wp, sleep, liveGames } from './util.js';
import { S, recentGames, playerId, isLi, nameOf } from './data.js';
import { ME } from './account.js';
import { Chess } from './chesslib.js';
import { Eng } from './engine.js';

const SCAN = 14000, CHECK = 160000;        // engine nodes: a quick look at every move, a real look at the suspects
const DAY = 864e5, GAP = [0, DAY, 3 * DAY, 7 * DAY, 21 * DAY, 60 * DAY];
const win = t => (t ? (t.mate != null ? (t.mate > 0 ? 1 : 0) : wp(t.cp)) : null);

// whose games: your linked account, or the name you typed here. '' = only games played on Hypechess
export function myId() {
  const p = prefs.get('me', null); if (p && p.user) return (p.site === 'lc' ? 'li:' : '') + p.user;
  if (ME.user && ME.user.chesscom) return ME.user.chesscom;
  return '';
}
export function setMyId(text, site) { const id = playerId(text, site); prefs.set('me', id ? { site: isLi(id) ? 'lc' : 'cc', user: nameOf(id) } : null); return id; }
const boxKey = id => 'blunders:' + (id ? id.toLowerCase() : 'here');
export async function loadBox(id) { return { cards: [], done: {}, ...(await kv.get(boxKey(id), {})) }; }
const save = (id, B) => kv.set(boxKey(id), B);

// the next card: missed ones that are due again first, then new ones (newest games first), then anything due
export function pickCard(B, skip = []) {
  const t = Date.now(), open = B.cards.filter(c => !skip.includes(c.id));
  const due = open.filter(c => c.due && c.due <= t).sort((a, b) => a.due - b.due), fresh = open.filter(c => !c.due).sort((a, b) => b.end - a.end || a.ply - b.ply);
  return due.find(c => !c.box) || fresh[0] || due[0] || null;
}
export async function answer(id, B, c, ok) { c.box = ok ? Math.min(5, (c.box || 0) + 1) : 0; c.due = Date.now() + (ok ? GAP[c.box] : 4 * 60e3); c.n = (c.n || 0) + 1; if (ok) c.ok = (c.ok || 0) + 1; await save(id, B); }

// go through games newest first; onCard is called the moment a new position is ready
export async function findBlunders(id, B, { onCard = () => {}, onStatus = () => {}, stop = () => false, want = 60, maxGames = 80 } = {}) {
  onStatus({ text: id ? `Getting ${nameOf(id)}'s newest games` : 'Reading your games' });
  let games = await kv.get('mygames', []);
  if (id) games = games.concat(S.user && (S.site === 'lc' ? 'li:' : '') + S.user.toLowerCase() === id.toLowerCase() && S.games.length ? S.games.slice(-300) : await recentGames(id, n => onStatus({ text: `Getting ${nameOf(id)}'s newest games · ${n}` })));
  games = games.filter(g => !g.init && g.san && g.san.length >= 16 && !B.done[g.id]).sort((a, b) => b.end - a.end).slice(0, maxGames);
  let i = 0; const seen = new Set(B.cards.map(c => c.fen.split(' ').slice(0, 2).join(' ')));
  for (const g of games) {
    if (stop() || B.cards.filter(c => !c.due).length >= want) break;
    while (liveGames.n > 0 && !stop()) await sleep(500);
    onStatus({ text: 'Looking through your games', i: ++i, n: games.length });
    for (const c of await scan(g, stop, seen)) { if (stop()) return; B.cards.push(c); onCard(c); }
    if (stop()) return; B.done[g.id] = 1; if (B.cards.length > 600) B.cards = B.cards.sort((a, b) => b.end - a.end).slice(0, 600); await save(id, B);
  }
  onStatus({ done: true, n: games.length });
}
async function scan(g, stop, seen) {
  const ch = new Chess(), out = [], mine = g.c === 'w' ? 0 : 1, F = [ch.fen()], U = [];
  for (const s of g.san) { let m; try { m = ch.move(s); } catch (e) { break; } U.push(m.from + m.to + (m.promotion || '')); F.push(ch.fen()); }
  let next = null; // the evaluation of the position before my next move is often the one after their reply
  for (let i = 0; i < U.length; i++) {
    if (i % 2 !== mine || i < 6) continue; if (stop()) return out;
    const a = await Eng.go(F[i], { nodes: SCAN }); const w0 = win(a.top); if (w0 == null || w0 < 0.3 || a.best === U[i]) continue; // already lost, or the best move
    const b = await Eng.go(F[i + 1], { nodes: SCAN }), over = !b.top, w1 = over ? (new Chess(F[i + 1]).isCheckmate() ? 1 : 0.5) : 1 - win(b.top);
    if (w0 - w1 < 0.18) continue;
    // a real look: every sound move here, and how they'd have punished yours
    const d = await Eng.go(F[i], { nodes: CHECK }, 5), L = Object.keys(d.pvs).sort((x, y) => x - y).map(k => d.pvs[k]), top = win(L[0]); if (top == null || top < 0.35) continue;
    const e = await Eng.go(F[i + 1], { nodes: CHECK / 3 }), after = e.top ? 1 - win(e.top) : w1, loss = top - after; if (loss < 0.18) continue;
    const good = L.filter(l => top - win(l) <= Math.min(0.06, loss / 3)).map(l => l.move); if (good.length > 3 || good.includes(U[i])) continue; // too many right answers teaches nothing
    const k = F[i].split(' ').slice(0, 2).join(' '); if (seen.has(k)) continue; seen.add(k);
    out.push({ id: g.id + ':' + i, fen: i ? F[i - 1] : F[i], pre: i ? U[i - 1] : null, at: F[i], played: U[i], san: g.san[i], good, punish: e.best, loss: +loss.toFixed(2), clk: i > 1 && g.clk ? g.clk[i - 2] ?? null : null, n: 0, ply: i, opp: g.opp, end: g.end, url: g.url || null, tc: g.tc });
  }
  return out;
}
// keep games played here, so they can be fixed too
export async function keepGame(g) { const l = await kv.get('mygames', []); if (l.some(x => x.id === g.id)) return; l.push(g); await kv.set('mygames', l.slice(-100)); }
