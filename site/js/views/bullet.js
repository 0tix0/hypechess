// Hypechess — Bullet: speed drills for 15 and 30 second chess (AGPL-3.0-or-later)
import { h, s, kv, go, shuffle, rnd } from '../util.js';
import { makeBoard, col } from '../board.js';
import { Chess, dests, START } from '../chesslib.js';
import { moveSound, play, blip } from '../sound.js';
import { risk, bestGrab, squares, see, idx, name } from '../tactics.js';
import { bookMove } from '../openingbook.js';
import { markActivity, today } from '../streak.js';
import { info } from '../info.js';
import { DRILLS, SKILLS, SPOT, ratingOf, showValue, loadRuns, saveRun, profile, todaysSet, slowest, fromGames } from '../drills.js';
import { myId, loadBox, loadGames, groupOf, GROUPS } from '../blunders.js';
import { ME, loadMe } from '../account.js';
import { leakBox, session } from './leaks.js';

let cur = null;
export function cleanup() { if (!cur) return; const c = cur; cur = null; c.dead = true; cancelAnimationFrame(c.raf); c.ts.forEach(clearTimeout); if (c.stop) c.stop(); removeEventListener('keydown', c.key); }
const DATA = {}; const load = k => (DATA[k] ||= fetch(`/data/drills/${k === 'flow' ? 'scramble' : k}.json`).then(r => { if (!r.ok) throw 0; return r.json(); }).catch(() => { delete DATA[k]; throw new Error('Could not load the positions. Check your connection.'); }));
const none = { color: undefined, dests: new Map() };
const U = m => m.from + m.to + (m.promotion || ''), mv = (c, u) => c.move({ from: u.slice(0, 2), to: u.slice(2, 4), promotion: u[4] || 'q' });

