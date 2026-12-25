// Hypechess — Find the traitor: every day a new game in which one of your pieces works for the other side (AGPL-3.0-or-later)
// Everybody plays good moves, only the traitor plays bad ones. You watch the game and name it, with three guesses. The same game for
// everyone on the same day. The games are made by tools/daily/gen.py; a run without end uses the rest of them.
import { h, kv, toast, now, shuffle, bus } from '../util.js';
import { Round } from '../round.js';
import { Chess } from '../chesslib.js';
import { Stage, sign } from '../stage.js';
import { sq } from '../shared/variant.js';
import { moveSound, note, chord, play as sound } from '../sound.js';
import { calm, jolt, ring } from '../feel.js';
import { signOf } from '../modesign.js';
import { markActivity } from '../streak.js';
import { api } from '../account.js';

const DAY = 864e5, FIRST = '2026-12-26', NAME = { P: 'pawn', N: 'knight', B: 'bishop', R: 'rook', Q: 'queen', K: 'king' }, local = (d = new Date()) => Date.UTC(d.getFullYear(), d.getMonth(), d.getDate());
export const dayNo = (d = new Date()) => Math.round((local(d) - Date.parse(FIRST)) / DAY) + 1, dateOf = n => new Date(Date.parse(FIRST + 'T12:00') + (n - 1) * DAY);
let D = null, live = null; export const load = () => (D ||= fetch('/data/daily.json').then(r => (r.ok ? r.json() : Promise.reject(new Error('The games did not load.')))).catch(e => { D = null; throw e; }));
export function cleanup() { if (live) live(); live = null; }
export const results = () => kv.get('traitorDays', {});
// days in a row that you found it, up to today (or yesterday, while today is still open)
export function streakOf(R, n = dayNo()) { let k = R[n] ? n : n - 1, c = 0; while (R[k] && R[k].ok) { c++; k--; } return c; }

// the whole game: the position after every half-move, and which piece (named by the square it began on) stands where
function unroll(P) {
  const ch = new Chess(P.f), at = new Map(); for (const row of ch.board()) for (const x of row) if (x) at.set(x.square, x.square); const L = [{ fen: P.f, at: new Map(at) }];
  for (const u of P.m.split(' ')) {
    const m = ch.move({ from: u.slice(0, 2), to: u.slice(2, 4), promotion: u[4] }), id = at.get(m.from); at.delete(m.from); if (m.flags.includes('e')) at.delete(m.to[0] + m.from[1]); at.set(m.to, id);
    if (/[kq]/.test(m.flags)) { const y = m.to[1], a = (m.flags.includes('k') ? 'h' : 'a') + y, b = (m.flags.includes('k') ? 'f' : 'd') + y; at.set(b, at.get(a)); at.delete(a); }
    L.push({ fen: ch.fen(), at: new Map(at), id, san: m.san, last: [m.from, m.to], by: m.color, uci: u });
  } return L;
}
// what a bad move did, in words
const what = b => { const p = NAME[b.p] || '', at = b.s; return { guard: `It left the ${p} on ${at} without its guard.`, open: `It stepped away and opened the line to the ${p} on ${at}.`, lets: `It let them take the ${p} on ${at}.`, mate: 'It let them give checkmate.' }[b.k] || ''; };

export async function render(root, arg) {
  cleanup(); document.title = 'Find the traitor · Hypechess'; root.replaceChildren(h('div', { class: 'box loading' }, h('p', null, 'Loading today’s game…')));
  let dead = false; live = () => { dead = true; }; let X, R; try { [X, R] = await Promise.all([load(), results()]); } catch (e) { if (!dead) root.replaceChildren(h('div', { class: 'box' }, h('h2', null, 'Find the traitor'), h('p', null, e.message), h('button', { class: 'button', onclick: () => render(root, arg) }, 'Try again'))); return; } if (dead) return;
  const today = Math.max(1, Math.min(dayNo(), X.days.length)); if (arg === 'more') return rush(root, X);
  const n = /^\d+$/.test(arg || '') ? Math.max(1, Math.min(today, +arg)) : today; return puzzle(root, X.days[n - 1], { n, today, R, X });
}

