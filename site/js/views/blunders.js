// Hypechess — Fix your blunders: a position from your own game, at the speed you play (AGPL-3.0-or-later)
// The last moves of the real game are played for you, then the clock runs: three seconds for hyperbullet, more for slower
// games. Miss it and you see what it runs into, then the same position again, without a clock, until it is right.
import { h, s, kv, prefs } from '../util.js';
import { makeBoard, col, flipBtn, clockText } from '../board.js';
import { Chess, dests } from '../chesslib.js';
import { moveSound, play, note } from '../sound.js';
import { ring, jolt, Rank } from '../feel.js';
import { whoBox } from '../who.js';
import { markActivity } from '../streak.js';
import { ME, loadMe } from '../account.js';
import { Eng } from '../engine.js';
import { nameOf, isLi } from '../data.js';
import { GROUPS, WHY, groupOf, myId, setMyId, loadBox, loadGames, pickCard, answer, findBlunders } from '../blunders.js';

let cur = null;
export function cleanup() { if (!cur) return; const c = cur; cur = null; c.dead = true; clearTimeout(c.t); cancelAnimationFrame(c.raf); removeEventListener('keydown', c.key); document.removeEventListener('visibilitychange', c.vis); }

// chess.com pictures, looked up once per player
const PICS = new Map();
export async function picture(id) {
  if (!id || isLi(id)) return null; const k = id.toLowerCase(); if (PICS.has(k)) return PICS.get(k);
  let u = await kv.get('pic:' + k, undefined); if (u === undefined || u === null) { try { const r = await fetch('https://api.chess.com/pub/player/' + encodeURIComponent(k)); u = r.ok ? (await r.json()).avatar || '' : ''; await kv.set('pic:' + k, u); } catch (e) { u = ''; } }
  PICS.set(k, u); return u;
}