export async function render(root, which, arg) {
  cleanup(); const cx = cur = { dead: false, raf: 0, ts: [], key: null };
  if (which === 'daily') return daily(root, cx); if (which === 'weaknesses' || which === 'leaks') return session(root, cx, arg); if (which && DRILLS[which]) return drill(root, cx, which); if (which) return go('/bullet', true);
  const D = await loadRuns(), P = profile(D), day = await kv.get('drillDay', {}); if (cx.dead) return; const set = todaysSet(D), done = day.d === today() ? day.done || [] : [];
  // ---------- the overview: how fast you are, and at what ----------
  const row = ([k, d]) => { const o = D[k], r = o && ratingOf(k, o.best), sp = o && SPOT[k] && slowest(o.tags);
    return h('a', { class: 'dr', href: '/bullet/' + k }, h('b', null, d.name), h('span', { class: 'dr-l' }, sp ? h('em', null, `Slowest: ${SPOT[k](sp.tag)}, ${(sp.ms / 1000).toFixed(1)}s against ${(sp.rest / 1000).toFixed(1)}s`) : d.line), o ? h('span', { class: 'dr-t' }, ...o.runs.slice(-8).map(x => h('i', { style: `height:${Math.max(8, Math.min(100, ratingOf(k, x.v) / 26)).toFixed(0)}%` }))) : h('span', { class: 'dr-t' }), h('strong', { class: r ? '' : 'none' }, r ? String(r) : 'New')); };
  const lk = h('section', { class: 'box lk-box' });
  root.replaceChildren(lk, h('div', { class: 'spd' },
    h('div', { class: 'spd-me box' }, h('h1', null, 'Speed', info('Your speed rating', 'Each drill gives a rating from your best run. The overall number is pulled down by your weakest skill.', 'The scale is an estimate of what an 800, 1500, 2000 and 2500 bullet player would manage. It is not a chess rating.')),
      h('div', { class: 'spd-n' }, P.all ? h('strong', null, String(P.all)) : null, h('span', null, P.all ? 'speed rating' : `Play one drill in each group to get your rating. ${P.have} of 5 done.`)), radar(P.skill),
      h('a', { class: 'button big', href: '/bullet/daily' }, done.length >= set.length ? 'Go again' : done.length ? 'Carry on' : 'Today\'s five minutes'), h('div', { class: 'spd-day' }, ...set.map((k, i) => h('i', { class: i < done.length ? 'on' : '', title: DRILLS[k].name })))),
    h('div', { class: 'spd-list' }, ...Object.entries(SKILLS).map(([s1, t]) => h('section', { class: 'box' }, h('h2', null, h('span', null, t), h('span', { class: 'rl', dataset: { s: s1 } })), ...Object.entries(DRILLS).filter(([, d]) => d.skill === s1).map(row))), h('p', { class: 'spd-src' }))));
  leakBox(lk, cx).catch(e => console.error(e));
  // the same skills in their own bullet games
  await (ME.ready || loadMe()); const id = myId(), src = root.querySelector('.spd-src'); if (cx.dead) return;
  if (!id) return src.replaceChildren('Add your chess.com or Lichess name on ', h('a', { href: '/blunders' }, 'Blunders'), ' and each skill is measured in your real games too.');
  try { const [B, games] = await Promise.all([loadBox(id), loadGames(id)]); if (cx.dead) return; const F = fromGames(games, B, groupOf); if (!F) return;
    for (const el of root.querySelectorAll('.rl')) { const x = F.out[el.dataset.s]; if (x) el.replaceChildren(h('b', null, x.v), ' ' + x.t, x.was ? h('i', { class: x.good ? 'good' : 'bad' }, ` was ${x.was}`) : ''); }
    src.textContent = `On the right of each skill: your last ${F.n} games at ${GROUPS[F.group].name}, against the 150 before. That is the number training should move.`; } catch (e) { /* no connection: the drills work without it */ }
}
function radar(S) {
  const K = Object.keys(SKILLS), C = 100, Rr = 66, pt = (i, f) => { const a = -Math.PI / 2 + i * 2 * Math.PI / K.length; return [C + Math.cos(a) * Rr * f, C + Math.sin(a) * Rr * f]; }, poly = f => K.map((_, i) => pt(i, f(i)).map(v => v.toFixed(1)).join(',')).join(' ');
  const sv = s('svg', { viewBox: '-34 6 268 176', class: 'radar', role: 'img', 'aria-label': K.map(k => `${SKILLS[k]} ${S[k] || 'not measured'}`).join(', ') });
  for (const f of [.33, .66, 1]) sv.append(s('polygon', { points: poly(() => f), class: 'g' })); sv.append(s('polygon', { points: poly(i => Math.max(.04, Math.min(1, (S[K[i]] || 0) / 2700))), class: 'v' }));
  K.forEach((k, i) => { const [x, y] = pt(i, 1.2); sv.append(s('text', { x, y: y + 4, 'text-anchor': x > C + 8 ? 'start' : x < C - 8 ? 'end' : 'middle' }, SKILLS[k])); }); return sv;
}

// ---------- today's set: one drill after another ----------
async function daily(root, cx) {
  const D = await loadRuns(), saved = await kv.get('drillDay', {}); let st = saved.d === today() ? saved : { d: today(), set: todaysSet(D), done: [] }; if (st.done.length >= st.set.length) st = { d: today(), set: todaysSet(D), done: [] };
  const step = () => { if (cx.dead) return; const k = st.set[st.done.length]; drill(root, cx, k, { i: st.done.length, n: st.set.length, next: async r => { st.done.push(k); await kv.set('drillDay', st); if (st.done.length < st.set.length) step(); else { play('win'); go('/bullet'); } }, name: st.set[st.done.length + 1] && DRILLS[st.set[st.done.length + 1]].name }); };
  await kv.set('drillDay', st); step();
}

