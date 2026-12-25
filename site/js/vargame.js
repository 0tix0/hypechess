// Hypechess — a game in one of the modes with turns, on the page (AGPL-3.0-or-later)
// The referee (shared/table.js) says what happened, stage.js shows it, and this file joins them to your hand, your clock and your choices.
import { h, now, toast } from './util.js';
import { col } from './board.js';
import { Stage, fen, anywhere, sign } from './stage.js';
import { Pos, begin, sq, at, side, look, KINDS, N, B, R, K, J, CARDS, FALLS, NOS, SPIES, WAKE } from './shared/variant.js';
import { SPY_MS, PICK_MS } from './shared/table.js';
import { play as sound, coins, note, crack, whoosh } from './sound.js';
import { calm, Rank } from './feel.js';

const NAME = ['pawn', 'knight', 'bishop', 'rook', 'queen', 'king'], man = (c, k) => `<i class="hbp ${c}${k}"></i>`, BITS = [[N, 'N'], [K, 'K'], [R, 'R'], [B, 'B']];
const ART = { 'early-queens': ['P', man, 'Q'], 'poison': ['P', 'skull'], 'two-pawns': ['P', 'plus'], 'new-knight': ['N', 'plus'], 'second-life': ['K', 'heart'], 'deserter': ['p', 'turn'], 'knighted': ['P', man, 'N'], 'trade-up': ['B', man, 'R'], 'more-time': ['', 'time'] };
// the picture of a power: the piece it is about, and in its corner what it gets
export function art(id, c = 'w') {
  const x = CARDS[id], o = c === 'w' ? 'b' : 'w', e = h('span', { class: 'cd-a' }); if (x.g) { const [k, w] = x.g, b = BITS.find(q => q[0] === w); e.innerHTML = man(c, KINDS[k].toUpperCase()) + `<b>${b ? man(c, b[1]) : sign(w)}</b>`; if (w === J) e.classList.add('ghosty'); }
  else { const [k, s, z] = ART[id]; e.innerHTML = (k ? man(k === 'p' ? o : c, k.toUpperCase()) : '') + `<b class="${k ? '' : 'solo'} ${typeof s === 'string' ? 's-' + s : ''}">${s === man ? man(c, z) : sign(s)}</b>`; } return e;
}
export const card = (id, c, { i = null, on = null, cls = '' } = {}) => h(on ? 'button' : 'div', { class: 'cd ' + cls, type: on ? 'button' : null, onclick: on, title: on ? null : CARDS[id].text }, art(id, c), h('span', { class: 'cd-t' }, h('b', null, CARDS[id].name), h('small', null, CARDS[id].text)), i ? h('kbd', null, i) : null);

