// Hypechess — Minefield: positions from your own games. In some of them you blundered, and you are not told which (AGPL-3.0-or-later)
// A move is safe when nothing is lost for nothing and no mate in one is allowed. That is seen at once, without an engine; the engine is only asked
// when a move looks like it loses something, in case it is a good sacrifice.
import { h, kv, tick, wp } from '../util.js';
import { makeBoard, col } from '../board.js';
import { Chess, dests } from '../chesslib.js';
import { Eng } from '../engine.js';
import { risk, bestGrab, mateIn1 } from '../tactics.js';
import { moveSound, play, blip, note } from '../sound.js';
import { ring, jolt, roll, calm } from '../feel.js';
import { HABITS, ONE, moments, readAll, speedFor } from '../habits.js';
import { myId, loadGames } from '../blunders.js';
import { markActivity } from '../streak.js';
import { bus } from '../util.js';

const N = 24, DAY = 864e5, PIECE = { p: 'pawn', n: 'knight', b: 'bishop', r: 'rook', q: 'queen', k: 'king' }, none = { color: undefined, dests: new Map() };
const LINE = { into: 'In some of these you put a piece where it was taken. Not again.', hang: 'In some of these you left a piece hanging. Not again.', mated: 'In some of these you allowed mate in one. Not again.', free: 'In some of these something is free. Take it.', long: 'You stopped to think in all of these. Play a safe move, fast.' };
export const loadField = async () => ({ lim: {}, seen: {}, runs: [], ...(await kv.get('mines', {})) });
let cur = null; export function cleanup() { if (!cur) return; const c = cur; cur = null; c.dead = true; clearTimeout(c.t); cancelAnimationFrame(c.raf); removeEventListener('keydown', c.key); }

// ---------- the positions ----------
let DECK = null; const deck = () => (DECK ||= fetch('/data/mines.json').then(r => { if (!r.ok) throw 0; return r.json(); }).catch(() => { DECK = null; throw new Error('Could not load the positions. Check your connection.'); }));
const from = ([f, u, p, r, k]) => { const ch = new Chess(f + ' 0 1'); ch.move({ from: u.slice(0, 2), to: u.slice(2, 4), promotion: u[4] || 'q' }); return { id: 'd:' + f.split(' ')[0].slice(0, 40), pf: f + ' 0 1', u, fen: ch.fen(), side: ch.turn(), played: p, mine: k !== 's', k: { i: 'into', h: 'hang', m: 'mated', f: 'free' }[k] || '', r }; };
function own(g, ply, k) { const ch = new Chess(); let pf = '', last = null; try { for (let i = 0; i < ply; i++) { pf = ch.fen(); last = ch.move(g.san[i]); } const c = new Chess(ch.fen()), m = c.move(g.san[ply]); return { id: g.id + ':' + ply, pf, u: last.from + last.to + (last.promotion || ''), fen: ch.fen(), side: ch.turn(), played: m.from + m.to + (m.promotion || ''), san: m.san, mine: !!k, k: k || '', g, left: g.clk[ply - 2] }; } catch (e) { return null; } }
// a normal moment that still has something to step into: a fifth of the moves or more lose something
function tempting(q) { const c = new Chess(q.fen), L = c.moves({ verbose: true }); if (L.length < 12 || c.inCheck()) return false; const r0 = risk(q.fen, q.played); if (r0.mate || r0.lose >= 1 || r0.ch.isGameOver() || bestGrab(c).gain >= 2) return false; let bad = 0, n = 0; for (let i = 0; i < L.length; i += L.length > 24 ? 2 : 1) { n++; const x = risk(q.fen, L[i].from + L[i].to + (L[i].promotion || '')); if (x.mate || x.lose >= 2) bad++; } return bad >= n * .2; }
async function build(A, k, F, stop) {
  const t = Date.now(), out = [], M = A ? moments(A, k) : [], want = k === 'long' ? N : 10, due = M.filter(m => { const s = F.seen[m.g.id + ':' + m.ply]; return s && s[2] <= t; }), fresh = M.filter(m => !F.seen[m.g.id + ':' + m.ply]), pickd = [...due.slice(0, 5), ...fresh.slice(0, 40).sort(() => Math.random() - .5)];
  for (const m of pickd) { if (out.length >= want) break; const q = own(m.g, m.ply, k); if (!q) continue; if (k !== 'long') { const r = risk(q.fen, q.played), ok = k === 'mated' ? r.mate : k === 'free' ? bestGrab(new Chess(q.fen)).gain >= 2 && -r.lose < bestGrab(new Chess(q.fen)).gain - 1 : r.lose >= 2; if (!ok) continue; } else q.mine = false; out.push(q); if (out.length % 4 === 0) { await tick(); if (stop()) return []; } }
  if (out.length < want) { const D = await deck(), L = D.filter(d => (k === 'long' ? d[4] === 's' : ({ into: 'i', hang: 'h', mated: 'm', free: 'f' })[k] === d[4])).map(from).filter(q => !(F.seen[q.id] && F.seen[q.id][2] > t)).sort(() => Math.random() - .5); out.push(...L.slice(0, want - out.length)); }
  if (k !== 'long') { // ordinary moments in between, from the same games
    const games = A ? A.list.slice(0, 160) : [], safe = []; for (let i = 0; i < 90 && safe.length < N - out.length && games.length > 9; i++) { const { g, x } = games[Math.floor(Math.random() * games.length)], ply = (g.c === 'w' ? 0 : 1) + 2 * Math.floor(5 + Math.random() * 17); if (ply >= g.san.length - 3 || x.e.some(e => Math.abs(e[1] - ply) < 4)) continue; const q = own(g, ply, ''); if (q && tempting(q)) safe.push(q); if (i % 5 === 0) { await tick(); if (stop()) return []; } }
    if (safe.length < N - out.length) { const D = await deck(); safe.push(...D.filter(d => d[4] === 's').sort(() => Math.random() - .5).slice(0, N - out.length - safe.length).map(from)); } const a = out.sort(() => Math.random() - .5), b = safe, mix = []; // never three mines in a row, and the first one is quiet
    while (a.length || b.length) { const m = mix.length && a.length && (!b.length || (Math.random() < a.length / (a.length + b.length) && !(mix.at(-1).mine && mix.at(-2) && mix.at(-2).mine))); mix.push(m ? a.pop() : b.length ? b.pop() : a.pop()); } return mix;
  }
  return out;
}

