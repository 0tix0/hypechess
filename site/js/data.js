// hypechess — game data: chess.com API, PGN import, precomputed engine data (AGPL-3.0-or-later)
import { kv, prefs, bus, sleep } from './util.js';

const UA_NOTE = 'Hypechess (github.com/0tix0/hypechess)';
const DRAWS = new Set(['agreed', 'repetition', 'stalemate', 'insufficient', '50move', 'timevsinsufficient']);

// ---------- state ----------
export const S = {
  site: prefs.get('site', 'cc'),         // 'cc' (chess.com) | 'lc' (Lichess) | 'li' (imported file)
  user: prefs.get('user', ''),
  tc: prefs.get('tc', 'all'),             // time control filter: '30' | '60' | '15' | 'bullet' | 'all'
  games: [],                             // all records for current user (all time controls)
  evals: new Map(),                      // id -> {ev:[], mt:[], bm:[]}
  profile: null,
};
export const key = () => `${S.site}:${S.user.toLowerCase()}`;

export function setUser(site, user) {
  S.site = site; S.user = user.trim(); prefs.set('site', S.site); prefs.set('user', S.user);
  if (S.user) { const r = prefs.get('recent', []).filter(u => !(u.site === site && u.user.toLowerCase() === S.user.toLowerCase())); r.unshift({ site, user: S.user }); prefs.set('recent', r.slice(0, 6)); }
  S.games = []; S.evals = new Map(); S.profile = null;
}
export function setTc(tc) { S.tc = tc; prefs.set('tc', tc); bus.emit('filter'); }

