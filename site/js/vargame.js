// Hypechess — a game in one of the modes with turns, on the page (AGPL-3.0-or-later)
// The referee (shared/table.js) says what happened, stage.js shows it, and this file joins them to your hand, your clock and your choices.
import { h, now, prefs } from './util.js';
import { icon } from './round.js';
import { col } from './board.js';
import { Stage, fen, anywhere, sign, badge } from './stage.js';
import { Pos, begin, hide, follow, sq, at, side, look, KINDS, N, B, R, K, J, CARDS, SECRET, WAKE } from './shared/variant.js';
import { SPY_MS, PICK_MS } from './shared/table.js';
import { play as sound, whoosh } from './sound.js';
import { calm } from './feel.js';
import { hindsight, hindText } from './hindsight.js';

const NAME = ['pawn', 'knight', 'bishop', 'rook', 'queen', 'king'], man = (c, k) => `<i class="hbp ${c}${k}"></i>`, BITS = [[N, 'N'], [K, 'K'], [R, 'R'], [B, 'B']];
const ART = { 'early-queens': ['P', man, 'Q'], 'poison': ['P', 'skull'], 'two-pawns': ['P', 'plus'], 'new-knight': ['N', 'plus'], 'second-life': ['K', 'heart'], 'deserter': ['p', 'turn'], 'knighted': ['P', man, 'N'], 'trade-up': ['B', man, 'R'], 'more-time': ['', 'time'] };
// the picture of a power: the piece it is about, and in its corner what it gets
export function art(id, c = 'w') {
  const x = CARDS[id], o = c === 'w' ? 'b' : 'w', e = h('span', { class: 'cd-a' }); if (x.g) { const [k, w] = x.g, b = BITS.find(q => q[0] === w); e.innerHTML = man(c, KINDS[k].toUpperCase()) + `<b>${b ? man(c, b[1]) : sign(w)}</b>`; if (w === J) e.classList.add('ghosty'); }
  else { const [k, s, z] = ART[id]; e.innerHTML = (k ? man(k === 'p' ? o : c, k.toUpperCase()) : '') + `<b class="${k ? '' : 'solo'} ${typeof s === 'string' ? 's-' + s : ''}">${s === man ? man(c, z) : sign(s)}</b>`; } return e;
}
export const card = (id, c, { i = null, on = null, cls = '' } = {}) => h(on ? 'button' : 'div', { class: 'cd ' + cls, type: on ? 'button' : null, onclick: on, title: on ? null : CARDS[id].text }, art(id, c), h('span', { class: 'cd-t' }, h('b', null, CARDS[id].name), h('small', null, CARDS[id].text)), i ? h('kbd', null, i) : null);

// the secret of a mode in words: the question before the game, what it can do, what it is called afterwards
const SAY = {
  'traitor': ['Which piece works for you?', 'One of their knights or bishops. From move six on it obeys you, once.', 'traitor'],
  'undercover-queen': ['Which pawn is secretly a queen?', 'Move it like a queen whenever you like. Until then it looks like a pawn.', 'secret queen'],
  'secret-king': ['Which piece is your second king?', 'A knight, a bishop or a rook. Lose it and you lose. They only see a normal piece.', 'second king'],
  'ghost': ['Which knight is invisible?', 'They only see where it jumped from. When it takes something, they can see it.', 'ghost'],
  'bomb': ['Which piece carries the bomb?', 'Whatever takes it is gone too. Even a king.', 'bomb'],
};
// what just happened, for whoever did it, for the other one, and for people who watch: [the band across the board, the line under it, good news?]
const NEWS = {
  spy: [['Your traitor strikes', '', true], ['Betrayed!', k => `Your ${k} worked for them`, false], ['The traitor strikes', '']], open: [['Surprise!', 'Your pawn was a queen', true], ['That was no pawn', 'It was their queen all along', false], ['That pawn was a queen', '']],
  queen: [['You found their queen', 'It looked like a pawn', true], ['They found your queen', 'And took it', false], ['That pawn was a queen', '']], show: [['Boo!', 'Your ghost strikes', true], ['The ghost!', k => 'It was there all along', false], ['The ghost strikes', '']],
  caught: [['Ghost caught', 'You ran into it', true], ['They caught your ghost', '', false], ['The ghost is caught', '']], boom: [['It was the bomb', '', false], ['Boom!', 'They took your bomb', true], ['Boom!', '']], king: [['You found their king', '', true], ['They found your king', '', false], ['It was a king', '']],
  poison: [['The pawn was poisoned', '', false], ['Your pawn was poisoned', '', true], ['The pawn was poisoned', '']],
};
const HOLDS = new Set(['spy', 'open', 'queen', 'show', 'caught', 'boom', 'king']); // the referee stops the clocks for these

