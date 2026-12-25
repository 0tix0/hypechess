// Hypechess — sixty-second runs on real positions: mates that were missed, and pieces that look free (AGPL-3.0-or-later)
// Every position is from a rated 30-second or 1-minute game. They get harder while you are right and easier when you are not.
import { h, kv, go, prefs } from '../util.js';
import { makeBoard, col } from '../board.js';
import { Chess, dests } from '../chesslib.js';
import { moveSound, play, blip } from '../sound.js';
import { roll, ring, jolt, Rank } from '../feel.js';
import { online, shareBox, goneBox, countdown, rematch } from '../match.js';
import { MODES, other } from '../shared/room.js';
import { markActivity } from '../streak.js';
import { ME, loadMe } from '../account.js';

export const RUSH = {
  mates: { path: 'missed-mates', name: 'Missed mates', line: 'Mate in one. A real player had each of these and missed it.', lose: 3 },
  traps: { path: 'free-or-trap', name: 'Free or trap', line: 'A piece looks free. Take it, or leave it if it is a trap.', lose: 4 },
};
const DATA = {}, load = k => (DATA[k] ||= fetch(`/data/modes/${k}.json`).then(r => { if (!r.ok) throw 0; return r.json(); }).catch(() => { delete DATA[k]; throw new Error('Could not load the positions. Check your connection.'); }));
const mv = (c, u) => c.move({ from: u.slice(0, 2), to: u.slice(2, 4), promotion: u[4] || 'q' }), none = { color: undefined, dests: new Map() };
export const rushBest = async k => (await kv.get('modes', {}))[k] || { best: 0, n: 0 };
let cur = null;
export function cleanup() { if (!cur) return; const c = cur; cur = null; c.dead = true; if (c.net) c.net.close(); if (c.stop) c.stop(); cancelAnimationFrame(c.raf); clearTimeout(c.t); removeEventListener('keydown', c.key); }