// one game. o: { n, today, R } a day of the calendar · { run } one of a run without end
function puzzle(root, P, o) {
  const L = unroll(P), me = P.t[0], c0 = P.c, end = L.length - 1, traitor = P.t.slice(1), run = o.run || null, was = o.R && o.R[o.n], lives0 = run ? run.lives : 3; let dead = false, auto = 0, seen = !!was, picked = null, lives = lives0, t0 = 0, over = false, stop = null; const wrong = new Set(), side = c0 === 'w' ? 'White' : 'Black', foe = c0 === 'w' ? 'Black' : 'White';
  const ui = Round(root, { orientation: c0, still: true, clocks: 'sides', onLive: () => show(end), onView: i => show(i) }), cg = ui.cg, stage = Stage(cg), panel = h('section', { class: 'panel dy' }); ui.root.classList.add('mo-round', 'on', 'dy-round'); ui.metaEl.hidden = true; ui.side.prepend(panel);
  live = () => { dead = true; clearTimeout(auto); stage.kill(); if (stop) stop(); };
  ui.players({ name: foe }, { name: side + ', your side' }); cg.set({ viewOnly: false, movable: { free: false, color: undefined, dests: new Map() }, premovable: { enabled: false }, drawable: { autoShapes: [], shapes: [] }, events: { select: s => pick(s) } });
  const list = L.slice(1).map(m => ({ san: m.san, fen: m.fen, last: m.last, by: m.by })); ui.reset(P.f, list); ui.view(0);

  // ---------- the board ----------
  const idAt = s => L[ui.at].at.get(s), mine = s => { const p = cg.at(s); return p && p.color === (c0 === 'w' ? 'white' : 'black') && p.role !== 'king'; }, kindOf = id => { const x = new Chess(P.f).get(id); return NAME[x.type.toUpperCase()]; }, squareOf = id => { for (const [s, i] of L[ui.at].at) if (i === id) return s; return null; };
  function show(i) {
    const g = L[i]; cg.set({ fen: g.fen, lastMove: g.last, turnColor: 'white', check: false, movable: { color: undefined, dests: new Map() } }); if (i === end && !seen && !dead) { seen = true; draw(); } dress();
  }
  function dress() {
    const g = L[ui.at], M = new Map(); for (const [s, id] of g.at) if (picked === id) M.set(s, 'pickme'); cg.set({ highlight: { custom: M } });
    cg.wear(s => { const id = g.at.get(s); return over && id === traitor ? `<b class="sec traitor">${sign('spy')}</b>` : wrong.has(id) ? '<b class="sec clean"><svg class="sg" viewBox="0 0 24 24"><path d="M9.500 18.500 3 12l2.300-2.300 4.200 4.200 9.200-9.200L21 7z"/></svg></b>' : ''; });
  }
  // play the whole game through, one move after the other
  function watch() { t0 ||= now(); cg.el.scrollIntoView({ block: 'nearest', behavior: calm() ? 'auto' : 'smooth' }); clearTimeout(auto); picked = null; cg.setAutoShapes([]); let i = 0; ui.view(0); draw(true); const step = () => { if (dead) return; i++; ui.view(i); moveSound({ san: L[i].san, to: L[i].last[1], captured: /x/.test(L[i].san), color: L[i].by }); if (i < end) auto = setTimeout(step, calm() ? 1100 : 880); else { auto = 0; draw(); } }; auto = setTimeout(step, 700); }
  const halt = () => { if (auto) { clearTimeout(auto); auto = 0; draw(); } }; ui.root.querySelector('.r-table').addEventListener('pointerdown', halt, true); addEventListener('keydown', function k(e) { if (dead || !ui.root.isConnected) return removeEventListener('keydown', k); if (/^Arrow/.test(e.key)) halt(); }, true);

  // ---------- naming it ----------
  function pick(s) { if (over || auto) return; if (!seen) return toast('Watch the moves first.'); if (!mine(s)) { picked = null; dress(); return draw(); } const id = idAt(s); if (wrong.has(id)) return; if (picked === id) return accuse(); picked = id; note(2, { gain: .6 }); dress(); draw(); }
  function accuse() {
    const id = picked, s = squareOf(id); picked = null; if (id === traitor) return finish(true); wrong.add(id); lives--; sound('error'); jolt(cg.el.parentNode, 1.6); dress(); if (lives <= 0) return finish(false); draw(false, id);
  }
  async function finish(ok) {
    let told = false; over = true; const ms = Math.round(now() - (t0 || now())), k = wrong.size + (ok ? 1 : 0); if (ui.at !== end) ui.view(end); dress(); const s = squareOf(traitor); if (s) stage.cinema(sq(s), ok ? 'Traitor found' : 'It got away', { good: ok, sub: ok ? `The ${kindOf(traitor)} worked for ${foe}` : `It was the ${kindOf(traitor)}` });
    if (run) { run.lives = lives; if (ok) run.n++; const B = await kv.get('traitorRun', 0); if (run.n > B) await kv.set('traitorRun', run.n); run.best = Math.max(B, run.n); setTimeout(() => !dead && draw(), 1100); return; }
    if (!was) { const all = await results(); all[o.n] = { ok, k, ms, w: [...wrong], late: o.n !== o.today || undefined }; await kv.set('traitorDays', all); o.R = all; if (o.n === o.today) { markActivity('daily').catch(() => {}); bus.emit('did', 'daily'); api('/daily', { d: o.n, r: ok ? k : 0 }).then(j => { o.all = j.n; if (!dead && told) draw(); }).catch(() => {}); } }
    setTimeout(() => { told = true; if (dead) return; if (ok) chord(6); draw(); }, 1100);
  }

  // ---------- the words beside it ----------
  const masks = () => h('div', { class: 'dy-g', title: `${lives} guess${lives === 1 ? '' : 'es'} left` }, ...Array.from({ length: Math.max(3, lives0) }, (_, i) => { const e = signOf('traitor'); e.classList.toggle('off', i >= lives); return e; }));
  const words = () => `${`Find the traitor #${o.n}`}\n${Array.from({ length: 3 }, (_, i) => { const r = o.R[o.n]; return i < r.w.length ? '🟥' : i === r.w.length && r.ok ? '🟩' : '⬛'; }).join('')}\nhypechess.pro/daily`;
  async function share(e) { const b = e.currentTarget, t = words(); bus.emit('did', 'share'); if (navigator.share && matchMedia('(pointer: coarse)').matches) return navigator.share({ text: t }).catch(() => {}); try { await navigator.clipboard.writeText(t); b.textContent = 'Copied'; setTimeout(() => { b.textContent = 'Share'; }, 1500); } catch (x) { toast(t); } }
  const head = (left = true) => h('header', null, h('h1', null, 'Find the traitor'), h('span', { class: 'n', title: run ? 'Found in this run' : null }, run ? `${run.n}` : `#${o.n}`), left ? masks() : '');
  function story() { // what it did, move by move
    return h('div', { class: 'dy-l' }, ...P.b.map(b => { const m = L[b.n + 1], no = +L[b.n].fen.split(' ')[5]; return h('button', { type: 'button', onclick: () => { halt(); ui.view(b.n + 1); cg.setAutoShapes([{ orig: m.last[0], dest: m.last[1], brush: 'red' }]); } }, h('b', null, `${no}${m.by === 'w' ? '.' : '…'} ${m.san}`), h('span', null, what(b) || `Better was ${b.x}.`), h('em', { title: 'Your chance to win, before and after' }, `${b.a}%`, h('i', null, '→'), `${b.z}%`)); }));
  }
  function next() { const e = h('b', { class: 'n' }), t = () => { const d = new Date(), x = Math.max(0, Math.floor((new Date(d.getFullYear(), d.getMonth(), d.getDate() + 1) - d) / 1000)); e.textContent = [x / 3600, x / 60 % 60, x % 60].map(v => String(Math.floor(v)).padStart(2, '0')).join(':'); }; t(); const id = setInterval(t, 1000); if (stop) stop(); stop = () => clearInterval(id); return h('p', { class: 'dy-n' }, 'The next one in ', e); }
  function draw(playing = !!auto, missed = null) {
    if (dead) return; const again = h('button', { class: 'button button-empty', type: 'button', onclick: watch }, 'Watch again');
    if (over || was) {
      const r = run ? null : o.R[o.n], S = o.R ? Object.values(o.R) : []; if (!over) { over = true; lives = r.ok ? 3 - r.w.length : 0; r.w.forEach(i => wrong.add(i)); dress(); }
      if (run) { const done = run.lives <= 0; panel.replaceChildren(head(!done), h('p', { class: 'dy-r' }, h('b', null, done ? `${run.n} found` : 'Found it'), done ? h('span', null, run.n >= run.best && run.n ? 'Your best run' : `Your best is ${run.best}`) : ''), story(), h('div', { class: 'dy-b' }, h('button', { class: 'button big', type: 'button', onclick: () => (done ? rush(root, run.X) : rush(root, run.X, run)) }, done ? 'Again' : 'Next one'))); return; }
      const all = o.all, sum = all ? all.reduce((a, b) => a + b, 0) : 0, st = streakOf(o.R);
      panel.replaceChildren(head(false), h('p', { class: 'dy-r' }, h('b', null, r.ok ? ['Found at once', 'Found on the second guess', 'Found on the last guess'][r.w.length] : 'It got away'), h('span', null, `It was the ${kindOf(traitor)}. `, sum >= 20 ? `${Math.round(100 * all[0] / sum)}% find it at once.` : '')), story(),
        h('div', { class: 'dy-b' }, h('button', { class: 'button big', type: 'button', onclick: share }, 'Share'), h('a', { class: 'button big button-empty', href: '/modes/traitor' }, 'Play Traitor')), h('div', { class: 'dy-b' }, h('a', { class: 'button button-empty', href: '/daily/more' }, 'More traitors'), again),
        h('div', { class: 'dy-s' }, ...[[S.length, 'played'], [S.filter(x => x.ok).length, 'found'], [st, st === 1 ? 'day in a row' : 'days in a row']].map(([v, t]) => h('span', null, h('b', { class: 'n' }, v), t))), o.today > 1 ? h('div', { class: 'dy-d' }, h('span', null, 'Earlier days'), h('div', null, ...Array.from({ length: Math.min(14, o.today) }, (_, i) => { const n = o.today - i, q = o.R[n]; return h('a', { class: `n ${q ? (q.ok ? 'ok' : 'no') : ''} ${n === o.n ? 'on' : ''}`, href: n === o.today ? '/daily' : '/daily/' + n, title: dateOf(n).toLocaleDateString('en-GB', { day: 'numeric', month: 'long' }) }, n); }))) : '', o.n === o.today ? next() : ''); return;
    }
    panel.replaceChildren(head(), h('p', { class: 'dy-i' }, h('b', null, `You are ${side}. One of your pieces works for ${foe}.`), ' All the others play well.'),
      playing ? h('p', { class: 'dy-w' }, h('i', { class: 'wait-spin sm' }), 'Watch who hurts you.') : !seen ? h('div', { class: 'dy-b' }, h('button', { class: 'button big', type: 'button', onclick: watch }, 'Watch the moves'))
        : picked ? h('div', null, h('p', { class: 'dy-q' }, h('b', null, `The ${kindOf(picked)} on ${squareOf(picked)}?`)), h('div', { class: 'dy-b' }, h('button', { class: 'button big', type: 'button', onclick: accuse }, 'That’s the traitor'), h('button', { class: 'button big button-empty', type: 'button', onclick: () => { picked = null; dress(); draw(); } }, 'Not sure')))
          : h('div', null, missed ? h('p', { class: 'dy-m' }, loyal(missed)) : '', h('p', { class: 'dy-q' }, h('b', null, 'Who is it?'), ' Press the piece on the board.'), h('div', { class: 'dy-b' }, again)));
  }
  const loyal = id => { const m = L.slice(1).filter(x => x.id === id); return m.length ? `The ${kindOf(id)} is loyal. ${m.at(-1).san} was a good move.` : `The ${kindOf(id)} is loyal. It never even moved.`; };
  draw(); if (was) ui.view(end); if (run && run.n) watch();
}

// one after the other, three guesses for all of them together
function rush(root, X, run = null) { run ||= { n: 0, lives: 3, best: 0, X, deck: shuffle(X.more.length ? X.more : X.days.slice(dayNo())) }; if (!run.deck.length) run.deck = shuffle(X.more); return puzzle(root, run.deck.pop(), { run }); }
