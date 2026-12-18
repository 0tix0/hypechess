// hypechess — reflex drills built from your own analysed games (AGPL-3.0-or-later)
import { h, fx, now, shuffle, kv, toast, link, rnd, prefs, wp } from '../util.js';
import { S, key } from '../data.js';
import { pairs, empty, progressLine } from '../ctx.js';
import { Chess, hanging, destSafe, dests, TAG } from '../chesslib.js';
import { makeBoard, col } from '../board.js';
import { Eng } from '../engine.js';
import { play } from '../sound.js';

const MODES = [
  ['fix', 'Fix your blunders', 'Real positions where you blundered. Play the move you should have played: any good move counts, the engine checks it. Cards come back until they are automatic.'],
  ['recap', 'Recapture check', 'Your natural capture is shown. Safe, or does it walk into something? 1.5 seconds.'],
];
const KIND = { all: 'All blunders', hung: 'Hung a piece', missed: 'Missed a win (free piece, mate)', threat: 'Ignored their threat' };
const kindOf = t => t.includes('missedMate') || t.includes('missedCapture') ? 'missed' : t.includes('ignoredThreat') || t.includes('walkedIntoMate') || t.includes('fork') ? 'threat' : t.includes('movedIntoCapture') || t.includes('leftHanging') ? 'hung' : 'other';
let cg = null, timerRaf = 0;
async function bank() {
  const P = await pairs();
  const scan = [], safeB = [], recap = [], deck = [], fix = [];
  for (const [g, a] of P) for (const m of a.moves) {
    if (m.n < 4) continue;
    const ch = new Chess(m.fen); if (ch.inCheck()) continue;
    if (m.prevOpp && (m.loss >= 0.2 || (m.loss < 0.03 && Math.random() < 0.08))) {
      const hang = hanging(ch.board(), g.c);
      if (m.loss >= 0.2 && hang.length) scan.push({ g, m, hang });
      else if (m.loss < 0.03 && !hang.length) scan.push({ g, m, hang });
    }
    if (m.loss >= 0.2 && m.best && m.best !== m.uci) fix.push({ id: g.id + ':' + m.ply, fen: m.fen, best: m.best, played: m.uci, san: m.san, url: g.url, clk: m.myClk, before: m.before, after: m.after, tags: m.tags, kind: kindOf(m.tags), last: m.prevOpp && m.prevOpp.uci });
    if (m.loss >= 0.2 && m.tags.includes('movedIntoCapture')) safeB.push({ g, m });
    if (m.tags.includes('capture') || (m.loss < 0.03 && /x/.test(m.san))) {
      const bad = m.loss >= 0.2 && ['movedIntoCapture', 'leftHanging', 'fork', 'ignoredThreat', 'walkedIntoMate'].some(t => m.tags.includes(t));
      if (bad || (m.loss < 0.03 && /x/.test(m.san) && Math.random() < 0.35)) recap.push({ g, m, bad });
    }
    if (m.best && m.best !== m.uci && (m.tags.includes('missedMate') || (m.tags.includes('missedCapture') && m.loss >= 0.3))) deck.push({ id: g.id + ':' + m.ply, fen: m.fen, best: m.best, played: m.uci, san: m.san, gid: g.id, url: g.url, n: m.n, clk: m.myClk, before: m.before, after: m.after, mate: m.tags.includes('missedMate') });
  }
  const custom = await kv.get('custom:' + key(), []);
  return { scan, safe: safeB, recap, deck: [...custom, ...deck], fix: [...custom.map(c => ({ ...c, kind: c.mate ? 'missed' : 'missed', tags: [] })), ...fix] };
}
export async function render(root, mode = 'fix') {
  if (!MODES.some(m => m[0] === mode)) mode = 'fix';
  cancelAnimationFrame(timerRaf);
  const tabs = h('div', { class: 'tabs' }, ...MODES.map(([k, t]) => h('a', { href: '#/drills/' + k, class: k === mode ? 'active' : '' }, t)), h('a', { href: '#/convert/won' }, 'Convert wins'), h('a', { href: '#/convert/mates' }, 'Mate sprints'));
  const p = progressLine();
  root.replaceChildren(h('div', { class: 'page' }, tabs, h('div', { class: 'box' }, p)));
  const B = await bank();
  const boardEl = h('div', { class: 'cg-board-el' });
  const side = h('div', { class: 'box side drill-side' });
  root.replaceChildren(h('div', { class: 'page' }, tabs, h('div', { class: 'play-grid' }, h('div', { class: 'board-wrap' }, boardEl), side)));
  cg = makeBoard(boardEl, { viewOnly: false, movable: { color: undefined } });
  const info = MODES.find(x => x[0] === mode);
  const n = { fix: B.fix.length, recap: B.recap.length }[mode];
  if (!n) { side.replaceChildren(h('h2', null, info[1]), h('p', null, 'Not enough engine-analysed games yet. Open Overview: the newest games analyse automatically (about 3 seconds each). 30+ analysed games gives a good set.'), h('a', { class: 'button', href: '#/' }, 'Analyse games')); return; }
  side.replaceChildren(h('h2', null, info[1]), h('p', null, info[2]), h('p', { class: 'muted small' }, `${n} positions from your own games.`));
  ({ fix: runFix, recap: runRecap })[mode](side, B);
}
function flash(ok) { const el = document.querySelector('.board-wrap'); el.classList.remove('ok', 'bad'); void el.offsetWidth; el.classList.add(ok ? 'ok' : 'bad'); }
function timerBar(limit, onTimeout) { const bar = h('div', { class: 'tbar' }, h('i')); const t0 = now(); const loop = () => { const e = (now() - t0) / 1000; bar.firstChild.style.width = Math.min(100, (e / limit) * 100) + '%'; if (e >= limit) return onTimeout(); timerRaf = requestAnimationFrame(loop); }; cancelAnimationFrame(timerRaf); loop(); bar.elapsed = () => (now() - t0) / 1000; return bar; }
async function logRun(mode, acc, spd) { const k = `hist:${key()}:${mode}`; const l = await kv.get(k, []); l.push({ t: Date.now(), acc, spd }); await kv.set(k, l.slice(-200)); return l; }
function history(l) { const last = l.slice(-8); return h('div', { class: 'hist' }, h('p', { class: 'muted small' }, 'Your last rounds:'), h('div', { class: 'hist-row' }, ...last.map(x => h('span', { title: new Date(x.t).toLocaleString('en-GB') }, `${x.acc}%`, h('small', null, x.spd != null ? fx(x.spd, 2) + 's' : ''))))); }

