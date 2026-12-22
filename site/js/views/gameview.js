// Hypechess — a finished game: replay it move by move (AGPL-3.0-or-later)
import { TCS, tcOf } from '../shared/config.js';
import { h, dateStr, go as nav } from '../util.js';
import { api } from '../account.js';
import { makeBoard, flipBtn, playerBar, clockText, col } from '../board.js';
import { Chess, START } from '../chesslib.js';
import { replay } from '../shared/replay.js';
import { botName } from '../config.js';
import { moveSound } from '../sound.js';

const TC = Object.fromEntries(Object.entries(TCS).map(([k, v]) => [k, v.label])), KIND = Object.fromEntries(Object.entries(TCS).map(([k, v]) => [k, v.kind]));
let onKey = null;
export function cleanup() { if (onKey) removeEventListener('keydown', onKey); onKey = null; }

export async function render(root, id) {
  cleanup();
  root.replaceChildren(h('div', { class: 'box loading' }, h('p', null, 'Loading game…')));
  let g; try { const j = await api('/game/' + encodeURIComponent(id)); g = j.game; if (!g) { nav((j.live && j.live.mine ? '/play/rated/' : '/play/watch/') + id, true); return; } }
  catch (e) { root.replaceChildren(h('div', { class: 'box empty' }, h('h2', null, 'Game not found'), h('a', { class: 'button', href: '/' }, 'Back home'))); return; }
  document.title = `${g.name} vs ${botName(g.bot_r)} · Hypechess`;
  const uci = (g.moves || '').split(' ').filter(Boolean), clocks = (g.clocks || '').split(' ').filter(Boolean).map(c => +c / 100);
  const r = replay(Chess, uci), fens = [START, ...r.list.map(m => m.fen)], sans = r.list, last = [null, ...r.list.map(m => m.last)];
  const me = g.colour, opp = me === 'w' ? 'b' : 'w';
  const top = playerBar(botName(g.bot_r), { bot: true }), bot = playerBar(g.name);
  const boardEl = h('div', { class: 'cg-board-el' });
  const list = h('div', { class: 'moves' });
  const head = { win: `${g.name} won`, loss: `${botName(g.bot_r)} won`, draw: 'Draw', abort: 'Aborted' }[g.result];
  let ply = sans.length;
  root.replaceChildren(h('div', { class: 'play-grid game' },
    h('div', { class: 'board-col' }, top, h('div', { class: 'board-wrap' }, boardEl), bot),
    h('div', { class: 'box side game-side' },
      h('h2', null, `${TC[g.tc] || g.tc + 's'} · ${KIND[g.tc] || ''}`),
      h('p', { class: 'muted small' }, dateStr(Math.floor(g.created_at / 1000)), ' · ', g.rated ? 'Rated' : 'Casual'),
      list,
      h('p', { class: 'fb ' + (g.result === 'win' ? 'good' : g.result === 'loss' ? 'bad' : '') }, `${head} · ${g.reason || ''}`),
      h('div', { class: 'row navbtns' }, ...[['«', () => go(0)], ['‹', () => go(ply - 1)], ['›', () => go(ply + 1)], ['»', () => go(sans.length)]].map(([t, f]) => h('button', { class: 'button button-empty', onclick: f, 'aria-label': t }, t))),
      h('div', { class: 'row' }, (g.moves || '').includes('!') ? null : h('a', { class: 'button review-btn', href: '/review/bot/' + encodeURIComponent(id) }, 'Game Review'), h('a', { class: 'button button-empty', href: '/' }, 'New game')))));
  const board = makeBoard(boardEl, { viewOnly: true, orientation: col(me), fen: fens.at(-1) });
  root.querySelector('.navbtns').append(flipBtn(board));
  const cells = [];
  for (let i = 0; i < sans.length; i += 2) {
    list.append(h('span', { class: 'mn' }, i / 2 + 1));
    for (const k of [i, i + 1]) { const c = h('span', { class: 'mv', onclick: () => go(k + 1) }, sans[k] ? sans[k].san : ''); cells[k] = c; list.append(c); }
  }
  // clocks after each ply: the last value each side had at or before this ply
  const clockAt = (side, p) => { let v = tcOf(g.tc).base; for (let i = 0; i < p && i < clocks.length; i++) { const mover = i % 2 === 0 ? 'w' : 'b'; if (mover === side) v = clocks[i]; } return v; };
  function go(p, sound = true) {
    ply = Math.max(0, Math.min(sans.length, p));
    board.set({ fen: fens[ply], lastMove: last[ply] || undefined });
    cells.forEach((c, i) => c && c.classList.toggle('cur', i === ply - 1));
    top.setMaterial(fens[ply], opp); bot.setMaterial(fens[ply], me);
    if (clocks.length) { top.querySelector('.clock').textContent = clockText(clockAt(opp, ply)); bot.querySelector('.clock').textContent = clockText(clockAt(me, ply)); }
    else { top.querySelector('.clock').textContent = bot.querySelector('.clock').textContent = TC[g.tc] || ''; }
    if (sound && sans[ply - 1]) moveSound(sans[ply - 1]);
    const cur = cells[ply - 1]; if (cur) cur.scrollIntoView({ block: 'nearest' });
  }
  go(sans.length, false);
  onKey = e => { if (e.target.closest && e.target.closest('input, textarea')) return; if (e.key === 'ArrowLeft') go(ply - 1); else if (e.key === 'ArrowRight') go(ply + 1); else if (e.key === 'Home') go(0); else if (e.key === 'End') go(sans.length); };
  addEventListener('keydown', onKey);
}