// ---------- one drill ----------
async function drill(root, cx, k, set = null) {
  const d = DRILLS[k], boardEl = h('div', { class: 'cg-board-el' }), wrap = h('div', { class: 'board-wrap' }, boardEl), fuse = h('div', { class: 'fuse' }, h('i')), cover = h('div', { class: 'bl-cover' });
  const big = h('strong', null, d.sec ? String(d.sec) : '0.0'), okEl = h('b', null, '0'), badEl = h('b', null, '0'), combo = h('b', null, '0'), say = h('p', { class: 'dl-say', 'aria-live': 'polite' }), ctl = h('div', { class: 'dl-ctl' }), bars = h('div', { class: 'dl-bars' });
  root.replaceChildren(h('div', { class: 'play-grid dl' }, h('div', { class: 'board-col' }, fuse, wrap, k === 'premove' ? ctl : null), h('div', { class: 'dl-side box' }, h('div', { class: 'dl-h' }, h('a', { href: '/bullet' }, 'All drills'), set ? h('span', null, `${set.i + 1} of ${set.n}`) : null), h('h1', null, d.name), h('p', { class: 'dl-line' }, d.line), h('div', { class: 'dl-big' }, big), h('div', { class: 'dl-3' }, h('span', null, okEl, 'right'), h('span', null, badEl, 'wrong'), h('span', null, combo, 'in a row')), say, bars, k !== 'premove' ? ctl : null))); wrap.append(cover);
  let live = false, ok = 0, bad = 0, run = 0, items = [], t0 = 0, tEnd = 0, gen = 0, Q = null, act = {}, now = -1, missed = [], store = null;
  const cg = makeBoard(boardEl, { animation: { enabled: true, duration: 70 }, movable: { free: false, showDests: k !== 'mouse', events: { after: (o, e, m) => live && act.move && act.move(o, e, m) } }, premovable: { enabled: ['opening', 'finish', 'scramble', 'flow'].includes(k), showDests: true, castle: true }, events: { select: q => live && act.click && act.click(q) }, drawable: { enabled: false } });
  const later = (f, ms) => { const g = gen; cx.ts.push(setTimeout(() => { if (!cx.dead && g === gen) f(); }, ms)); }, flash = c => { wrap.classList.remove('ok', 'bad'); void wrap.offsetWidth; wrap.classList.add(c); };
  const sync = (c, m, me) => cg.set({ fen: c.fen(), orientation: col(me), turnColor: col(c.turn()), lastMove: m ? [m.from, m.to] : undefined, check: c.inCheck() ? col(c.turn()) : false, movable: { free: false, color: col(me), dests: c.turn() === me ? dests(c) : new Map() }, drawable: { autoShapes: [] }, highlight: { lastMove: true, check: true, custom: new Map() } });
  function hit(ms, tag) { ok++; run++; items.push([ms, 1, tag]); if (now >= 0) missed = missed.filter(x => x !== now); okEl.textContent = ok; combo.textContent = run; bars.append(h('i', { style: `height:${Math.min(100, 8 + ms / 25).toFixed(0)}%` })); if (bars.children.length > 60) bars.firstChild.remove(); blip(run); }
  function wrong(text) { bad++; run = 0; items.push([0, 0]); if (now >= 0 && !missed.includes(now)) missed.push(now); badEl.textContent = bad; combo.textContent = '0'; bars.append(h('i', { class: 'x', style: 'height:100%' })); play('error'); flash('bad'); say.textContent = text || ''; }
  // deal: ones you missed before come back every few positions, and a third come from your slowest spot
  const tagOf = r => (k === 'hang' ? squares(r[0])[idx(r[2])].toLowerCase() : k === 'retake' ? squares(r[0])[idx(r[2])].toLowerCase() : null);
  const pull = async () => { const L = await load(k); if (!Q || !Q.length) { const sp = store && SPOT[k] && slowest(store.tags), all = shuffle(L.map((_, i) => i)), weak = sp && k !== 'check' && k !== 'mouse' ? all.filter(i => tagOf(L[i]) === sp.tag) : [], back = shuffle(missed.filter(i => i < L.length)).slice(0, 8), seen = new Set(), out = []; let n = 0;
      const put = i => { if (i != null && !seen.has(i)) { seen.add(i); out.push(i); } }; while (all.length) { n++; put(n % 4 === 3 && back.length ? back.pop() : n % 3 === 1 && weak.length ? weak.pop() : all.pop()); } Q = out.reverse(); }
    now = Q.pop(); return L[now]; };

  // ---------- the drills. Each returns the function that deals the next position ----------
  const PLAY = {
    // see the free piece: click it, no move needed
    hang() { let sq = null, me = 'w'; act.click = q => { if (!sq) return; const p = cg.state.pieces.get(q); if (!p || p.color === col(me)) return; const ms = performance.now() - t0; if (q === sq) { hit(ms, p.role === 'knight' ? 'n' : p.role[0]); sq = null; later(next, 30); } else { const s1 = sq; sq = null; wrong('Look at what is defended.'); cg.set({ drawable: { autoShapes: [{ orig: s1, brush: 'green' }] } }); later(next, 750); } };
      const next = async () => { const [f, m, q] = await pull(); if (!live) return; const c = new Chess(f + ' 0 1'); me = c.turn(); cg.set({ fen: f, orientation: col(me), turnColor: col(me), lastMove: [m.slice(0, 2), m.slice(2, 4)], check: false, movable: none, drawable: { autoShapes: [] }, selected: undefined }); sq = q; t0 = performance.now(); }; return next; },
    check() { let c = null; act.move = (o, e) => { const ms = performance.now() - t0; let m = null; try { m = c.move({ from: o, to: e, promotion: 'q' }); } catch (x) {} if (!m) return; if (c.inCheck()) { moveSound(m); sync(c, m, m.color); cg.set({ movable: none }); hit(ms, m.piece); later(next, 90); } else { c.undo(); const g = c.moves({ verbose: true }).find(x => /[+#]/.test(x.san)); wrong('Not a check.'); sync(c, null, c.turn()); cg.set({ movable: none, drawable: { autoShapes: [{ orig: g.from, dest: g.to, brush: 'green' }] } }); later(next, 800); } };
      const next = async () => { const [f, m] = await pull(); if (!live) return; c = new Chess(f + ' 0 1'); sync(c, { from: m.slice(0, 2), to: m.slice(2, 4) }, c.turn()); t0 = performance.now(); }; return next; },
    retake() { let c = null, me = 'w', good = []; act.move = (o, e) => { const ms = performance.now() - t0; if (good.some(u => u.slice(0, 4) === o + e)) { const m = mv(c, good.find(u => u.slice(0, 4) === o + e)); moveSound(m); sync(c, m, me); cg.set({ movable: none }); hit(ms, m.piece); later(next, 80); } else { wrong('Take back first.'); sync(c, null, me); cg.set({ movable: none, drawable: { autoShapes: [{ orig: good[0].slice(0, 2), dest: good[0].slice(2, 4), brush: 'green' }] } }); later(next, 800); } };
      const next = async () => { const [f, u, g] = await pull(); if (!live) return; c = new Chess(f + ' 0 1'); me = c.turn() === 'w' ? 'b' : 'w'; good = g.split(' '); sync(c, null, me); later(() => { const m = mv(c, u); moveSound(m); sync(c, m, me); t0 = performance.now(); }, 260); }; return next; },
    dodge() { let c = null, me = 'w'; act.move = (o, e) => { const ms = performance.now() - t0, u = o + e + (c.get(o).type === 'p' && /[18]$/.test(e) ? 'q' : ''), r = risk(c.fen(), u); if (!r.mate && r.lose < 2) { sync(r.ch, r.m, me); cg.set({ movable: none }); moveSound(r.m); hit(ms); later(next, 100); } else { const a = r.mate ? r.ch.moves({ verbose: true }).find(x => x.san.endsWith('#')) : r.by; wrong(r.mate ? 'That allows mate.' : 'That loses something.'); cg.set({ fen: r.ch.fen(), movable: none, drawable: { autoShapes: a ? [{ orig: a.from, dest: a.to, brush: 'red' }] : [] } }); later(next, 950); } };
      const next = async () => { const [f, u] = await pull(); if (!live) return; c = new Chess(f + ' 0 1'); me = c.turn() === 'w' ? 'b' : 'w'; sync(c, null, me); later(() => { const m = mv(c, u); moveSound(m); sync(c, m, me); t0 = performance.now(); }, 260); }; return next; },
    premove() { let it = null, me = 'w'; const ans = safe => { if (!live || !it) return; const ms = performance.now() - t0, [f, u, b] = it, right = safe === !b; it = null; if (right) { hit(ms); return later(next, 60); } if (b) { const c = new Chess(f + ' 0 1'), m = mv(c, b); sync(c, m, me); cg.set({ movable: none, drawable: { autoShapes: [{ orig: b.slice(0, 2), dest: b.slice(2, 4), brush: 'red' }, { orig: u.slice(0, 2), dest: u.slice(2, 4), brush: 'blue' }] } }); wrong('Not after this.'); later(next, 1300); } else { wrong('It was safe.'); later(next, 700); } };
      ctl.replaceChildren(h('button', { class: 'button button-empty big', onclick: () => ans(false) }, 'No', h('kbd', null, '←')), h('button', { class: 'button big', onclick: () => ans(true) }, 'Premove', h('kbd', null, '→'))); act.keys = { ArrowLeft: () => ans(false), ArrowRight: () => ans(true) };
      const next = async () => { it = null; const x = await pull(); if (!live) return; it = x; const c = new Chess(x[0] + ' 0 1'); me = c.turn() === 'w' ? 'b' : 'w'; sync(c, null, me); cg.set({ movable: none, drawable: { autoShapes: [{ orig: x[1].slice(0, 2), dest: x[1].slice(2, 4), brush: 'blue' }] } }); t0 = performance.now(); }; return next; },
    mouse() { let at = 28, to = 0, kind = 'N'; const show = () => cg.set({ fen: placed(kind, at), orientation: 'white', turnColor: 'white', lastMove: undefined, check: false, movable: { free: true, color: 'white', dests: undefined }, selected: undefined, highlight: { lastMove: false, custom: new Map([[name(to), 'tgt']]) } });
      act.move = (o, e) => { const ms = performance.now() - t0; if (e === name(to)) { hit(ms, Math.max(Math.abs((at & 7) - (to & 7)), Math.abs((at >> 3) - (to >> 3))) >= 4 ? 'far' : 'near'); at = to; next(); } else { wrong('Missed the square.'); at = idx(e); later(next, 250); } };
      const next = () => { do { to = Math.floor(Math.random() * 64); } while (to === at); if (Math.random() < .3) kind = rnd(['N', 'Q', 'R', 'B', 'P']); show(); t0 = performance.now(); }; return next; },
    // two openings, one with each colour; only your own time counts
    opening() { let c = null, me = 'w', n = 0, rounds = 0, spent = 0, run1 = 0, played = [], pen = 0; const T = () => spent + pen + (run1 ? (performance.now() - run1) / 1000 : 0); act.time = () => T() / 2 * (rounds ? 1 : 2); act.value = () => T() / 2;
      const mine = () => { sync(c, act.last, me); run1 = performance.now(); if (!cg.playPremove()) sync(c, act.last, me); };
      const theirs = async () => { const b = await bookMove(played, 16), g = bestGrab(c); let m = null; if (g.gain >= 2) m = mv(c, U(g.move)); else if (b) { try { m = mv(c, b); } catch (x) {} } if (!m) { const L = shuffle(c.moves({ verbose: true })), f = c.fen(); const s1 = L.find(x => { const r = risk(f, U(x)); return !r.mate && r.lose < 1 && x.piece !== 'k'; }) || L[0]; m = mv(c, U(s1)); } if (!live) return; played.push(U(m)); act.last = m; moveSound(m); mine(); };
      act.move = (o, e, meta) => { const ms = run1 ? performance.now() - run1 : 0; let m = null; try { m = c.move({ from: o, to: e, promotion: 'q' }); } catch (x) {} if (!m) return sync(c, act.last, me); spent += meta && meta.premove ? 0.1 : ms / 1000; run1 = 0; played.push(U(m)); n++; act.last = m; moveSound(m); sync(c, m, me); const g = bestGrab(c); if (g.gain - (m.captured ? 1 : 0) >= 3) { pen += 2; wrong(`${m.san} loses a piece.`); } else hit(meta && meta.premove ? 60 : ms); if (n >= 8 || c.isGameOver()) { rounds++; if (rounds >= 2) return finish(T() / 2); return later(next, 500); } later(theirs, 40); };
      const next = () => { c = new Chess(); me = rounds ? 'b' : 'w'; n = 0; played = []; act.last = null; cg.cancelPremove(); sync(c, null, me); if (me === 'w') run1 = performance.now(); else later(theirs, 350); }; return next; },
    finish() { const SETS = [['q'], ['r', 'r'], ['q']]; let i = 0, c = null, r0 = 0, tot = 0; const CAP = 20; act.time = () => (r0 ? (performance.now() - r0) / 1000 : 0); act.low = () => { if (r0 && performance.now() - r0 > CAP * 1000) end(false, 'Too slow.'); };
      const end = (won, t) => { const ms = won ? performance.now() - r0 : CAP * 1000; r0 = 0; tot += ms / 1000; cg.cancelPremove(); cg.set({ movable: none }); won ? (hit(ms), flash('ok')) : wrong(t); i++; if (i >= 3) return later(() => finish(tot / 3), 300); later(next, won ? 450 : 1000); };
      act.move = (o, e) => { let m = null; try { m = c.move({ from: o, to: e }); } catch (x) {} if (!m) return sync(c, null, 'w'); moveSound(m); sync(c, m, 'w'); if (c.isCheckmate()) return end(true); if (c.isStalemate()) return end(false, 'Stalemate.'); later(() => { if (!r0) return; const mid = x => Math.max(Math.abs(x.to.charCodeAt(0) - 100.5), Math.abs(+x.to[1] - 4.5)), a = c.moves({ verbose: true }).sort((x, y) => !!y.captured - !!x.captured || mid(x) - mid(y))[0], b = mv(c, U(a)); moveSound(b); sync(c, b, 'w'); if (c.isInsufficientMaterial() || c.isDraw()) return end(false, 'Draw.'); cg.playPremove(); }, 0); };
      const next = () => { c = new Chess(won(SETS[i])); sync(c, null, 'w'); r0 = performance.now(); say.textContent = SETS[i].length > 1 ? 'Two rooks' : 'Queen'; }; return next; },
    // the habit that wins hyperbullet: your next move goes in while they are still moving
    flow() { let c = null, me = 'w', last = null, r0 = 0, good = 0, lost = 0; act.value = () => Math.max(0, good - 3 * lost); act.score = act.value;
      const reply = () => { const L = c.moves({ verbose: true }), g = bestGrab(c), f = c.fen(), a = g.gain >= 1 ? g.move : shuffle(L).slice(0, 8).find(x => { const r = risk(f, U(x)); return !r.mate && r.lose < 1; }) || rnd(L); last = mv(c, U(a)); moveSound(last); sync(c, last, me); if (c.isGameOver() || bare(c, me)) return later(next, 250); r0 = performance.now(); if (!cg.playPremove()) say.textContent = 'You are thinking on your own time.'; };
      act.move = (o, e, meta) => { let m = null; try { m = c.move({ from: o, to: e, promotion: 'q' }); } catch (x) {} if (!m) return sync(c, last, me); moveSound(m); last = m; sync(c, m, me); const g = c.isGameOver() ? { gain: 0 } : bestGrab(c); if (g.gain >= 3 && !m.captured) { lost++; wrong('Hung a piece: −3'); } else if (meta && meta.premove) { good++; say.textContent = ''; hit(60); } else { run = 0; combo.textContent = '0'; bars.append(h('i', { class: 'o', style: `height:${Math.min(100, 12 + (performance.now() - r0) / 20).toFixed(0)}%` })); }
        if (c.isGameOver()) return later(next, 250); later(reply, 520 + Math.random() * 160); };
      const next = async () => { const [f] = await pull(); if (!live) return; c = new Chess(f + ' 0 1'); me = c.turn(); last = null; cg.cancelPremove(); sync(c, null, me); r0 = performance.now(); }; return next; },
    scramble() { let c = null, me = 'w', left = 10, r0 = 0, hung = 0, last = null; act.time = () => Math.max(0, left - (r0 ? (performance.now() - r0) / 1000 : 0)); act.low = () => { if (act.time() <= 0) finish(Math.max(0, ok - 3 * hung)); };
      const reply = () => { const L = c.moves({ verbose: true }), g = bestGrab(c), ch = L.filter(x => x.san.includes('+')), f = c.fen(); let a = g.gain >= 1 ? g.move : ch.length && Math.random() < .3 ? rnd(ch) : null; if (!a) a = shuffle(L).slice(0, 8).find(x => { const r = risk(f, U(x)); return !r.mate && r.lose < 1; }) || rnd(L); last = mv(c, U(a)); moveSound(last); sync(c, last, me); if (c.isGameOver() || bare(c, me)) return later(next, 200); r0 = performance.now(); cg.playPremove(); };
      act.move = (o, e, meta) => { let m = null; try { m = c.move({ from: o, to: e, promotion: 'q' }); } catch (x) {} if (!m) return sync(c, last, me); const ms = r0 ? performance.now() - r0 : 0; left -= meta && meta.premove ? 0.1 : ms / 1000; r0 = 0; moveSound(m); last = m; sync(c, m, me); if (left <= 0) { left = 0; return finish(Math.max(0, ok - 3 * hung)); } const g = c.isGameOver() ? { gain: 0 } : bestGrab(c); if (g.gain >= 3 && !m.captured) { hung++; wrong('Hung a piece: −3'); } else hit(meta && meta.premove ? 60 : ms); if (c.isGameOver()) return later(next, 200); later(reply, 30); };
      const next = async () => { const [f] = await pull(); if (!live) return; c = new Chess(f + ' 0 1'); me = c.turn(); last = null; sync(c, null, me); r0 = performance.now(); }; return next; },
  };
  const placed = (p, at) => { const y = at >> 3, x = at & 7; return Array.from({ length: 8 }, (_, i) => (7 - i === y ? (x || '') + p + (7 - x || '') : '8')).join('/'); };
  function won(ps) { const q = () => Math.floor(Math.random() * 64); for (;;) { const a = new Set(); while (a.size < ps.length + 2) a.add(name(q())); const [wk, bk, ...r] = [...a]; if (/[ah]/.test(bk) || /[18]/.test(bk)) continue; const c = new Chess(); c.clear(); c.put({ type: 'k', color: 'w' }, wk); c.put({ type: 'k', color: 'b' }, bk); r.forEach((x, i) => c.put({ type: ps[i], color: 'w' }, x)); const p = c.fen().split(' ')[0]; try { if (new Chess(p + ' b - - 0 1').inCheck()) continue; const g = new Chess(p + ' w - - 0 1'); if (!g.isGameOver() && !g.inCheck()) return g.fen(); } catch (e) {} } }

  const bare = (c, me) => squares(c.fen()).filter(p => p && (p === p.toUpperCase() ? 'w' : 'b') === me).length < 2; // only the king left: nothing to learn here, deal another

  // ---------- the run ----------
  function tick() {
    if (!live || cx.dead) return; if (d.sec && !act.time) { const l = (tEnd - performance.now()) / 1000; big.textContent = Math.max(0, l).toFixed(l < 10 ? 1 : 0); fuse.firstChild.style.transform = `scaleX(${Math.max(0, l / d.sec)})`; fuse.classList.toggle('low', l < 5); if (l <= 0) return finish(act.score ? act.score() : Math.max(0, ok - bad) / d.sec * 60); }
    else { const t = act.time(); big.textContent = t.toFixed(1); fuse.firstChild.style.transform = `scaleX(${d.sec ? t / d.sec : Math.max(0, 1 - t / (d.ref[0] * 1.4))})`; fuse.classList.toggle('low', !!d.sec && t < 3); if (act.low) act.low(); }
    cx.raf = requestAnimationFrame(tick);
  }
  async function start() {
    const g1 = ++gen; cancelAnimationFrame(cx.raf); live = false; ok = bad = run = 0; items = []; Q = null; now = -1; act = {}; store = (await loadRuns())[k] || null; missed = store && store.missed ? store.missed.slice() : []; okEl.textContent = badEl.textContent = combo.textContent = '0'; bars.replaceChildren(); say.textContent = ''; fuse.className = 'fuse'; cg.cancelPremove(); cg.set({ drawable: { autoShapes: [] }, highlight: { custom: new Map() } });
    cover.hidden = false; cover.replaceChildren(h('b', null, 'Ready'));
    if (!['mouse', 'opening', 'finish'].includes(k)) { try { await load(k); } catch (e) { cover.replaceChildren(h('b', null, e.message), h('button', { class: 'button', onclick: start }, 'Try again')); return; } } if (cx.dead || g1 !== gen) return;
    const next = PLAY[k](); if (k !== 'premove') ctl.replaceChildren(h('button', { class: 'linkish', onclick: start }, 'Restart'), h('kbd', null, 'R'));
    later(() => { cover.hidden = true; live = true; play('start'); tEnd = performance.now() + (d.sec || 0) * 1000; next(); tick(); }, 650);
  }
  async function finish(v) {
    if (!live) return; live = false; gen++; cancelAnimationFrame(cx.raf); cg.cancelPremove(); cg.set({ movable: none, highlight: { custom: new Map() } }); const ms = items.filter(x => x[1]).map(x => x[0]).sort((a, b) => a - b), med = ms.length ? ms[ms.length >> 1] : null;
    if (ok + bad === 0) return ready(); const tags = {}; for (const [t, g, tag] of items) if (g && tag) { const c = tags[tag] ||= [0, 0]; c[0]++; c[1] += t; }
    const before = (await loadRuns())[k], { D, rec } = await saveRun(k, { v: +v.toFixed(2), acc: ok / (ok + bad), med, at: Date.now() }, tags, ['hang', 'check', 'retake', 'dodge', 'premove'].includes(k) ? missed : null), sp = SPOT[k] && slowest(tags, 3); markActivity('bullet').catch(() => {}); if (cx.dead) return;
    const r = ratingOf(k, v), b = ratingOf(k, D[k].best); play(rec ? 'win' : 'draw');
    cover.hidden = false; cover.replaceChildren(h('strong', { class: 'dl-r' }, String(r)), h('b', null, rec ? (before ? 'New best' : 'First run') : `Best ${b}`), h('span', null, [showValue(k, v), med != null && !['opening', 'finish', 'scramble', 'flow'].includes(k) ? `${(med / 1000).toFixed(2)}s typical` : '', k === 'flow' ? '' : `${Math.round(100 * ok / (ok + bad))}% right`].filter(Boolean).join(' · ')),
      sp ? h('span', { class: 'dl-sp' }, `Slowest: ${SPOT[k](sp.tag)}, ${(sp.ms / 1000).toFixed(1)}s against ${(sp.rest / 1000).toFixed(1)}s. You'll get more of them.`) : bad && ['hang', 'check', 'retake', 'dodge', 'premove'].includes(k) ? h('span', { class: 'dl-sp' }, `The ${bad} you missed will come back.`) : '',
      h('div', { class: 'row' }, h('button', { class: 'button big' + (set ? ' button-empty' : ''), onclick: start }, 'Again'), set ? h('button', { class: 'button big', onclick: () => set.next(r) }, set.name ? 'Next: ' + set.name : 'Done') : h('a', { class: 'button button-empty big', href: '/bullet' }, 'All drills')));
  }
  function ready() { cover.hidden = false; cover.replaceChildren(h('b', null, d.name), h('span', null, d.line), h('button', { class: 'button big', onclick: start }, 'Start')); }
  if (cx.key) removeEventListener('keydown', cx.key);
  cx.key = e => { if (e.ctrlKey || e.metaKey || (e.target.closest && e.target.closest('input, select, textarea'))) return; if (e.key === 'r' || e.key === 'R') { e.preventDefault(); start(); } else if (e.key === 'Escape') go('/bullet'); else if ((e.key === ' ' || e.key === 'Enter') && !live && !cover.hidden) { e.preventDefault(); if (e.target.closest && e.target.closest('button, a')) document.activeElement.blur(); if (set && items.length) { const b = cover.querySelector('.row .button:last-child'); if (b) return b.click(); } start(); } else if (act.keys && act.keys[e.key]) { e.preventDefault(); act.keys[e.key](); } };
  addEventListener('keydown', cx.key);
  cg.set({ fen: START, movable: none }); if (k === 'mouse') cg.set({ fen: placed('N', 28) }); else if (k !== 'opening' && k !== 'finish') load(k).then(L => { if (!live && !cx.dead) { const f = L[0][0]; cg.set({ fen: f, orientation: col(f.split(' ')[1]) }); } }).catch(() => {}); ready(); if (set && set.i) start();
}
