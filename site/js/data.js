// hypechess — game data: chess.com API, PGN import, precomputed engine data (AGPL-3.0-or-later)
import { kv, prefs, bus, sleep } from './util.js';

const UA_NOTE = 'Hypechess (github.com/0tix0/hypechess)';
const DRAWS = new Set(['agreed', 'repetition', 'stalemate', 'insufficient', '50move', 'timevsinsufficient']);

// ---------- state ----------
export const S = {
  site: prefs.get('site', 'cc'),         // 'cc' (chess.com) | 'li' (lichess / imported)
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

// ---------- PGN import (Lichess exports, chess.com downloads, anything) ----------
let ChessP = null;
async function Chess() { if (!ChessP) ChessP = import('https://cdn.jsdelivr.net/npm/chess.js@1.4.0/dist/esm/chess.js').then(m => m.Chess); return ChessP; }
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
export async function loadUser({ sync = false, onProgress = () => {} } = {}) {
  await loadLocal();
  const pre = await loadPrecomputed(S.site, S.user, onProgress);
  if (pre.games && S.site !== 'cc') mergeGames(pre.games);
  let syncError = null;
  if (S.site === 'cc') {
    const last = await kv.get('synced:' + key(), 0);
    if (sync || !S.games.length || Date.now() - last > 3600e3) {
      try { const recs = await ccSync(S.user, onProgress); mergeGames(recs); await kv.set('synced:' + key(), Date.now()); }
      catch (e) { syncError = e; if (sync || !S.games.length) { await saveLocal(); bus.emit('data'); throw e; } }
    }
    try { S.profile = await ccProfile(S.user); } catch (e) { S.profile = null; }
  }
  await saveLocal();
  bus.emit('data');
  return pre;
}
export const lastSync = () => kv.get('synced:' + key(), null);
export const UA = UA_NOTE;