export function varGame(ui, net, mode, { you, names }) {
  const { cg, clock } = ui, wrap = ui.boardEl.parentNode, veil = h('div', { class: 'vg-veil', hidden: true }), info = h('div', { class: 'vg-i' }); wrap.append(veil); clock.onFlag = null;
  const stage = Stage(cg), S = SECRET[mode]; let p = null, me = 0, watch = false, on = false, st = '', at0 = 0, last = null, base = 60, snaps = [], saw = [], raw = [], cards = { w: [], b: [] }, was = null, bottom = 'a', felt = false, seen = null, shown = -1e9;
  const hid = () => !!S && prefs.get('hideSecret', false); // somebody watches your screen: your secret is not shown on it
  const cover = (cls, ...k) => { veil.hidden = !k.length; veil.className = 'vg-veil ' + cls; veil.replaceChildren(...k.filter(Boolean)); }, mine = () => p && p.t === me, live = () => st === 'play' || st === 'hold', foe = () => names()[bottom === 'a' ? 'b' : 'a'] || 'Computer';
  ui.side.insertBefore(info, ui.post);

  // ---------- drawing ----------
  const dests = () => { const M = new Map(); for (const m of p.gen()) { const a = at(m & 63), L = M.get(a); if (L) L.push(at(m >> 6 & 63)); else M.set(a, [at(m >> 6 & 63)]); } return M; };
  // a king somebody could take right now glows: yours, or theirs when it is your move
  function glow() { if (p.win >= 0) return false; const a = p.kings[me], b = p.kings[1 - me]; if (felt || (a >= 0 && p.attacked(a, 1 - me))) return col(me ? 'b' : 'w'); if (mine() && b >= 0 && p.gen([], true).some(m => (m >> 6 & 63) === b)) return col(me ? 'w' : 'b'); return false; }
  function marks() { const M = new Map(), k = p.crown && !watch ? p.spy[me] : -1; if (live() && !hid() && k >= 0 && p.win < 0 && p.attacked(k, 1 - me)) M.set(at(k), 'check'); if (seen != null && p.b[seen] > 0) { const L = []; p.from(seen, p.b[seen], side(p.b[seen]), L, false); for (const m of L) M.set(at(m >> 6 & 63), 'peek'); } return M; }
  function draw(l = last) {
    last = l; if (!p || !ui.live) return; const go = on && st === 'play' && p.win < 0, L = go && mine() ? dests() : new Map(), spy = p.traitor ? p.spy[me] : -1;
    cg.set({ fen: fen(p), turnColor: p.t ? 'black' : 'white', lastMove: l || undefined, check: live() ? glow() : false, ...(st === 'spy' ? {} : { highlight: { custom: marks() } }), movable: { free: false, color: on ? col(me ? 'b' : 'w') : undefined, dests: L, extra: spy >= 0 && p.n >= WAKE ? new Set([at(spy)]) : null, events: { after: mv } }, premovable: { enabled: live(), showDests: true, ahead: s => anywhere(p, sq(s)) } }); stage.dress(p, { me: watch || hid() ? -1 : me, all: st === 'over' });
  }
  function side1() { // what the mode wants you to know, beside the board and beside your clock
    const o = bottom === 'a' ? 'b' : 'a', L = []; if (mode === 'powers') { for (const [t, s] of [[me, bottom], [1 - me, o]]) { const c = t ? 'b' : 'w', ids = cards[c]; L.push(h('div', { class: 'vg-pw' }, h('h3', null, watch ? names()[s] : s === bottom ? 'You' : 'They'), ids.length ? h('div', { class: 'cd-l' }, ...ids.map(id => h('div', { class: 'cd sm', title: CARDS[id].text }, art(id, c), h('b', null, CARDS[id].name)))) : h('p', { class: 'muted' }, 'No power yet'))); } const n = p ? 6 - Math.floor(p.n / 2) % 6 : 0; if (p && p.n < 48) chip.replaceChildren(h('span', null, 'Next power in ', h('b', { class: 'n' }, n))); else chip.replaceChildren(); }
    info.replaceChildren(...L); if (S && p && st !== 'over') { const s = p.spy[me], w = SAY[mode][2]; const eye = h('button', { class: 'vg-eye' + (hid() ? ' off' : ''), type: 'button', title: hid() ? 'Show it' : 'Hide it, if somebody watches your screen', 'aria-label': hid() ? 'Show my secret' : 'Hide my secret', onclick: () => { prefs.set('hideSecret', !hid()); draw(); side1(); } }, icon('eye')); chip.replaceChildren(watch || !live() ? '' : hid() ? h('span', { class: 'muted' }, `Your ${w} is hidden`) : s >= 0 ? secret(`Your ${w}: `, `${NAME[look(p.b[s])]} on ${at(s)}`, p.traitor && p.n < WAKE ? `, wakes in ${Math.ceil((WAKE - p.n) / 2)}` : '') : h('span', { class: 'muted' }, `Your ${w} is used or gone`), watch || !live() ? '' : eye); }
  }
  // after the game: the best chance each secret had. Press a line to see it on the board
  const arrow = (a, b) => cg.set({ drawable: { autoShapes: a == null ? [] : [{ orig: at(a), dest: at(b), brush: 'red' }] } });
  function looked() {
    if (!S || !was || watch || !snaps[0] || snaps[0].n !== 0) return; const L = hindsight(mode, snaps, ui.list.map(m => [sq(m.last[0]), sq(m.last[1])]), me, was); if (!L.length) return;
    ui.post.replaceChildren(h('section', { class: 'vg-hs' }, h('h2', null, 'What could have been'), ...L.map(x => { const [t, more] = hindText(mode, x); return h('button', { type: 'button', class: x.mine ? 'mine' : 'theirs', onclick: () => { ui.view(x.i); arrow(x.from, x.to); } }, h('i', { class: 'sec ' + mode }), h('span', null, t, more ? h('small', null, more) : ''), h('em', null, 'Show')); }))); ui.post.querySelectorAll('i.sec').forEach((e, i) => { e.innerHTML = badge(mode, L[i].mine ? me : 1 - me); });
  }
  const secret = (a, b, c = '') => { const e = h('span', { class: 'vg-sc' }, h('i', { class: 'sec ' + mode }), h('span', null, a, h('b', null, b), c)); e.firstChild.innerHTML = badge(mode, me); return e; };
  const chip = h('div', { class: 'vg-c' }); ui.root.querySelector('.r-bot').append(chip);
  const keys = e => { if (e.target.closest && e.target.closest('input, textarea') || e.ctrlKey || e.metaKey) return; if (st === 'pick' && '123'.includes(e.key)) { const b = veil.querySelectorAll('button.cd')[+e.key - 1]; if (b && !b.disabled) b.click(); } }; addEventListener('keydown', keys);
  // Level up, Powers: point at any piece that has learned something, and see where it can go
  const peek = e => { if (!p || (mode !== 'level-up' && mode !== 'powers') || e.buttons) return; const b = cg.el.getBoundingClientRect(), x = Math.floor((e.clientX - b.left) / b.width * 8), y = Math.floor((e.clientY - b.top) / b.height * 8), q = cg.orientation === 'black'; let i = x >= 0 && x < 8 && y >= 0 && y < 8 ? (q ? y : 7 - y) * 8 + (q ? 7 - x : x) : null; if (i != null) { const m = cg.man(at(i)); if (!(p.b[i] > 0) || side(p.b[i]) === me || !m || !m.querySelector('.wr')) i = null; } if (i !== seen) { seen = i; if (ui.live) cg.set({ highlight: { custom: marks() } }); } };
  cg.el.addEventListener('pointermove', peek); cg.el.addEventListener('pointerdown', e => { if (e.pointerType !== 'mouse') setTimeout(() => peek({ clientX: e.clientX, clientY: e.clientY, buttons: 0 }), 0); });

  // ---------- the clocks as the referee has them, plus the time that has passed since ----------
  function clocks(c, when) { if (!c) return; const a = me ? 'b' : 'w', o = me ? 'w' : 'b', gone = Math.max(0, Math.min(1500, Date.now() + net.off - when)) / 1000; clock.stop(); clock.t = { me: c[a] / 1000, op: c[o] / 1000 }; clock.t0me ||= base; if (st === 'play' && (on || watch)) { clock.start(mine() ? 'me' : 'op'); clock.since -= gone * 1000; } else clock.draw(); }

  // ---------- moves ----------
  function mv(o, d, meta) {
    const a = sq(o), b = sq(d), m = on && st === 'play' && mine() && p.win < 0 ? p.gen().find(x => (x & 63) === a && (x >> 6 & 63) === b) : null; if (m == null) return draw();
    const msg = { t: 'mv', m, n: p.n, ms: meta && meta.premove ? 0 : Math.round(now() - at0) }; clock.stop(); act(m, { show: p.ghost && p.spy[me] === a && p.b[b] > 0 }); net.send(msg, true); // sent last: in this tab the answer comes back at once
  }
  function act(m, x = {}) { felt = !!x.felt; seen = null; const r = stage.play(p, m, draw, x); snaps.push(p.save()); raw.push(m); saw[snaps.length - 2] = r.what || ''; ui.push(r.san, fen(p), r.last); say1(r, m); side1(); return r; }
  function say1(r, m) { // one line about what the rule just did
    const own = p.t !== me, n = NEWS[r.what]; if (n) { const [t, u, good = true] = n[watch ? 2 : own ? 0 : 1], sub = typeof u === 'function' ? u(NAME[r.piece] || 'piece') : u; if (HOLDS.has(r.what)) { shown = now(); stage.cinema(sq(r.last[1]), t, { good, sub }); } else stage.say(t, good); ui.notice(sub && /!$/.test(t) ? sub : t, good ? 'good' : 'bad'); } else if (r.what === 'blind') ui.notice(felt ? 'Their ghost is close: it can take your king' : `Their ghost jumped away from ${at(m & 63)}`, felt ? 'bad' : ''); else if (felt) ui.notice('Your king still feels their ghost', 'bad'); else ui.notice('');
  }
  // the referee knows more than I did when I moved: it was the bomb, or I ran into a ghost. The move is played again with that
  function again(m) { p.unmake(); snaps.pop(); raw.pop(); ui.reset(ui.start, ui.list.slice(0, -1)); follow(p, m); act(m.m, m); }

  // ---------- the modes with a secret: the choice before the game ----------
  function chooseSpy(until) {
    st = 'spy'; if (watch) return cover('mid', h('b', null, 'Both are choosing their secret')); const L = [...p.b.keys()].filter(i => p.b[i] > 0 && (side(p.b[i]) !== me) === !!S.theirs && S.kinds.includes(look(p.b[i]))), bar = h('i'), [ask, how, word] = SAY[mode]; let done = p.spy[me] >= 0;
    const show = () => cover('mid spyc', h('b', null, done ? (hid() ? 'Chosen' : `Your ${word}: the ${NAME[look(p.b[p.spy[me]])]} on ${at(p.spy[me])}`) : ask), done ? h('span', null, h('i', { class: 'wait-spin sm' }), `${foe()} is choosing`) : h('span', null, how), h('div', { class: 'vg-bar' }, bar));
    const mark = () => cg.set({ highlight: { custom: new Map(done ? [] : L.map(i => [at(i), 'pickme'])) }, events: { select: s => { const i = sq(s); if (done || st !== 'spy' || !L.includes(i)) return; done = true; hide(p, me, i); sound('confirm'); mark(); draw(); show(); side1(); net.send({ t: 'spy', at: i }, true); } } }); show(); mark(); run(bar, until, SPY_MS);
  }
  const run = (bar, until, all) => { const left = Math.max(0, until - Date.now() - net.off); if (bar.animate) bar.animate([{ transform: `scaleX(${Math.min(1, left / all)})` }, { transform: 'scaleX(0)' }], { duration: left, fill: 'forwards' }); };

  // ---------- Powers: three cards on the board ----------
  function choose(ids, until, picked = null) {
    st = 'pick'; clock.stop(); cg.cancelPremove(); draw(); const c = me ? 'b' : 'w', bar = h('i'), wait = h('span', { class: 'cd-w' }); if (watch) return cover('mid', h('b', null, 'Both are choosing a power'), h('div', { class: 'cd-r' }, ...ids.map(id => card(id, c))));
    const B1 = ids.map((id, i) => card(id, c, { i: i + 1, on: () => { if (st !== 'pick' || picked) return; picked = id; net.send({ t: 'pick', id }, true); sound('confirm'); if (st === 'pick') set(); } })), set = () => { B1.forEach((b, i) => { b.disabled = !!picked; b.classList.toggle('on', ids[i] === picked); b.classList.toggle('off', !!picked && ids[i] !== picked); }); wait.replaceChildren(picked ? h('i', { class: 'wait-spin sm' }) : '', picked ? `${foe()} is choosing` : ''); };
    cover('mid cards', h('b', null, 'Choose a power'), h('div', { class: 'cd-r' }, ...B1), h('div', { class: 'vg-bar' }, bar), wait); set(); run(bar, until, PICK_MS); whoosh(); if (!calm()) B1.forEach((b, i) => b.animate([{ opacity: 0, transform: 'translateY(26px) rotate(' + (i - 1) * 5 + 'deg)' }, { opacity: 1, transform: 'none' }], { duration: 260, delay: i * 55, fill: 'backwards', easing: 'cubic-bezier(.2,.9,.3,1.1)' }));
  }
  function dealt(m) {
    p = new Pos(m.p); cards = m.cards; st = 'show'; const c = me ? 'b' : 'w', o = me ? 'w' : 'b', a = m[c], b = m[o], one = (t, id, k) => h('div', null, h('span', null, t), card(id, k)); cover('mid show', h('div', { class: 'cd-2' }, one(watch ? names()[bottom] : 'You', a, c), one(foe(), b, o)));
    draw(); clocks(m.clk, m.now); side1(); const L = []; for (const [k, ch] of m.was) { const id = m[k], x = CARDS[id], t = k === 'b' ? 1 : 0; if (x.g) for (let i = 0; i < 64; i++) { if (p.b[i] > 0 && side(p.b[i]) === t && look(p.b[i]) === x.g[0]) L.push(i); } else if (/two-pawns|new-knight/.test(id)) stage.land(ch); else L.push(...ch); } setTimeout(() => { if (p) stage.shine([...new Set(L)]); }, 120);
  }

  function setup(V, w, wa, go) {
    bottom = w; watch = wa; me = V.col[w] === 'b' ? 1 : 0; ui.orient(V.col[w]); cover(''); ui.notice(''); ui.post.replaceChildren(); arrow(); last = null; felt = false; seen = null; snaps = []; saw = []; raw = []; cards = { w: [], b: [] }; const g = V.g; on = go && !wa; at0 = now(); clock.warned = false; cg.set({ highlight: { custom: new Map() }, events: { select: null } });
    if (!g) { p = new Pos(begin(mode)); st = ''; base = (V.opt && V.opt.base) || 60; ui.reset(fen(p), []); snaps = [p.save()]; clock.stop(); clock.t0me = base; clock.t = { me: base, op: base }; clock.draw(); draw(null); side1(); return; }
    p = new Pos(g.p); st = V.phase === 'over' ? 'over' : g.st; felt = !!g.felt; base = g.base / 1000; clock.t0me = base; cards = g.cards || cards; if (g.last != null) last = [at(g.last & 63), at(g.last >> 6 & 63)]; ui.reset(fen(p), []); snaps = [p.save()]; if (st === 'spy' && g.mine != null) hide(p, me, g.mine); draw(); clocks(g.clk, V.now); side1(); if (!go) return; if (st === 'spy') chooseSpy(g.until); else if (st === 'pick') choose(g.ids, g.until, g.mine);
  }
  return {
    ready: (V, w, wa) => setup({ ...V, g: null }, w, wa, false), begin: (V, w, wa) => setup(V, w, wa, V.phase === 'play'), resync: () => { arrow(); draw(); }, view: i => { const g = snaps[i]; if (g) stage.dress(new Pos(g), { me: watch || hid() ? -1 : me, all: st === 'over' }); arrow(); },
    hear(m) {
      if (!p) return; if (m.t === 'mv') {
        if (m.hold) st = 'hold'; if (m.n > p.n) { follow(p, m); act(m.m, m); at0 = now(); clocks(m.clk, m.now); if (on && st === 'play') cg.playPremove(); }
        else if (m.n === p.n) { if (m.bump || m.hit || m.king) again(m); else if (!!m.felt !== felt) { felt = !!m.felt; draw(); if (felt) ui.notice('Your king still feels their ghost', 'bad'); } clocks(m.clk, m.now); if (m.hold) draw(); } return;
      }
      if (m.t === 'deal') { clock.stop(); setTimeout(() => { if (p && st === 'pick') choose(m.ids, m.until); }, 420); st = 'pick'; draw(); return; } if (m.t === 'dealt') return dealt(m);
      if (m.t === 'go') { st = 'play'; cover(''); at0 = now(); clocks(m.clk, m.now); draw(); side1(); if (on && mine()) cg.playPremove(); }
    },
    over(m) {
      on = false; felt = false; seen = null; cg.cancelPremove(); cover(''); const g = m.g; st = 'over'; if (g) { was = g.spies; if (g.clk) { const a = me ? 'b' : 'w', o = me ? 'w' : 'b'; clock.stop(); clock.t = { me: g.clk[a] / 1000, op: g.clk[o] / 1000 }; clock.draw(); } if (g.p) p = new Pos(g.p); } draw(); side1();
      if (S && was && !watch) { const s = was[me ? 'w' : 'b']; if (s != null) chip.replaceChildren(secret(`Their ${SAY[mode][2]}${S.theirs ? ' was your ' : mode === 'bomb' ? ' was on the ' : ' was the '}`, `${NAME[look(new Pos(begin(mode)).b[s])]} from ${at(s)}`)); } else chip.replaceChildren(); looked();
    },
    film: () => ({ snaps, saw, raw, whole: snaps.length > 1 && snaps[0].n === 0 && raw.length === snaps.length - 1, spies: was || {}, moves: ui.list.map(m => [sq(m.last[0]), sq(m.last[1])]), hero: me ? 'b' : 'w' }),
    pause: () => Math.max(0, shown + 1250 - now()), kill() { on = false; clock.stop(); removeEventListener('keydown', keys); cg.el.removeEventListener('pointermove', peek); stage.kill(); p = null; },
  };
}
