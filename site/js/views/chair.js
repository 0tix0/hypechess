// hypechess — sit in the chair: take over a real game at any move and finish it against a clone of the player on the other side (AGPL-3.0-or-later)
// The position, both clocks and the pace of the last moves are the real ones. brain/clones.js brings the other player as they were that day.
import { h, s as svg, go, kv, bus, toast, sleep, fint, prefs } from '../util.js';
import { syncPlayer, oneGame, playerId, isLi, nameOf, baseOf } from '../data.js';
import { Chess, START } from '../chesslib.js';
import { makeBoard, playerBar, Clock, Live, col, other } from '../board.js';
import { play as sound, moveSound } from '../sound.js';
import { Hype } from '../brain/hype.js';
import { ClonePlayer6 } from '../brain/clone6.js';
import { famous } from '../brain/famous.js';
import { SPEEDS } from '../brain/speeds.js';
import { cloneOn, clockName, speedOfTc } from '../brain/clones.js';
import { gameTable } from '../gamelist.js';
import { moments, chances, walk, clocksAt, tookAt } from '../moments.js';
import { myId, nameBox, isMe, picOf } from '../who.js';
import { CFG, ready as settings } from '../config.js';
import { Room, prepare, wanted } from '../room.js';

let life = 0, undo = [];
export function cleanup() { life++; undo.splice(0).forEach(f => f()); }
const link = (id, gid, ...more) => '/chair/' + [id, gid, ...more].map(encodeURIComponent).join('/');
const good = g => !g.init && SPEEDS.includes(g.cls) && g.san.length >= 16 && g.clk.length >= g.san.length - 1 && g.clk[0] != null && !/^(Anonymous|Stockfish level)/.test(g.opp);
const HOW = { checkmated: 'by mate', resigned: 'by resignation', timeout: 'on time', abandoned: 'when a player left' }, time = s => (s < 20 ? s.toFixed(1) + ' s' : `${Math.floor(Math.round(s) / 60)}:${String(Math.round(s) % 60).padStart(2, '0')}`);
const IC = { first: 'M6 5h2.500v14H6zM19 5v14l-9-7z', prev: 'M16 5v14l-9-7z', next: 'M8 5v14l9-7z', last: 'M15.500 5H18v14h-2.500zM5 5v14l9-7z' }, number = p => `Move ${(p >> 1) + 1}`;

export function render(root, a = '', gid = '', at = '', seat = '') { const id = playerId(a); return !id ? start(root) : !gid ? list(root, id) : sit(root, id, gid, at, seat); }

// ---------- whose games? ----------
async function start(root) {
  const mine = ++life, me = myId(), names = h('div', { class: 'names' }), to = x => go('/chair/' + encodeURIComponent(x)), row = (x, n, small) => h('button', { type: 'button', onclick: () => to(x) }, n, h('span', null, small));
  root.append(h('section', { class: 'box text' }, h('h1', null, 'Sit in the chair'), h('p', null, 'Pick a real chess.com or Lichess game and stop it at any move. Take one side, with the real clocks, and finish it against a clone of the player on the other.'), nameBox({ button: 'Find games', pick: to, label: 'Name of a player', focus: true }), names));
  if (me) names.append(row(me, nameOf(me), 'Your games')); const L = (await famous()).slice(0, me ? 7 : 8); if (mine === life) names.append(...L.map(f => row(f.id, f.name, f.title || ''))); names.hidden = !names.children.length;
}