// set: one square of the daily training or the warm-up, thirty seconds instead of a minute
// link: { id, mode }, a race against a friend: the same positions in the same order, the first one there wins
export async function render(root, kind, set = null, link = null) {
  cleanup(); const SECS = link ? 90 : set ? 30 : 60, GOAL = link ? MODES[link.mode].race : 0, K = RUSH[kind], cx = cur = { dead: false, raf: 0, t: 0 }, trap = kind === 'traps';
  const boardEl = h('div', { class: 'cg-board-el' }), wrap = h('div', { class: 'board-wrap' }, boardEl), fuse = h('div', { class: 'fuse' }, h('i')), cover = h('div', { class: 'bl-cover' }, h('b', null, 'Loading…')), big = h('b', { class: 'n' }, '0'), left = h('span', { class: 'n' }, SECS), say = h('p', { class: 'rc-say', 'aria-live': 'polite' }), from = h('p', { class: 'rc-from' });
  const bTake = h('button', { class: 'button big', disabled: true, onclick: () => answer(true) }, 'Take it'), bLeave = h('button', { class: 'button big button-empty', disabled: true, onclick: () => answer(false) }, 'Leave it');
  const lanes = link && { a: Rank(GOAL, { cls: 'slim' }), b: Rank(GOAL, { cls: 'slim' }) }, race = h('div', { class: 'ru-race' });
  root.replaceChildren(h('div', { class: 'play-grid dl rc ru' }, h('div', { class: 'board-col' }, fuse, wrap), h('div', { class: 'dl-side box' }, h('div', { class: 'dl-h' }, set ? set.rank : link || location.pathname.startsWith('/modes') ? h('a', { href: '/modes' }, 'Modes') : h('a', { href: '/train' }, 'Hyperbullet trainer')), h('h1', null, K.name), h('p', { class: 'dl-line' }, K.line),
    link ? race : h('div', { class: 'ru-n' }, h('span', null, big, 'right'), h('span', null, left, 'seconds')), trap ? h('div', { class: 'ru-b' }, bTake, bLeave) : null, say, from, link ? null : h('div', { class: 'dl-ctl' }, h('button', { class: 'linkish', onclick: () => start() }, 'Restart'), h('kbd', null, 'R'))))); wrap.append(cover);
  let D, now0 = null, ch = null, side = 'w', live = false, n = 0, asked = 0, end = 0, lv = .3, missed = [], seen = [], gen = 0, t0 = 0, times = [], fixing = null;
  const cg = makeBoard(boardEl, { movable: { free: false, showDests: true, events: { after: (o, d) => moved(o, d) } }, premovable: { enabled: false }, drawable: { enabled: false, visible: true }, animation: { enabled: true, duration: 70 } });
  const tell = (a = '', b = '', c = '') => { say.className = 'rc-say ' + c; say.replaceChildren(a ? h('b', null, a) : '', b ? ' ' + b : ''); }, later = (f, ms) => { const g = gen; cx.t = setTimeout(() => { if (!cx.dead && g === gen) f(); }, ms); };
  const show = (q, extra = {}) => cg.set({ fen: ch.fen(), orientation: col(side), turnColor: col(ch.turn()), lastMove: [q.u.slice(0, 2), q.u.slice(2, 4)], check: ch.inCheck() ? col(ch.turn()) : false, movable: { free: false, color: col(side), dests: dests(ch) }, drawable: { autoShapes: trap ? [{ orig: q.a.slice(0, 2), dest: q.a.slice(2, 4), brush: 'blue' }] : [] }, ...extra });
  const row = i => { const d = D[i]; return trap ? { i, pf: d[0], u: d[1], a: d[2], free: d[3], pv: d[4], r: d[5] } : { i, pf: d[0], u: d[1], a: d[2], took: d[3], had: d[4], r: d[5] }; };
  function lay(q) { now0 = q; ch = new Chess(q.pf + ' 0 1'); const m = mv(ch, q.u); side = ch.turn(); show(q); moveSound(m); t0 = performance.now(); live = true; if (trap) bTake.disabled = bLeave.disabled = false; }
  function next() {
    if (fixing) { if (!fixing.length) return done2(); const q = fixing[0]; tell('', trap ? 'Look again.' : 'Find it now.'); from.textContent = trap ? '' : `They had ${q.had} seconds and thought for ${q.took.toFixed(1)}s.`; return lay(q); }
    let i = 0; if (link) i = Math.min(D.length - 1, Math.floor((V.g.deck[(n + missed.length + lost) % V.g.deck.length]) * D.length)); else for (let k = 0; k < 30; k++) { i = Math.max(0, Math.min(D.length - 1, Math.floor((lv + (Math.random() - .5) * .14) * D.length))); if (!seen.includes(i)) break; } seen.push(i); if (seen.length > 900) seen.splice(0, 200); asked++; // (a race has its own order)
    const q = row(i); from.textContent = trap ? '' : `Rated ${q.r}, ${q.had} seconds left, thought for ${q.took.toFixed(1)}s. Missed it.`; lay(q);
  }
  function verdict(ok, q, text) {
    live = false; bTake.disabled = bLeave.disabled = true; const t = (performance.now() - t0) / 1000;
    if (fixing) { if (ok) { fixing.shift(); blip(5); tell('Right.', '', 'good'); return later(next, 420); } play('error'); jolt(wrap, .6); tell('No.', text, 'bad'); return later(next, trap ? 1900 : 900); }
    if (link) { if (ok) { n++; blip(Math.min(12, n)); tell(); } else { missed.push(q); play('error'); jolt(wrap, .7); tell('No.', text, 'bad'); } net.send({ t: 'hit', r: n, w: missed.length + lost }, true); return n >= GOAL ? undefined : later(next, ok ? trap ? 240 : 130 : trap ? 2100 : 1700); }
    if (ok) { n++; times.push(t); big.textContent = n; blip(Math.min(12, n)); lv = Math.min(.99, lv + (t < 2 ? .035 : t < 4 ? .018 : .006)); tell(); return later(next, trap ? 260 : 130); }
    missed.push(q); end -= K.lose * 1000; lv = Math.max(.01, lv - .05); play('error'); jolt(wrap, .7); tell(`−${K.lose}s.`, text, 'bad'); later(next, trap ? 1150 : 750);
  }
  function moved(o, d) {
    if (!live) return; const q = now0; if (trap) { if (o + d === q.a.slice(0, 4)) return answer(true, true); show(q); return tell('', 'Take the piece, or leave it.'); }
    let m = null; try { m = ch.move({ from: o, to: d, promotion: q.a.slice(0, 4) === o + d && q.a[4] ? q.a[4] : 'q' }); } catch (e) { return show(q); } const ok = ch.isCheckmate(); moveSound(m); if (ok) ring(cg, d);
    if (ok) return verdict(true, q); const c2 = new Chess(q.pf + ' 0 1'); mv(c2, q.u); const s = mv(c2, q.a).san; cg.set({ fen: c2.fen(), lastMove: [q.a.slice(0, 2), q.a.slice(2, 4)], movable: none, drawable: { autoShapes: [{ orig: q.a.slice(0, 2), dest: q.a.slice(2, 4), brush: 'green' }] } }); verdict(false, q, `${s} was mate.`);
  }
  // take it or leave it. Wrong: what happens next is played out
  function answer(take) {
    if (!live) return; const q = now0, ok = take === !!q.free; live = false; bTake.disabled = bLeave.disabled = true; const L = q.pv.split(' '), g = gen;
    if (ok && take) { const m = mv(ch, q.a); cg.set({ fen: ch.fen(), lastMove: [m.from, m.to], movable: none, drawable: { autoShapes: [] } }); moveSound(m); ring(cg, m.to); return verdict(true, q); }
    if (ok) return verdict(true, q);
    if (!take) { cg.set({ movable: none, drawable: { autoShapes: [{ orig: q.a.slice(0, 2), dest: q.a.slice(2, 4), brush: 'green' }] } }); return verdict(false, q, 'It was free.'); }
    const m = mv(ch, L[0]); moveSound(m); cg.set({ fen: ch.fen(), lastMove: [m.from, m.to], movable: none, drawable: { autoShapes: [] } }); let san = ''; try { const c = new Chess(ch.fen()); san = mv(c, L[1]).san; } catch (e) { /* no answer to show */ }
    setTimeout(() => { if (cx.dead || g !== gen || !L[1]) return; try { const x = mv(ch, L[1]); moveSound(x); cg.set({ fen: ch.fen(), lastMove: [x.from, x.to], drawable: { autoShapes: [{ orig: x.from, dest: x.to, brush: 'red' }] } }); } catch (e) { /* shown already */ } }, 330);
    verdict(false, q, `A trap: ${san}.`);
  }
  const loop = () => { if (cx.dead || fixing || !end || link) return; const s = (end - performance.now()) / 1000; left.textContent = Math.max(0, Math.ceil(s)); fuse.firstChild.style.transform = `scaleX(${Math.max(0, s / SECS)})`; fuse.classList.toggle('low', s < 10); if (s <= 0) return over(); cx.raf = requestAnimationFrame(loop); };
  async function start() { gen++; clearTimeout(cx.t); cancelAnimationFrame(cx.raf); fixing = null; n = asked = 0; missed = []; times = []; big.textContent = '0'; tell(); from.textContent = ''; const M = await rushBest(kind); lv = M.lv ?? .25; seen = await kv.get('rushseen:' + kind, []); cover.hidden = true; play('start'); end = performance.now() + SECS * 1000; loop(); next(); }
  async function over() {
    gen++; clearTimeout(cx.t); live = false; end = 0; bTake.disabled = bLeave.disabled = true; cg.set({ movable: none }); const all = await kv.get('modes', {}), was = all[kind] || { best: 0, n: 0 }, best = !set && n > was.best && was.n > 0, lv1 = +Math.max(.02, lv - .06).toFixed(3); all[kind] = set ? { ...was, lv: lv1 } : { best: Math.max(was.best, n), n: was.n + 1, lv: lv1, runs: [...(was.runs || []), { at: Date.now(), v: n }].slice(-40) }; await kv.set('modes', all); await kv.set('rushseen:' + kind, seen); markActivity('mode').catch(() => {}); if (cx.dead) return; if (set) set.rank.fill(); else play(best || n > was.best * .8 ? 'win' : 'draw');
    const N = h('strong', { class: 'dl-r' }, '0'), avg = times.length ? times.reduce((a, b) => a + b, 0) / times.length : 0; roll(N, n, { from: 0, ms: 700 }); cover.hidden = false;
    cover.replaceChildren(N, h('span', { class: 'dl-u' }, (trap ? 'right' : `mate${n === 1 ? '' : 's'}`) + (set ? ' in 30 seconds' : ' in a minute')), best ? h('b', { class: 'gold' }, 'New best') : was.best && !set ? h('span', null, `Best ${Math.max(was.best, n)}`) : '', h('span', null, `${avg.toFixed(1)}s each${missed.length ? `, ${missed.length} wrong` : ', none wrong'}`),
      h('div', { class: 'row' }, missed.length ? h('button', { class: 'button big' + (set ? ' button-empty' : ''), onclick: fix }, `See the ${missed.length} you missed`) : set ? '' : h('a', { class: 'button button-empty big', href: '/train' }, 'Done'), set ? h('button', { class: 'button big', onclick: () => set.next() }, 'Next') : h('button', { class: 'button big' + (missed.length ? ' button-empty' : ''), onclick: start }, 'Again')));
  }
  function fix() { gen++; fixing = missed.slice(); cover.hidden = true; fuse.classList.add('off'); left.textContent = '–'; next(); }
  function done2() { cover.hidden = false; fuse.classList.remove('off'); cover.replaceChildren(h('b', null, 'All of them found'), h('div', { class: 'row' }, ...(set ? [h('button', { class: 'button big', onclick: () => set.next() }, 'Next')] : link ? ends() : [h('button', { class: 'button big', onclick: start }, 'Again'), h('a', { class: 'button button-empty big', href: '/train' }, 'Done')]))); tell(); from.textContent = ''; }
  // ---------- against a friend ----------
  let V = null, seat = 'a', net = null, lost = 0, running = false; const watching = () => seat === 's', me = () => (watching() ? 'a' : seat), say2 = (...k) => { cover.hidden = !k.length; cover.replaceChildren(...k); }, called = x => (x === seat ? 'You' : V.names[x] || 'Your friend');
  const lane = x => h('div', { class: 'ru-lane' + (x === me() && !watching() ? ' me' : '') }, h('span', null, called(x)), h('b', { class: 'n' }, V.g ? V.g.right[x] : 0), lanes[x]);
  const bars = () => { race.replaceChildren(lane(me()), lane(other(me()))); for (const x of ['a', 'b']) lanes[x].set(V.g ? V.g.right[x] : 0); if (V.score && V.score.a + V.score.b + V.score.d) race.append(h('p', { class: 'ru-sc' }, `Races won: ${called(me())} ${V.score[me()]}, ${called(other(me()))} ${V.score[other(me())]}`)); };
  const ends = () => (watching() ? [h('a', { class: 'button big', href: '/modes' }, 'Modes')] : [rematch(V, seat, net, true, 'big'), missed.length && !fixing ? h('button', { class: 'button button-empty big', onclick: fix }, `See the ${missed.length} you missed`) : h('a', { class: 'button button-empty big', href: '/modes' }, 'Modes')]);
  function result(m) { const w = m.win, r = m.g.right, mine = me(), won = w === mine; say2(h('strong', { class: 'dl-r' }, `${r[mine]}–${r[other(mine)]}`), h('b', { class: won && !watching() ? 'gold' : '' }, watching() ? (w ? `${V.names[w]} wins` : 'A draw') : !w ? 'Neck and neck' : m.why === 'left' ? 'They left' : won ? 'You win' : 'They were faster'), h('div', { class: 'row' }, ...ends())); }
  function time() { if (cx.dead || !running) return; const s = Math.max(0, (end - performance.now()) / 1000); fuse.firstChild.style.transform = `scaleX(${s / SECS})`; fuse.classList.toggle('low', s < 10); cx.raf = requestAnimationFrame(time); }
  function hear(m) {
    if (cx.dead) return; if (m.t === 'gone') return say2(...goneBox(link.mode)); if (m.t === 'down' || m.t === 'up') return tell(m.t === 'down' && V ? 'Reconnecting…' : '');
    if (m.t === 'here') { V.here = m.here; V.again = m.again; if (V.phase === 'over' && !fixing) { const R = cover.querySelector('.row'); if (R) R.replaceChildren(...ends()); } return; }
    if (m.t === 'hit') { const was = V.g.right[m.seat]; V.g.right = m.right; V.g.wrong = m.wrong; if (m.right[m.seat] > was) { lanes[m.seat].fill(true); if (m.seat !== seat) play('premove', { gain: .5 }); } else if (m.seat !== seat) lanes[m.seat].miss(); race.querySelectorAll('.ru-lane .n').forEach((e, i) => { e.textContent = m.right[i ? other(me()) : me()]; }); return; }
    if (m.t === 'over') { V = { ...V, phase: 'over', win: m.win, why: m.why, score: m.score, g: { ...V.g, ...m.g }, again: { a: false, b: false } }; gen++; clearTimeout(cx.t); live = running = false; bTake.disabled = bLeave.disabled = true; cg.set({ movable: none }); bars(); play(watching() || !m.win ? 'draw' : m.win === seat ? 'win' : 'loss'); if (m.win === seat) lanes[seat].wave(); if (!watching()) markActivity('mode').catch(() => {}); return later(() => result(m), 420); }
    if (m.t !== 'room') return; if (m.mode !== link.mode) return go(`/modes/${m.mode}/${link.id}`, true); const was = V && V.phase; V = m; seat = m.you; bars(); if (cx.stop) cx.stop();
    if (m.phase === 'wait') return say2(watching() ? h('b', null, 'Waiting for the players') : shareBox(link.mode, link.id));
    if (m.phase === 'count') { gen++; clearTimeout(cx.t); fixing = null; missed = []; n = lost = 0; fuse.classList.remove('off'); tell(); from.textContent = ''; fuse.firstChild.style.transform = 'scaleX(1)'; cg.set({ fen: '8/8/8/8/8/8/8/8 w - - 0 1', movable: none, lastMove: undefined, drawable: { autoShapes: [] } }); cx.stop = countdown(say2, m.in, h('b', null, `First to ${GOAL}`), h('span', null, m.round === 1 ? K.line : 'The same positions for both.')); return; }
    if (m.phase === 'play') { say2(); end = performance.now() + m.g.left; running = true; cancelAnimationFrame(cx.raf); time(); if (watching()) return say2(h('b', null, 'They are racing')); n = m.g.right[seat]; lost = Math.max(0, m.g.wrong[seat] - missed.length); if (was !== 'play') play('start'); if (!live) next(); return; }
    result(m);
  }
  cx.key = e => { if (e.ctrlKey || e.metaKey || (e.target.closest && e.target.closest('input, select, textarea'))) return; if (e.key === 'r' && !link) start(); else if (trap && (e.key === 'ArrowRight' || e.key === 't')) { e.preventDefault(); answer(true); } else if (trap && (e.key === 'ArrowLeft' || e.key === 'l' || e.key === ' ')) { e.preventDefault(); answer(false); } else if (e.key === 'Enter' && !cover.hidden) { const b = cover.querySelector(set ? '.row .button:last-child' : '.button') || cover.querySelector('.button'); if (b) { e.preventDefault(); b.click(); } } }; addEventListener('keydown', cx.key);
  try { D = await load(kind); } catch (e) { if (!cx.dead) cover.replaceChildren(h('b', null, e.message), h('button', { class: 'button', onclick: () => render(root, kind, set, link) }, 'Try again')); return; } if (cx.dead) return; if (link) { await (ME.ready || loadMe()); if (cx.dead) return; net = cx.net = online(link.id, hear); return; } const M = await rushBest(kind);
  cg.set({ fen: '8/8/8/8/8/8/8/8 w - - 0 1', movable: none }); cover.replaceChildren(h('b', null, K.name), h('span', null, K.line), h('span', null, `${set ? 'Thirty seconds' : 'One minute'}. A wrong answer costs ${K.lose} seconds.`), M.best && !set ? h('span', null, `Your best: ${M.best}`) : '', h('button', { class: 'button big', onclick: start }, 'Start'));
}