// set: part of today's training: { rank, n: how many positions, next() }
export async function render(root, _kind = null, set = null) {
  cleanup(); const cx = cur = { dead: false, t: 0, raf: 0, key: null };
  await (ME.ready || loadMe()); if (cx.dead) return;
  const id = myId(), B = await loadBox(id); if (cx.dead) return;
  let games = null, group = prefs.get('blGroup', null), kind = null, slow = prefs.get('blSlow', false), tries = 0, fixed = 0;
  const boardEl = h('div', { class: 'cg-board-el' }), wrap = h('div', { class: 'board-wrap' }, boardEl), fuse = h('div', { class: 'fuse' }, h('i'));
  const cover = h('div', { class: 'bl-cover', hidden: true });
  const tabs = h('div', { class: 'chips' }), status = h('div', { class: 'bl-say', 'aria-live': 'polite' }), gameEl = h('div', { class: 'gc' }), pat = h('div', { class: 'bl-pat' }), foot = h('div', { class: 'bl-foot' });
  const side = h('div', { class: 'bl-side' }, h('div', { class: 'box' }, h('div', { class: 'bl-h' }, h('h1', null, 'Your blunders'), h('div', { class: 'bl-run' })), set ? set.rank : tabs, status), gameEl, pat, foot);
  root.replaceChildren(h('div', { class: 'play-grid bl' }, h('div', { class: 'board-col' }, fuse, wrap), side)); wrap.append(cover);
  const cg = makeBoard(boardEl, { movable: { free: false, showDests: true, events: { after: user } }, premovable: { enabled: false } });
  const runEl = side.querySelector('.bl-run'), none = { color: undefined, dests: new Map() };

  let c = null, ch = null, me = 'w', phase = 'idle', t0 = 0, limit = 3; const recent = [], S = { n: 0, ok: 0, ms: 0 }; // phase: idle | lead | think | done
  const later = (f, ms) => { clearTimeout(cx.t); cx.t = setTimeout(() => { if (!cx.dead) f(); }, ms); };
  const flash = k => { wrap.classList.remove('ok', 'bad'); void wrap.offsetWidth; wrap.classList.add(k); };
  const say = (cls, ...k) => { status.className = 'bl-say ' + cls; status.replaceChildren(...k); };

  // ---------- one position ----------
  function next() {
    clearTimeout(cx.t); cancelAnimationFrame(cx.raf); c = pickCard(B, { group, kind, skip: recent.slice(-3) }) || pickCard(B, { group, kind }); if (!c) return set ? set.next() : waitMore();
    tries = 0;
    phase = 'lead'; cover.hidden = true; limit = GROUPS[c.g].limit * (slow ? 2 : 1); me = c.at.split(' ')[1]; fuse.className = 'fuse'; fuse.firstChild.style.transform = 'scaleX(1)';
    const l = new Chess(c.lead.fen); cg.set({ fen: l.fen(), orientation: col(me), lastMove: undefined, check: false, turnColor: col(l.turn()), movable: none, drawable: { autoShapes: [] } });
    say('', h('b', null, me === 'w' ? 'White to move' : 'Black to move'), c.clk != null ? h('span', null, `You had ${clockText(c.clk)} left`) : ''); drawGame(); const card = c, M = c.lead.m.slice();
    const step = () => { if (c !== card || phase !== 'lead') return; const u = M.shift(); if (!u) return think(); const m = l.move({ from: u.slice(0, 2), to: u.slice(2, 4), promotion: u[4] || 'q' }); cg.set({ fen: l.fen(), lastMove: [m.from, m.to], turnColor: col(l.turn()), check: l.inCheck() ? col(l.turn()) : false }); moveSound(m); if (M.length) later(step, 330); else think(); };
    later(step, 260);
  }
  function think() {
    phase = 'think'; ch = new Chess(c.at); cg.set({ fen: c.at, turnColor: col(me), lastMove: tries && c.lead.m.length ? [c.lead.m.at(-1).slice(0, 2), c.lead.m.at(-1).slice(2, 4)] : undefined, check: ch.inCheck() ? col(me) : false, movable: { color: col(me), dests: dests(ch) }, drawable: { autoShapes: tries > 1 ? [{ orig: c.good[0].slice(0, 2), dest: c.good[0].slice(2, 4), brush: 'green' }] : [] } }); t0 = performance.now();
    if (tries) { fuse.className = 'fuse off'; fuse.firstChild.style.transform = 'scaleX(0)'; return; } // no clock on the second look
    const tick = () => { if (cx.dead || phase !== 'think') return; const f = 1 - (performance.now() - t0) / (limit * 1000); fuse.firstChild.style.transform = `scaleX(${Math.max(0, f)})`; fuse.classList.toggle('low', f < .35); if (f <= 0) return miss(null); cx.raf = requestAnimationFrame(tick); }; tick();
  }
  async function user(o, d) {
    if (phase !== 'think') return; const ms = performance.now() - t0, hit = c.good.find(u => u.slice(0, 4) === o + d), t = new Chess(c.at); let m = null;
    try { m = t.move({ from: o, to: d, promotion: hit && hit[4] || 'q' }); } catch (e) {} if (!m) return; phase = 'done'; cancelAnimationFrame(cx.raf);
    let ok = !!hit || t.isCheckmate(); const card = c;
    if (!ok && c.more && o + d !== c.played.slice(0, 4)) { const e = await Eng.go(t.fen(), { nodes: 40000 }); if (cx.dead || c !== card) return; const w = e.top ? 1 - (e.top.mate != null ? (e.top.mate > 0 ? 1 : 0) : 1 / (1 + Math.exp(-0.00368208 * e.top.cp))) : 0.5; ok = c.top - w <= 0.09; } // many moves are fine here: ask
    if (!ok) return miss(m, ms);
    moveSound(m); ring(cg, m.to); if (!tries) mark(true, ms); const run = right(); cg.set({ fen: t.fen(), lastMove: [m.from, m.to], check: t.inCheck() ? col(t.turn()) : false, movable: none, drawable: { autoShapes: [] } });
    say('good', h('b', null, m.san), h('span', null, tries ? 'That one is fixed.' : `${(ms / 1000).toFixed(1)}s`)); later(run, set ? 520 : tries ? 700 : 420);
  }
  // a right answer: the next note of the run, and in today's set the next square. Returns what happens after it
  let streak = 0;
  function right() { streak = tries ? 0 : streak + 1; if (!set) { note(Math.min(streak, 12)); return next; } fixed++; set.rank.fill(); return fixed >= set.n ? set.next : next; }
  const reason = () => { const best = new Chess(c.at).move({ from: c.good[0].slice(0, 2), to: c.good[0].slice(2, 4), promotion: c.good[0][4] || 'q' }).san;
    return [best, { hang: c.pun && !c.pun.includes('x') ? `${c.san} runs into ${c.pun}` : `${c.san} loses the ${c.pc || 'piece'}${c.pun ? ` to ${c.pun}` : ''}`, mate: `${c.san} allows ${c.pun || 'mate'}`, missmate: `${best} is mate`, free: `${best} was there: the ${c.pc || 'piece'} is free`, fork: `${c.san} allows ${c.pun || 'a fork'}`, deep: `${c.san} runs into ${c.pun || 'a tactic'}` }[c.why]]; };
  function miss(m, ms = limit * 1000) {
    cancelAnimationFrame(cx.raf); play('error'); jolt(wrap); if (m) ring(cg, m.to, 'bad'); if (!tries) { mark(false, ms); if (set) set.rank.miss(); } streak = 0; tries++; phase = 'show';
    const [best, why] = reason(), same = m && m.from + m.to === c.played.slice(0, 4), card = c, more = ['hang', 'mate', 'fork', 'deep'].includes(c.why) && c.punish;
    say('bad', h('b', null, same ? `${c.san} again` : m ? `${m.san} doesn't do it` : 'Too slow'), h('span', null, tries > 1 ? `${best} is the move.` : why + '.'));
    const again = () => { if (c === card) think(); if (c === card) say('', h('b', null, tries > 1 ? 'Play the arrow' : 'Find it now'), h('span', null, tries > 1 ? '' : 'No clock this time.')); };
    // the first time: what you played in the game, and what it ran into
    if (tries > 1 || !more) { cg.set({ fen: c.at, turnColor: col(me), lastMove: undefined, movable: none }); return later(again, tries > 1 ? 700 : 1300); }
    const t = new Chess(c.at); let a = null, b = null; try { a = t.move({ from: c.played.slice(0, 2), to: c.played.slice(2, 4), promotion: c.played[4] || 'q' }); b = t.move({ from: c.punish.slice(0, 2), to: c.punish.slice(2, 4), promotion: c.punish[4] || 'q' }); } catch (e) {}
    if (!a) return later(again, 1300); cg.set({ fen: a.after, turnColor: col(me), lastMove: [a.from, a.to], movable: none });
    later(() => { if (b) { moveSound(b); cg.set({ fen: b.after, lastMove: [b.from, b.to], drawable: { autoShapes: [{ orig: b.from, dest: b.to, brush: 'red' }] } }); } later(() => { cg.set({ fen: c.at, lastMove: undefined, drawable: { autoShapes: [] } }); again(); }, 1050); }, 520);
  }
  function mark(ok, ms) { S.n++; if (ok) S.ok++; S.ms += ms; recent.push(c.id); answer(id, B, c, ok, ms < limit * 500); markActivity('blunders').catch(() => {}); drawRun(); drawPat(); }
  function drawRun() { runEl.replaceChildren(S.n ? h('span', null, h('b', null, `${S.ok}/${S.n}`), ` · ${(S.ms / S.n / 1000).toFixed(1)}s each`) : '', phase !== 'idle' ? h('button', { class: 'linkish small', onclick: pause }, 'Pause') : ''); }

  // ---------- the game it comes from ----------
  function drawGame() {
    const g = B.games[c.gid]; if (!g) return gameEl.replaceChildren(); const mine = g.c === 'w' ? 0 : 1, at = p => { for (let i = c.ply - 1; i >= 0; i--) if (i % 2 === p && g.clk[i] != null) return g.clk[i]; return parseInt(g.tc, 10) || null; };
    const li = isLi(id), who = (nm, r, side, clk, pid) => { const pic = h('span', { class: 'gc-pic' }, (nm || '?')[0].toUpperCase()); if (c.gid && pid) picture(pid).then(u => { if (u && pic.isConnected) pic.replaceChildren(h('img', { src: u, alt: '', loading: 'lazy', onerror: e => e.target.remove() })); }); return h('div', { class: 'gc-p' }, pic, h('span', { class: 'gc-n' }, h('b', null, nm), r ? h('small', null, String(r)) : null), h('i', { class: 'an-pc ' + side }), clk != null ? h('span', { class: 'gc-c ' + (clk < 10 ? 'low' : '') }, clockText(clk)) : null); };
    const opp = g.c === 'w' ? 'b' : 'w', ext = g.url ? h('a', { href: g.url, target: '_blank', rel: 'noopener' }, li ? 'Open on Lichess' : 'Open on chess.com') : null, base = parseInt(g.tc, 10), end = { timeout: 'on time', checkmated: 'by checkmate', resigned: 'by resignation', abandoned: 'by abandonment' }[g.how] || '';
    gameEl.replaceChildren(who(g.opp, g.or, opp, at(1 - mine), id && !li && g.url ? g.opp : null), strip(g, mine), who(id ? nameOf(id) : (ME.user && ME.user.name) || 'You', g.r, g.c, c.clk, li ? null : id),
      h('div', { class: 'gc-f' }, h('span', null, `${g.s === 1 ? 'Won' : g.s === 0 ? 'Lost' : 'Drew'} ${end}`), h('span', null, new Date(g.end * 1000).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' })), h('span', null, base < 60 ? base + ' sec' : base / 60 + ' min'), ext),
      g.s === 0 && !set && (c.clk == null || c.clk >= 2) ? h('a', { class: 'button button-empty gc-on', href: '/blunders/play?c=' + encodeURIComponent(c.id) }, 'Play on from here') : '');
  }
  // both clocks through the whole game; the line marks where you are now
  function strip(g, mine) {
    const W = 320, H = 54, n = g.n || g.clk.length, base = parseInt(g.tc, 10) || 60; if (g.clk.filter(x => x != null).length < 6) return h('div', { class: 'gc-s none' });
    const mx = Math.max(base, ...g.clk.filter(x => x != null)), X = i => (i / Math.max(1, n - 1)) * W, Y = v => 3 + (1 - v / mx) * (H - 6), pts = p => { const a = [[0, Y(base)]]; for (let i = p; i < g.clk.length; i += 2) if (g.clk[i] != null) a.push([X(i), Y(g.clk[i])]); return a; }, P = a => a.map(q => q.map(v => v.toFixed(1)).join(',')).join(' ');
    const m = pts(mine), o = pts(1 - mine), x = X(c.ply), sv = s('svg', { viewBox: `0 0 ${W} ${H}`, preserveAspectRatio: 'none', role: 'img', 'aria-label': 'Both clocks through the game' });
    sv.append(s('polygon', { points: `0,${H} ${P(m)} ${m.at(-1)[0].toFixed(1)},${H}`, class: 'a' }), s('polyline', { points: P(o), class: 'o' }), s('polyline', { points: P(m), class: 'm' }), s('line', { x1: x, x2: x, y1: 0, y2: H, class: 'x' }));
    return h('div', { class: 'gc-s' }, sv, h('span', { style: `left:${Math.min(86, Math.max(3, 100 * x / W)).toFixed(1)}%` }, `move ${(c.ply >> 1) + 1}`));
  }

  // ---------- what you get wrong at this speed; click one to train only that ----------
  function drawPat() {
    const L = B.cards.filter(x => x.g === group), by = {}; for (const x of L) { const o = by[x.why] || (by[x.why] = [0, 0]); o[0]++; if (x.box > 0) o[1]++; }
    const E = Object.entries(by).sort((a, b) => b[1][0] - a[1][0]), mx = E.length ? E[0][1][0] : 1; if (!E.length) return pat.replaceChildren();
    pat.replaceChildren(...E.map(([k, [n, f]]) => h('button', { class: 'bl-row', 'aria-pressed': String(kind === k), onclick: () => { kind = kind === k ? null : k; drawPat(); if (phase !== 'idle') next(); } }, h('span', null, WHY[k]), h('div', null, h('i', { style: `width:${100 * n / mx}%` }), h('u', { style: `width:${100 * f / mx}%` })), h('b', null, `${f}/${n}`))));
  }

  // ---------- start, pause, waiting ----------
  function stopAt(...kids) { phase = 'idle'; clearTimeout(cx.t); cancelAnimationFrame(cx.raf); cover.hidden = false; cover.replaceChildren(...kids); drawRun(); }
  const startBtn = t => h('button', { class: 'button big', onclick: next }, t);
  const slowBtn = () => h('button', { class: 'linkish', onclick: () => { slow = !slow; prefs.set('blSlow', slow); ready(); } }, slow ? 'Use the real speed' : 'Give me twice the time');
  function pause() { stopAt(h('b', null, 'Paused'), startBtn('Continue'), slowBtn()); }
  function ready() { // the first position behind the start button
    const f = pickCard(B, { group }); if (!f) return waitMore(); me = f.at.split(' ')[1]; cg.set({ fen: f.lead.fen, orientation: col(me), movable: none, lastMove: undefined, drawable: { autoShapes: [] } }); c = f; drawGame(); say('', h('b', null, 'Find the move you missed'), h('span', null, 'The last moves are played for you, then the clock runs.'));
    stopAt(h('b', null, `${GROUPS[group].limit * (slow ? 2 : 1)} seconds a position`), startBtn('Start'), slowBtn());
  }
  let waiting = false, busy = false;
  function waitMore() {
    waiting = true; phase = 'idle'; cg.set({ movable: none, drawable: { autoShapes: [] } }); gameEl.replaceChildren(); drawRun(); say('');
    const none1 = !id && !(games && games.length);
    if (none1) { cover.hidden = false; return cover.replaceChildren(h('b', null, 'Train on your own games'), whoForm()); }
    stopAt(h('b', null, busy || !games ? 'Looking through your games' : kind ? 'All of these are fixed for now' : 'All fixed for now'), busy || !games ? h('i', { class: 'wait-spin sm' }) : kind ? h('button', { class: 'button', onclick: () => { kind = null; drawPat(); next(); } }, 'Train the others') : h('span', null, 'Missed ones come back over the next days.'));
  }
  const whoForm = () => whoBox({ value: '', focus: true, pick: pid => { setMyId(pid); render(root); } });
  const drawFoot = (t = '') => foot.replaceChildren(id ? h('span', null, `${nameOf(id)} on ${isLi(id) ? 'Lichess' : 'chess.com'}`) : '', id ? h('button', { class: 'linkish', onclick: () => foot.replaceChildren(whoForm()) }, 'Change') : '', h('span', { class: 'bl-prog' }, t));
  cx.key = e => { if (e.target.closest && e.target.closest('input, select, textarea, button')) return; if (e.key === ' ') { e.preventDefault(); if (phase === 'idle') { if (!waiting) next(); } else pause(); } };
  cx.vis = () => { if (document.hidden && phase !== 'idle') pause(); }; addEventListener('keydown', cx.key); document.addEventListener('visibilitychange', cx.vis);

  function drawTabs() {
    const n = {}; for (const g of games || []) { const k = groupOf(g.tc); n[k] = (n[k] || 0) + 1; }
    const has = Object.keys(GROUPS).filter(k => n[k] || B.cards.some(x => x.g === k)); if (!group || !has.includes(group)) group = has.sort((a, b) => (n[b] || 0) - (n[a] || 0))[0] || 'bullet';
    tabs.replaceChildren(...Object.keys(GROUPS).filter(k => has.includes(k)).map(k => h('button', { class: 'chip', 'aria-pressed': String(k === group), onclick: () => { if (k === group) return; group = k; kind = null; prefs.set('blGroup', k); S.n = S.ok = S.ms = 0; waiting = false; drawTabs(); drawPat(); ready(); hunt(); } }, GROUPS[k].name)));
  }
  let hunting = 0;
  async function hunt() {
    const my = ++hunting, gr = group; busy = true;
    try { await findBlunders(id, B, games, gr, { stop: () => cx.dead || my !== hunting, onCard: () => { drawPat(); if (waiting) { waiting = false; ready(); } }, onStatus: (i, n) => drawFoot(`checking game ${i} of ${n}`) }); } catch (e) { console.error(e); }
    if (cx.dead || my !== hunting) return; busy = false; drawFoot(); if (waiting) waitMore();
  }
  if (set) { group = null; side.append(h('div', { class: 'bl-foot' }, h('button', { class: 'linkish', onclick: () => set.next() }, 'Skip'))); pat.remove(); foot.remove(); }
  if (set) return B.cards.length ? next() : set.next();
  drawFoot(); if (B.cards.length) { drawTabs(); drawPat(); ready(); } else waitMore();
  try { games = await loadGames(id, t => { if (!cx.dead) drawFoot(t); }); } catch (e) { games = []; if (!cx.dead) { foot.replaceChildren(h('span', { class: 'bad' }, e.message), whoForm()); if (!B.cards.length) { cover.hidden = false; cover.replaceChildren(h('b', null, e.message), whoForm()); } } return; }
  if (cx.dead) return; drawFoot(); drawTabs(); drawPat(); if (waiting && B.cards.some(x => x.g === group)) { waiting = false; ready(); } else if (!B.cards.length) waitMore(); hunt();
}