// ---------- which game? ----------
async function list(root, id) {
  const mine = ++life, here = () => mine === life, line = h('p', { class: 'dim', 'aria-live': 'polite' }, 'Looking for their games'), pick = h('div', { class: 'pick', role: 'group', 'aria-label': 'Speed' }), out = h('div', { class: 'stack' }); let G = [], speed = '', n = 25, all = isLi(id);
  root.append(h('section', { class: 'box stack' }, h('div', { class: 'head' }, h('h1', null, isMe(id) ? 'Your games' : 'Games of ' + nameOf(id)), h('a', { class: 'end', href: '/chair' }, 'Someone else')), pick, line, out)); Hype.load().catch(() => {});
  const draw = () => {
    pick.replaceChildren(...[['', 'All'], ['bullet', 'Bullet'], ['blitz', 'Blitz'], ['rapid', 'Rapid']].map(([k, t]) => h('button', { type: 'button', 'aria-pressed': String(k === speed), onclick: () => { speed = k; n = 25; draw(); } }, t)));
    const L = G.filter(g => !speed || g.cls === speed), more = L.length > n ? h('button', { type: 'button', class: 'btn plain', onclick: () => { n += 50; draw(); } }, 'More games') : !all ? h('button', { type: 'button', class: 'btn plain', onclick: () => load(13) }, 'Older games') : null;
    line.textContent = L.length ? 'Choose a game.' : all ? 'No games here.' : 'None in the last two months.'; out.replaceChildren(...(more ? [h('div', { class: 'row' }, more)] : [])); if (L.length) out.prepend(gameTable(id, L.slice(0, n), link));
  };
  async function load(months) {
    try { const R = await syncPlayer(id, (t, f, k) => { if (here()) line.textContent = k ? `${fint(k)} games found` : 'Looking for their games'; }, { months }); if (!here()) return; if (months > 2) all = true; G = R.filter(good).reverse(); if (!G.length && !all) return load(13); draw(); }
    catch (e) { if (here()) { line.className = 'err'; line.textContent = /not found|closed/i.test(e.message) ? `There is no open account called ${nameOf(id)} on ${isLi(id) ? 'Lichess' : 'chess.com'}.` : e.message; } }
  }
  await load(2);
}

