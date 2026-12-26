// Hypechess — a finished game, from wherever it is, on the analysis board (AGPL-3.0-or-later)
// /review/<source>/<id>: bot (server games), live (games vs people), cc (loaded chess.com games),
// pgn and tmp (pasted or just-played games kept in this browser).
import { h, kv, go, prefs, bus } from '../util.js';
import { api } from '../account.js';
import { botName } from '../config.js';
import { oneGame, nameOf, isLi } from '../data.js';
import { myId } from '../who.js';
import { openBoard, cleanup as endBoard } from './board.js';

// one of a player's games from chess.com or Lichess, as the boards want it. id: whose game it is
export function shape(g, id) {
  const pre = isLi(id) ? 'li:' : '', me = { name: nameOf(id), rating: g.r, id }, op = { name: g.opp, rating: g.or, id: pre + g.opp };
  return { key: 'cc:' + g.id, white: g.c === 'w' ? me : op, black: g.c === 'w' ? op : me, moves: g.san, clocks: g.clk, tc: g.tc, result: g.s === 0.5 ? '½-½' : (g.s === 1) === (g.c === 'w') ? '1-0' : '0-1', reason: g.how, orient: g.c, back: '/analysis', url: g.url };
}
// a finished game from any source → one shape
export async function loadGame(src, id, player, onText) {
  if (src === 'bot') {
    const j = await api('/game/' + encodeURIComponent(id)); const g = j.game; if (!g) throw new Error('Game not found');
    const me = { name: g.name, href: '/member/' + encodeURIComponent(g.name) }, bot = { name: botName(g.bot_r) };
    return { key: 'bot:' + id, white: g.colour === 'w' ? me : bot, black: g.colour === 'w' ? bot : me, moves: (g.moves || '').split(' ').filter(Boolean).filter(u => !u.endsWith('!')),
      clocks: (g.clocks || '').split(' ').filter(Boolean).map(c => +c / 100), tc: g.tc, result: g.result === 'draw' ? '½-½' : (g.result === 'win') === (g.colour === 'w') ? '1-0' : '0-1', reason: g.reason, orient: g.colour, back: '/game/' + id };
  }
  if (src === 'live') {
    const r = await fetch('/api/live/' + encodeURIComponent(id)); if (!r.ok) throw new Error('Game not found'); const j = await r.json();
    const a = j.archived ? { w: j.archived.w, b: j.archived.b, moves: (j.archived.moves || '').split(' ').filter(Boolean), tc: j.archived.tc, winner: j.archived.result, reason: j.archived.reason, clocks: (j.archived.clocks || '').split(' ').filter(Boolean).map(c => +c / 100) } : { ...j, clocks: [] };
    const p = n => ({ name: n, href: '/member/' + encodeURIComponent(n) });
    return { key: 'live:' + id, white: p(a.w), black: p(a.b), moves: a.moves, clocks: a.clocks, tc: a.tc, result: a.winner === 'w' ? '1-0' : a.winner === 'b' ? '0-1' : a.winner === 'd' ? '½-½' : '*', reason: a.reason, back: '/play/live/' + id };
  }
  if (src === 'cc') {
    // whose game it is stands in the link; older links have only the game, so ask the players used in this browser
    const last = prefs.get('user', ''), ids = player ? [player] : [...new Set([last ? (prefs.get('site', 'cc') === 'lc' ? 'li:' : '') + last : '', myId()].filter(Boolean))]; let g = null, who = '', pre = '', why = null;
    for (const p of ids) { try { g = await oneGame(p, id, onText); } catch (e) { why = e; } if (g) { who = nameOf(p); pre = isLi(p) ? 'li:' : ''; break; } }
    if (!g) throw why || new Error(player ? `This game is not among ${nameOf(player)}'s games of the last year.` : 'Open it again from Analysis.');
    return shape(g, pre + who);
  }
  if (src === 'pgn' || src === 'tmp') {
    const g = await kv.get(src + ':' + id, null); if (!g) throw new Error('That game is no longer saved in this browser.');
    return { ...g, key: src + ':' + id };
  }
  throw new Error('Unknown game');
}
// keep a game in this browser and open its review (used by bot, clone and pasted games)
export async function openReview(game, src = 'tmp') {
  const id = Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
  await kv.set(src + ':' + id, game); go(`/review/${src}/${id}`);
}

export const cleanup = () => endBoard();
// /review/cc/<player>/<game>; the other sources have only the game
let seq = 0;
export async function render(root, src, a, b) {
  bus.emit('did', 'review'); endBoard(); const id = b || a, player = b ? a : '', my = ++seq, word = h('p', null, 'Loading the game…'); root.replaceChildren(h('div', { class: 'box loading' }, word));
  let G; try { G = await loadGame(src, id, player, t => { word.textContent = t; }); } catch (e) { if (my === seq && root.isConnected) root.replaceChildren(h('div', { class: 'box' }, h('h2', null, 'Game not found'), h('p', { class: 'muted' }, e.message), h('a', { class: 'button', href: '/analysis' }, 'Analysis'))); return; }
  if (my !== seq || !root.isConnected) return; document.title = `${G.white.name} vs ${G.black.name} · Hypechess`; return openBoard(root, G);
}