// ---- generic round runner ----
function round(side, { title, items, limit, setup, judge, onEnd }) {
  let i = 0, res = [], busy = false, bar = null;
  const fb = h('p', { class: 'fb' }); const stats = h('div', { class: 'kpis small' }); const area = h('div', { class: 'drill-area' });
  const start = h('button', { class: 'button' }, 'Start 20');
  side.append(h('div', { class: 'row' }, start), area, fb, stats);
  const next = () => {
    if (i >= items.length) return finish();
    busy = false; fb.textContent = ''; fb.className = 'fb';
    const it = items[i]; area.replaceChildren(); setup(it, area, ans);
    if (limit) { bar = timerBar(limit, () => ans('timeout')); area.prepend(bar); } else bar = { elapsed: (() => { const t = now(); return () => (now() - t) / 1000; })() };
  };
  const ans = a => {
    if (busy) return; busy = true; cancelAnimationFrame(timerRaf);
    const it = items[i], e = bar.elapsed(); const [ok, msg] = judge(it, a, e);
    res.push({ ok, e }); flash(ok); fb.className = 'fb ' + (ok ? 'good' : 'bad'); fb.replaceChildren(...[].concat(msg));
    const acc = Math.round((100 * res.filter(r => r.ok).length) / res.length), spd = res.reduce((s, r) => s + r.e, 0) / res.length;
    stats.replaceChildren(kp('Accuracy', acc + '%'), kp('Avg time', fx(spd, 2) + 's'), kp('Position', `${i + 1}/${items.length}`));
    setTimeout(() => { i++; next(); }, ok ? 500 : 1700);
  };
  const finish = async () => {
    const acc = Math.round((100 * res.filter(r => r.ok).length) / res.length), spd = res.reduce((s, r) => s + r.e, 0) / res.length;
    const l = await logRun(title, acc, +spd.toFixed(2)); start.disabled = false; start.textContent = 'Another 20'; area.replaceChildren(history(l)); onEnd && onEnd(acc, spd);
  };
  start.onclick = () => { start.disabled = true; i = 0; res = []; items = shuffleItems(); next(); };
  const pool = items; const shuffleItems = () => shuffle(pool).slice(0, 20);
  kv.get(`hist:${key()}:${title}`, []).then(l => l.length && area.replaceChildren(history(l)));
}
const kp = (l, v) => h('div', { class: 'kpi' }, h('strong', null, v), h('span', null, l));