// Records filtered by the global time-control filter
export function view(list = S.games) {
  const t = S.tc;
  return list.filter(g => t === 'all' ? true : (t === 'bullet' || t === 'blitz' || t === 'rapid') ? g.cls === t : baseOf(g.tc) === t);
}
export const baseOf = tc => String(tc).split('+')[0];
export const tcLabel = { '30': '30 sec', '60': '1 min', '15': '15 sec', 'bullet': 'All bullet', '180': '3 min', '300': '5 min', 'blitz': 'All blitz', 'rapid': 'All rapid', 'all': 'All games' };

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
export async function ccProfile(user) {
  const u = encodeURIComponent(user.toLowerCase());
  const [p, st] = await Promise.all([ccFetch(`https://api.chess.com/pub/player/${u}`), ccFetch(`https://api.chess.com/pub/player/${u}/stats`)]);
  return { name: p.username || user, avatar: p.avatar, country: (p.country || '').split('/').pop(), joined: p.joined, url: p.url, stats: st };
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

// ---------- Lichess ----------
// Lichess sends a player's games as one stream (about 20 a second, newest first), so we read the newest ones of
// the last year and keep them here: next time only games played since then are asked for.
export const SITE_NAME = { cc: 'chess.com', lc: 'Lichess', li: 'imported' };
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
export async function liProfile(user) {
  const u = await liUser(user), stat = p => p && p.games ? { last: { rating: p.rating } } : undefined, f = u.perfs || {};
  return { name: u.username, joined: u.createdAt / 1000, url: u.url, stats: { chess_bullet: stat(f.bullet), chess_blitz: stat(f.blitz), chess_rapid: stat(f.rapid) } };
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
// just the newest games (a few seconds), for training on them
export async function recentGames(id, onCount = () => {}) {
  if (!isLi(id)) { let l = []; for (const months of [2, 6]) { l = await ccSync(id, (t, f, n) => onCount(n), { months }); if (l.length >= 40) break; } return l; }
  const me = nameOf(id).toLowerCase(), old = await kv.get('lim:' + me, []); if (old.length) return liSync(me, (t, f, n) => onCount(n));
  await liUser(me); return liRead(me, { max: 120, since: Date.now() - YEAR, onLine: onCount });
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
export const reviewLink = (id, gid) => `/review/cc/${encodeURIComponent(id)}/${encodeURIComponent(gid)}`;

// ---------- PGN import (Lichess exports, chess.com downloads, anything) ----------
let ChessP = null;
async function Chess() { if (!ChessP) ChessP = import('../vendor/lib/chess-1.4.0.js').then(m => m.Chess); return ChessP; }
export async function importPgn(text, me, onProgress = () => {}) {
  me = me.toLowerCase();
  const C = await Chess();
  const parts = text.split(/\n(?=\[Event )/);
  const out = [];
  for (let i = 0; i < parts.length; i++) {
    if (i % 100 === 0) { onProgress(`Reading game ${i + 1}/${parts.length}`); await sleep(0); }
    const pgn = parts[i]; const H = headers(pgn);
    if (!H.White || !H.Black) continue;
    if (H.Variant && !/standard/i.test(H.Variant)) continue;
    if (H.SetUp === '1') continue;
    const white = H.White.toLowerCase() === me; if (!white && H.Black.toLowerCase() !== me) continue;
    const { san, clk } = parseMoves(movetextOf(pgn));
    const res = H.Result === '1/2-1/2' ? 0.5 : (H.Result === '1-0') === white ? 1 : 0;
    let how = 'unknown'; const term = (H.Termination || '').toLowerCase();
    if (/time/.test(term)) how = res === 0.5 ? 'timevsinsufficient' : 'timeout';
    else if (/abandon/.test(term)) how = 'abandoned';
    else {
      try { const ch = new C(); for (const m of san) ch.move(m); how = ch.isCheckmate() ? 'checkmated' : ch.isStalemate() ? 'stalemate' : ch.isInsufficientMaterial() ? 'insufficient' : ch.isThreefoldRepetition() ? 'repetition' : res === 0.5 ? 'agreed' : 'resigned'; }
      catch (e) { how = res === 0.5 ? 'agreed' : 'resigned'; }
    }
    const tc = (H.TimeControl || '-').replace(/\+0$/, '');
    const base = +tc.split('+')[0];
    const cls = base < 180 ? 'bullet' : base < 480 ? 'blitz' : 'rapid';
    const d = (H.UTCDate || H.Date || '1970.01.01').replace(/\./g, '-'), t = H.UTCTime || '00:00:00';
    const id = (H.Site && /lichess\.org\/(\w{8})/.exec(H.Site)?.[1]) || H.Link?.split('/').pop() || `imp-${d}-${t}-${i}`;
    out.push({ id, site: 'li', url: /^https:/.test(H.Site || '') ? H.Site : (H.Link || null), tc, cls, rated: !/casual/i.test(H.Event || ''),
      end: Date.parse(d + 'T' + t + 'Z') / 1000, c: white ? 'w' : 'b', opp: white ? H.Black : H.White,
      r: +(white ? H.WhiteElo : H.BlackElo) || null, or: +(white ? H.BlackElo : H.WhiteElo) || null, s: res, how, san, clk, fen: null, acc: null,
      eco: (H.Opening || '').slice(0, 60) });
  }
  out.sort((a, b) => a.end - b.end);
  return out;
}

// ---------- precomputed engine data shipped with the site ----------
export async function loadPrecomputed(site, user, onProgress = () => {}) {
  try {
    const idx = await (await fetch('data/index.json', { cache: 'no-cache' })).json();
    const entry = idx.users.find(u => u.site === site && u.user.toLowerCase() === user.toLowerCase());
    if (!entry) return { games: null, evals: 0 };
    let games = null;
    if (entry.games && site !== 'cc') { onProgress('Loading saved games…'); games = await (await fetch(entry.games)).json(); }
    onProgress('Loading engine analysis…');
    const ev = await (await fetch(entry.evals)).json();
    let n = 0;
    for (const [id, [e, m, b]] of Object.entries(ev)) { if (!S.evals.has(id)) { S.evals.set(id, { ev: e, mt: m, bm: b, src: 'sf16' }); n++; } }
    return { games, evals: n, built: idx.built };
  } catch (e) { return { games: null, evals: 0 }; }
}

// ---------- persistence of the current user's data ----------
export async function saveLocal() {
  await kv.set('games:' + key(), S.games);
  const own = {}; for (const [id, v] of S.evals) if (v.src === 'local') own[id] = v;
  await kv.set('evals:' + key(), own);
}
export async function loadLocal() {
  S.games = await kv.get('games:' + key(), []);
  const own = await kv.get('evals:' + key(), {});
  for (const [id, v] of Object.entries(own)) S.evals.set(id, v);
}
export function mergeGames(list) {
  const m = new Map(S.games.map(g => [g.id, g]));
  for (const g of list) m.set(g.id, g);
  S.games = [...m.values()].sort((a, b) => a.end - b.end);
}

// Full load for the current user: local cache → precomputed → (optionally) live sync
export async function loadUser({ sync = false, onProgress = () => {}, months = 0 } = {}) { // months: only the last ones, for a look at somebody else
  await loadLocal();
  const pre = await loadPrecomputed(S.site, S.user, onProgress);
  if (pre.games && S.site !== 'cc') mergeGames(pre.games);
  let syncError = null;
  if (S.site !== 'li') {
    const li = S.site === 'lc', last = await kv.get('synced:' + key(), 0);
    if (sync || !S.games.length || Date.now() - last > 3600e3) {
      try { const recs = await (li ? liSync : ccSync)(S.user, onProgress, { months }); mergeGames(recs); await kv.set('synced:' + key(), Date.now()); }
      catch (e) { syncError = e; if (sync || !S.games.length) { await saveLocal(); bus.emit('data'); throw e; } }
    }
    try { S.profile = await (li ? liProfile : ccProfile)(S.user); } catch (e) { S.profile = null; }
  }
  await saveLocal();
  bus.emit('data');
  return pre;
}
// the games of the player being looked at, loaded once per name
let pKey = '', pNow = null, pBusy = false;
export const samePlayer = () => { pKey = key(); };
export function player() { const k = key(); if (k !== pKey || (!S.games.length && !pBusy)) { pKey = k; pBusy = true; pNow = loadUser({}).then(() => { bus.emit('user'); }).finally(() => { pBusy = false; }); pNow.catch(() => {}); } return pNow || Promise.resolve(); }
export const lastSync = () => kv.get('synced:' + key(), null);
export const UA = UA_NOTE;
