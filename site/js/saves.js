// Hypechess — your training goes where your account goes (AGPL-3.0-or-later)
// Everything is kept in this browser first and works without a connection. With an account, the parts that took you effort
// (name, streak, today's squares, training levels, blunder boxes) are also kept online and merged between devices:
// nothing you did on one device is lost because of another.
import { kv, prefs, bus, liveGames } from './util.js';
import { ME, api } from './account.js';
import { S, setUser } from './data.js';
import { gather, wear } from './look.js';
import { join } from './foes.js';

const ours = k => /^(me|look|streak|train|race|modes|met|odds|clonescore|league|revenge|duel|cups|blunders2:[a-z0-9:_-]{1,40})$/.test(k), on = () => ME.user && !ME.user.guest;
const read = async k => (k === 'me' ? prefs.get('me', null) : k === 'look' ? gather() : kv.get(k, null)), write = async (k, v) => { if (k === 'look') return wear(v); if (k === 'me') { prefs.set('me', v); if (v && v.user && !S.user) setUser(v.site, v.user); return; } quiet.add(k); try { await kv.set(k, v); } finally { quiet.delete(k); } };
// what still has to be sent. It is written down, so closing the tab a second later loses nothing
const quiet = new Set(), dirty = new Set(prefs.get('unsent', [])), refused = new Set(prefs.get('refused', [])); // refused: the server did not want it, so the copy here is the only one
let timer = 0, busy = null, last = 0;
const mark = k => { if (dirty.has(k)) return; dirty.add(k); prefs.set('unsent', [...dirty]); }, sent = k => { if (dirty.delete(k)) prefs.set('unsent', [...dirty]); };

// ---------- one part, two devices ----------
const by = (a, b, f) => ((f(a) ?? 0) >= (f(b) ?? 0) ? a : b);
const each = (a, b, f) => { const o = {}; for (const k of new Set([...Object.keys(a), ...Object.keys(b)])) o[k] = a[k] && b[k] ? f(a[k], b[k]) : a[k] || b[k]; return o; };
const MERGE = {
  me: (a, b) => (a && a.user ? a : b), look: (a, b) => by(a, b, x => x.at),
train: (a, b) => { const miss = { ...b.miss }, seen = { ...b.seen }; for (const [k, m] of Object.entries(a.miss || {})) miss[k] = miss[k] ? by(m, miss[k], x => x.due) : m; for (const [k, t] of Object.entries(a.seen || {})) seen[k] = Math.max(t, seen[k] || 0); for (const k in seen) if (seen[k] > Date.now() + 40 * 864e5) delete miss[k]; return { runs: [...new Map([...(b.runs || []), ...(a.runs || [])].map(r => [r.at, r])).values()].sort((p, q) => p.at - q.at).slice(-300), miss, seen }; },
  streak: (a, b) => { const x = a.lastDay === b.lastDay ? by(a, b, s => s.current) : (a.lastDay || '') > (b.lastDay || '') ? a : b, days = [...new Set([...(a.days || []), ...(b.days || [])])].sort().slice(-61); return { ...x, best: Math.max(a.best || 0, b.best || 0), days }; },
  race: (a, b) => { const st = {}, seen = { ...b.seen, ...a.seen }; for (const k of new Set([...Object.keys(a.st || {}), ...Object.keys(b.st || {})])) { const x = (a.st || {})[k], y = (b.st || {})[k]; if (!x || !y) { st[k] = x || y; continue; } const runs = [...new Map([...y.runs, ...x.runs].map(r => [r.at, r])).values()].sort((p, q) => p.at - q.at).slice(-60); st[k] = { r: (runs.at(-1) || x).r, n: Math.max(x.n, y.n), runs }; } for (const k in seen) { const x = (a.seen || {})[k], y = (b.seen || {})[k]; if (x && y) seen[k] = by(x, y, q => q.due); } return { st, seen, m: { ...b.m, ...a.m } }; },
  modes: (a, b) => each(a, b, (x, y) => { const runs = [...new Map([...(y.runs || []), ...(x.runs || [])].map(r => [r.at, r])).values()].sort((p, q) => p.at - q.at).slice(-40), last = by(x, y, m => ((m.runs || []).at(-1) || {}).at); return { ...last, best: Math.max(x.best || 0, y.best || 0), n: Math.max(x.n || 0, y.n || 0), runs, ...(x.foes || y.foes ? { foes: join(x.foes, y.foes) } : {}) }; }),
  met: (a, b) => each(a, b, (x, y) => by(x, y, o => (o.w || 0) + (o.l || 0) + (o.d || 0))),
  league: (a, b) => by(a, b, x => (x.own ? 1e15 : 0) + (x.at || 0)), revenge: (a, b) => ({ ...b, ...a }), duel: (a, b) => by(a, b, x => x.n || 0), cups: (a, b) => { const o = { ...b }; for (const k in a) o[k] = Math.max(a[k] || 0, o[k] || 0); return o; },
  odds: (a, b) => each(a, b, (x, y) => by(x, y, o => (o.w || 0) + (o.l || 0) + (o.d || 0))), clonescore: (a, b) => each(a, b, (x, y) => by(x, y, o => o.w + o.l + o.d)),
  blunders2: (a, b) => { const C = new Map(); for (const c of [...(b.cards || []), ...(a.cards || [])]) { const o = C.get(c.id); C.set(c.id, o ? by(c, o, x => (x.n || 0) * 1e14 + (x.due || 0)) : c); } const cards = [...C.values()].sort((x, y) => y.end - x.end).slice(0, 600), keep = new Set(cards.map(c => c.gid)), games = {}; for (const [k, g] of Object.entries({ ...b.games, ...a.games })) if (keep.has(k)) games[k] = g; return { ...b, ...a, cards, games, done: { ...b.done, ...a.done } }; },
};
const merge = (k, a, b) => (a == null ? b : b == null ? a : MERGE[k.split(':')[0]](a, b));

