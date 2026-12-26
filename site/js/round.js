// Hypechess — the game screen, shared by bot, clone and human games (AGPL-3.0-or-later)
// Lichess "round" layout: game info + chat on the left, the board, and on the right the opponent's clock,
// the move list with its controls, then your clock. On phones it stacks: opponent, board, you, moves.
import { h } from './util.js';
import { makeBoard, Clock, material } from './board.js';
import { prefs } from './util.js';
import { play } from './sound.js';

const SVG = {
  flag: '<path d="M5 3v18M5 4h11l-2 4 2 4H5" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round"/>',
  x: '<path d="M6 6l12 12M18 6L6 18" stroke="currentColor" stroke-width="2.4" stroke-linecap="round"/>',
  ok: '<path d="M5 12.5l4.5 4.5L19 7.5" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"/>',
  half: '<text x="12" y="17" text-anchor="middle" font-size="15" font-weight="700" fill="currentColor" font-family="Instrument Sans, sans-serif">½</text>',
  back: '<path d="M9 7L4 12l5 5M4 12h10a5 5 0 010 10h-2" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" transform="translate(0 -3)"/>',
  first: '<rect x="5" y="5" width="2.6" height="14" rx="1" fill="currentColor"/><path d="M19 5.5v13L9.5 12z" fill="currentColor"/>', prev: '<path d="M16.5 5.5v13L7 12z" fill="currentColor"/>',
  next: '<path d="M7.5 5.5v13L17 12z" fill="currentColor"/>', last: '<rect x="16.4" y="5" width="2.6" height="14" rx="1" fill="currentColor"/><path d="M5 5.5v13l9.5-6.5z" fill="currentColor"/>',
  wand: '<path d="M4 20L15 9M13 5l1-2 1 2 2 1-2 1-1 2-1-2-2-1zM18 11l.7-1.4L20 9l-1.3-.6L18 7l-.7 1.4L16 9l1.3.6z" fill="currentColor" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"/>',
  flip: '<path d="M7 4v14M3 14l4 4 4-4M17 20V6M13 10l4-4 4 4" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/>',
  sound: '<path d="M4 9.5v5h3.5L12 19V5L7.5 9.5z" fill="currentColor"/><path d="M15 9a4 4 0 010 6M17.5 6.5a7.5 7.5 0 010 11" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"/>',
  mute: '<path d="M4 9.5v5h3.5L12 19V5L7.5 9.5z" fill="currentColor"/><path d="M15.5 9.5l5 5M20.5 9.5l-5 5" stroke="currentColor" stroke-width="2" stroke-linecap="round"/>',
  zen: '<path d="M4 9V4h5M15 4h5v5M20 15v5h-5M9 20H4v-5" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/>',
  bolt: '<path d="M13 2L4 14h7l-1 8 9-12h-7z" fill="currentColor"/>', rabbit: '<circle cx="12" cy="12" r="8" fill="none" stroke="currentColor" stroke-width="2"/><path d="M12 7v5l3 2" stroke="currentColor" stroke-width="2" fill="none" stroke-linecap="round"/>',
  eye: '<path d="M2 12s4-7 10-7 10 7 10 7-4 7-10 7S2 12 2 12z" fill="none" stroke="currentColor" stroke-width="2"/><circle cx="12" cy="12" r="3" fill="currentColor"/>',
};
export const icon = (n, cls = '') => { const s = document.createElementNS('http://www.w3.org/2000/svg', 'svg'); s.setAttribute('viewBox', '0 0 24 24'); s.setAttribute('class', 'ic ' + cls); s.setAttribute('aria-hidden', 'true'); s.innerHTML = SVG[n] || ''; return s; };
export const speedIcon = kind => icon(/hyper|bullet/i.test(kind) ? 'bolt' : 'rabbit');