export function varGame(ui, net, mode, { you, names }) {
  const { cg, clock } = ui, wrap = ui.boardEl.parentNode, slot = ui.clocks, veil = h('div', { class: 'vg-veil', hidden: true }), info = h('div', { class: 'vg-i' }); wrap.append(veil); clock.onFlag = null;
  const stage = Stage(cg); let p = null, me = 0, watch = false, on = false, st = '', at0 = 0, last = null, base = 60, snaps = [], cards = { w: [], b: [] }, was = null, timer = 0, bottom = 'a', refused = false, warned = 99;
  const cover = (cls, ...k) => { clearInterval(timer); veil.hidden = !k.length; veil.className = 'vg-veil ' + cls; veil.replaceChildren(...k.filter(Boolean)); }, mine = () => p && p.t === me, who = s => (s === you() ? 'You' : names()[s] || 'Computer'), foe = () => names()[bottom === 'a' ? 'b' : 'a'] || 'Computer';
  ui.side.insertBefore(info, ui.post);

  // ---------- drawing ----------
  const dests = () => { const M = new Map(); for (const m of p.gen()) { const a = at(m & 63), L = M.get(a); if (L) L.push(at(m >> 6 & 63)); else M.set(a, [at(m >> 6 & 63)]); } return M; };
  // a king somebody could take right now glows: yours, or theirs when it is your move
  function glow() { if (p.turncoat || p.win >= 0) return false; const a = p.kings[me], b = p.kings[1 - me]; if (a >= 0 && p.attacked(a, 1 - me)) return col(me ? 'b' : 'w'); if (mine() && b >= 0 && p.gen([], true).some(m => (m >> 6 & 63) === b)) return col(me ? 'w' : 'b'); return false; }
  function draw(l = last) {
    last = l; if (!p || !ui.live) return; const go = on && st === 'play' && p.win < 0, L = go && mine() ? dests() : new Map(), spy = p.spy[me];
    cg.set({ fen: fen(p), turnColor: p.t ? 'black' : 'white', lastMove: l || undefined, check: st === 'play' ? glow() : false, movable: { free: false, color: on ? col(me ? 'b' : 'w') : undefined, dests: L, extra: spy >= 0 && p.n >= WAKE ? new Set([at(spy)]) : null, events: { after: mv } }, premovable: { enabled: st === 'play', showDests: true, ahead: s => anywhere(p, sq(s)) } }); stage.dress(p, { me: watch ? -1 : me });
  }
  function side1() { // what the mode wants you to know, beside the board and beside your clock
    const o = bottom === 'a' ? 'b' : 'a', L = []; if (mode === 'powers') { for (const [t, s] of [[me, bottom], [1 - me, o]]) { const c = t ? 'b' : 'w', ids = cards[c]; L.push(h('div', { class: 'vg-pw' }, h('h3', null, watch ? names()[s] : s === bottom ? 'You' : 'They'), ids.length ? h('div', { class: 'cd-l' }, ...ids.map(id => h('div', { class: 'cd sm', title: CARDS[id].text }, art(id, c), h('b', null, CARDS[id].name)))) : h('p', { class: 'muted' }, 'No power yet'))); } const n = p ? 6 - Math.floor(p.n / 2) % 6 : 0; if (p && p.n < 48) chip.replaceChildren(h('span', null, 'Next power in ', h('b', { class: 'n' }, n))); else chip.replaceChildren(); }
    info.replaceChildren(...L); if (mode === 'falling-board' && p) { const f = FALLS.find(x => x[0] > p.n), n = f ? Math.ceil((f[0] - p.n) / 2) : 0; chip.replaceChildren(f ? h('span', { class: n <= 3 ? 'hot' : '' }, 'The edge falls in ', h('b', { class: 'n' }, n)) : 'No more falls'); if (f && n <= 3 && n !== warned && st === 'play') { warned = n; crack(4 - n); } if (n > 3) warned = 99; }
    if (mode === 'traitor' && p) { const s = p.spy[me]; chip.replaceChildren(watch ? '' : s >= 0 ? h('span', null, 'Your traitor: ', h('b', null, `${NAME[look(p.b[s])]} on ${at(s)}`), p.n < WAKE ? h('span', { class: 'muted' }, `, wakes in ${Math.ceil((WAKE - p.n) / 2)}`) : '') : st === 'spy' ? '' : h('span', { class: 'muted' }, 'Your traitor is used or gone')); }
    if (mode === 'say-no' && p) { for (const [k, t] of [['me', me], ['op', 1 - me]]) nos[k].set(p.no[t]); const can = !watch && on && st === 'play' && mine() && p.no[me] > 0 && !!last && !refused; no.disabled = !can; no.classList.toggle('pulse', p.win === 1 - me); }
    if (mode === 'recruit' && p) for (const [k, t] of [['me', me], ['op', 1 - me]]) hearts[k].set(1 + p.life[t]);
  }
  const chip = h('div', { class: 'vg-c' }); ui.root.querySelector('.r-bot').append(chip);
  // Say no: a button beside your clock, and the N key
  const nos = {}, hearts = {}, no = h('button', { class: 'button vg-no', type: 'button', disabled: true, onpointerdown: e => { e.preventDefault(); say(); }, title: 'Say no (n)' }, 'No'); const row = (o, cls) => { for (const k of ['op', 'me']) { o[k] = Rank(cls === 'nos' ? NOS : 2, { cls: 'vg-r ' + cls }); ui.root.querySelector(k === 'op' ? '.r-top .r-user' : '.r-bot .r-user').append(o[k]); } };
  if (mode === 'say-no') { row(nos, 'nos'); chip.append(no); } if (mode === 'recruit') row(hearts, 'hearts');
  function say() { if (no.disabled) return; no.disabled = true; net.send({ t: 'no' }, true); }
  const keys = e => { if (e.target.closest && e.target.closest('input, textarea') || e.ctrlKey || e.metaKey) return; if (mode === 'say-no' && (e.key === 'n' || e.key === 'N')) { e.preventDefault(); say(); } if (st === 'pick' && '123'.includes(e.key)) { const b = veil.querySelectorAll('button.cd')[+e.key - 1]; if (b && !b.disabled) b.click(); } }; addEventListener('keydown', keys);

  // ---------- the clocks as the referee has them, plus the time that has passed since ----------
  function clocks(c, when) { if (!c) return; const a = me ? 'b' : 'w', o = me ? 'w' : 'b', gone = Math.max(0, Math.min(1500, Date.now() + net.off - when)) / 1000; clock.stop(); clock.t = { me: c[a] / 1000, op: c[o] / 1000 }; clock.t0me ||= base; if (st === 'play' && (on || watch)) { clock.start(mine() ? 'me' : 'op'); clock.since -= gone * 1000; } else clock.draw(); }

  // ---------- moves ----------
  function mv(o, d, meta) {
    const a = sq(o), b = sq(d), m = on && st === 'play' && mine() && p.win < 0 ? p.gen().find(x => (x & 63) === a && (x >> 6 & 63) === b) : null; if (m == null) return draw();
    const msg = { t: 'mv', m, n: p.n, ms: meta && meta.premove ? 0 : Math.round(now() - at0) }; clock.stop(); act(m); net.send(msg, true); // sent last: in this tab the answer comes back at once
  }
  function act(m) { refused = false; const r = stage.play(p, m, draw); snaps.push(p.save()); ui.push(r.san, fen(p), r.last); say1(r); side1(); return r; }
  function say1(r) { // one line about what the rule just did
    const own = p.t !== me; if (r.what === 'spy') ui.notice(watch ? 'The traitor shows itself' : own ? 'Your traitor strikes' : 'They had a traitor among your pieces', own ? '' : 'bad'); else if (r.what === 'fall') ui.notice(r.fell ? `The edge is gone, and ${r.fell} piece${r.fell > 1 ? 's' : ''} with it` : 'The edge is gone'); else if (r.what === 'poison') ui.notice('The pawn was poisoned'); else if (r.what === 'shaken') ui.notice(own ? 'Their king holds out. Attack him once more to win' : 'Your king holds out. The next attack takes him'); else ui.notice('');
    if (mode === 'say-no' && p.win >= 0) kingGone();
  }
  // the king is taken, but whoever lost him can still say no
  function kingGone() { const lost = p.t === me && !watch; cover('low', h('b', null, lost ? 'They took your king' : watch ? 'The king is taken' : 'You took the king'), lost ? h('button', { class: 'button big vg-nob', type: 'button', onclick: () => { cover(''); say(); } }, 'Say no') : h('span', null, `Will ${watch ? 'they' : foe()} say no?`)); }

  // ---------- Traitor: the choice before the game ----------
  function chooseSpy(until, got) {
    st = 'spy'; if (watch) return cover('mid', h('b', null, 'Both are choosing their traitor')); const L = [...p.b.keys()].filter(i => p.b[i] > 0 && side(p.b[i]) !== me && SPIES.includes(look(p.b[i]))), bar = h('i'), txt = h('span', null, 'A knight or a bishop. From move six on it obeys you, once. They cannot see which one it is.'); let done = p.spy[me] >= 0;
    const show = () => cover('mid spyc', h('b', null, done ? `Your traitor: the ${NAME[look(p.b[p.spy[me]])]} on ${at(p.spy[me])}` : 'Pick the piece that works for you'), done ? h('span', null, h('i', { class: 'wait-spin sm' }), `${foe()} is choosing`) : txt, h('div', { class: 'vg-bar' }, bar));
    const mark = () => cg.set({ highlight: { custom: new Map(done ? [] : L.map(i => [at(i), 'pickme'])) }, events: { select: s => { const i = sq(s); if (done || st !== 'spy' || !L.includes(i)) return; done = true; p.spy[me] = i; sound('confirm'); net.send({ t: 'spy', at: i }, true); mark(); draw(); show(); side1(); } } }); show(); mark(); run(bar, until, SPY_MS);
  }
  const run = (bar, until, all) => { const left = Math.max(0, until - Date.now() - net.off); if (bar.animate) bar.animate([{ transform: `scaleX(${Math.min(1, left / all)})` }, { transform: 'scaleX(0)' }], { duration: left, fill: 'forwards' }); };

  // ---------- Powers: three cards on the board ----------
  function choose(ids, until, picked = null) {
    st = 'pick'; clock.stop(); cg.cancelPremove(); draw(); const c = me ? 'b' : 'w', bar = h('i'), wait = h('span', { class: 'cd-w' }); if (watch) return cover('mid', h('b', null, 'Both are choosing a power'), h('div', { class: 'cd-r' }, ...ids.map(id => card(id, c))));
    const B1 = ids.map((id, i) => card(id, c, { i: i + 1, on: () => { if (st !== 'pick' || picked) return; picked = id; net.send({ t: 'pick', id }, true); sound('confirm'); if (st === 'pick') set(); } })), set = () => { B1.forEach((b, i) => { b.disabled = !!picked; b.classList.toggle('on', ids[i] === picked); b.classList.toggle('off', !!picked && ids[i] !== picked); }); wait.replaceChildren(picked ? h('i', { class: 'wait-spin sm' }) : '', picked ? `${foe()} is choosing` : ''); };
    cover('mid cards', h('b', null, 'Choose a power'), h('div', { class: 'cd-r' }, ...B1), h('div', { class: 'vg-bar' }, bar), wait); set(); run(bar, until, PICK_MS); whoosh(); if (!calm()) B1.forEach((b, i) => b.animate([{ opacity: 0, transform: 'translateY(26px) rotate(' + (i - 1) * 5 + 'deg)' }, { opacity: 1, transform: 'none' }], { duration: 260, delay: i * 55, fill: 'backwards', easing: 'cubic-bezier(.2,.9,.3,1.1)' }));
  }
  function dealt(m) {
    const spy = p.spy; p = new Pos(m.p); p.spy = spy; cards = m.cards; st = 'show'; const c = me ? 'b' : 'w', o = me ? 'w' : 'b', a = m[c], b = m[o], one = (t, id, k) => h('div', null, h('span', null, t), card(id, k)); cover('mid show', h('div', { class: 'cd-2' }, one(watch ? names()[bottom] : 'You', a, c), one(foe(), b, o)));
    draw(); clocks(m.clk, m.now); side1(); const L = []; for (const [k, ch] of m.was) { const id = m[k], x = CARDS[id], t = k === 'b' ? 1 : 0; if (x.g) for (let i = 0; i < 64; i++) { if (p.b[i] > 0 && side(p.b[i]) === t && look(p.b[i]) === x.g[0]) L.push(i); } else if (/two-pawns|new-knight/.test(id)) stage.land(ch); else L.push(...ch); } setTimeout(() => { if (p) stage.shine([...new Set(L)]); }, 120);
  }

  function setup(V, w, wa, go) {
    bottom = w; watch = wa; me = V.col[w] === 'b' ? 1 : 0; ui.orient(V.col[w]); cover(''); ui.notice(''); last = null; refused = false; warned = 99; snaps = []; cards = { w: [], b: [] }; const g = V.g; on = go && !wa; at0 = now(); clock.warned = false; cg.set({ highlight: { custom: new Map() }, events: { select: null } }); if (!calm()) stage.el.classList.remove('done');
    if (!g) { p = new Pos({ m: mode, b: START, t: 0, n: 0, life: mode === 'recruit' ? [1, 1] : [0, 0], no: mode === 'say-no' ? [NOS, NOS] : [0, 0] }); st = ''; base = (V.opt && V.opt.base) || 60; ui.reset(fen(p), []); snaps = [p.save()]; clock.stop(); clock.t0me = base; clock.t = { me: base, op: base }; clock.draw(); draw(null); side1(); return; }
    p = new Pos(g.p); st = g.st; base = g.base / 1000; clock.t0me = base; cards = g.cards || cards; if (g.last != null) last = [at(g.last & 63), at(g.last >> 6 & 63)]; ui.reset(fen(p), []); snaps = [p.save()]; draw(); clocks(g.clk, V.now); side1(); if (!go) return; if (st === 'spy') { if (g.mine != null) p.spy[me] = g.mine; draw(); chooseSpy(g.until, g.got); } else if (st === 'pick') choose(g.ids, g.until, g.mine); else if (mode === 'say-no' && p.win >= 0) kingGone();
  }
  return {
    ready: (V, w, wa) => setup({ ...V, g: null }, w, wa, false), begin: (V, w, wa) => setup(V, w, wa, V.phase === 'play'), resync: () => draw(), view: i => { const g = snaps[i]; if (g) stage.dress(new Pos(g), { me: watch ? -1 : me }); },
    hear(m) {
      if (!p) return; if (m.t === 'mv') {
        if (m.n > p.n) { if (m.spy) p.spy[p.t] = m.m & 63; act(m.m); at0 = now(); clocks(m.clk, m.now); if (m.st) steal(m, false); if (on) cg.playPremove(); } else { clocks(m.clk, m.now); if (m.st) steal(m, true); } return;
      }
      if (m.t === 'no') { const own = m.by === you(); p = new Pos(m.p); snaps.pop(); ui.reset(ui.start, ui.list.slice(0, -1)); cover(''); refused = true; cg.cancelPremove(); stage.no(p, m.m, l => { draw(null); }); draw(null); at0 = now(); clocks(m.clk, m.now); ui.notice(own ? 'You said no. They need another move' : watch ? `${who(m.by)} said no` : 'They said no. Play another move', own ? '' : 'bad'); side1(); return; }
      if (m.t === 'only') { toast('It was the only move they had.'); side1(); return; } if (m.t === 'deal') { clock.stop(); setTimeout(() => { if (p && !watch0()) choose(m.ids, m.until); }, 420); st = 'pick'; draw(); return; } if (m.t === 'dealt') return dealt(m);
      if (m.t === 'go') { st = 'play'; cover(''); at0 = now(); clocks(m.clk, m.now); draw(); side1(); if (on && mine()) cg.playPremove(); }
    },
    over(m) {
      on = false; cg.cancelPremove(); cover(''); const g = m.g; if (g) { was = g.spies; if (g.clk) { const a = me ? 'b' : 'w', o = me ? 'w' : 'b'; clock.stop(); clock.t = { me: g.clk[a] / 1000, op: g.clk[o] / 1000 }; clock.draw(); } if (g.p && !(p && p.n === g.p.n)) p = new Pos(g.p); } st = 'over'; draw(); side1(); if (mode === 'traitor' && was && !watch) { const s = was[me ? 'w' : 'b']; if (s != null) chip.replaceChildren(h('span', null, 'Their traitor was your ', h('b', null, `${NAME[look(snapFirst(s))]} from ${at(s)}`))); }
    },
    kill() { on = false; clearInterval(timer); clock.stop(); removeEventListener('keydown', keys); stage.kill(); p = null; },
  };
  function watch0() { return st !== 'pick'; } function snapFirst(s) { return new Pos({ m: mode, b: START, t: 0, n: 0 }).b[s]; }
  // seconds fly from the taken piece to the clock of whoever took it
  function steal(m, own) { const s = m.m >> 6 & 63, good = own; coins(m.st, good); const e = h('b', { class: 'n ' + (good ? 'good' : 'bad') }, (good ? '+' : '−') + m.st + 's'), c = cg.center(at(s)), to = slot.me.getBoundingClientRect(); if (!calm()) { const f = h('div', { class: 'mo-fly', style: `left:${c.left + c.width / 2}px;top:${c.top + c.height / 2}px` }, e); document.body.append(f); f.animate([{ transform: 'translate(-50%,-50%) scale(.6)', opacity: 0 }, { transform: 'translate(-50%,-90%) scale(1.25)', opacity: 1, offset: .22 }, { transform: 'translate(-50%,-90%) scale(1.15)', opacity: 1, offset: .5 }, { transform: `translate(calc(-50% + ${to.left + to.width / 2 - c.left - c.width / 2}px), calc(-50% + ${to.top + to.height / 2 - c.top - c.height / 2}px)) scale(.55)`, opacity: .4 }], { duration: 620, easing: 'cubic-bezier(.4,0,.3,1)' }).finished.catch(() => {}).then(() => f.remove()); }
    for (const [k, up] of [[own ? 'me' : 'op', true], [own ? 'op' : 'me', false]]) { const q = slot[k]; q.classList.remove('got', 'lost'); void q.offsetWidth; q.classList.add(up ? 'got' : 'lost'); } }
}
const START = begin('level-up').b;
