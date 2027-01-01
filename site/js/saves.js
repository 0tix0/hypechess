// hypechess — your training goes where your account goes (AGPL-3.0-or-later)
// Everything is kept in this browser first and works without a connection. With an account, your chess name and what you trained are also
// kept online and merged between devices: nothing you did on one device is lost because of another.
// A new part of an account needs a line in MERGE, and the server has to know its name too (KEY in worker/src/saves.js).
import { kv, prefs, bus, liveGames } from './util.js';
import { ME, api } from './account.js';
import { S, setUser } from './data.js';

const ours = k => /^(me|train:[a-z0-9:_-]{1,40})$/.test(k), on = () => ME.user && !ME.user.guest;
const read = async k => (k === 'me' ? prefs.get('me', null) : kv.get(k, null));
const write = async (k, v) => { if (k === 'me') { prefs.set('me', v); if (v && v.user && !S.user) setUser(v.site, v.user); return; } quiet.add(k); try { await kv.set(k, v); } finally { quiet.delete(k); } };
// what still has to be sent. It is written down, so closing the tab a second later loses nothing
const quiet = new Set(), dirty = new Set(prefs.get('unsent', [])), refused = new Set(prefs.get('refused', [])); // refused: the server did not want it, so the copy here is the only one
let timer = 0, busy = null, last = 0;
const mark = k => { if (dirty.has(k)) return; dirty.add(k); prefs.set('unsent', [...dirty]); }, sent = k => { if (dirty.delete(k)) prefs.set('unsent', [...dirty]); };

// ---------- one part, two devices ----------
const MERGE = {
  me: (a, b) => (a && a.user ? a : b),
  // the newer review of every position, the better known level of every skill, all the sessions of both (js/train/store.js)
  train: (a, b) => {
    const items = { ...b.items }, skills = { ...b.skills };
    for (const [k, x] of Object.entries(a.items || {})) if (!items[k] || items[k][3] <= x[3]) items[k] = x;
    for (const [k, x] of Object.entries(a.skills || {})) if (!skills[k] || skills[k].n <= x.n) skills[k] = x;
    const runs = [...new Map([...(b.runs || []), ...(a.runs || [])].map(r => [r.at, r])).values()].sort((p, q) => p.at - q.at).slice(-400);
    return { ...b, ...a, items, skills, runs, since: Math.min(a.since || Infinity, b.since || Infinity) || 0 };
  },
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
  if (was && was !== who) { const left = {}; for (const k of ['me', ...await kv.keys()]) if (ours(k)) { if (dirty.has(k) || refused.has(k) || !at()[k]) { const v = await read(k); if (v != null) left[k] = v; } if (k !== 'me') await kv.del(k); } if (Object.keys(left).length) await kv.set('left:' + was, left); refused.clear(); prefs.set('refused', []); dirty.clear(); prefs.set('unsent', []); prefs.set('me', null); prefs.set('savedAt', {}); prefs.set('syncedTo', 0); changed = true; }
  if (was !== who) { prefs.set('savedFor', who); prefs.set('savedAt', {}); prefs.set('syncedTo', 0); const back = await kv.get('left:' + who, null); if (back) { for (const k in back) { await write(k, merge(k, back[k], await read(k))); mark(k); } await kv.del('left:' + who); changed = true; } }
  const { rows } = await api('/save?since=' + prefs.get('syncedTo', 0)); last = Date.now();
  for (const r of rows) if (ours(r.k)) { try { changed = await take(r.k, r) || changed; } catch (e) { console.error('save', r.k, e); } prefs.set('syncedTo', Math.max(prefs.get('syncedTo', 0), r.at)); }
  for (const k of ['me', ...await kv.keys()]) if (ours(k) && !at()[k] && await read(k)) mark(k); // never sent yet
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
