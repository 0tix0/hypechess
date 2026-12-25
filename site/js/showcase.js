// Hypechess — one game worth showing on a player's page: how it ended, and the last moves again when you ask (AGPL-3.0-or-later)
import { h } from './util.js';
import { makeBoard, col } from './board.js';
import { Chess, START } from './chesslib.js';
import { moveSound } from './sound.js';
import { calm } from './feel.js';

// open(id): the whole game. show({ id, san, c, title, sub }): puts a game on the board, at its end
export function Showcase({ open = null } = {}) {
  const b = h('div', { class: 'cg-board-el' }), title = h('b'), sub = h('span'), again = h('button', { type: 'button', class: 'button button-empty', onclick: () => replay() }, 'Watch it'), whole = h('button', { type: 'button', class: 'button button-empty', onclick: () => G && open && open(G.id) }, 'Open'), acts = h('div', { class: 'sc-a' }, again, open ? whole : ''), el = h('div', { class: 'sc' }, h('div', { class: 'fo-bb' }, b), h('div', { class: 'sc-t' }, h('p', null, title, sub), acts));
  const cg = makeBoard(b, { fen: START, viewOnly: true, coordinates: false }); let G = null, P = [], t = 0, run = 0; acts.hidden = true;
  const put = (i, move = false) => { const p = P[i]; cg.set({ fen: p.fen, orientation: col(G.c), lastMove: p.m ? [p.m.from, p.m.to] : undefined, check: p.check, animation: { enabled: move, duration: 190 } }); if (move && p.m) moveSound(p.m); };
  function replay() { clearTimeout(t); const my = ++run, from = Math.max(0, P.length - 13); let i = from; put(i); const step = () => { if (my !== run || !el.isConnected) return; if (++i >= P.length) return; put(i, !calm()); t = setTimeout(step, i > P.length - 4 ? 620 : 430); }; t = setTimeout(step, 600); }
  el.show = g => { clearTimeout(t); run++; const c = new Chess(), L = [{ fen: c.fen(), m: null, check: false }]; try { for (const s of g.san || []) { const m = c.move(s); L.push({ fen: c.fen(), m, check: c.inCheck() ? col(c.turn()) : false }); } } catch (e) { return false; } if (L.length < 2) return false; G = g; P = L; put(P.length - 1); title.textContent = g.title; sub.textContent = g.sub || ''; acts.hidden = false; return true; };
  return el;
}
