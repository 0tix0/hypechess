// Hypechess — Fix your blunders: a position from your own game, find the move you should have played, next (AGPL-3.0-or-later)
import { h, prefs } from '../util.js';
import { makeBoard, col, flipBtn, clockText } from '../board.js';
import { Chess, dests } from '../chesslib.js';
import { moveSound, play } from '../sound.js';
import { markActivity } from '../streak.js';
import { ME, loadMe } from '../account.js';
import { Eng } from '../engine.js';
import { nameOf, isLi, SITE_NAME } from '../data.js';
import { myId, setMyId, loadBox, pickCard, answer, findBlunders } from '../blunders.js';

let cur = null;
export function cleanup() { if (!cur) return; const c = cur; cur = null; c.dead = true; clearTimeout(c.t); removeEventListener('keydown', c.key); if (c.searching) Eng.stop(); }

export async function render(root) {
  cleanup(); const cx = cur = { dead: false, t: 0, searching: false, key: null };
  await (ME.ready || loadMe()); if (cx.dead) return;
  const id = myId();
  const B = await loadBox(id); if (cx.dead) return;
  const boardEl = h('div', { class: 'cg-board-el' }), wrap = h('div', { class: 'board-wrap' }, boardEl);
  const status = h('p', { class: 'fb', 'aria-live': 'polite' }), ctx = h('div', { class: 'bl-ctx' }), ctl = h('div', { class: 'row pz-ctl' }), strip = h('div', { class: 'pz-session' }), search = h('p', { class: 'muted small bl-search' });
  const auto = h('label', { class: 'chk muted small' }, h('input', { type: 'checkbox', checked: prefs.get('pzAuto', true), onchange: e => { prefs.set('pzAuto', e.target.checked); if (e.target.checked && over) next(); } }), ' Next one automatically');
  const who = h('div', { class: 'bl-who' });
  const side = h('div', { class: 'box side pz-side' }, h('h2', null, 'Fix your blunders'), ctx, status, ctl, strip, auto, h('div', { class: 'bl-foot' }, search, who));
  root.replaceChildren(h('div', { class: 'play-grid puzzles' }, h('div', { class: 'board-col' }, wrap), side));
  const cg = makeBoard(boardEl, { movable: { free: false, showDests: true, events: { after: user } }, premovable: { enabled: false } }); wrap.after(flipBtn(cg));

  let c = null, ch = null, me = 'w', over = true, waiting = false; const recent = [];
  const later = (f, ms) => { clearTimeout(cx.t); cx.t = setTimeout(() => { if (!cx.dead) f(); }, ms); };
  const btn = (t, f, cls = 'button button-empty') => h('button', { class: cls, onclick: f }, t);
  const none = { color: undefined, dests: new Map() };

  function next() {
    clearTimeout(cx.t); c = pickCard(B, recent.slice(-3)) || pickCard(B); over = false; ctl.replaceChildren();
    if (!c) return wait();
    waiting = false; side.parentNode.classList.remove('bl-first'); ch = new Chess(c.at); me = ch.turn(); const card = c;
    cg.set({ fen: c.fen, orientation: col(me), lastMove: undefined, check: false, turnColor: col(me === 'w' ? 'b' : 'w'), movable: none, drawable: { autoShapes: [] }, viewOnly: false });
    status.className = 'fb'; status.textContent = `Find a better move for ${me === 'w' ? 'white' : 'black'}.`;
    ctx.replaceChildren(h('b', null, `You played ${c.san}`), h('span', { class: 'muted' }, ` vs ${c.opp || 'opponent'} · move ${(c.ply >> 1) + 1}${c.clk != null ? ` · ${clockText(c.clk)} left` : ''}`), c.url ? h('a', { class: 'small', href: c.url, target: '_blank', rel: 'noopener' }, 'Game') : '');
    later(() => { if (c !== card) return; const m = c.pre && new Chess(c.fen).move({ from: c.pre.slice(0, 2), to: c.pre.slice(2, 4), promotion: c.pre[4] || 'q' }); ready(m); if (m) moveSound(m); ctl.replaceChildren(btn('Show the move', () => miss(null))); }, 220);
  }
  const ready = m => cg.set({ fen: c.at, lastMove: m ? [m.from, m.to] : undefined, check: ch.inCheck() ? col(me) : false, turnColor: col(me), movable: { color: col(me), dests: dests(ch) }, drawable: { autoShapes: [{ orig: c.played.slice(0, 2), dest: c.played.slice(2, 4), brush: 'red' }] } });
  function user(o, d) {
    if (over || !c) return; const hit = c.good.find(u => u.slice(0, 4) === o + d);
    const t = new Chess(c.at); let m = null; try { m = t.move({ from: o, to: d, promotion: hit && hit[4] || 'q' }); } catch (e) {}
    if (!m) return; if (hit || t.isCheckmate()) return right(m, t); miss(m);
  }
  function mark(ok) { strip.append(h('i', { class: 'pz-dot ' + (ok ? 'good' : 'bad') })); while (strip.children.length > 24) strip.firstChild.remove(); recent.push(c.id); answer(id, B, c, ok); markActivity('blunders').catch(() => {}); }
  const flash = k => { wrap.classList.remove('ok', 'bad'); void wrap.offsetWidth; wrap.classList.add(k); };
  function right(m, t) {
    over = true; moveSound(m); flash('ok'); mark(true);
    cg.set({ fen: t.fen(), lastMove: [m.from, m.to], check: t.inCheck() ? col(t.turn()) : false, movable: none, drawable: { autoShapes: [] } });
    status.className = 'fb good'; status.textContent = `${m.san}. Fixed.`; after(420);
  }
  // wrong: the right move in green, and what their answer to your move would have been
  function miss(m) {
    if (over || !c) return; over = true; if (m) { play('error'); flash('bad'); } mark(false);
    const best = c.good[0], t = new Chess(c.at), b = t.move({ from: best.slice(0, 2), to: best.slice(2, 4), promotion: best[4] || 'q' });
    cg.set({ fen: c.at, turnColor: col(me), movable: none, drawable: { autoShapes: [{ orig: best.slice(0, 2), dest: best.slice(2, 4), brush: 'green' }] } });
    status.className = 'fb ' + (m ? 'bad' : ''); status.textContent = `${b.san} was the move. It will come back.`; after(m ? 1300 : 1800);
  }
  function after(ms) { ctl.replaceChildren(btn('Next', next, 'button')); if (prefs.get('pzAuto', true)) later(next, ms); }
  function wait() { waiting = true; side.parentNode.classList.toggle('bl-first', !id && !B.cards.length); over = true; ctx.replaceChildren(); cg.set({ movable: none, drawable: { autoShapes: [] } }); status.className = 'fb'; status.textContent = cx.searching ? 'Looking for your first blunder…' : B.cards.length ? 'All fixed for now. Play some games and come back.' : 'No blunders found yet. Play a game here, or add your chess.com or Lichess name.'; }
  cx.key = e => { if (e.target.closest && e.target.closest('input, select, textarea')) return; if ((e.key === 'Enter' || e.key === ' ') && over && !waiting) { e.preventDefault(); next(); } };
  addEventListener('keydown', cx.key);

  // whose games these are, and how to change it
  function drawWho(edit = !id) {
    if (!edit) return who.replaceChildren(h('span', { class: 'muted small' }, `Games of ${nameOf(id)} (${isLi(id) ? 'Lichess' : 'chess.com'})`), h('button', { class: 'linkish small', onclick: () => drawWho(true) }, 'Change'));
    const site = h('select', { class: 'select', 'aria-label': 'Site' }, h('option', { value: 'cc' }, 'Chess.com'), h('option', { value: 'lc' }, 'Lichess')); site.value = isLi(id) ? 'lc' : 'cc';
    const inp = h('input', { class: 'input', placeholder: 'your username', value: nameOf(id), autocomplete: 'off', spellcheck: 'false', 'aria-label': 'Your username' });
    who.replaceChildren(h('form', { class: 'bl-form', onsubmit: e => { e.preventDefault(); setMyId(inp.value, site.value); render(root); } }, site, inp, h('button', { class: 'button', type: 'submit' }, 'Go')));
    if (!id && !B.cards.length && matchMedia('(hover: hover)').matches) inp.focus();
  }
  drawWho(); cx.searching = true; next();
  try {
    await findBlunders(id, B, { stop: () => cx.dead, onCard: () => { if (waiting) next(); }, onStatus: s => { if (!cx.dead) search.textContent = s.done ? '' : s.n ? `${s.text} · ${s.i} of ${s.n} · ${B.cards.length} found` : s.text; } });
  } catch (e) { if (!cx.dead) { search.textContent = e.message; if (/not found|closed/i.test(e.message)) drawWho(true); } }
  if (cx.dead) return; cx.searching = false; if (waiting) next();
}
