// Hypechess — Traitor and Level up on the page (AGPL-3.0-or-later)
// The referee (shared/table.js) says what happened, stage.js shows it, and this file joins them to your hand, your clock and your choices.
// tell(what, more): whoever sits opposite you hears of everything that happens (talk.js)
import { h, now, prefs } from './util.js';
import { icon } from './round.js';
import { col } from './board.js';
import { Stage, fen, anywhere, badge, Sky } from './stage.js';
import { Pos, begin, hide, follow, sq, at, side, look, DAY, night, dusk, late, calm as peace, suspects, strikes, newDay, clear, accuse, CLEAN, ACCUSE, SECRET } from './shared/variant.js';
import { SPY_MS, AGAIN_MS } from './shared/table.js';
import { play as sound, note, heart } from './sound.js';
import { calm } from './feel.js';

const NAME = ['pawn', 'knight', 'bishop', 'rook', 'queen', 'king'], MANY = ['pawns', 'knights', 'bishops', 'rooks', 'queens', 'kings'], PRICE = [1, 3, 3, 5, 9, 99];
// what just happened: for whoever did it, for the other one, for people who watch → [the band across the board, the line under it, good news?]
const NEWS = { spy: [['Your traitor strikes', k => `Their ${k} is yours now`, true], ['Betrayed', k => `Your ${k} worked for them`, false], ['The traitor strikes', '']] };