// one player line: name (+ flair, rating, online dot) and captured pieces
function userLine() {
  const dot = h('i', { class: 'r-dot' }), name = h('a', { class: 'r-name' }), extra = h('span', { class: 'r-rating' }), flair = h('span', { class: 'r-flair' }), mat = h('span', { class: 'r-mat' });
  const el = h('div', { class: 'r-user' }, dot, name, flair, extra, mat);
  el.set = ({ name: n, href = null, rating = '', flair: f = null, online = null, bot = false, pic = null }) => {
    const had = el.querySelector(':scope > .face'); if (had) had.remove(); if (pic) el.prepend(pic); el.classList.toggle('has-pic', !!pic);
    name.textContent = n || '?'; if (href) name.href = href; else name.removeAttribute('href');
    extra.textContent = rating ? String(rating) : ''; flair.replaceChildren(f ? h('img', { src: f, alt: '' }) : '');
    dot.className = 'r-dot' + (bot ? ' bot' : online === true ? ' on' : online === false ? ' off' : ' none');
    dot.title = bot ? 'Bot' : online === true ? 'Online' : online === false ? 'Offline' : '';
  };
  el.mat = (fen, side) => {
    const m = material(fen), set = document.documentElement.dataset.piece || 'cburnett', lead = side === 'w' ? m.lead : -m.lead;
    mat.replaceChildren(...m[side].map(p => h('i', { class: 'cap ' + p, style: `background-image:url(/piece/${set}/${p}.svg)` })), ...(lead > 0 ? [h('em', null, '+' + lead)] : []));
  };
  return el;
}

