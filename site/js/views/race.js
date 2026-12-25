// Hypechess — the race: real bullet positions against the pace of a rated player (AGPL-3.0-or-later)
// Three parts are timed (opening, answers, middlegame): two pawns run along a rank, you and a player of your level. A move
// carries your pawn on; every second you think carries theirs. Losing material costs the seconds it costs in real games.
// Two parts are played out with real clocks (winning, last seconds). What went worst comes back before the set ends.
import { h, go, shuffle, kv } from '../util.js';
import { makeBoard, Clock, col } from '../board.js';
import { Chess, dests, START } from '../chesslib.js';
import { Eng } from '../engine.js';
import { Hype, context } from '../brain/hype.js';
import { softmax } from '../brain/maia.js';
import { moveSound, play, blip } from '../sound.js';
import { risk } from '../tactics.js';
import { bookMove } from '../openingbook.js';
import { loadPace, STAGES, stageOf, fits, freezes, thrown, repertoire, posKey, fresh, step as sanStep, momentOf } from '../pace.js';
import { LINES, loadRace, saveRace, raceBase, levelOf, saveSet, duel, gauge, cost, pawn, scrambleMs } from '../race.js';
import { myId, loadGames } from '../blunders.js';
import { markActivity } from '../streak.js';
import { roll, ring, jolt } from '../feel.js';
import { men } from './lobby.js';

let cur = null; const DATA = {}, load = k => (DATA[k] ||= fetch(`/data/race/${k}.json`).then(r => { if (!r.ok) throw 0; return r.json(); }).catch(() => { delete DATA[k]; throw new Error('Could not load the positions. Check your connection.'); }));
export function cleanup() { if (!cur) return; const c = cur; cur = null; c.dead = true; cancelAnimationFrame(c.raf); if (c.stop) c.stop(); removeEventListener('keydown', c.key); }
const none = { color: undefined, dests: new Map() }, U = m => m.from + m.to + (m.promotion || ''), mv = (c, u) => c.move({ from: u.slice(0, 2), to: u.slice(2, 4), promotion: u[4] || 'q' }), now = () => performance.now(), PN = { p: 'pawn', n: 'knight', b: 'bishop', r: 'rook', q: 'queen' };
const score = t => (t ? (t.mate != null ? (t.mate > 0 ? 6 : -6) : Math.max(-6, Math.min(6, t.cp / 100))) : null);
const sanOf = (fen, u) => { try { return mv(new Chess(fen), u).san; } catch (e) { return 'Something else'; } };
const DAY = 864e5, GAPS = [1, 3, 8, 21]; // days until a position you got right comes back

