// hypechess — game data from chess.com and Lichess (AGPL-3.0-or-later)
import { kv, prefs, bus, sleep } from './util.js';

const DRAWS = new Set(['agreed', 'repetition', 'stalemate', 'insufficient', '50move', 'timevsinsufficient']);

// ---------- state ----------
export const S = {
  site: prefs.get('site', 'cc'),         // 'cc' (chess.com) | 'lc' (Lichess)
  user: prefs.get('user', ''),
  games: [],                             // all games of this player, oldest first
};
export const key = () => `${S.site}:${S.user.toLowerCase()}`;

export function setUser(site, user) {
  S.site = site; S.user = user.trim(); prefs.set('site', S.site); prefs.set('user', S.user);
  S.games = [];
}
export const baseOf = tc => parseInt(tc, 10) || 0;

// ---------- PGN movetext parsing (fast, no validation) ----------
const CLK = /\[%clk\s+(\d+):(\d+):(\d+(?:\.\d+)?)\]/;
export function parseMoves(movetext) {
  const san = [], clk = [];
  // remove variations and NAGs; keep comments to read clocks
  const text = movetext.replace(/\$\d+/g, '');
  const re = /\{([^}]*)\}|(\d+\.(?:\.\.)?)|([^\s{}()]+)/g;
  let m;
  while ((m = re.exec(text))) {
    if (m[1] !== undefined) {
      const c = CLK.exec(m[1]);
      if (c && san.length && clk.length < san.length) clk[san.length - 1] = (+c[1]) * 3600 + (+c[2]) * 60 + (+c[3]);
    } else if (m[3] !== undefined) {
      const t = m[3];
      if (/^(1-0|0-1|1\/2-1\/2|\*)$/.test(t)) break;
      if (/^\d+\.+$/.test(t)) continue;
      san.push(t);
    }
  }
  return { san, clk };
}
function headers(pgn) {
  const H = {};
  for (const m of pgn.matchAll(/^\[(\w+)\s+"([^"]*)"\]/gm)) H[m[1]] = m[2];
  return H;
}
function movetextOf(pgn) { const i = pgn.search(/\n\s*\n(?!\[)/); return i >= 0 ? pgn.slice(i) : pgn.replace(/^\[.*\]$/gm, ''); }

// ---------- chess.com ----------
function ccRecord(g, me) {
  if (g.rules !== 'chess' || g.time_class === 'daily' || !g.pgn) return null;
  const white = g.white.username.toLowerCase() === me;
  const mine = white ? g.white : g.black, opp = white ? g.black : g.white;
  const s = mine.result === 'win' ? 1 : DRAWS.has(mine.result) ? 0.5 : 0;
  const how = s === 1 ? opp.result : mine.result;
  const { san, clk } = parseMoves(movetextOf(g.pgn));
  const eco = (g.eco || '').split('/openings/')[1] || '';
  return {
    id: g.uuid, site: 'cc', url: g.url, tc: g.time_control, cls: g.time_class, rated: !!g.rated, end: g.end_time,
    c: white ? 'w' : 'b', opp: opp.username, r: mine.rating, or: opp.rating, s, how, san, clk,
    fen: g.fen, init: g.initial_setup && !g.initial_setup.startsWith('rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR') ? g.initial_setup : null,
    acc: g.accuracies ? [white ? g.accuracies.white : g.accuracies.black, white ? g.accuracies.black : g.accuracies.white] : null,
    eco: eco.replace(/-/g, ' ').slice(0, 60),
  };
}
async function ccFetch(url) {
  for (let i = 0; i < 6; i++) {
    // a 429 from chess.com often arrives without CORS headers, so the browser reports it as a network error: wait and retry
    let r; try { r = await fetch(url, { headers: { Accept: 'application/json' } }); } catch (e) { if (i === 5) throw new Error('Could not reach chess.com. Check your connection and try again.'); await sleep(1200 * (i + 1)); continue; }
    if (r.status === 429) { await sleep(1500 * (i + 1)); continue; }
    if (r.status === 404) throw new Error('Player not found on chess.com');
    if (!r.ok) throw new Error('chess.com error ' + r.status);
    // when downloads come too fast, chess.com answers with a plain-text "Blocked" note instead of the games: slow down
    const text = await r.text();
    try { return JSON.parse(text); } catch (e) { await sleep(4000 * (i + 1)); continue; }
  }
  throw new Error('chess.com is rate-limiting; try again in a minute');
}
// Sync all monthly archives; closed months are cached forever, the last two are refetched.
// Downloads 2 months at a time (on a 429 or a "Blocked" note, that request waits and retries).
// onProgress(text, fraction 0..1, gamesSoFar)
// one download per player at a time: the Analysis page and the Clone page asking for the same player share it
const SYNCS = new Map();
// months: only the newest N monthly archives (the clone reads the last 12 months only; for players with a long
// history, e.g. 15 years of archives, downloading everything would be slow and trip chess.com's crawl limit)
export function ccSync(user, onProgress = () => {}, { months = 0 } = {}) {
  const me = user.toLowerCase(), k = me + (months ? ':' + months : ''); let run = SYNCS.get(k);
  if (!run) { run = { subs: new Set() }; run.p = ccSyncRun(user, (...a) => { for (const f of run.subs) f(...a); }, months).finally(() => SYNCS.delete(k)); SYNCS.set(k, run); }
  run.subs.add(onProgress); run.p.finally(() => run.subs.delete(onProgress)).catch(() => {});
  return run.p;
}
async function ccSyncRun(user, onProgress, months = 0) {
  const me = user.toLowerCase();
  let arch = (await ccFetch(`https://api.chess.com/pub/player/${encodeURIComponent(me)}/games/archives`)).archives || [];
  if (months) arch = arch.slice(-months);
  const out = new Array(arch.length); let done = 0, games = 0, next = 0;
  const one = async i => {
    const url = arch[i], mkey = 'ccm:' + me + ':' + url.split('/games/')[1];
    let recs = i >= arch.length - 2 ? null : await kv.get(mkey);
    if (!recs) {
      // chess.com sometimes answers 404 for a single month that exists; skip it (not cached, so it's retried next time)
      let d = null; try { d = await ccFetch(url); } catch (e) { if (!/not found/i.test(e.message)) throw e; }
      recs = d ? (d.games || []).map(g => ccRecord(g, me)).filter(Boolean) : [];
      if (d) await kv.set(mkey, recs);
    }
    out[i] = recs; done++; games += recs.length;
    onProgress(`${games.toLocaleString()} games`, done / (arch.length || 1), games);
  };
  // newest months first (they matter most and are never cached), three at a time: a 429 or a "Blocked" note
  // makes that one request wait and retry (ccFetch), so the others keep going
  const order = arch.map((_, i) => i).reverse();
  const worker = async () => { while (next < order.length) await one(order[next++]); };
  await Promise.all([worker(), worker(), worker()]);
  const all = out.flat(); all.sort((a, b) => a.end - b.end);
  return all;
}

// a pasted game as one of theirs (the side whose name it is, else White). null: nothing in it
export function recordOf(pgn, name = '') {
  const H = headers(pgn), { san, clk } = parseMoves(Object.keys(H).length ? movetextOf(pgn.trim()) : pgn), black = (H.Black || '').toLowerCase() === name.toLowerCase() && !!name; if (san.length < 2) return null;
  const s = H.Result === '1/2-1/2' ? .5 : H.Result === (black ? '0-1' : '1-0') ? 1 : 0, T = H.Termination || '', how = /time/i.test(T) ? 'timeout' : /resign/i.test(T) ? 'resigned' : /mate/i.test(T) ? 'checkmated' : '';
  let id = 0; for (const c of san.join(' ')) id = (Math.imul(id, 31) + c.charCodeAt(0)) >>> 0;
  return { id: 'pgn-' + id.toString(36), site: 'pgn', url: H.Link || H.Site || '', tc: H.TimeControl || '60', cls: '', rated: false, end: Date.now() / 1000, c: black ? 'b' : 'w', me: H[black ? 'Black' : 'White'] || 'White', mine: black || (!!name && (H.White || '').toLowerCase() === name.toLowerCase()), opp: H[black ? 'White' : 'Black'] || 'Black', r: +H[black ? 'BlackElo' : 'WhiteElo'] || null, or: +H[black ? 'WhiteElo' : 'BlackElo'] || null, s, how, res: H.Result || '*', san, clk, fen: null, init: H.FEN || null, acc: null, eco: '' };
}

// ---------- Lichess ----------
// Lichess sends a player's games as one stream (about 20 a second, newest first), so we read the newest ones of
// the last year and keep them here: next time only games played since then are asked for.
const LI_MAX = 1500, YEAR = 365 * 86400e3;
const LI_HOW = { mate: 'checkmated', resign: 'resigned', outoftime: 'timeout', timeout: 'abandoned', stalemate: 'stalemate', draw: 'agreed', insufficientMaterialClaim: 'insufficient' };
function liRecord(g, me) {
  if (g.variant !== 'standard' || !g.clock || !g.moves || !LI_HOW[g.status]) return null; // correspondence, variants, aborted
  const W = g.players.white, B = g.players.black, nm = p => p.user ? p.user.name : p.aiLevel ? 'Stockfish level ' + p.aiLevel : 'Anonymous';
  const white = !!(W.user && W.user.id === me); if (!white && !(B.user && B.user.id === me)) return null;
  const [m, o] = white ? [W, B] : [B, W], s = !g.winner ? 0.5 : (g.winner === 'white') === white ? 1 : 0, how = LI_HOW[g.status];
  const { initial, increment } = g.clock;
  return { id: g.id, site: 'lc', url: 'https://lichess.org/' + g.id, tc: increment ? `${initial}+${increment}` : String(initial),
    cls: { ultraBullet: 'bullet', bullet: 'bullet', blitz: 'blitz' }[g.speed] || 'rapid', rated: !!g.rated, end: Math.round((g.lastMoveAt || g.createdAt) / 1000),
    c: white ? 'w' : 'b', opp: nm(o), r: m.rating || null, or: o.rating || null, s, how: s === 0.5 && how === 'timeout' ? 'timevsinsufficient' : how,
    san: g.moves.split(' '), clk: (g.clocks || []).map(c => c / 100), fen: null, init: null, acc: null, eco: g.opening ? g.opening.name.slice(0, 60) : '' };
}
async function liFetch(url, accept = 'application/json') {
  for (let i = 0; ; i++) {
    let r; try { r = await fetch('https://lichess.org' + url, { headers: { Accept: accept } }); } catch (e) { if (i === 2) throw new Error('Could not reach Lichess. Check your connection and try again.'); await sleep(1500 * (i + 1)); continue; }
    if (r.status === 404) throw new Error('Player not found on Lichess');
    if (r.status === 429) { if (i === 2) throw new Error('Lichess is busy. Try again in a minute.'); await sleep(20000); continue; } // Lichess asks for a full pause
    if (!r.ok) throw new Error('Lichess error ' + r.status);
    return r;
  }
}
async function liUser(user) {
  const u = await (await liFetch('/api/user/' + encodeURIComponent(user))).json();
  if (u.disabled) throw new Error(`${u.username || user} closed their Lichess account.`);
  return u;
}
export function liSync(user, onProgress = () => {}) {
  const k = 'lc:' + user.toLowerCase(); let run = SYNCS.get(k);
  if (!run) { run = { subs: new Set() }; run.p = liSyncRun(user, (...a) => { for (const f of run.subs) f(...a); }).finally(() => SYNCS.delete(k)); SYNCS.set(k, run); }
  run.subs.add(onProgress); run.p.finally(() => run.subs.delete(onProgress)).catch(() => {});
  return run.p;
}
// one stream of games, newest first
async function liRead(me, { max, since, onLine = () => {} }) {
  const q = `/api/games/user/${encodeURIComponent(me)}?max=${max}&since=${Math.round(since)}&perfType=ultraBullet,bullet,blitz,rapid,classical&clocks=true&opening=true`;
  let r; try { r = await liFetch(q, 'application/x-ndjson'); }
  catch (e) { // the player exists (asked before), so Lichess just doesn't like this browser: ask through our server
    r = await fetch(`/api/lichess/${encodeURIComponent(me)}?since=${Math.round(since)}&max=${max}`); if (!r.ok) throw new Error(((await r.json().catch(() => null)) || {}).error || e.message); }
  const out = [], rd = r.body.getReader(), dec = new TextDecoder(); let buf = '', n = 0;
  const line = l => { if (!l.trim()) return; const g = liRecord(JSON.parse(l), me); n++; if (g) out.push(g); };
  for (;;) { const { done, value } = await rd.read(); if (done) break; buf += dec.decode(value, { stream: true }); const ls = buf.split('\n'); buf = ls.pop(); ls.forEach(line); onLine(n); }
  line(buf); return out;
}
async function liSyncRun(user, onProgress) {
  const me = user.toLowerCase(), u = await liUser(me), old = await kv.get('lim:' + me, []), from = Date.now() - YEAR;
  const since = Math.max(from, old.length ? old.at(-1).end * 1000 - 3600e3 : 0); // an hour of overlap: games are listed by start time
  const f = u.perfs || {}, total = Math.min(LI_MAX, ['ultraBullet', 'bullet', 'blitz', 'rapid', 'classical'].reduce((s, p) => s + (f[p] ? f[p].games : 0), 0)) || 1;
  const out = new Map(old.filter(g => g.end * 1000 >= from).map(g => [g.id, g]));
  for (const g of await liRead(me, { max: LI_MAX, since, onLine: n => onProgress(`${(out.size + n).toLocaleString()} games`, old.length ? 0.5 : Math.min(0.98, n / total), out.size + n) })) out.set(g.id, g);
  const all = [...out.values()].sort((a, b) => a.end - b.end).slice(-3000); await kv.set('lim:' + me, all); return all;
}

// ---------- one name box for both sites ----------
// A player is written as "name" (chess.com) or "li:name" (Lichess). Pasted profile links work too.
export function playerId(text, site = 'cc') {
  const t = String(text || '').trim(); let m;
  if ((m = /lichess\.org\/@\/([\w-]+)/i.exec(t)) || (m = /^li:([\w-]+)$/i.exec(t))) return 'li:' + m[1];
  if ((m = /chess\.com\/(?:[a-z]{2}\/)?member\/([\w-]+)/i.exec(t))) return m[1];
  const n = t.replace(/^@/, ''); return n && site === 'lc' ? 'li:' + n : n;
}
export const isLi = id => /^li:/i.test(id || '');
export const nameOf = id => String(id || '').replace(/^li:/i, '');
export const syncPlayer = (id, onProgress, opts) => isLi(id) ? liSync(nameOf(id), onProgress) : ccSync(id, onProgress, opts);

// one game of a player, wherever it is: already loaded, kept in this browser, or still on chess.com / Lichess. A review link works for anyone who opens it
export async function oneGame(id, gid, onText = () => {}) {
  const li = isLi(id), user = nameOf(id), me = user.toLowerCase(), hit = L => (L || []).find(g => String(g.id) === String(gid)); let g = null;
  if (S.user.toLowerCase() === me && (S.site === 'lc') === li) g = hit(S.games);
  g ||= hit(await kv.get(`games:${li ? 'lc' : 'cc'}:${me}`)) || (li ? hit(await kv.get('lim:' + me)) : null); if (g) return g;
  if (li) { const r = await (await liFetch(`/game/export/${encodeURIComponent(gid)}?clocks=true&opening=true`)).json(); return liRecord(r, me); }
  for (const months of [2, 12]) { onText(`Getting ${user}'s games…`); g = hit(await ccSync(user, () => {}, { months })); if (g) return g; }
  return null;
}
export const gameLink = (id, gid) => `/analysis/${encodeURIComponent(id)}/${encodeURIComponent(gid)}`;

// ---------- data that ships with the site for a few players: their games, and what Stockfish said about every move (pipeline/) ----------
let index = null;
const shipped = async (site, user) => { index ||= fetch('/data/index.json', { cache: 'no-cache' }).then(r => (r.ok ? r.json() : { users: [] })).catch(() => { index = null; return { users: [] }; }); return (await index).users.find(u => (u.site === 'li' ? 'lc' : u.site) === site && u.user.toLowerCase() === user.toLowerCase()) || null; };
const json = path => fetch('/' + path).then(r => (r.ok ? r.json() : null)).catch(() => null);
export async function evalsOf(id) { const e = await shipped(isLi(id) ? 'lc' : 'cc', nameOf(id)), j = e && e.evals ? await json(e.evals) : null; return j ? new Map(Object.entries(j).map(([k, [ev, mt, bm]]) => [k, { ev, mt, bm }])) : null; }

// ---------- persistence of the current user's data ----------
export const saveLocal = () => kv.set('games:' + key(), S.games);
export async function loadLocal() {
  const k = key(), games = await kv.get('games:' + k, []); if (key() !== k) return; // somebody else was opened meanwhile
  S.games = games;
}
export function mergeGames(list) {
  const m = new Map(S.games.map(g => [g.id, g]));
  for (const g of list) m.set(g.id, g);
  S.games = [...m.values()].sort((a, b) => a.end - b.end);
}

// everything for the current player: what this browser has, else what ships with the site, then what is new on chess.com or Lichess
export async function loadUser({ sync = false, onProgress = () => {}, months = 0 } = {}) { // months: only the last ones, for a look at somebody else
  // S holds one player. When another one is opened before this one is loaded, what still arrives here belongs to nobody on the screen and is dropped
  const k = key(), { site, user } = S, here = () => key() === k, li = site === 'lc', full = !months; await loadLocal(); if (!here()) return;
  if (!S.games.length && full) { const e = await shipped(site, user); if (e && e.games) { onProgress('Loading saved games'); const L = await json(e.games); if (!here()) return; if (L) { mergeGames(L); await saveLocal(); } } }
  const last = await kv.get('synced:' + k, 0); if (!here()) return;
  if ((sync && Date.now() - last > 20e3) || !S.games.length || Date.now() - last > 3600e3) {
    try { const recs = await (li ? liSync : ccSync)(user, onProgress, { months: months || (S.games.length > 50 ? Math.ceil((Date.now() / 1000 - S.games.at(-1).end) / 2.6e6) + 1 : 0) }); if (!here()) return; mergeGames(recs); if (full) await kv.set('synced:' + k, Date.now()); }
    catch (e) { if (here() && (sync || !S.games.length)) throw e; return; }
  }
  await saveLocal(); if (here()) bus.emit('data');
}