// ---------- packed small: a few hundred positions are some 50 kB ----------
const through = async (bytes, T) => new Uint8Array(await new Response(new Blob([bytes]).stream().pipeThrough(T)).arrayBuffer());
async function pack(v) { const t = new TextEncoder().encode(JSON.stringify(v)); if (!window.CompressionStream) return 'j' + JSON.stringify(v); const z = await through(t, new CompressionStream('gzip')); let s = ''; for (let i = 0; i < z.length; i += 8192) s += String.fromCharCode(...z.subarray(i, i + 8192)); return 'g' + btoa(s); }
async function unpack(s) { if (s[0] === 'j') return JSON.parse(s.slice(1)); const b = atob(s.slice(1)), z = new Uint8Array(b.length); for (let i = 0; i < b.length; i++) z[i] = b.charCodeAt(i); return JSON.parse(new TextDecoder().decode(await through(z, new DecompressionStream('gzip')))); }

const at = () => prefs.get('savedAt', {}), setAt = (k, t) => prefs.set('savedAt', { ...at(), [k]: t });
async function take(k, row) { // a copy from the account: merge it in. true: ours changed
  const theirs = await unpack(row.v), mine = await read(k), both = merge(k, mine, theirs), s = JSON.stringify(both); setAt(k, row.at); if (s !== JSON.stringify(theirs)) mark(k); if (s === JSON.stringify(mine)) return false; await write(k, both); return true;
}
export function sync() { return busy ||= (async () => {
  if (!on()) return; const who = ME.user.name.toLowerCase(), was = prefs.get('savedFor', null); let changed = false;
  // this browser holds somebody else's training (they signed out here): it makes room. Whatever their account does not have yet is put aside and comes back when they do
  if (was && was !== who) { const left = {}; for (const k of ['me', ...await kv.keys()]) if (ours(k)) { if (dirty.has(k) || refused.has(k) || !at()[k]) { const v = await read(k); if (v != null) left[k] = v; } if (k !== 'me') await kv.del(k); } if (Object.keys(left).length) await kv.set('left:' + was, left); refused.clear(); prefs.set('refused', []); dirty.clear(); prefs.set('unsent', []); prefs.set('me', null); prefs.set('lookAt', 0); prefs.set('savedAt', {}); prefs.set('syncedTo', 0); changed = true; }
  if (was !== who) { prefs.set('savedFor', who); prefs.set('savedAt', {}); prefs.set('syncedTo', 0); const back = await kv.get('left:' + who, null); if (back) { for (const k in back) { await write(k, merge(k, back[k], await read(k))); mark(k); } await kv.del('left:' + who); changed = true; } }
  const { rows } = await api('/save?since=' + prefs.get('syncedTo', 0)); last = Date.now();
  for (const r of rows) if (ours(r.k)) { try { changed = await take(r.k, r) || changed; } catch (e) { console.error('save', r.k, e); } prefs.set('syncedTo', Math.max(prefs.get('syncedTo', 0), r.at)); }
  for (const k of ['me', 'look', ...await kv.keys()]) if (ours(k) && !at()[k] && await read(k)) mark(k); // never sent yet
  if (changed) bus.emit('saves');
})().catch(e => { if (e.status !== 401) console.warn('sync', e.message); }).finally(() => { busy = null; if (dirty.size) soon(1500); }); }
async function send(k, tries = 0) {
  const v = await read(k); if (v == null) return; try { const r = await api('/save', { k, v: await pack(v), base: at()[k] || 0 }); setAt(k, r.at); if (refused.delete(k)) prefs.set('refused', [...refused]); }
  catch (e) { if (e.status === 409 && e.data && tries < 3) { await take(k, e.data); sent(k); return send(k, tries + 1); } if (e.status && e.status < 500 && e.status !== 429) { console.error('not saved', k, e.message); refused.add(k); prefs.set('refused', [...refused]); return; } mark(k); throw e; }
}
export async function flush() { clearTimeout(timer); timer = 0; if (busy) await busy; if (!on() || prefs.get('savedFor', null) !== ME.user.name.toLowerCase()) return; for (const k of [...dirty]) { dirty.delete(k); await send(k); prefs.set('unsent', [...dirty]); } }
const soon = (ms = 5000) => { if (timer || !on()) return; timer = setTimeout(() => { timer = 0; if (liveGames.n > 0) return soon(8000); flush().catch(() => soon(30000)); }, ms); }; // never while a game is being played

export function startSaves() {
  bus.on('kv', k => { if (ours(k) && !quiet.has(k)) { mark(k); soon(); } });
  bus.on('me', () => { if (on()) sync(); });
  document.addEventListener('visibilitychange', () => { if (document.hidden) { if (dirty.size) flush().catch(() => {}); } else if (Date.now() - last > 3e5) sync(); });
  if (on()) sync();
}