// opts: { orientation:'w'|'b', meta: { tc, kind, mode, ... }, chat: bool, onLive: () => void (back to the live position) }
export function Round(root, opts = {}) {
  const boardEl = h('div', { class: 'cg-board-el' });
  const clockTop = h('div', { class: 'clock r-clock', role: 'timer' }, ''), clockBot = h('div', { class: 'clock r-clock', role: 'timer' }, '');
  const userTop = userLine(), userBot = userLine();
  const movesEl = h('div', { class: 'r-moves', 'aria-label': 'Moves' });
  const notice = h('div', { class: 'r-notice', hidden: true });
  const resultEl = h('div', { class: 'r-result', hidden: true });
  const ctl = h('div', { class: 'r-ctl' }), follow = h('div', { class: 'r-follow' });
  const navBtn = (n, f, t) => h('button', { class: 'r-nav-b', title: t, 'aria-label': t, onclick: f }, icon(n));
  // sound on/off without leaving the game
  const soundBtn = navBtn(prefs.get('volume', 70) ? 'sound' : 'mute', () => { const v = prefs.get('volume', 70); if (v) { prefs.set('volPrev', v); prefs.set('volume', 0); } else prefs.set('volume', prefs.get('volPrev', 70)); soundBtn.replaceChildren(icon(v ? 'mute' : 'sound')); if (!v) play('move'); }, 'Sound on / off');
  const nav = h('div', { class: 'r-nav' }, navBtn('flip', () => ui.flip(), 'Flip board (f)'), soundBtn, navBtn('zen', () => ui.zen(), 'Zen mode: only the board and clocks (z)'), navBtn('first', () => ui.view(0), 'First move'), navBtn('prev', () => ui.view(ui.at - 1), 'Previous move'),
    navBtn('next', () => ui.view(ui.at + 1), 'Next move'), navBtn('last', () => ui.view(ui.list.length), 'Last move'));
  const metaEl = h('div', { class: 'r-meta box' }), chatEl = opts.chat ? h('div', { class: 'r-chat box' }) : null, postEl = h('div', { class: 'r-post' });
  // both clocks at your end, if you like to see them together
  const near = prefs.get('clockAt', 'sides') === 'together' && opts.clocks !== 'sides', top = h('div', { class: 'r-top' }, near ? null : clockTop, userTop), bot = h('div', { class: 'r-bot' }, userBot, near ? clockTop : null, clockBot); if (near) clockTop.classList.add('theirs');
  const table = h('div', { class: 'r-table box' }, nav, movesEl, notice, resultEl, ctl, follow);
  const grid = h('div', { class: 'round' },
    h('aside', { class: 'r-side' }, metaEl, chatEl, postEl),
    h('div', { class: 'r-board' }, h('div', { class: 'board-wrap' }, boardEl)),
    top, table, bot);
  root.replaceChildren(grid);
  const cg = makeBoard(boardEl, opts.board || {});
  const clock = new Clock(clockBot, clockTop);
  // only the board while a game runs, if you want that: it comes back with the result
  const tick = clock.start.bind(clock); clock.start = s => { ui.hush(true); tick(s); };

  let ctlKey = null;
  const ui = {
    cg, boardEl, clock, clocks: { me: clockBot, op: clockTop }, root: grid, side: grid.querySelector('.r-side'), post: postEl, chatEl, metaEl,
    list: [], at: 0, start: null, me: opts.orientation || 'w', flipped: false, live: true,
    players(topInfo, botInfo) { userTop.set(topInfo); userBot.set(botInfo); },
    // the side shown at the bottom of the board
    zen() { grid.classList.toggle('zen'); },
    hush(on) { if (on ? ui.quiet || opts.still || !prefs.get('zenAuto', false) : !ui.quiet) return; ui.quiet = on; grid.classList.toggle('zen', on); },
    orient(c) { ui.me = c; cg.set({ orientation: (c === 'w') !== ui.flipped ? 'white' : 'black' }); },
    flip() { ui.flipped = !ui.flipped; grid.classList.toggle('flipped', ui.flipped); cg.set({ orientation: (ui.me === 'w') !== ui.flipped ? 'white' : 'black' }); },
    // moves: [{ san, fen, last:[from,to] }]; start: the starting fen
    reset(startFen, list) { ui.start = startFen; ui.list = list.slice(); ui.at = ui.list.length; ui.live = true; grid.classList.remove('r-past'); drawMoves(); ui.material(); },
    push(san, fen, last, mv = null) { const wasLive = ui.at === ui.list.length; ui.list.push({ san, fen, last, by: mv && mv.by, uci: mv && mv.uci }); if (wasLive) ui.at = ui.list.length; drawMoves(); ui.material(); return wasLive; },
    material() { const fen = ui.list.length ? ui.list.at(-1).fen : ui.start; if (!fen) return; userTop.mat(fen, ui.me === 'w' ? 'b' : 'w'); userBot.mat(fen, ui.me); },
    // view an older position (read-only); stepping back to the end returns to the live game
    view(i) {
      i = Math.max(0, Math.min(ui.list.length, i)); if (i === ui.at && ui.live === (i === ui.list.length)) return; ui.at = i;
      if (i === ui.list.length) { ui.live = true; grid.classList.remove('r-past'); opts.onLive && opts.onLive(); }
      else { ui.live = false; grid.classList.add('r-past'); const p = i ? ui.list[i - 1] : null; cg.set({ fen: p ? p.fen : ui.start, lastMove: p ? p.last : undefined, check: false, movable: { color: undefined, dests: new Map() } }); if (opts.onView) opts.onView(i); }
      drawMoves();
    },
    notice(text, cls = '') { notice.hidden = !text; notice.className = 'r-notice ' + cls; notice.replaceChildren(...(text ? [].concat(text) : [])); },
    controls(...btns) { ctlKey = null; ctl.replaceChildren(...btns.filter(Boolean)); },
    // redraw the buttons only when key changes: an open "Resign?" must survive the opponent's next move
    controlsFor(key, build) { if (key === ctlKey) return; ctlKey = key; ctl.replaceChildren(...build().filter(Boolean)); },
    after(...btns) { follow.replaceChildren(...btns.filter(Boolean)); }, more: b => follow.append(b),
    // Lichess result block: "1-0" then "Checkmate • White is victorious"
    result(score, line) { if (score || line) ui.hush(false); resultEl.hidden = !score && !line; resultEl.replaceChildren(...(score ? [h('div', { class: 'r-score' }, score)] : []), h('div', { class: 'r-why' }, line || '')); movesEl.scrollTop = movesEl.scrollHeight; },
    meta(info) { metaEl.replaceChildren(gameMeta(info)); },
    destroy() { removeEventListener('keydown', onKey); },
  };
  function drawMoves() {
    const out = [];
    // rows by colour, not by counting: a founder can play twice in a row
    const rows = []; ui.list.forEach((m, j) => { const by = m.by || (j % 2 ? 'b' : 'w'), r = rows.at(-1); if (by === 'b' && r && r[1] == null) r[1] = j; else rows.push(by === 'w' ? [j, null] : [null, j]); });
    for (let i = 0; i < rows.length; i++) {
      out.push(h('i', { class: 'r-n' }, i + 1));
      for (const j of rows[i]) { const m = j == null ? null : ui.list[j]; out.push(m ? h('span', { class: 'r-m' + (j + 1 === ui.at ? ' cur' : ''), onclick: () => ui.view(j + 1) }, m.san) : h('span', { class: 'r-m empty' })); }
    }
    movesEl.replaceChildren(...out);
    const cur = movesEl.querySelector('.cur'); if (ui.at === ui.list.length) { movesEl.scrollTop = movesEl.scrollHeight; movesEl.scrollLeft = movesEl.scrollWidth; } else if (cur) cur.scrollIntoView({ block: 'nearest' });
  }
  const onKey = e => {
    if (!grid.isConnected) return removeEventListener('keydown', onKey);
    if (e.target.closest && e.target.closest('input, textarea, select')) return;
    if (e.key === 'ArrowLeft') { ui.view(ui.at - 1); e.preventDefault(); } else if (e.key === 'ArrowRight') { ui.view(ui.at + 1); e.preventDefault(); }
    else if (e.key === 'ArrowUp') { ui.view(0); e.preventDefault(); } else if (e.key === 'ArrowDown') { ui.view(ui.list.length); e.preventDefault(); }
    else if (e.key === 'f' && !e.ctrlKey && !e.metaKey) ui.flip(); else if (e.key === 'z' && !e.ctrlKey && !e.metaKey) ui.zen();
  };
  addEventListener('keydown', onKey);
  if (opts.meta) ui.meta(opts.meta);
  return ui;
}