export function varGame(ui, net, mode, { you, names, tell = () => {} }) {
  const { cg, clock } = ui, T = mode === 'traitor', wrap = ui.boardEl.parentNode, veil = h('div', { class: 'vg-veil', hidden: true }), sky = T ? Sky() : null; wrap.append(veil); if (sky) wrap.before(sky.el); clock.onFlag = null;
  const stage = Stage(cg); let p = null, me = 0, watch = false, on = false, st = '', at0 = 0, last = null, base = 60, snaps = [], saw = [], raw = [], bottom = 'a', seen = null, shown = -1e9, aim = false, blamed = [-1, -1], days = [], busy = 0, dark = null;
  const hid = () => T && prefs.get('hideSecret', false); // somebody watches your screen: your secret is not shown on it
  const cover = (cls, ...k) => { veil.hidden = !k.length; veil.className = 'vg-veil ' + cls; veil.replaceChildren(...k.filter(Boolean)); }, mine = () => p && p.t === me, live = () => st === 'play' || st === 'hold', foe = () => names()[bottom === 'a' ? 'b' : 'a'] || 'Computer', keep = () => { if (snaps.length) snaps[snaps.length - 1] = p.save(); };

  // ---------- drawing ----------
  const dests = () => { const M = new Map(); for (const m of p.gen()) { const a = at(m & 63), L = M.get(a); if (L) L.push(at(m >> 6 & 63)); else M.set(a, [at(m >> 6 & 63)]); } return M; };
  // a king somebody could take right now glows: yours, or theirs when it is your move
  function glow() { if (p.win >= 0) return false; const a = p.kings[me], b = p.kings[1 - me]; if (a >= 0 && p.attacked(a, 1 - me)) return col(me ? 'b' : 'w'); if (mine() && b >= 0 && p.gen([], true).some(m => (m >> 6 & 63) === b)) return col(me ? 'w' : 'b'); return false; }
  function marks() { const M = new Map(); if (aim) for (const i of suspects(p, me)) M.set(at(i), 'pickme'); if (seen != null && p.b[seen] > 0) { const L = []; p.from(seen, p.b[seen], side(p.b[seen]), L, false); for (const m of L) M.set(at(m >> 6 & 63), 'peek'); } return M; }
  // from the evening on: what one of your own could do to your queen or a rook of yours, if it is the one
  function fears() { if (!T || watch || !live() || !late(p) || p.fin[1 - me] || aim) return []; const L = []; for (const i of suspects(p, me)) for (const z of strikes(p, i)) if (look(p.b[z]) === 4 || (look(p.b[z]) === 3 && look(p.b[i]) !== 3)) L.push({ orig: at(i), dest: at(z), brush: 'fear' }); return L; }
  function draw(l = last) {
    last = l; if (!p || !ui.live) return; const go = on && st === 'play' && p.win < 0 && !aim, L = go && mine() ? dests() : new Map(), spy = T ? p.spy[me] : -1;
    cg.set({ fen: fen(p), turnColor: p.t ? 'black' : 'white', lastMove: l || undefined, check: live() ? glow() : false, ...(st === 'spy' ? {} : { highlight: { custom: marks() } }), movable: { free: false, color: on && !aim ? col(me ? 'b' : 'w') : undefined, dests: L, extra: spy >= 0 && night(p) ? new Set([at(spy)]) : null, events: { after: mv } }, premovable: { enabled: live() && !aim, showDests: true, ahead: s => anywhere(p, sq(s)) }, drawable: { autoShapes: fears() } });
    stage.dress(p, { me: watch || hid() ? -1 : me, all: st === 'over', eyes: watch ? -1 : me, live: live() }); if (!sky) return; const n = night(p) && st !== 'over'; sky.show(p, st === 'over'); ui.root.classList.toggle('night', n); document.body.classList.toggle('dark-out', n); if (dark !== n) { dark = n; } }

  // ---------- beside your clock: accuse one of your own ----------
  const mask = () => { const e = h('i', { class: 'acc-i' }); e.innerHTML = badge('traitor', 0); return e; }, chip = h('div', { class: 'vg-c' }), accB = h('button', { type: 'button', class: 'button acc-b', onclick: () => { aim = !aim; draw(); side1(); if (aim) note(0, { gain: .7 }); } }), eye = h('button', { type: 'button', class: 'vg-eye', onclick: () => { prefs.set('hideSecret', !hid()); draw(); side1(); } }, icon('eye')); ui.root.querySelector('.r-bot').append(chip);
  function side1() {
    if (!T || !p || watch) return chip.replaceChildren(); eye.classList.toggle('off', hid()); eye.title = hid() ? 'Show my traitor' : 'Hide my traitor, if somebody watches your screen'; eye.setAttribute('aria-label', eye.title); const L = suspects(p, me);
    if (st === 'over' || peace(p)) return chip.replaceChildren(); const can = on && st === 'play' && mine() && late(p) && blamed[me] !== p.d0 && L.length && p.win < 0; if (aim && !can) aim = false;
    const why = p.fin[1 - me] === 1 ? 'Theirs has struck' : p.fin[1 - me] === 2 ? 'You caught theirs' : p.fin[1 - me] === 3 ? 'They took their own' : p.fin[1 - me] === 4 ? 'They have none' : blamed[me] === p.d0 ? 'Accused tonight' : '';
    accB.disabled = !can; accB.className = 'button acc-b' + (aim ? ' on' : can ? ' ready' : ''); accB.replaceChildren(mask(), h('span', null, aim ? 'Who is it?' : why || (late(p) ? 'Accuse one of yours' : `${L.length} suspects`)), aim ? h('b', null, 'Cancel') : ''); accB.title = 'Point at one of your own. If it works for them, it is caught. If it is innocent, you lose it.'; chip.replaceChildren(live() || st === 'spy' ? accB : '', live() ? eye : '');
  }
  function point(s) { const i = sq(s); if (!aim || !suspects(p, me).includes(i)) { if (aim) { aim = false; draw(); side1(); } return; } aim = false; blamed[me] = p.d0; clock.stop(); net.send({ t: 'acc', at: i, n: p.n }, true); draw(); side1(); }
  const keys = e => { if (e.key === 'Escape' && aim) { aim = false; draw(); side1(); } }; addEventListener('keydown', keys);

  // Level up: point at any piece that has learned something, and see where it can go
  const peek = e => { if (!p || mode !== 'level-up' || e.buttons) return; const b = cg.el.getBoundingClientRect(), x = Math.floor((e.clientX - b.left) / b.width * 8), y = Math.floor((e.clientY - b.top) / b.height * 8), q = cg.orientation === 'black'; let i = x >= 0 && x < 8 && y >= 0 && y < 8 ? (q ? y : 7 - y) * 8 + (q ? 7 - x : x) : null; if (i != null) { const m = cg.man(at(i)); if (!(p.b[i] > 0) || side(p.b[i]) === me || !m || !m.querySelector('.wr')) i = null; } if (i !== seen) { seen = i; if (ui.live) cg.set({ highlight: { custom: marks() } }); } };
  cg.el.addEventListener('pointermove', peek); cg.el.addEventListener('pointerdown', e => { if (e.pointerType !== 'mouse') setTimeout(() => peek({ clientX: e.clientX, clientY: e.clientY, buttons: 0 }), 0); });

  // ---------- the clocks as the referee has them, plus the time that has passed since ----------
  function clocks(c, when) { if (!c) return; const a = me ? 'b' : 'w', o = me ? 'w' : 'b', gone = Math.max(0, Math.min(1500, Date.now() + net.off - when)) / 1000; clock.stop(); clock.t = { me: c[a] / 1000, op: c[o] / 1000 }; clock.t0me ||= base; if (st === 'play' && (on || watch)) { clock.start(mine() ? 'me' : 'op'); clock.since -= gone * 1000; } else clock.draw(); }

  // ---------- moves ----------
  function mv(o, d, meta) {
    const a = sq(o), b = sq(d), m = on && st === 'play' && mine() && p.win < 0 ? p.gen().find(x => (x & 63) === a && (x >> 6 & 63) === b) : null; if (m == null) return draw();
    const msg = { t: 'mv', m, n: p.n, ms: meta && meta.premove ? 0 : Math.round(now() - at0) }; clock.stop(); act(m); net.send(msg, true); // sent last: in this tab the answer comes back at once
  }
  function act(m) {
    seen = null; aim = false; const was = p.b[m >> 6 & 63], own = p.t === me, r = stage.play(p, m, draw); snaps.push(p.save()); raw.push(m); saw[snaps.length - 2] = r.what || ''; ui.push(r.san, fen(p), r.last);
    const n = NEWS[r.what]; if (n) { const [t, u, good = true] = n[watch ? 2 : own ? 0 : 1], sub = typeof u === 'function' ? u(NAME[r.piece]) : u; shown = now(); stage.cinema(sq(r.last[1]), t, { good, sub, storm: true }); ui.notice(sub, good ? 'good' : 'bad'); const D = days.at(-1); if (D) (own ? D.mine : D.theirs).took = NAME[look(was)]; } else ui.notice('');
    if (!watch) tell(r.what === 'spy' ? (own ? 'struck' : 'betrayed') : r.took ? (own ? 'took' : 'lost') : own ? 'moved' : 'answered', { k: r.what === 'spy' ? r.piece : r.took ? look(r.took) : null, took: r.took ? look(r.took) : null, to: r.last[1], level: r.level }); side1(); return r;
  }

  // ---------- a new traitor: at the start, and at every dawn ----------
  function choose(until, all) {
    st = 'spy'; if (watch) return cover('mid spyc', h('b', null, 'Both are picking a traitor')); const L = [...p.b.keys()].filter(i => p.b[i] > 0 && side(p.b[i]) !== me && SECRET.traitor.kinds.includes(look(p.b[i]))), bar = h('i'), none = p.fin[me] === 4, first = p.d0 === 0; let done = p.spy[me] >= 0 || none;
    const show = () => cover('mid spyc' + (first ? '' : ' again'), h('b', null, none ? 'Nobody left to pick' : done ? (hid() ? 'Picked' : `Your traitor: the ${NAME[look(p.b[p.spy[me]])]} on ${at(p.spy[me])}`) : first ? 'Who works for you?' : 'A new day. Who works for you now?'), done ? h('span', null, h('i', { class: 'wait-spin sm' }), `${foe()} is picking`) : h('span', null, first ? 'Pick one of their knights, bishops or rooks. At night it takes one of its own for you, once.' : 'Pick again: a knight, a bishop or a rook of theirs.'), h('div', { class: 'vg-bar' }, bar));
    const mark = () => cg.set({ highlight: { custom: new Map(done ? [] : L.map(i => [at(i), 'pickme'])) }, events: { select: s => { const i = sq(s); if (done || st !== 'spy' || !L.includes(i)) return; done = true; hide(p, me, i); keep(); sound('confirm'); mark(); draw(); show(); side1(); net.send({ t: 'spy', at: i }, true); } } }); show(); mark(); if (until) run(bar, until, all);
  }
  const run = (bar, until, all) => { const left = Math.max(0, until - Date.now() - net.off); if (bar.animate) bar.animate([{ transform: `scaleX(${Math.min(1, left / all)})` }, { transform: 'scaleX(0)' }], { duration: left, fill: 'forwards' }); };
  // the picking is over: from now on a click on the board is a move, or a finger pointed at somebody
  function picked(own) { if (own != null && p.spy[me] < 0) hide(p, me, own); keep(); const i = p.spy[me]; days.push({ i: snaps.length - 1, mine: { at: i, k: i < 0 ? -1 : look(p.b[i]) }, theirs: {} }); raw.push(null); cover(''); cg.set({ highlight: { custom: new Map() }, events: { select: s => { if (aim) point(s); } } }); }
  const close = () => { const D = days.at(-1); if (D && !D.done) { D.done = true; D.mine.how = p.fin[me]; D.theirs.how = p.fin[1 - me]; } };

  // ---------- somebody is accused: it goes dark around them, and then everybody knows ----------
  function trial(m) {
    const t = p.t, own = t === me && !watch, i = m.at, kind = look(p.b[i]), k = NAME[kind]; shown = now() + 1300; busy = now() + 1500; blamed[t] = p.d0; const was = fen(p); accuse(p, i, m.right); raw.push(ACCUSE << 12 | i << 6 | i); keep(); if (ui.list.length) ui.list.at(-1).fen = fen(p); else ui.start = fen(p);
    cg.set({ fen: was, highlight: { custom: new Map() }, movable: { color: undefined, dests: new Map() }, drawable: { autoShapes: [] } }); const good = own ? m.right : !m.right, who = watch ? 'The' : own ? 'Your' : 'Their';
    stage.trial(i, m.right, { good, title: m.right ? 'Traitor' : 'Innocent', sub: watch ? '' : m.right ? (own ? `Your ${k} is loyal again` : `They caught your traitor`) : own ? `You lose the ${k}` : `They lose the ${k}` }); ui.notice(watch ? `The ${k} is accused` : own ? `You accuse your ${k}` : `They accuse their ${k}`);
    setTimeout(() => { if (!p) return; if (st !== 'over') ui.notice(`${who} ${k}: ${m.right ? 'traitor' : 'innocent'}`, good ? 'good' : 'bad'); draw(); side1(); if (!watch) tell(own ? (m.right ? 'caughtme' : 'wrongyou') : m.right ? 'caughtyou' : 'wrongme', { k: kind }); }, calm() ? 200 : 1500);
  }

  function setup(V, w, wa, go) {
    bottom = w; watch = wa; me = V.col[w] === 'b' ? 1 : 0; ui.orient(V.col[w]); cover(''); ui.notice(''); ui.post.replaceChildren(); last = null; seen = null; aim = false; snaps = []; saw = []; raw = []; days = []; blamed = [-1, -1]; const g = V.g; on = go && !wa; at0 = now(); clock.warned = false; cg.set({ highlight: { custom: new Map() }, events: { select: null }, drawable: { autoShapes: [] } });
    if (!g) { p = new Pos(begin(mode, V.opt)); st = ''; base = (V.opt && V.opt.base) || 60; ui.reset(fen(p), []); snaps = [p.save()]; clock.stop(); clock.t0me = base; clock.t = { me: base, op: base }; clock.draw(); draw(null); side1(); return; }
    p = new Pos(g.p); st = V.phase === 'over' ? 'over' : g.st; base = g.base / 1000; clock.t0me = base; blamed = [...(g.blamed || blamed)]; if (g.last != null) last = [at(g.last & 63), at(g.last >> 6 & 63)]; ui.reset(fen(p), []); snaps = [p.save()]; if (g.mine != null && st === 'spy') hide(p, me, g.mine); draw(); clocks(g.clk, V.now); side1(); if (!go) return;
    if (st === 'spy') choose(g.until, p.d0 ? AGAIN_MS : SPY_MS); else if (T) picked(null);
  }
  return {
    ready: (V, w, wa) => setup({ ...V, g: null }, w, wa, false), begin: (V, w, wa) => setup(V, w, wa, V.phase === 'play'), resync: () => draw(), view: i => { const g = snaps[i]; if (!g) return; const q = new Pos(g); stage.dress(q, { me: watch || hid() ? -1 : me, all: st === 'over', eyes: -1 }); cg.set({ drawable: { autoShapes: [] } }); },
    hear(m) {
      if (!p) return;
      if (m.t === 'mv') {
        if (m.hold) st = 'hold'; if (m.n > p.n) { follow(p, m); const t = p.t; act(m.m); if (m.dead) { p.fin[t] = 3; ui.notice(t === me && !watch ? 'You took your own traitor' : 'They took their own traitor'); } at0 = now(); clocks(m.clk, m.now); } else if (m.n === p.n) { if (m.dead) { p.fin[1 - p.t] = 3; ui.notice(p.t !== me && !watch ? 'You took your own traitor' : ''); } clocks(m.clk, m.now); }
        if (m.ok != null && p.b[m.ok] > 0) { p.b[m.ok] |= CLEAN; const o = side(p.b[m.ok]), i = m.ok; const word = o === me ? `It talked: your ${NAME[look(p.b[i])]} on ${at(i)} is loyal` : `It talked: their ${NAME[look(p.b[i])]} on ${at(i)} is loyal, and they know it`, say = () => { if (!p || st === 'over') return; stage.talks(m.m >> 6 & 63, i, o === me); if (!watch) ui.notice(word, o === me ? 'good' : ''); }; draw(); if (m.spy) setTimeout(say, 1500); else say(); } keep(); if (st === 'hold') draw(); side1(); if (on && st === 'play' && mine()) cg.playPremove(); return;
      }
      if (m.t === 'dawn') { close(); newDay(p); for (const t of [0, 1]) if (m.none[t]) p.fin[t] = 4; keep(); clock.stop(); clocks(m.clk, m.now); aim = false; if (!m.until) { ui.notice('Too few pieces left to hide among. No more traitors.'); draw(); side1(); if (!watch) tell('peace'); return; } st = 'spy'; draw(); side1(); stage.sunrise(); if (!watch) tell('pick', { first: false }); return choose(m.until, AGAIN_MS); }
      if (m.t === 'day') { st = 'play'; picked(m.mine); at0 = now(); clocks(m.clk, m.now); draw(); side1(); if (on && mine()) cg.playPremove(); return; }
      if (m.t === 'eve') { st = 'hold'; const L = [0, 1].map(t => (m.no[t] ? clear(p, t, m.no[t]) : [])); keep(); clock.stop(); draw(); side1(); const k = m.no[me], o = p.fin[1 - me]; stage.evening(L.flat()); if (!watch) { stage.say(o ? 'Night is coming' : k ? `Your ${MANY[k]} are loyal` : 'Night is coming', true); ui.notice(o ? 'Night falls after the next move' : `Night falls after the next move. ${k ? `None of your ${MANY[k]} works for them.` : 'You know as much as you are going to.'}`); tell('eve', { ok: m.no[me], kinds: [...new Set(suspects(p, me).map(i => look(p.b[i])))] }); } return; }
      if (m.t === 'dusk') { st = 'hold'; clock.stop(); draw(); side1(); stage.nightfall(); const z = p.spy[me], T1 = z >= 0 ? strikes(p, z).map(i => p.b[i]).sort((a, b) => PRICE[look(b)] - PRICE[look(a)])[0] : 0; if (!watch) { ui.notice(z >= 0 && T1 ? `Your traitor is awake. It could take their ${NAME[look(T1)]}.` : z >= 0 ? 'Your traitor is awake, but nobody stands in its way yet.' : 'It is night'); tell('dusk'); } return; }
      if (m.t === 'acc') { st = 'hold'; clock.stop(); return trial(m); }
      if (m.t === 'go') { st = 'play'; at0 = now(); clocks(m.clk, m.now); const w = busy - now(); if (w > 0) setTimeout(() => { if (p) { draw(); side1(); } }, w); else { draw(); side1(); if (on && mine()) cg.playPremove(); } }
    },
    over(m) {
      on = false; seen = null; aim = false; cg.cancelPremove(); cover(''); const g = m.g; st = 'over'; if (T) close(); if (g) { if (g.clk) { const a = me ? 'b' : 'w', o = me ? 'w' : 'b'; clock.stop(); clock.t = { me: g.clk[a] / 1000, op: g.clk[o] / 1000 }; clock.draw(); } if (g.p) p = new Pos(g.p); }
      if (T && g && g.days) days.forEach((D, i) => { const x = g.days[i + g.days.length - days.length], z = x && x[me ? 'w' : 'b'], y = x && x[me ? 'b' : 'w'], s = snaps[D.i]; if (z != null && s) { D.theirs.at = z; D.theirs.k = look(s.b[z]); } if (y != null && s && D.mine.at < 0) { D.mine.at = y; D.mine.k = look(s.b[y]); } }); draw(); side1(); if (T && !watch && days.length) recap();
    },
    // for the end of the game: what each of the three goals needs to know
    facts: () => ({ caught: days.some(D => D.theirs.how === 2), big: days.some(D => D.mine.took === 'queen' || D.mine.took === 'rook'), queen: p && p.b.some(c => c > 0 && side(c) === me && look(c) === 4), moves: Math.ceil((snaps.length - 1) / 2), top: p ? Math.max(1, ...[...p.b].filter(c => c > 0 && side(c) === me).map(c => stage.level(p, c))) : 1 }),
    film: () => ({ snaps, saw, raw: raw.filter(x => x != null), days, whole: snaps.length > 1 && snaps[0].n === 0, spies: {}, moves: ui.list.map(m => [sq(m.last[0]), sq(m.last[1])]), hero: me ? 'b' : 'w' }),
    pause: () => Math.max(0, shown + 1250 - now()), kill() { on = false; clock.stop(); removeEventListener('keydown', keys); cg.el.removeEventListener('pointermove', peek); stage.kill(); if (sky) sky.el.remove(); document.body.classList.remove('dark-out'); ui.root.classList.remove('night'); p = null; },
  };
  // night by night: who it was, and what became of them. Press a line to see it on the board
  function recap() {
    const L = days.filter(D => D.theirs.k != null || D.mine.k >= 0); if (!L.length) return; const c = me ? 'b' : 'w', o = me ? 'w' : 'b';
    const one = (x, own) => { if (x.k == null || x.k < 0) return h('span', { class: 'nobody' }, 'nobody'); const good = x.how === 1 ? own : x.how === 2 ? !own : null, e = h('span', { class: good == null ? '' : good ? 'good' : 'bad' }, h('i', { class: `hbp ${own ? o : c}${'PNBRQK'[x.k]}` }), h('b', null, at(x.at)), x.how === 1 ? `took ${own ? 'their' : 'your'} ${x.took || 'piece'}` : x.how === 2 ? 'caught' : x.how === 3 ? 'taken' : 'slept'); return e; };
    ui.post.replaceChildren(h('section', { class: 'vg-hs nights' }, h('h2', null, h('span', null, 'Theirs was'), h('span', null, 'Yours was')), h('div', null, ...L.map((D, i) => h('button', { type: 'button', title: 'Show it on the board', onclick: () => { ui.view(D.i); const sh = []; for (const x of [D.theirs, D.mine]) if (x.at >= 0 && x.k >= 0) sh.push({ orig: at(x.at), brush: x === D.theirs ? 'red' : 'green' }); cg.set({ drawable: { autoShapes: sh } }); } }, h('em', { class: 'n' }, i + 1), one(D.theirs, false), one(D.mine, true))))));
  }
}