// ---- threat scan ----
function runScan(side, B) {
  round(side, { title: 'scan', items: B.scan, limit: 2,
    setup: (it, area, ans) => {
      const { m, g } = it; const lm = m.prevOpp.uci;
      cg.set({ fen: m.fen, orientation: col(g.c), turnColor: col(g.c), lastMove: [lm.slice(0, 2), lm.slice(2, 4)], movable: { color: undefined, dests: new Map() }, drawable: { autoShapes: [] }, events: { select: k => { const p = cg.state.pieces.get(k); if (p && p.color === col(g.c)) ans(k); } } });
      area.append(h('button', { class: 'button button-empty', onclick: () => ans(null) }, 'Nothing hangs (space)'));
      onSpace = () => ans(null);
    },
    judge: (it, a) => {
      const ok = a !== 'timeout' && (a === null ? !it.hang.length : it.hang.includes(a));
      cg.set({ drawable: { autoShapes: it.hang.map(s => ({ orig: s, brush: 'red' })) } });
      return [ok, ok ? 'Correct.' : (a === 'timeout' ? 'Too slow. ' : 'Missed. ') + (it.hang.length ? `Hanging: ${it.hang.join(', ')}. In the game you played ${it.m.san}.` : 'Nothing was hanging.')];
    } });
}
let onSpace = null;
addEventListener('keydown', e => { if (e.code === 'Space' && onSpace && location.hash.startsWith('#/drills/scan')) { e.preventDefault(); onSpace(); } });

// ---- safe squares ----
function runSafe(side, B) {
  round(side, { title: 'safe', items: B.safe, limit: 3,
    setup: (it, area, ans) => {
      const { m, g } = it; const from = m.uci.slice(0, 2);
      const ch = new Chess(m.fen); const d = new Map([[from, dests(ch).get(from) || []]]);
      cg.set({ fen: m.fen, orientation: col(g.c), turnColor: col(g.c), lastMove: m.prevOpp ? [m.prevOpp.uci.slice(0, 2), m.prevOpp.uci.slice(2, 4)] : undefined, check: false,
        movable: { color: col(g.c), dests: d, events: { after: (o, t) => ans(t) } }, premovable: { enabled: false }, drawable: { autoShapes: [{ orig: from, brush: 'blue' }] }, events: { select: undefined } });
      area.append(h('p', { class: 'muted' }, `Move the piece on ${from} somewhere safe.`));
    },
    judge: (it, a) => {
      const from = it.m.uci.slice(0, 2);
      const ok = a !== 'timeout' && destSafe(it.m.fen, from, a) === true;
      cg.set({ movable: { color: undefined, dests: new Map() }, drawable: { autoShapes: [{ orig: from, dest: it.m.uci.slice(2, 4), brush: 'red' }].concat(it.m.best ? [{ orig: it.m.best.slice(0, 2), dest: it.m.best.slice(2, 4), brush: 'green' }] : []) } });
      return [ok, ok ? 'Safe.' : (a === 'timeout' ? 'Too slow. ' : 'That square is attacked. ') + `In the game you played ${it.m.san} (red).`];
    } });
}