// game info box: speed icon, "1+0 • Bullet", "Casual", the two players with their colours, and the status
export function gameMeta({ tc, kind, mode = 'Casual', white, black, status = '', when = '' }) {
  const pl = (c, p) => p ? h('div', { class: 'r-pl' }, h('i', { class: 'r-col ' + c }), p.href ? h('a', { href: p.href }, p.name) : h('span', null, p.name), p.rating ? h('span', { class: 'muted' }, ' ' + p.rating) : null) : null;
  return h('div', { class: 'r-meta-in' },
    h('div', { class: 'r-meta-head' }, speedIcon(kind), h('div', null, h('div', { class: 'r-tc' }, `${tc} • ${kind}`), h('div', { class: 'muted small' }, mode + (when ? ' • ' + when : '')))),
    pl('white', white), pl('black', black), status ? h('div', { class: 'r-status' }, status) : null);
}

// a button that asks for a second click before acting (Lichess resign / abort / draw)
export function confirmBtn(ic, title, fn, { cls = '' } = {}) {
  const b = h('button', { class: 'r-btn ' + cls, title, 'aria-label': title }, icon(ic));
  b.onclick = () => {
    if (title === 'Resign' && !prefs.get('askResign', true)) return fn();
    const wrap = h('div', { class: 'r-confirm' }, h('button', { class: 'r-btn yes', title: 'Confirm', 'aria-label': 'Confirm ' + title, onclick: () => { wrap.replaceWith(b); fn(); } }, icon('ok')),
      h('span', null, title + '?'), h('button', { class: 'r-btn no', title: 'Cancel', 'aria-label': 'Cancel', onclick: () => wrap.replaceWith(b) }, icon('x')));
    b.replaceWith(wrap);
  };
  return b;
}
export const plainBtn = (ic, title, fn, cls = '') => h('button', { class: 'r-btn ' + cls, title, 'aria-label': title, onclick: fn }, icon(ic));
// the score line and Lichess wording for a finished game
export function resultText(winner, reason) {
  const score = winner === 'w' ? '1-0' : winner === 'b' ? '0-1' : winner === 'd' ? '½-½' : '';
  const who = winner === 'w' ? 'White is victorious' : winner === 'b' ? 'Black is victorious' : winner === 'd' ? 'Draw' : 'Game aborted';
  return [score, reason ? `${reason} • ${who}` : who];
}
// winner from "my" result
export const winnerOf = (res, me) => res === 'win' ? me : res === 'loss' ? (me === 'w' ? 'b' : 'w') : res === 'draw' ? 'd' : null;
// Lichess reason words from the server's free text
export function reasonWord(r = '') {
  r = String(r);
  if (/abort/i.test(r)) return 'Game aborted'; if (/resign/i.test(r)) return /white/i.test(r) ? 'White resigned' : /black/i.test(r) ? 'Black resigned' : 'Resignation';
  if (/king captured/i.test(r)) return 'King captured'; if (/stalemate/i.test(r)) return 'Stalemate';
  if (/mate/i.test(r)) return 'Checkmate'; if (/time|flag/i.test(r)) return 'Time out'; if (/stalemate/i.test(r)) return 'Stalemate';
  if (/repetition/i.test(r)) return 'Threefold repetition'; if (/insufficient/i.test(r)) return 'Insufficient material'; if (/agree/i.test(r)) return 'Draw by agreement';
  if (/left|disconnect|claim/i.test(r)) return 'Opponent left'; return r.replace(/\.$/, '');
}
