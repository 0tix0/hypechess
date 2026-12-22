// Hypechess — what the bots know about you (AGPL-3.0-or-later)
// From your own loaded games: your current rating at this speed and the openings you score badly in. Master-level
// bots steer into those (see hunter.js). Only ever your own account (Settings, or "This is me" in Analysis).
import { kv, prefs, sleep } from '../util.js';
import { S } from '../data.js';
import { ME } from '../account.js';
import { Chess } from '../chesslib.js';
import { posKey, speedOf } from './persona.js';

const PLIES = 24, MIN = 20;
export async function loadYou(base) {
  const p = prefs.get('me', null), me = p && p.user ? p : ME.user && ME.user.chesscom ? { site: 'cc', user: ME.user.chesscom } : null; if (!me) return null;
  const id = `${me.site}:${me.user.toLowerCase()}`;
  const all = S.user && `${S.site}:${S.user.toLowerCase()}` === id && S.games.length ? S.games : await kv.get('games:' + id, []);
  const games = all.filter(g => !g.init && g.san && g.san.length > 7 && !String(g.tc).includes('/')).slice(-2000); if (games.length < MIN) return null;
  const cls = base < 180 ? 'bullet' : base < 600 ? 'blitz' : 'rapid', mine = games.filter(g => g.r && speedOf(g) === cls).slice(-30), any = mine.length ? mine : games.filter(g => g.r).slice(-30);
  const elo = any.length ? Math.round(any.reduce((s, g) => s + g.r, 0) / any.length) : 1500, tag = games.length + ':' + games.at(-1).id;
  const saved = await kv.get('weak:' + id, null); if (saved && saved.tag === tag) return { elo, weak: saved.weak };
  // every position of your first moves: how often you had it and what you scored
  const seen = new Map(), n = {}; let t = performance.now();
  for (const g of games) {
    let line = '', ch = null;
    for (let i = 0; i < Math.min(PLIES, g.san.length); i++) {
      const prev = line; line += g.san[i] + ' '; let k = seen.get(line);
      if (!k) { if (!ch) { ch = new Chess(); try { for (const s of prev.split(' ').filter(Boolean)) ch.move(s); } catch (e) { break; } } try { ch.move(g.san[i]); } catch (e) { break; } k = posKey(ch.fen()); seen.set(line, k); }
      else if (ch) { try { ch.move(g.san[i]); } catch (e) { break; } }
      const w = (n[k] ||= [0, 0]); w[0]++; w[1] += g.s;
    }
    if (performance.now() - t > 12) { await sleep(8); t = performance.now(); }
  }
  const weak = {}; for (const [k, [c, s]] of Object.entries(n)) if (c >= 4 && s / c < 0.5) weak[k] = [c, +(s / c).toFixed(3)];
  await kv.set('weak:' + id, { tag, weak }); return { elo, weak };
}