// ---- recapture check ----
function runRecap(side, B) {
  round(side, { title: 'recap', items: B.recap, limit: 1.5,
    setup: (it, area, ans) => {
      const { m, g } = it;
      cg.set({ fen: m.fen, orientation: col(g.c), turnColor: col(g.c), lastMove: m.prevOpp ? [m.prevOpp.uci.slice(0, 2), m.prevOpp.uci.slice(2, 4)] : undefined, movable: { color: undefined, dests: new Map() },
        drawable: { autoShapes: [{ orig: m.uci.slice(0, 2), dest: m.uci.slice(2, 4), brush: 'yellow' }] }, events: { select: undefined } });
      area.append(h('p', null, `Your capture: `, h('b', null, it.m.san)), h('div', { class: 'row' }, h('button', { class: 'button', onclick: () => ans('safe') }, 'Safe (S)'), h('button', { class: 'button button-red', onclick: () => ans('bad') }, 'Unsafe (U)')));
      onKey = k => k === 's' ? ans('safe') : k === 'u' ? ans('bad') : null;
    },
    judge: (it, a) => {
      const ok = a === (it.bad ? 'bad' : 'safe');
      const sh = [{ orig: it.m.uci.slice(0, 2), dest: it.m.uci.slice(2, 4), brush: it.bad ? 'red' : 'green' }]; if (it.bad && it.m.oppBest) sh.push({ orig: it.m.oppBest.slice(0, 2), dest: it.m.oppBest.slice(2, 4), brush: 'red' });
      cg.set({ drawable: { autoShapes: sh } });
      return [ok, (ok ? 'Right. ' : a === 'timeout' ? 'Too slow. ' : 'Wrong. ') + (it.bad ? `It was unsafe: ${it.m.tags.filter(t => t !== 'capture').map(t => TAG[t]).join(', ').toLowerCase() || 'it lost material'}.` : 'It was safe.')];
    } });
}
let onKey = null;
addEventListener('keydown', e => { if (onKey && location.hash.startsWith('#/drills/recap')) onKey(e.key.toLowerCase()); });

// ---- punish deck (Leitner spaced repetition) ----
const GAP = [0, 10 * 60e3, 24 * 3600e3, 3 * 24 * 3600e3, 7 * 24 * 3600e3, 21 * 24 * 3600e3];
async function runDeck(side, B) {
  const sk = 'deck:' + key();
  const st = await kv.get(sk, {});
  const due = c => { const x = st[c.id]; return !x || (x.box < 5 && x.due <= Date.now()); };
  const pick = () => { const d = B.deck.filter(due); return d.length ? d.sort((a, b) => ((st[a.id]?.box ?? -1) - (st[b.id]?.box ?? -1)))[Math.floor(Math.random() * Math.min(8, d.length))] : null; };
  const counts = h('p', { class: 'muted small' }); const fb = h('p', { class: 'fb' }); const ctl = h('div', { class: 'row' });
  const t = h('strong', { class: 'bigt' }, '0.0');
  side.append(counts, t, fb, ctl);
  const upd = () => { const ret = B.deck.filter(c => st[c.id]?.box >= 5).length; counts.textContent = `${B.deck.filter(due).length} due · ${ret} retired · ${B.deck.length} cards`; };
  let cur = null, t0 = 0, done = false;
  const next = () => {
    cur = pick(); upd(); fb.textContent = ''; fb.className = 'fb'; ctl.replaceChildren();
    if (!cur) { fb.textContent = 'Nothing due right now. Cards come back on schedule; analyse more games for new ones.'; return; }
    done = false; const ch = new Chess(cur.fen); const me = ch.turn();
    cg.set({ fen: cur.fen, orientation: col(me), turnColor: col(me), lastMove: undefined, check: ch.inCheck() ? col(me) : false, drawable: { autoShapes: [] }, premovable: { enabled: false },
      movable: { color: col(me), dests: dests(ch), events: { after: (o, d) => answer(o, d) } }, events: { select: undefined } });
    fb.textContent = cur.mate ? 'Mate available.' : 'Win material.';
    t0 = now(); const loop = () => { if (done) return; t.textContent = fx((now() - t0) / 1000, 1); timerRaf = requestAnimationFrame(loop); }; loop();
  };
  const answer = async (o, d) => {
    if (done) return; done = true; const e = (now() - t0) / 1000;
    const ch = new Chess(cur.fen); let mv = null; try { mv = ch.move({ from: o, to: d, promotion: 'q' }); } catch (x) {}
    let ok = o + d === cur.best.slice(0, 4) || (mv && cur.mate && ch.isCheckmate()) || (mv && !cur.mate && mv.captured && d === cur.best.slice(2, 4));
    const x = st[cur.id] || { box: 0, due: 0 };
    x.box = ok ? (e <= 2.5 ? Math.min(5, x.box + 1) : x.box) : 0; x.due = Date.now() + GAP[x.box]; st[cur.id] = x; await kv.set(sk, st);
    flash(ok); fb.className = 'fb ' + (ok ? 'good' : 'bad');
    cg.set({ movable: { color: undefined, dests: new Map() }, drawable: { autoShapes: [{ orig: cur.best.slice(0, 2), dest: cur.best.slice(2, 4), brush: 'green' }].concat(ok ? [] : [{ orig: o, dest: d, brush: 'red' }]) } });
    fb.replaceChildren(ok ? (e <= 2.5 ? `Correct in ${fx(e, 1)}s.` : `Correct but slow (${fx(e, 1)}s). Under 2.5s moves the card up.`) : 'Not it. Green is the move.', ' In the game you played ' + cur.san + '. ', link(cur.url, 'Open game'));
    ctl.replaceChildren(h('button', { class: 'button', onclick: next }, 'Next (space)')); upd();
  };
  onSpaceDeck = () => done && next();
  next();
}
let onSpaceDeck = null;
addEventListener('keydown', e => { if (e.code === 'Space' && onSpaceDeck && location.hash.startsWith('#/drills/deck')) { e.preventDefault(); onSpaceDeck(); } });