// ---------- the board ----------
// set: a part of today's training: { head, next }
export async function render(root, kind = 'into', set = null) {
  cleanup(); const k = HABITS[kind] && HABITS[kind].drill ? kind : 'into', cx = cur = { dead: false, t: 0, raf: 0, key: null };
  const boardEl = h('div', { class: 'cg-board-el' }), wrap = h('div', { class: 'board-wrap' }, boardEl), fuse = h('div', { class: 'fuse' }, h('i')), cover = h('div', { class: 'bl-cover' }, h('b', null, 'Getting your positions…')), field = h('div', { class: 'mf', 'aria-hidden': 'true' }, ...Array.from({ length: N }, () => h('i'))), cells = [...field.children], say = h('p', { class: 'rc-say', 'aria-live': 'polite' }), whence = h('p', { class: 'rc-from' }), run = h('b', { class: 'n' }, '0'), lim = h('b', { class: 'n' }, '');
  root.replaceChildren(h('div', { class: 'play-grid dl rc mi' }, h('div', { class: 'board-col' }, fuse, wrap), h('div', { class: 'dl-side box' }, h('div', { class: 'dl-h' }, set ? set.head : h('a', { href: '/train' }, 'Train')), h('h1', null, k === 'long' ? 'No thinking' : 'Minefield'), h('p', { class: 'dl-line' }, LINE[k]), field, h('div', { class: 'mf-n' }, h('span', null, run, 'safe in a row'), h('span', null, lim, 'a move')), say, whence))); wrap.append(cover);
  const cg = makeBoard(boardEl, { movable: { free: false, showDests: true, events: { after: (o, d) => moved(o, d) } }, premovable: { enabled: false }, drawable: { enabled: false, visible: true }, animation: { enabled: true, duration: 110 } });
  const tell = (a = '', b = '', c = '') => { say.className = 'rc-say ' + c; say.replaceChildren(a ? h('b', null, a) : '', b ? ' ' + b : ''); }, later = (f, ms) => { clearTimeout(cx.t); cx.t = setTimeout(() => { if (!cx.dead) f(); }, ms); };
  let F = await loadField(), L = [], i = 0, q = null, ch = null, live = false, t0 = 0, limit = 3.4, row = 0, bad = [], times = [], hit = 0, dodged = 0, slow = 0, fixing = null, before = null; if (cx.dead) return; const roomy = { 30: 1, 60: 1.15, 180: 1.7, 300: 2.1, 600: 2.6 }; let sp = 30; const LK = () => k + (sp === 30 ? '' : ':' + sp), setLim = () => { limit = F.lim[LK()] || (k === 'long' ? 2.4 : 3.6) * roomy[sp]; };
  const showLim = () => { lim.textContent = limit.toFixed(1) + 's'; };
  const story = x => (x.g ? `${x.g.opp}, ${Math.max(0, Math.round((Date.now() / 1000 - x.g.end) / 86400)) || 'less than one'} ${Math.round((Date.now() / 1000 - x.g.end) / 86400) > 1 ? 'days' : 'day'} ago. You played ${x.san}${x.left != null ? ` with ${x.left.toFixed(x.left < 10 ? 1 : 0)}s left` : ''}.` : x.r ? `A player rated ${x.r} got this wrong.` : '');
  // their last move is played on the board first, then your time runs
  function lay(x) {
    q = x; before = null; live = false; const p = new Chess(x.pf); cg.set({ fen: x.pf, orientation: col(x.side), turnColor: col(p.turn()), lastMove: undefined, check: false, movable: none, animation: { enabled: false }, drawable: { autoShapes: [] } });
    ch = new Chess(x.fen); const g = q; later(() => { if (q !== g) return; const m = p.move({ from: x.u.slice(0, 2), to: x.u.slice(2, 4), promotion: x.u[4] || 'q' }); cg.set({ fen: x.fen, turnColor: col(x.side), lastMove: [m.from, m.to], check: ch.inCheck() ? col(x.side) : false, animation: { enabled: true, duration: 110 }, movable: { free: false, color: col(x.side), dests: dests(ch) } }); moveSound(m); t0 = performance.now(); live = true; if (!fixing) burn(); Eng.go(x.fen, { nodes: 14000 }).then(r => { if (q === g) before = r.top; }).catch(() => {}); }, calm() ? 60 : 130);
  }
  const burn = () => { cancelAnimationFrame(cx.raf); const f = () => { if (cx.dead || !live || fixing) return; const s = limit - (performance.now() - t0) / 1000; fuse.firstChild.style.transform = `scaleX(${Math.max(0, s / limit)})`; fuse.classList.toggle('low', s < limit * .33); if (s <= 0) return out(); cx.raf = requestAnimationFrame(f); }; f(); };
  const mark = c => { const e = cells[i]; if (!e) return; e.className = c; if (!calm()) e.animate([{ transform: 'scale(.4)' }, { transform: 'scale(1.25)' }, { transform: 'scale(1)' }], { duration: 260, easing: 'cubic-bezier(.2,.9,.3,1)' }); };
  const learn = ok => { if (!q.mine && k !== 'long') return; const s = F.seen[q.id] || [0, 0, 0]; s[0]++; s[1] = ok ? s[1] + 1 : 0; s[2] = Date.now() + (ok ? [3, 10, 30, 90][Math.min(3, s[1] - 1)] : .7) * DAY; F.seen[q.id] = s; };
  function judge(uci) {
    const r = risk(q.fen, uci); if (r.ch.isCheckmate()) return { ok: true }; if (r.mate) return { ok: false, why: 'mate', by: mateIn1(r.ch) }; if (r.lose >= 2) return { ok: false, why: 'taken', by: r.by, fen: r.ch.fen() };
    if (r.ch.isStalemate()) return { ok: false, why: 'stale' }; if (q.k === 'free') { const g = bestGrab(new Chess(q.fen)); if (g.gain >= 2 && -r.lose < g.gain - 1) return { ok: false, why: 'free', by: g.move }; } return { ok: true };
  }
  async function moved(o, d) {
    if (!live) return; live = false; const x = q, t = (performance.now() - t0) / 1000; let m; try { m = ch.move({ from: o, to: d, promotion: 'q' }); } catch (e) { live = true; return cg.set({ fen: x.fen, turnColor: col(x.side), movable: { color: col(x.side), dests: dests(new Chess(x.fen)) } }); }
    cg.set({ fen: ch.fen(), lastMove: [o, d], check: ch.inCheck() ? col(ch.turn()) : false, movable: none }); moveSound(m); let J = judge(o + d + (m.promotion || ''));
    // it looks like something is lost: is it a good sacrifice? The move you played in the game is known to be bad
    if (!J.ok && J.why === 'taken' && o + d !== x.played.slice(0, 4) && Eng.ready) { const a = await Promise.race([Eng.go(J.fen, { nodes: 14000 }), new Promise(r => setTimeout(r, 260))]); if (cx.dead || q !== x) return; if (a && a.top && before) { const w0 = before.mate != null ? (before.mate > 0 ? 1 : 0) : wp(before.cp), w1 = 1 - (a.top.mate != null ? (a.top.mate > 0 ? 1 : 0) : wp(a.top.cp)); if (w0 - w1 < .09) J = { ok: true, sac: true }; } }
    J.ok ? safe(d, t, J) : boom(d, J);
  }
  function safe(d, t, J) {
    if (fixing) { fixing.shift(); blip(5); ring(cg, d); tell('Safe.', '', 'good'); return later(next, 380); }
    times.push(t); row++; limit = Math.max(1.2 * roomy[sp], limit * .984); showLim(); roll(run, row, { ms: 160 }); learn(true); ring(cg, d); if (q.mine) { dodged++; mark('dodge'); note(Math.min(14, row + 3)); tell('This was one of them.', 'Not this time.', 'good'); whence.textContent = story(q); } else { mark('ok'); blip(Math.min(12, row)); tell(J.sac ? 'A sacrifice, and it works.' : ''); whence.textContent = ''; } i++; later(next, q.mine ? 620 : 190);
  }
  // it goes wrong the way it went wrong in the game: they take
  function boom(d, J) {
    const same = q.g && q.mine && d === q.played.slice(2, 4); if (!fixing) { hit += q.mine ? 1 : 0; row = 0; run.textContent = '0'; limit = Math.min(7 * roomy[sp], limit * 1.05); showLim(); learn(false); mark(q.mine ? 'boom' : 'trip'); bad.push(q); i++; } play('error'); jolt(wrap, .8);
    if (J.by) later(() => { try { if (J.why === 'free') cg.set({ drawable: { autoShapes: [{ orig: J.by.from, dest: J.by.to, brush: 'green' }] } }); else { const m = ch.move({ from: J.by.from, to: J.by.to, promotion: 'q' }); cg.set({ fen: ch.fen(), lastMove: [m.from, m.to], check: ch.inCheck() ? col(ch.turn()) : false, drawable: { autoShapes: [{ orig: m.from, dest: m.to, brush: 'red' }] } }); moveSound(m); } } catch (e) { /* the picture is enough */ } later(next, fixing ? 700 : 1150); }, 170); else later(next, 1100);
    const who = J.by ? PIECE[J.by.piece] : ''; tell(J.why === 'mate' ? 'Mate.' : J.why === 'stale' ? 'Stalemate.' : J.why === 'free' ? `The ${PIECE[J.by.captured]} was free.` : `The ${who} takes your ${PIECE[J.by.captured]}.`, same ? 'The same as in the game.' : '', 'bad'); whence.textContent = q.mine ? story(q) : '';
  }
  function out() { live = false; cg.set({ movable: none }); play('error', { gain: .5 }); slow++; row = 0; run.textContent = '0'; limit = Math.min(7 * roomy[sp], limit * 1.06); showLim(); mark('slow'); learn(false); bad.push(q); i++; tell('Too slow.', '', 'bad'); whence.textContent = q.mine ? story(q) : ''; later(next, 520); }
  function next() {
    if (fixing) { if (!fixing.length) return fixed(); const x = fixing[0]; tell('Find a safe move.', 'No clock.'); whence.textContent = story(x); return lay(x); } if (i >= L.length) return over(); lay(L[i]); }
  async function over() {
    const safeN = L.length - bad.length, avg = times.length ? times.reduce((a, b) => a + b, 0) / times.length : 0, mines = L.filter(x => x.mine).length, was = F.runs.filter(r => r.k === k).at(-1); F.lim[LK()] = +limit.toFixed(2); F.runs = [...F.runs, { at: Date.now(), k, safe: safeN, n: L.length, hit, mines, avg: +avg.toFixed(2), slow }].slice(-120); const S = Object.entries(F.seen); if (S.length > 1600) F.seen = Object.fromEntries(S.sort((a, b) => b[1][2] - a[1][2]).slice(0, 1400)); await kv.set('mines', F); bus.emit('did', 'blunder'); markActivity('blunders').catch(() => {}); if (cx.dead) return; if (set) set.rank.fill(true);
    const big = h('strong', { class: 'dl-r' }, '0'); roll(big, safeN, { from: 0, ms: 700 }); play(safeN >= L.length * .8 ? 'win' : 'draw'); tell(); whence.textContent = ''; cover.hidden = false;
    cover.replaceChildren(big, h('span', { class: 'dl-u' }, `of ${L.length} safe`), mines ? h('b', null, hit ? `${hit} of ${mines} mines hit` : 'No mine hit') : '', h('span', null, [times.length ? `${avg.toFixed(1)}s a move` : '', slow ? `${slow} too slow` : '', was && was.n ? `last time ${was.safe} of ${was.n}` : ''].filter(Boolean).join(', ')), h('div', { class: 'row' }, bad.length ? h('button', { class: 'button big', onclick: fix }, bad.length === 1 ? 'Fix it' : `Fix the ${bad.length}`) : set ? h('button', { class: 'button big', onclick: () => set.next() }, 'Next') : h('button', { class: 'button big', onclick: again }, 'Again'), !bad.length || set ? '' : h('button', { class: 'button big button-empty', onclick: again }, 'Again')));
  }
  function fix() { fixing = bad.slice(); cover.hidden = true; fuse.classList.add('off'); next(); }
  function fixed() { play('win'); cover.hidden = false; tell(); whence.textContent = ''; cover.replaceChildren(h('b', null, 'All of them fixed'), h('span', null, 'They come back tomorrow.'), h('div', { class: 'row' }, ...(set ? [h('button', { class: 'button big', onclick: () => set.next() }, 'Next')] : [h('button', { class: 'button big', onclick: again }, 'Again'), h('a', { class: 'button big button-empty', href: '/train' }, 'Done')]))); }
  const again = () => render(root, k, set);
  cx.key = e => { if (e.key === 'Enter' && !cover.hidden) { const b = cover.querySelector('.row .button'); if (b) { e.preventDefault(); b.click(); } } }; addEventListener('keydown', cx.key);

  // ---------- begin ----------
  Eng.init(); cg.set({ fen: '8/8/8/8/8/8/8/8 w - - 0 1', movable: none }); let A = null; const id = myId();
  try { if (id) { const g = await loadGames(id, t => { if (cover.firstChild) cover.firstChild.textContent = t; }); if (cx.dead) return; sp = speedFor(g); A = await readAll(id, g, sp, { stop: () => cx.dead }); if (!A.list.length) A = null; } } catch (e) { A = null; } if (cx.dead) return; setLim(); showLim();
  try { L = await build(A, k, F, () => cx.dead); } catch (e) { if (!cx.dead) cover.replaceChildren(h('b', null, e.message), h('button', { class: 'button', onclick: again }, 'Try again')); return; } if (cx.dead) return; cells.forEach((c, j) => { c.hidden = j >= L.length; }); const mineN = L.filter(x => x.mine && x.g).length;
  cover.replaceChildren(h('b', null, k === 'long' ? 'No thinking' : 'Minefield'), h('span', null, A ? `${L.length} positions from your ${ONE[sp]} games.` : `${L.length} positions from real 30-second games.`, k === 'long' ? ' Any safe move is right.' : ''), k === 'long' ? '' : h('span', null, mineN ? `In ${mineN} of them you blundered.` : 'In 10 of them somebody blundered.', ' Every move has to be safe.'), h('button', { class: 'button big', onclick: () => { cover.hidden = true; play('start'); next(); } }, 'Start'));
}