export function step(root, k, set) { return render(root, STAGES[k].path, set); }
export async function render(root, path, set = null) {
  cleanup(); const part = stageOf(path); if (!part) return go('/train', true); const cx = cur = { dead: false, raf: 0, key: null, stop: null }, base = raceBase(), timed = !['won', 'low'].includes(part), N = (set ? { open: 16, ans: 12, mid: 18, won: 3, low: 4 } : { open: 16, ans: 14, mid: 24, won: 4, low: 5 })[part];
  const boardEl = h('div', { class: 'cg-board-el' }), wrap = h('div', { class: 'board-wrap' }, boardEl), fuse = h('div', { class: 'fuse' }, h('i')), cover = h('div', { class: 'bl-cover' }, h('b', null, 'Loading…')), cT = h('div', { class: 'clock r-clock' }), cB = h('div', { class: 'clock r-clock' });
  const say = h('p', { class: 'rc-say', 'aria-live': 'polite' }), from = h('p', { class: 'rc-from' }), bars = h('div', { class: 'dl-bars rc-bars' }), me = h('span', { class: 'rc-p me' }, men('wP')), gh = h('span', { class: 'rc-p' }, men('bP')), gap = h('b', { class: 'n' }, '0.0'), gapT = h('span'), sq = h('div', { class: 'rank' }, ...Array.from({ length: N }, () => h('i')));
  const who = h('span', { class: 'rc-who' }), foe = h('b');
  root.replaceChildren(h('div', { class: 'play-grid dl rc' }, h('div', { class: 'board-col' }, timed ? fuse : h('div', { class: 'rc-bar' }, foe, cT), wrap, timed ? null : h('div', { class: 'rc-bar' }, h('b', null, 'You'), cB)),
    h('div', { class: 'dl-side box' }, h('div', { class: 'dl-h' }, set ? set.rank : h('a', { href: '/train' }, 'Hyperbullet trainer')), h('h1', null, STAGES[part].name), h('p', { class: 'dl-line' }, LINES[part]),
      timed ? h('div', { class: 'rc-track' }, h('div', { class: 'rc-gap' }, gap, gapT), h('div', { class: 'rc-lane' }, me), h('div', { class: 'rc-lane gh' }, gh), who) : h('div', { class: 'rc-games' }, sq, who), say, from, timed ? bars : null, h('div', { class: 'dl-ctl' }, h('button', { class: 'linkish', onclick: () => start() }, 'Restart'), h('kbd', null, 'R'))))); wrap.append(cover);

  // ---------- the board ----------
  let gen = 0, live = false, onMove = null, P, R, L = 1200, ghost = 1200, ch = null, last = null, side = 'w', ready4 = false;
  const cg = makeBoard(boardEl, { animation: { enabled: true, duration: 80 }, movable: { free: false, showDests: true, events: { after: (o, d, x) => { if (live && onMove) { const f = onMove; onMove = null; f({ o, d, pre: !!(x && x.premove) }); } } } }, premovable: { enabled: part !== 'ans', showDests: true, castle: true }, drawable: { enabled: false, visible: true } });
  const show = (extra = {}) => cg.set({ fen: ch.fen(), orientation: col(side), turnColor: col(ch.turn()), lastMove: last ? [last.from, last.to] : undefined, check: ch.inCheck() ? col(ch.turn()) : false, movable: { free: false, color: col(side), dests: ch.turn() === side ? dests(ch) : new Map() }, drawable: { autoShapes: [] }, ...extra });
  const arrow = (u, brush) => cg.set({ movable: none, drawable: { autoShapes: u ? [{ orig: u.slice(0, 2), dest: u.slice(2, 4), brush }] : [] } });
  const tell = (a = '', b = '', c = '') => { say.className = 'rc-say ' + c; say.replaceChildren(a ? h('b', null, a) : '', b ? ' ' + b : ''); };
  const Stop = Symbol('stop'), guard = g => { if (cx.dead || g !== gen) throw Stop; }, wait = async (ms, g) => { await new Promise(r => setTimeout(r, ms)); guard(g); };
  const mine = g => new Promise((res, rej) => { onMove = x => (cx.dead || g !== gen ? rej(Stop) : res(x)); });

  // ---------- them: the moves a player of that level makes ----------
  async function reply(hist, clocks) {
    const L1 = ch.moves({ verbose: true }); if (L1.length === 1) return U(L1[0]);
    try { const [r] = await Promise.race([Hype.run([{ hist: hist.slice(-8), me: ch.turn(), self: ghost, oppo: ghost, ctx: context({ own: clocks[0], opp: clocks[1], base, ply: 24 + hist.length }), osp: null, moves: L1.map(U), time: false }]), new Promise((_, j) => setTimeout(j, 1500))]);
      const p = softmax(r.logits, .9).map(x => (x < .03 ? 0 : x)), s = p.reduce((a, b) => a + b, 0); let x = Math.random() * s; for (let i = 0; i < p.length; i++) if ((x -= p[i]) <= 0 && p[i]) return U(L1[i]); } catch (e) { /* no engine: a safe move */ }
    const f = ch.fen(); for (const m of shuffle(L1.slice()).slice(0, 8)) { const r = risk(f, U(m)); if (!r.mate && r.lose < 1) return U(m); } return U(L1[0]);
  }

  // ---------- the race ----------
  let log = [], pace = 0, spent = 0, t0 = 0, par = 1, running = false, first = null; // pace: seconds the other one has needed for the moves so far
  const ghostCost = (k, free) => (free ? 0 : cost(P, base, ghost, part, k));
  function draw() {
    const el = running ? (now() - t0) / 1000 : 0, mineT = spent + el, done = log.length, avg = done ? pace / done : par, there = mineT <= pace ? done * (pace ? mineT / pace : 0) : done + Math.min(3, (mineT - pace) / (running ? par : avg)), d = pace + (running ? Math.min(el, par) : 0) - mineT;
    me.style.left = `${100 * done / N}%`; gh.style.left = `${100 * Math.min(1, there / N)}%`; gap.textContent = (d >= 0 ? '+' : '−') + Math.abs(d).toFixed(1); gap.className = 'n ' + (d >= .05 ? 'good' : d <= -.05 ? 'bad' : ''); gapT.textContent = d >= 0 ? 'seconds ahead' : 'seconds behind';
    if (running) { const f = el / par; fuse.firstChild.style.transform = `scaleX(${f <= 1 ? 1 - f : Math.min(1, (f - 1) / 2)})`; fuse.classList.toggle('low', f > 1); }
  }
  const loop = () => { if (cx.dead || !running) return; draw(); cx.raf = requestAnimationFrame(loop); };
  const go1 = kind => { par = Math.max(.15, ghostCost(kind)); t0 = now(); running = true; loop(); }, stop = () => { running = false; cancelAnimationFrame(cx.raf); };
  function put(m) { log.push(m); spent += m.t; pace += ghostCost(m.kind, m.free); m.bar = h('i', { class: m.t > ghostCost(m.kind) ? 'o' : '', style: `height:${Math.round(Math.min(100, 9 + 91 * m.t / (base * .085)))}%`, title: m.t.toFixed(1) + 's' }); bars.append(m.bar); draw(); }
  function lose(m, pawns, text) { m.lost = pawns; const s = pawns * pawn(P, base, ghost); spent += s; m.bar.className = 'x'; m.bar.style.height = '100%'; tell(`−${s.toFixed(1)}s.`, text, 'bad'); play('error'); jolt(wrap, .7); draw(); }
  // how much the move gave away, in pawns, with the engine; names what was dropped when it is plain to see
  async function judge(m, fen, uci, san, before) {
    const c = new Chess(fen); mv(c, uci); if (c.isCheckmate()) return 0; if (c.isGameOver()) { const b0 = score((await before).top); return b0 > 2 ? b0 : 0; } const [b, a] = await Promise.all([before, Eng.go(c.fen(), { nodes: 30000 })]); m.best = b.best; if (!b.top || !a.top || b.best === uci) return 0; const d = score(b.top) + score(a.top); if (d < 1.3) return 0;
    const r = risk(fen, uci), piece = r.by && r.by.captured; m.text = r.mate ? `${san} allows mate.` : r.lose >= 2 && piece ? `${san} loses the ${PN[piece]}.` : `${san} was a ${d >= 3 ? 'blunder' : 'slip'}, ${sanOf(fen, b.best)} was better.`; m.by = r.mate ? null : r.by; return Math.min(6, d);
  }

  // one stretch of play from a position: n of my moves, or until something breaks
  async function stretch(g, { n, from: src, hist, premoved = false, book = null, white1 = false }) {
    let cap = last && last.captured ? last.to : null;
    for (let i = 0; i < n; i++) {
      const fen = ch.fen(), before = Eng.go(fen, { nodes: 30000 }), free = white1 && i === 0; show(); let kind = part === 'open' ? 'open' : momentOf(fen); let x = null; const p = mine(g); if (!free) go1(kind); if (i > 0) cg.playPremove(); x = await p; guard(g);
      const t = free ? 0 : x.pre ? .1 : Math.min(base * .5, (now() - t0) / 1000); stop(); let m; try { m = ch.move({ from: x.o, to: x.d, promotion: 'q' }); } catch (e) { i--; continue; } if (part === 'mid' && cap && m.to === cap) kind = 'take'; if (kind === 'won' && part === 'mid') kind = 'won';
      const rec = { part, kind, t, free, fen, u: U(m), san: m.san, src, i, lead: last ? U(last) : null, pf: hist.at(-2) }; last = m; hist.push(ch.fen()); moveSound(m); show(); put(rec); if (rec.t <= ghostCost(kind) && !free) blip(Math.min(12, log.length)); if (book) book.push(U(m));
      const verdict = judge(rec, fen, rec.u, m.san, before).catch(() => 0), over = ch.isGameOver(), t1 = now(), think = over ? 0 : opTime(part, i);
      if (over) { const l = await verdict; guard(g); if (l) lose(rec, l, 'Stalemate.'); else tell('Mate.', '', 'good'); return; }
      const uci = i === n - 1 ? null : src && src.pick ? await src.pick(hist) : await reply(hist, [base * .6, base * .6]); guard(g); const l = await Promise.race([verdict, new Promise(r => setTimeout(r, 900, null))]); guard(g);
      if (l) { lose(rec, l, rec.text); if (l >= 2.3) { if (rec.by) arrow(U(rec.by), 'red'); await wait(rec.by ? 850 : 600, g); return; } } else if (l == null) verdict.then(v => { if (v && g === gen && !cx.dead) lose(rec, v, rec.text); }); else if (say.classList.contains('bad') && i > 0) tell();
      if (!uci) return; await wait(Math.max(0, think - (now() - t1)), g); last = mv(ch, uci); cap = last.captured ? last.to : null; hist.push(ch.fen()); moveSound(last); if (book) book.push(uci); if (ch.isGameOver()) { show({ movable: none }); lose(rec, 6, 'Mated.'); return; }
    }
  }
  // they take the time real players take, so you can think while they do
  const opTime = (part1, i) => (Math.random() < .25 ? 120 : 1000 * Math.min(base * .06, (part1 === 'open' ? .4 : .78) * (base / 30) ** .8 * Math.exp(.45 * (Math.random() + Math.random() + Math.random() - 1.5) * 1.6)));

  // ---------- where the positions come from ----------
  let Q = []; const src = {};
  async function source() {
    const id = myId(), games = id ? await Promise.race([loadGames(id).catch(() => []), new Promise(r => setTimeout(r, 4000, []))]) : []; if (cx.dead) return; const L0 = games.filter(x => fits(x, base)); if (L0.length >= 10) { await gauge(P, L0, base); R = await loadRace(); }
    if (part === 'mid') { // half of them are moments from your own games where you froze
      const D = await load('mid'), byId = new Map(games.map(g => [String(g.id), g])), own = freezes(games, base).filter(f => { const s = R.seen[f.gid + ':' + f.ply]; return !s || s.due < Date.now(); }).slice(0, 24); src.next = () => { const mineToo = own.length && Q.n % 2 === 0; Q.n++;
        if (mineToo) { const f = own.splice(Math.floor(Math.random() * Math.min(6, own.length)), 1)[0], g = byId.get(f.gid), c = new Chess(); for (const s of g.san.slice(0, f.ply - 1)) c.move(s); const pf = c.fen(), u = U(c.move(g.san[f.ply - 1])); return { pf, u, key: f.gid + ':' + f.ply, was: f.t, text: `Your game against ${f.opp}. You took ${f.t.toFixed(1)}s here.` }; }
        const [pf, u, t] = D[Math.floor(Math.random() * D.length)]; return { pf: pf + ' 0 1', u, text: t >= 1.5 ? `A real game. The player took ${t.toFixed(1)}s here.` : '' }; }; Q.n = 0; }
    if (part === 'open') { const side1 = s => repertoire(games, base, s); src.rep = { w: side1('w'), b: side1('b') }; }
    if (part === 'ans') { const D = await load('ans'), back = Object.keys(R.seen).filter(k => k.startsWith('a') && R.seen[k].box === 0).map(k => +k.slice(1)).filter(i => D[i]); src.next = () => { const i = back.length && Math.random() < .4 ? back.splice(Math.floor(Math.random() * back.length), 1)[0] : Math.floor(Math.random() * D.length); return { i, d: D[i] }; }; }
    if (!timed) { const D = await load(part), bag = shuffle(D.map((_, i) => i)); src.next = () => { const [pf, u, T, O] = D[bag.pop() ?? 0]; return { pf: pf + ' 0 1', u, T, O }; };
      if (part === 'won') { // every other one is a game of yours: won on the board, lost on the clock
        const byId = new Map(games.map(g => [String(g.id), g])), own = shuffle(thrown(games, base).filter(f => { const s = R.seen['w' + f.gid]; return !s || s.due < Date.now(); })), any = src.next; Q.n = 0;
        src.next = () => { if (!own.length || Q.n++ % 2) return any(); const f = own.pop(), c = new Chess(); for (const s of byId.get(f.gid).san.slice(0, f.ply - 1)) c.move(s); const pf = c.fen(); return { pf, u: U(c.move(byId.get(f.gid).san[f.ply - 1])), T: f.T, O: f.O, key: 'w' + f.gid, text: `Your game against ${f.opp}. You lost this one on time.` }; }; } }
  }
  const lay = async (g, p, ms) => { ch = new Chess(p.pf); side = ch.turn() === 'w' ? 'b' : 'w'; last = null; show({ movable: none }); from.textContent = p.text || ''; await wait(ms, g); const hist = [ch.fen()]; last = mv(ch, p.u); hist.push(ch.fen()); moveSound(last); return hist; };
  const mark = (key, ok) => { const s = R.seen[key] ||= { box: 0 }; s.box = ok ? s.box + 1 : 0; s.due = Date.now() + (ok ? GAPS[Math.min(3, s.box - 1)] * DAY : 6 * 36e5); };

  const PLAY = {
    async mid(g) { while (log.length < N) { const p = src.next(), at = log.length, hist = await lay(g, p, 1500); await stretch(g, { n: Math.min(6, N - log.length), from: p, hist }); const a = log[at]; if (p.key && a) mark(p.key, a.t < p.was * .6 && a.t < base * .05 && !a.lost); await wait(420, g); } },
    async open(g) {
      const slow = s => { const B = src.rep[s].B; let a = 0, n = 0; for (const e of B.values()) if (e.tn > 2) { a += e.t; n += e.tn; } return n ? a / n : 0; }, order = slow('b') > slow('w') ? ['b', 'w'] : ['w', 'b'];
      for (const s of order) { const B = src.rep[s].B, seq = [], book = [], S = fresh(); ch = new Chess(); side = s; last = null; from.textContent = src.rep[s].n >= 20 ? `Their moves are the ones your opponents play, from ${src.rep[s].n} of your games.` : ''; const hist = [ch.fen()], sync = () => { while (seq.length < book.length) { const c = seq.length & 1 ? -1 : 1, v = ch.history()[seq.length]; sanStep(S, v, c); seq.push(1); } };
        const pick = async () => { sync(); const c = seq.length & 1 ? -1 : 1, e = B.get(posKey(S, c)); if (e && e.n >= 2) { // more often into the lines where you stop to think
            const legal = new Set(ch.moves({ verbose: true }).map(U)), W = Object.entries(e.m).filter(([u]) => legal.has(u)).map(([u, n]) => { const s2 = S.slice(); const m = ch.move({ from: u.slice(0, 2), to: u.slice(2, 4), promotion: u[4] }); sanStep(s2, m.san, c); ch.undo(); const f = B.get(posKey(s2, -c)), t = f && f.tn > 1 ? f.t / f.tn : .5; return [u, Math.sqrt(n) * (.4 + Math.min(3, t / (base * .017)))]; }), z = W.reduce((a, x) => a + x[1], 0); let x = Math.random() * z; for (const [u, w] of W) if ((x -= w) <= 0) return u; }
          const b = book.length < 12 ? await bookMove(book, 14) : null; if (b) { try { const m = mv(ch, b); ch.undo(); if (m) return U(m); } catch (e2) { /* transposed */ } } return reply(hist, [base * .9, base * .9]); };
        show({ movable: none }); await wait(s === 'b' || log.length ? 700 : 300, g); if (s === 'b') { const u = await pick(); last = mv(ch, u); book.push(u); hist.push(ch.fen()); moveSound(last); } else tell('', 'Your first move starts the clock.');
        await stretch(g, { n: 8, from: { pick }, hist, book, white1: s === 'w' }); while (log.length % 8) log.push({ part, kind: 'open', t: 0, free: true }); draw(); await wait(500, g); } },
    async ans(g) { while (log.length < N) { const { i, d: [pf, u, oks, type] } = src.next(); await lay(g, { pf: pf + ' 0 1', u }, 1000); await one(g, { fen: ch.fen(), oks: oks.split(' '), type, i }); } },
  };
  // answers: one move, right or wrong at once
  async function one(g, { fen, oks, type, i }, again = false) {
    show(); const p = mine(g); if (!again) go1(type); else t0 = now(); const x = await p; const t = Math.min(base * .5, (now() - t0) / 1000); stop(); const u = oks.find(v => v.slice(0, 4) === x.o + x.d), pf = null; let m; try { m = mv(ch, u || x.o + x.d); } catch (e) { return one(g, { fen, oks, type, i }, again); } const back = last; last = m; moveSound(m); show({ movable: none });
    if (!again) { const rec = { part, kind: type, t, fen, u: U(m), san: m.san, i, oks, type, lead: back && U(back) }; put(rec); if (u) { blip(Math.min(12, log.length)); ring(cg, m.to); tell(); mark('a' + i, t < 2.5 * par); } else { const r = risk(fen, U(m)); lose(rec, Math.max(2, Math.min(5, r.mate ? 5 : r.lose)), r.mate ? `${m.san} allows mate.` : r.lose >= 2 && r.by ? `${m.san} loses the ${PN[r.by.captured]}.` : `${sanOf(fen, oks[0])} was better.`); arrow(oks[0], 'green'); mark('a' + i, false); await wait(900, g); } await wait(u ? 130 : 0, g); }
    return { ok: !!u, t };
  }
  // the moments that cost most come back once, before the result: right and quick this time
  async function again(g) {
    const bad = log.filter(m => !m.free && m.fen && (m.lost >= 1.3 || m.t > Math.max(ghostCost(m.kind) * 1.9, base * .04))).sort((a, b) => (b.lost || 0) * pawn(P, base, ghost) + b.t - (a.lost || 0) * pawn(P, base, ghost) - a.t).slice(0, 3); if (!bad.length) return 0;
    fuse.classList.add('off'); tell(bad.length === 1 ? 'One more look.' : `${bad.length} more looks.`, 'The moments that cost you most.'); await wait(1100, g); let done = 0;
    for (const m of bad) { for (let n = 0; n < 4; n++) { ch = new Chess(m.fen); side = ch.turn(); last = m.lead ? { from: m.lead.slice(0, 2), to: m.lead.slice(2, 4) } : null; from.textContent = m.lost ? `You played ${m.san}.` : `You took ${m.t.toFixed(1)}s.`; if (n > 1 && (m.oks || m.best)) show({ drawable: { autoShapes: [{ orig: (m.oks ? m.oks[0] : m.best).slice(0, 2), dest: (m.oks ? m.oks[0] : m.best).slice(2, 4), brush: 'green' }] } }); else show();
          tell('', m.lost ? 'Find something sound.' : 'Now at once.'); const p = mine(g); t0 = now(); const x = await p, t = (now() - t0) / 1000; let v; try { v = ch.move({ from: x.o, to: x.d, promotion: 'q' }); } catch (e) { continue; } last = v; moveSound(v); show({ movable: none }); const lost = m.oks ? !m.oks.some(o => o.slice(0, 4) === x.o + x.d) : (await judge({}, m.fen, U(v), v.san, Eng.go(m.fen, { nodes: 30000 })).catch(() => 0)) > 0; guard(g);
          if (!lost && t < Math.max(1.4, base * .05)) { ring(cg, v.to); blip(4 + done); tell(`${t.toFixed(1)}s.`, m.lost ? 'Fixed.' : `It was ${m.t.toFixed(1)}s.`, 'good'); done++; await wait(700, g); break; }
          play('error'); jolt(wrap, .7); tell(lost ? 'No.' : 'Too slow.', lost ? 'Look again.' : '', 'bad'); await wait(700, g); } }
    return done;
  }

  // ---------- played out: winning, and the last seconds ----------
  let clock = null, wins = 0;
  async function games(g) {
    clock = new Clock(cB, cT); cx.stop = () => clock.stop(); wins = 0;
    for (let i = 0; i < N; i++) {
      const { pf, u, T = 5, O = 5, key, text = '' } = src.next(), cell = sq.children[i]; cell.className = 'now'; clock.setup(T, O); ch = new Chess(pf); side = ch.turn() === 'w' ? 'b' : 'w'; last = null; from.textContent = text; show({ movable: none }); tell('', part === 'won' ? `Yours to win. ${T.toFixed(0)}s against ${O.toFixed(0)}s.` : ''); await wait(1500, g); const hist = [ch.fen()]; last = mv(ch, u); hist.push(ch.fen()); moveSound(last);
      const [s, why] = await playOut(g, hist); clock.stop(); wins += s; if (key) mark(key, s === 1); cell.className = s === 1 ? 'w' : s ? 'd' : 'l'; if (s === 1) { ring(cg, last.to); blip(3 + i * 2); } else { play('error'); jolt(wrap, .6); } tell(s === 1 ? 'Won.' : s ? 'Draw.' : 'Lost.', why, s === 1 ? 'good' : s ? '' : 'bad'); show({ movable: none }); await wait(1300, g);
    }
  }
  const armed = c => { const f = ch.fen().split(' ')[0]; return [...f].some(x => /[a-z]/i.test(x) && (x < 'a' ? 'w' : 'b') === c && !/k/i.test(x)); };
  async function playOut(g, hist) {
    let flagged = null; const flag = new Promise(r => { clock.onFlag = s => { flagged = s; r('flag'); }; }), over = () => { if (flagged) return flagged === 'me' ? (armed(side === 'w' ? 'b' : 'w') ? [0, part === 'won' ? 'Out of time, still winning.' : 'You ran out of time.'] : [.5, 'They had nothing left to mate with.']) : armed(side) ? [1, 'They ran out of time.'] : [.5, 'You had nothing left to mate with.']; if (ch.isCheckmate()) return ch.turn() === side ? [0, 'Mated.'] : [1, 'Mate.']; if (ch.isStalemate()) return [.5, 'Stalemate.']; return ch.isDraw() ? [.5, 'Drawn.'] : null; };
    for (let ply = 0; ply < 400; ply++) {
      show(); const p = mine(g); clock.start('me'); if (ply) cg.playPremove(); const x = await Promise.race([p, flag]); guard(g); if (x === 'flag') { onMove = null; cg.cancelPremove(); return over(); } const before = clock.left('me'); clock.stop(); if (x.pre) { clock.t.me = Math.max(.01, clock.t.me - .1); clock.draw(); }
      try { last = ch.move({ from: x.o, to: x.d, promotion: 'q' }); } catch (e) { ply--; continue; } hist.push(ch.fen()); moveSound(last); show(); let r = over(); if (r) return r;
      const T1 = clock.left('op'), ms = scrambleMs(P, ghost, T1), uT = reply(hist, [T1, before]); clock.start('op'); const u = await Promise.race([Promise.all([uT, new Promise(r1 => setTimeout(r1, ms))]).then(q => q[0]), flag]); guard(g); if (u === 'flag') return over(); clock.stop(); last = mv(ch, u); hist.push(ch.fen()); moveSound(last); r = over(); if (r) return r;
    } return [.5, 'Drawn.'];
  }

  // ---------- the set ----------
  async function start() {
    const g = ++gen; if (!ready4) return; stop(); if (clock) clock.stop(); live = false; onMove = null; cg.cancelPremove(); log = []; pace = spent = 0; L = levelOf(R, part, base); ghost = Math.max(600, Math.min(2800, L)); bars.replaceChildren(); [...sq.children].forEach(c => { c.className = ''; }); tell(); from.textContent = ''; fuse.className = 'fuse'; who.textContent = `Against ${timed ? 'the pace of' : 'the hands of'} a ${ghost}`; foe.textContent = `A ${ghost}`; draw(); cover.hidden = false; cover.replaceChildren(h('b', null, 'Ready')); if (Q.n != null) Q.n = 0;
    try { await wait(550, g); cover.hidden = true; live = true; play('start'); if (timed) { await PLAY[part](g); stop(); const fixed = await again(g); await finish(g, fixed); } else { await games(g); await finish(g); } } catch (e) { if (e !== Stop) { console.error(e); if (!cx.dead && g === gen) { cover.hidden = false; cover.replaceChildren(h('b', null, 'Something went wrong'), h('button', { class: 'button', onclick: start }, 'Try again')); } } }
  }
  async function finish(g, fixed = 0) {
    live = false; onMove = null; fuse.classList.add('off'); const M = log.filter(m => m.fen), ahead = pace - spent; await saveRace(R); const { was, now: r, best } = timed ? await saveSet(part, base, duel(ahead, M.length, base), ahead, M) : await saveSet(part, base, wins / N, wins); R = await loadRace(); markActivity('bullet').catch(() => {}); if (cx.dead || g !== gen) return;
    if (set) set.rank.fill(); else play((timed ? ahead > 0 : wins > N / 2) ? 'win' : 'draw'); const big = h('strong', { class: 'dl-r' }, '0'), lvl = h('b', { class: 'n' }, String(was)); if (timed) roll(big, Math.abs(ahead), { from: 0, ms: 600, text: x => (ahead >= 0 ? '+' : '−') + x.toFixed(1) }); else big.textContent = `${wins}/${N}`; setTimeout(() => roll(lvl, r, { from: was, ms: 700 }), 500);
    const t = M.reduce((a, m) => a + m.t, 0), n = M.filter(m => !m.free).length, lost = M.filter(m => m.lost).length;
    cover.hidden = false; cover.replaceChildren(big, h('span', { class: 'dl-u' }, timed ? `seconds ${ahead >= 0 ? 'ahead of' : 'behind'} a ${ghost}` : part === 'won' ? `won against a ${ghost}` : `outlasted a ${ghost}`), best ? h('b', { class: 'gold' }, 'New best') : '', h('div', { class: 'rc-lv' }, h('span', null, `Your ${STAGES[part].name.toLowerCase()} level`), lvl, h('em', { class: r >= was ? 'good' : 'bad' }, (r >= was ? '+' : '−') + Math.abs(r - was))),
      timed ? h('span', null, [`${(t / Math.max(1, n)).toFixed(2)}s a move`, lost ? `${lost} mistake${lost > 1 ? 's' : ''}` : 'no mistakes', fixed ? `${fixed} fixed` : ''].filter(Boolean).join(', ')) : '',
      h('div', { class: 'row' }, h('button', { class: 'button big' + (set ? ' button-empty' : ''), onclick: start }, 'Again'), set ? h('button', { class: 'button big', onclick: () => set.next() }, 'Next') : h('a', { class: 'button button-empty big', href: '/train' }, 'Done')));
  }
  const idle = () => { cover.hidden = false; cover.replaceChildren(h('b', null, STAGES[part].name), h('span', null, LINES[part]), h('button', { class: 'button big', onclick: start }, 'Start')); };
  cx.key = e => { if (e.ctrlKey || e.metaKey || (e.target.closest && e.target.closest('input, select, textarea'))) return; if (e.key === 'r' || e.key === 'R') { e.preventDefault(); start(); } else if (e.key === 'Escape') go('/train'); else if ((e.key === ' ' || e.key === 'Enter') && !live && !cover.hidden) { e.preventDefault(); const b = cover.querySelector('.row .button:last-child'); if (set && b) return b.click(); start(); } }; addEventListener('keydown', cx.key);
  cg.set({ fen: START, movable: none });
  try { [P, R] = await Promise.all([loadPace(), loadRace()]); if (timed) Eng.init(); Hype.load().catch(() => {}); await source(); } catch (e) { if (!cx.dead) cover.replaceChildren(h('b', null, e.message), h('button', { class: 'button', onclick: () => render(root, path, set) }, 'Try again')); return; } if (cx.dead) return;
  // the opponent has to be awake before a clock runs; the first visit downloads it
  let up = false; await Promise.race([Hype.load().then(() => { up = true; }, () => { up = true; }), new Promise(r => setTimeout(r, 300))]); if (!up && !cx.dead) { cover.replaceChildren(h('b', null, 'Waking your opponent…')); await Promise.race([Hype.load().catch(() => {}), new Promise(r => setTimeout(r, 15000))]); }
  if (cx.dead) return; ready4 = true; L = levelOf(R, part, base); ghost = L; who.textContent = `Against ${timed ? 'the pace of' : 'the hands of'} a ${L}`; foe.textContent = `A ${L}`; if (!timed) { cB.textContent = '0:05.0'; cT.textContent = '0:05.0'; } idle();
}