// ---------- the game: choose the moment and the chair, and play ----------
async function sit(root, id, gid, at, want) {
  const mine = ++life, gone = () => mine !== life, top = playerBar('', 'b'), bottom = playerBar('', 'w'), boardEl = h('div', { class: 'board' }), side = h('div', { class: 'side' }), desk = h('div', { class: 'desk' }, top.el, boardEl, bottom.el); root.append(h('div', { class: 'play' }, desk, side));
  const cg = makeBoard(boardEl, { fen: START, viewOnly: true }), clock = new Clock(bottom.clock, top.clock); let game = null, bot = null, no = 0, room = null; undo.push(() => { if (room) room.close(); if (game) game.kill(); if (bot) bot.end(); cg.destroy(); }); Hype.load().catch(() => {});
  const line = h('p', { class: 'dim', 'aria-live': 'polite' }, 'Opening the game'), box = h('section', { class: 'box stack' }, h('div', { class: 'head' }, h('h1', null, 'Sit in the chair'), h('a', { class: 'end', href: '/chair/' + encodeURIComponent(id) }, 'Other games')), line), after = h('section', { class: 'box stack', hidden: true }); side.append(after, box);
  let g = null; try { [g] = await Promise.all([oneGame(id, gid, t => { if (!gone()) line.textContent = t; }), settings]); } catch (e) { if (!gone()) { line.className = 'err'; line.textContent = e.message; } return; } if (gone()) return;
  if (!g || !good(g)) { line.className = 'err'; line.textContent = g ? 'This game has no clock times, so nobody can sit down in it.' : 'This game is not among their games of the last year.'; return; }
  const M = walk(g), N = M.length, base = baseOf(g.tc), inc = +String(g.tc).split('+')[1] || 0, who = { [g.c]: { id, name: nameOf(id), r: g.r }, [other(g.c)]: { id: (g.site === 'lc' ? 'li:' : '') + g.opp, name: g.opp, r: g.or } }, name = c => who[c].name, off = c => CFG.v.clones.off.includes(who[c].id.toLowerCase());
  let p = Math.max(0, Math.min(N - 1, at ? +at || 0 : N >> 1)), seat = want === 'w' || want === 'b' ? want : isMe(id) ? g.c : other(g.c), W = null, P = null, busy = 0; const made = {};

  const lamps = h('label', { class: 'tick' }, h('input', { type: 'checkbox', checked: wanted(), onchange: e => { prefs.set('room', e.target.checked); if (e.target.checked && P) prepare().catch(() => {}); } }), ' Show the match room');
  const graph = h('div', { class: 'graph' }), now = h('p', { class: 'n' }), spots = h('div', { class: 'names', hidden: true }), seats = h('div', { class: 'pick fit', role: 'group', 'aria-label': 'Your chair' }), fill = h('i'), bar = h('div', { class: 'bar', hidden: true }, fill), begin = h('button', { class: 'btn big', disabled: true, onclick: () => play() }, 'Take the seat');
  const key = (k, t, f) => h('button', { type: 'button', title: t, 'aria-label': t, onclick: f }, svg('svg', { viewBox: '0 0 24 24', 'aria-hidden': 'true' }, svg('path', { d: IC[k] }))), keys = h('div', { class: 'keys four' }, key('first', 'Start', () => show(0)), key('prev', 'Back (←)', () => show(p - 1)), key('next', 'Forward (→)', () => show(p + 1)), key('last', 'End', () => show(N - 1)));
  const day = new Date(g.end * 1000).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric' });
  box.replaceChildren(h('div', { class: 'head' }, h('h1', null, `${name('w')} v ${name('b')}`), h('a', { class: 'end', href: '/chair/' + encodeURIComponent(id) }, 'Other games')), h('p', { class: 'dim' }, `${clockName(g.tc)}, ${day}`), h('div', null, graph, keys), now, seats, begin, bar, line, lamps, spots); line.textContent = '';

  function paint() { // the graph: White's chances, upside down when you sit as Black, and where you are
    const n = Math.max(1, N), y = x => 100 * (seat === 'b' ? x : 1 - x); let d = 'M0 100 '; if (W) W.forEach((x, i) => { if (x != null) d += `L${i} ${y(x).toFixed(1)} `; }); else d += 'L0 50 ' + `L${n} 50 `;
    graph.replaceChildren(svg('svg', { viewBox: `0 0 ${n} 100`, preserveAspectRatio: 'none', role: 'img', 'aria-label': 'Winning chances through the game', onclick: e => { const r = graph.getBoundingClientRect(); show(Math.round((e.clientX - r.left) / r.width * n)); } }, svg('path', { d: d + `L${n} 100 Z`, fill: 'var(--line2)' }), svg('line', { x1: 0, x2: n, y1: 50, y2: 50, stroke: 'var(--dim)', 'stroke-width': 1, 'vector-effect': 'non-scaling-stroke', opacity: .5 }), svg('line', { x1: p, x2: p, y1: 0, y2: 100, stroke: 'var(--link)', 'stroke-width': 2, 'vector-effect': 'non-scaling-stroke' })));
  }
  const clocks = q => { const c = clocksAt(g, q), mover = q % 2 ? 'b' : 'w'; return mover === seat ? { me: c.own, op: c.opp } : { me: c.opp, op: c.own }; }, low = () => { clock.low = Math.min(10, base / 3); clock.draw(); };
  const look = q => { const m = M[q - 1], f = m ? m.after : START, c = clocks(q); cg.set({ fen: f, lastMove: m ? [m.from, m.to] : undefined, check: m && m.san.includes('+') ? col(q % 2 ? 'b' : 'w') : false, orientation: col(seat), viewOnly: true, movable: { color: undefined, dests: new Map() } }); clock.setup(c.me, c.op); low(); for (const b of [top, bottom]) b.material(f); if (room && room.el) { room.show(f, m); room.clock = clock; room.tick(); } };
  function show(q) { if (game || busy === 2) return; p = Math.max(0, Math.min(N - 1, q)); look(p); paint(); const c = clocks(p); now.textContent = `${number(p)}, ${name(p % 2 ? 'b' : 'w')} to move. You would have ${time(c.me)}, the clone ${time(c.op)}.`; history.replaceState(null, '', link(id, gid, p, seat)); for (const b of spots.children) b.classList.toggle('on', +b.dataset.p === p); }
  function choose(c, q = p) {
    const was = seat; seat = c; top.side = other(c); bottom.side = c; const o = who[other(c)], m = who[c]; top.name(`Clone of ${o.name}${o.r ? ` (${o.r})` : ''}`); bottom.name(`You, for ${m.name}${m.r ? ` (${m.r})` : ''}`); for (const [b, x] of [[top, o.id], [bottom, m.id]]) { b.pic(''); picOf(x).then(u => { if (u && !gone() && who[b.side].id === x) b.pic(u); }); }
    seats.replaceChildren(...['w', 'b'].map(k => h('button', { type: 'button', 'aria-pressed': String(k === c), onclick: () => choose(k) }, h('i', { class: 'hbp man ' + k + 'K' }), name(k)))); show(q); if (was !== c || !P) get();
  }
  // the clone for the other chair. It can play early, while it is still learning
  async function get() {
    const my = ++no, c = other(seat), x = who[c], here = () => !gone() && my === no; P = made[c] || null; begin.disabled = !P; bar.hidden = true; line.className = 'dim'; line.textContent = '';
    if (off(c)) { line.textContent = `${x.name} does not want to be cloned. Take their chair instead.`; return; } const done = () => { bar.hidden = true; begin.disabled = false; if (wanted()) prepare().catch(() => {}); line.textContent = `The clone of ${x.name} learned from ${fint(P.stats ? P.stats.games : P.games)} games${P.cls !== speedOfTc(g.tc) ? `, most of them ${P.cls}` : ''}.`; }; if (P) return done();
    await sleep(400); if (!here()) return;
    try { const r = await cloneOn(x.id, g.tc, g.end, o => { if (!here()) return; bar.hidden = false; fill.style.width = 100 * o.f + '%'; if (o.P && !P) { P = o.P; begin.disabled = false; } line.textContent = P ? `Learning how ${x.name} plays, ${Math.round(100 * o.f)}%. Sit down now, or wait for the closest match.` : o.text; }, here); made[c] = r; P = r; if (bot && game && !game.over) bot.learn(tuned(r)); done(); }
    catch (e) { if (here() && !e.stopped) { bar.hidden = true; line.className = 'err'; line.textContent = /not found|closed/i.test(e.message) ? `${x.name} closed their account, so there is nothing to learn from. Sit on the other side.` : e.message; } }
  }
  const tuned = Q => ({ ...Q, rating: who[other(seat)].r || Q.rating }); // as strong as they were in this game
  choose(seat); const onKey = e => { if (/^(INPUT|TEXTAREA|SELECT)$/.test(e.target.tagName) || e.ctrlKey || e.metaKey || e.altKey) return; const q = { ArrowLeft: p - 1, ArrowRight: p + 1, ArrowUp: 0, ArrowDown: N - 1 }[e.key]; if (q != null && !game) { e.preventDefault(); show(q); } }; addEventListener('keydown', onKey); undo.push(() => removeEventListener('keydown', onKey));
  chances(M, x => { if (!gone()) { W = x; if (!game) paint(); } }, () => gone() || !!game).then(x => {
    if (gone()) return; W = x; const L = moments(g, W, name); if (!L.length) return; spots.replaceChildren(...L.map(m => { const c = clocksAt(g, m.p), own = m.p % 2 === (m.seat === 'w' ? 0 : 1); return h('button', { type: 'button', 'data-p': m.p, onclick: () => choose(m.seat, m.p) }, h('b', null, number(m.p)), h('em', null, m.text), h('span', { class: 'n' }, `${time(own ? c.own : c.opp)} v ${time(own ? c.opp : c.own)}`)); })); spots.hidden = false; spots.classList.add('spots'); if (!game && !at) choose((L.find(m => m.seat === seat) || L[0]).seat, (L.find(m => m.seat === seat) || L[0]).p); else if (!game) show(p);
  }).catch(e => console.error(e));

  // ---------- play on ----------
  async function play() {
    if (!P || game || busy) return; busy = 2; if (bot) bot.end(); const began = Date.now(), from = p, me = seat, op = other(me), close = stay => { if (game) game.kill(); game = null; busy = 0; if (room && !stay) { room.close(); room = null; } after.hidden = true; box.hidden = false; lamps.firstChild.checked = wanted(); show(from); }; bus.emit('did', 'clone');
    box.hidden = true; after.hidden = false; after.replaceChildren(h('p', { class: 'result' }, number(from)), h('p', { class: 'dim' }, 'The real game, up to where you sit down')); boardEl.scrollIntoView({ block: 'nearest' });
    // the match room beside the board, unless they want the board alone
    if (!wanted()) { if (room) room.close(); room = null; } else if (room) { room.me = me; room.again(); } else { const x = room = new Room(desk, me, [name(me), name(op)]); try { await Promise.race([x.open(), sleep(5000)]); if (!x.el) throw new Error('the room did not load in time'); look(Math.max(0, from - 6)); await x.enter(); } catch (e) { console.error(e); x.close(); room = null; } if (gone()) return; }
    if (room) { room.call([name(me), name(op)]); room.clock = clock; }
    const B = bot = new ClonePlayer6(tuned(P), { base, borrowed: P.cls !== speedOfTc(g.tc) });
    // the last real moves run past, at the pace they were played
    for (let q = Math.max(0, from - 6); q <= from; q++) { look(q); if (q && q > from - 6) moveSound(M[q - 1]); if (q < from) await sleep(Math.max(260, Math.min(900, 1000 * (tookAt(g, q) || .5)))); if (gone()) return; }
    await sleep(350); if (gone()) return; const ch = new Chess(); for (let i = 0; i < from; i++) ch.move(M[i].san); const c0 = clocks(from), q = (from % 2 ? 'b' : 'w') === op ? from - 2 : from - 1, used = i => [i, i - 2, i - 4, i - 6].filter(k => k >= 2).map(k => tookAt(g, k)).filter(x => x != null); B.resume({ t: used(q), ot: used(q - 1), was: q > 0 ? (g.clk[q - 1] ?? base) : null });
    const ctx = () => ({ left: clock.left('op'), oppLeft: clock.left('me'), base, inc, oppElo: who[me].r || P.rating }), resign = h('button', { class: 'btn plain', onclick: () => { if (!G.log.some(l => l.by === 'me')) { G.kill(); B.end(); close(); } else if (resign.dataset.sure) G.finish('loss', 'You resigned.', 'resign'); else { resign.dataset.sure = '1'; resign.textContent = 'Really resign?'; setTimeout(() => { delete resign.dataset.sure; resign.textContent = 'Resign'; }, 3000); } } }, 'Resign');
    const plain = h('button', { class: 'btn plain', onclick: () => { prefs.set('room', false); if (room) { room.close(); room = null; } plain.remove(); } }, 'Hide the room');
    after.replaceChildren(h('p', { class: 'result' }, `You are ${name(me)}`), h('p', { class: 'dim' }, `${number(from)}, with the real clocks, against the clone of ${name(op)}.`), h('div', { class: 'row' }, resign, ...(room ? [plain] : [])));
    const G = game = new Live({ cg, clock, ch, last: M[from - 1], me, myTime: c0.me, opTime: c0.op, inc,
      pick: async b => { let r; try { r = await B.pick(b, ctx()); } catch (e) { console.error(e); if (!G.over) { G.kill(); close(); toast('The clone stopped. Sit down again.', 'bad'); } return new Promise(() => {}); } return r.resign ? { resign: true, ms: r.ms } : r.move; },
      delay: () => (B.last ? B.last.ms : 300), cost: () => (B.last && B.last.secs != null ? B.last.secs : null),
      onMove: (x, m, by) => { for (const b of [top, bottom]) b.material(x.ch.fen()); if (by === 'op' && !x.over) B.ponder(x.ch, ctx()); if (room) room.show(x.ch.fen(), m); },
      onEnd: (res, why, x, kind) => {
        B.end(); sound(res); if (room) room.end(res); const V = x.ch.history(), s = me === g.c ? g.s : 1 - g.s, end = Math.ceil(N / 2), real = s === .5 ? `The real game was drawn on move ${end}.` : `In the real game ${name(s ? me : op)} won ${HOW[g.how] || ''} on move ${end}.`.replace('  ', ' '), d = V.findIndex((m, i) => i >= from && m !== M[i]?.san), left = d >= 0 && d < N ? `${number(d)}: ${name(d % 2 ? 'b' : 'w')} played ${M[d].san}, ${(d % 2 ? 'b' : 'w') === me ? 'you' : 'the clone'} played ${V[d]}.` : '';
        const rec = { id: 'chair-' + began, site: 'clone', cls: g.cls, c: me, tc: g.tc, san: V, clk: V.map((m, i) => (i < from ? g.clk[i] ?? null : x.log[i - from] ? +x.log[i - from].left.toFixed(1) : null)), s: res === 'win' ? 1 : res === 'draw' ? .5 : 0, how: { resign: 'resigned', time: 'timeout', mate: 'checkmated', stalemate: 'stalemate' }[kind] || 'agreed', opp: 'Clone of ' + name(op), or: who[op].r, r: who[me].r, me: nameOf(myId()) || 'You', end: Math.floor(Date.now() / 1000) }, url = location.origin + link(id, gid, from, me);
        after.replaceChildren(h('p', { class: 'result' }, res === 'win' ? 'You won' : res === 'loss' ? 'You lost' : 'Draw'), h('p', { class: 'dim' }, why), h('p', null, real), ...(left ? [h('p', null, left)] : []), h('div', { class: 'row' }, h('button', { class: 'btn', onclick: () => { close(true); play(); } }, 'Again'), h('button', { class: 'btn plain', onclick: () => { close(); choose(op, from); } }, 'The other chair'), h('button', { class: 'btn plain', onclick: () => import('./analysis.js').then(m => { m.give(rec); go('/analysis/board'); }) }, 'Analyse'), h('button', { class: 'btn plain', onclick: close }, 'Another moment')), h('p', null, h('button', { type: 'button', class: 'link', onclick: () => navigator.clipboard.writeText(url).then(() => toast('Link copied.'), () => toast(url)) }, 'Copy a link to this chair')));
      } });
    busy = 0; G.begin(); low(); if (ch.turn() === me) B.ponder(ch, ctx());
  }
}