// ---- fix your blunders: play a real move, the engine judges it, Leitner spaced repetition ----
const toWp = r => { const t = r && r.top; if (!t) return null; return t.mate != null ? (t.mate > 0 ? 1 : 0) : wp(t.cp); };
let onSpaceFix = null;
addEventListener('keydown', e => { if (e.code === 'Space' && onSpaceFix && location.hash.startsWith('#/drills')) { e.preventDefault(); onSpaceFix(); } });
async function runFix(side, B) {
  Eng.init();
  const sk = 'fix:' + key(); const st = await kv.get(sk, {});
  const kind = h('select', { class: 'select' }, ...Object.entries(KIND).map(([v, t]) => h('option', { value: v }, `${t} (${v === 'all' ? B.fix.length : B.fix.filter(c => c.kind === v).length})`)));
  kind.value = prefs.get('fixKind', 'all'); kind.onchange = () => { prefs.set('fixKind', kind.value); next(); };
  const counts = h('p', { class: 'muted small' }); const fb = h('div', { class: 'fb' }); const ctl = h('div', { class: 'row' });
  const t = h('strong', { class: 'bigt' }, '0.0'); const ctx = h('p', { class: 'muted small' });
  side.append(h('div', { class: 'row' }, kind), counts, h('div', { class: 'row' }, t, h('span', { class: 'muted small' }, 'seconds · under 3s moves the card up')), ctx, fb, ctl);
  const pool = () => B.fix.filter(c => kind.value === 'all' || c.kind === kind.value);
  const due = c => { const x = st[c.id]; return !x || (x.box < 5 && x.due <= Date.now()); };
  const upd = () => { const P = pool(); counts.textContent = `${P.filter(due).length} due · ${P.filter(c => st[c.id]?.box >= 5).length} mastered · ${P.length} positions`; };
  let cur = null, t0 = 0, done = true, bestP = null;
  const next = () => {
    const d = pool().filter(due); upd(); fb.replaceChildren(); fb.className = 'fb'; ctl.replaceChildren();
    if (!d.length) { cur = null; fb.textContent = 'Nothing due in this set. Cards come back on a schedule (10 min, 1 day, 3 days, 1 week, 3 weeks). Analyse more games for new ones.'; return; }
    d.sort((a, b) => (st[a.id]?.box ?? -1) - (st[b.id]?.box ?? -1));
    cur = d[Math.floor(Math.random() * Math.min(10, d.length))]; done = false;
    ctl.replaceChildren(h('button', { class: 'button button-empty', onclick: () => { done = true; next(); } }, 'Skip'), h('button', { class: 'button button-empty', onclick: () => { if (done) return; done = true; const c = cur; cg.set({ movable: { color: undefined, dests: new Map() }, drawable: { autoShapes: [{ orig: c.best.slice(0, 2), dest: c.best.slice(2, 4), brush: 'green' }] } }); fb.className = 'fb'; fb.textContent = 'Green is the move. The card stays due.'; ctl.replaceChildren(h('button', { class: 'button', onclick: next }, 'Next (space)'), h('button', { class: 'button button-empty', onclick: retry }, 'Try it')); } }, 'Show answer'));
    const ch = new Chess(cur.fen); const me = ch.turn();
    bestP = Eng.go(cur.fen, { nodes: 80000 }); window.__hcFix = cur;
    cg.set({ fen: cur.fen, orientation: col(me), turnColor: col(me), lastMove: cur.last ? [cur.last.slice(0, 2), cur.last.slice(2, 4)] : undefined, check: ch.inCheck() ? col(me) : false,
      drawable: { autoShapes: [] }, premovable: { enabled: false }, movable: { color: col(me), dests: dests(ch), events: { after: (o, dd) => answer(o, dd) } }, events: { select: undefined } });
    ctx.replaceChildren(`${me === 'w' ? 'White' : 'Black'} to move. In the real game you had ${cur.clk != null ? fx(cur.clk, 1) + 's' : '?'} on the clock and were ${Math.round((cur.before ?? 0.5) * 100)}% winning.`);
    t0 = now(); const loop = () => { if (done) return; t.textContent = fx((now() - t0) / 1000, 1); timerRaf = requestAnimationFrame(loop); }; loop();
  };
  const answer = async (o, d) => {
    if (done || !cur) return; done = true; const e = (now() - t0) / 1000; const c = cur;
    const ch = new Chess(c.fen); let mv = null; try { mv = ch.move({ from: o, to: d, promotion: 'q' }); } catch (x) {}
    if (!mv) { done = false; return; }
    play(mv.captured ? 'capture' : 'move');
    cg.set({ movable: { color: undefined, dests: new Map() } });
    fb.className = 'fb'; fb.textContent = 'Checking…';
    const uci = o + d; let ok = uci === c.best.slice(0, 4) || ch.isCheckmate(), mine = null, best = null;
    if (!ok) {
      const [rb, ra] = await Promise.all([bestP, Eng.go(ch.fen(), { nodes: 80000 })]);
      best = toWp(rb); const after = toWp(ra); mine = after == null ? null : 1 - after;
      if (best != null && mine != null) ok = mine >= best - 0.07 || (best >= 0.9 && mine >= 0.85);
    }
    if (cur !== c) return;
    const x = st[c.id] || { box: 0, due: 0 };
    x.box = ok ? (e <= 3 ? Math.min(5, x.box + 1) : x.box) : 0; x.due = Date.now() + GAP[x.box]; st[c.id] = x; await kv.set(sk, st);
    flash(ok); play(ok ? 'notify' : 'error'); fb.className = 'fb ' + (ok ? 'good' : 'bad');
    const sh = [{ orig: c.best.slice(0, 2), dest: c.best.slice(2, 4), brush: 'green' }, { orig: c.played.slice(0, 2), dest: c.played.slice(2, 4), brush: 'red' }];
    if (uci !== c.best.slice(0, 4)) sh.push({ orig: o, dest: d, brush: ok ? 'blue' : 'yellow' });
    cg.set({ drawable: { autoShapes: sh } });
    const why = (c.tags || []).filter(t => !['premove', 'under5', 'capture'].includes(t)).map(t => TAG[t]).join('; ');
    const bestSan = (() => { try { return new Chess(c.fen).move({ from: c.best.slice(0, 2), to: c.best.slice(2, 4), promotion: c.best[4] || 'q' }).san; } catch (x) { return c.best; } })();
    fb.replaceChildren(
      h('p', null, h('b', null, ok ? (uci === c.best.slice(0, 4) ? 'Best move. ' : 'Good move. ') : 'Not good enough. '), ok ? (e <= 3 ? `${fx(e, 1)}s, card moves up.` : `${fx(e, 1)}s: right, but under 3s is the goal in bullet.`) : `Your move keeps ${Math.round((mine ?? 0) * 100)}% vs ${Math.round((best ?? 1) * 100)}% for the best.`),
      h('p', null, `Best: ${bestSan} (green). In the game you played ${c.san} (red)${why ? ': ' + why.toLowerCase() : ''}.`),
      h('p', { class: 'muted small' }, c.url ? link(c.url, 'Open the game') : ''));
    ctl.replaceChildren(h('button', { class: 'button', onclick: next }, 'Next (space)'), h('button', { class: 'button button-empty', onclick: retry }, 'Try again'));
    upd();
  };
  const retry = () => { if (!cur) return; const c = cur; done = false; fb.replaceChildren(); ctl.replaceChildren(); const ch = new Chess(c.fen); cg.set({ fen: c.fen, drawable: { autoShapes: [] }, movable: { color: col(ch.turn()), dests: dests(ch) } }); bestP = Eng.go(c.fen, { nodes: 80000 }); t0 = now(); const loop = () => { if (done) return; t.textContent = fx((now() - t0) / 1000, 1); timerRaf = requestAnimationFrame(loop); }; loop(); };
  onSpaceFix = () => done && cur && next();
  next();
}
