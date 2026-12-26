// Hypechess — the Clone League: what your clone did while you were away, its game right now, and the table (AGPL-3.0-or-later)
import { h, prefs, toast, go, fint, bus, sleep, regionName } from '../util.js';
import { START } from '../chesslib.js';
import { col } from '../board.js';
import { Round, resultText } from '../round.js';
import { showClocks, takeOver } from '../versus.js';
import { whoBox, myId, myName, photo } from '../who.js';
import { nameOf, isLi } from '../data.js';
import { flagOf } from './user.js';
import { roll, land, calm } from '../feel.js';
import { moveSound, play } from '../sound.js';
import { show } from '../winfx.js';
import { of } from '../clones.js';
import { learnFrom, Light, ready } from '../brain/light.js';
import { Shown, openGame, why, winner } from '../showgame.js';
import { seg } from './duel.js';
import * as L from '../league.js';

let cur = null; export function cleanup() { if (cur) { cur.on = false; cur.stop(); } cur = null; }
let AWAY = 0; // since when "while you were away" counts, for as long as this page of the browser lives
const bar = c => ({ name: `${L.short(c)}${c.t === 'h' ? '' : ' (clone)'}`, rating: c.r, bot: true, pic: L.pic(c, 'bar'), href: `/league/${encodeURIComponent(c.k)}` });
const howMany = (n, one, many) => `${fint(n)} ${n === 1 ? one : many}`, place = n => { const x = n % 100, y = n % 10; return n + (x > 10 && x < 14 ? 'th' : y === 1 ? 'st' : y === 2 ? 'nd' : y === 3 ? 'rd' : 'th'); };
const when = t => { const s = (Date.now() - t) / 1000; return s < 90 ? 'just now' : s < 5400 ? `${Math.round(s / 60)} min ago` : s < 72e3 ? `${Math.round(s / 3600)} h ago` : new Date(t).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' }); };

export async function render(root, who = '') {
  cleanup(); document.title = 'Clone League · Hypechess'; const me = cur = { on: true, stop() { gen++; clearTimeout(timer); if (G) { G.live ? G.live.kill() : G.m && G.m.stop(); } G = null; } }, alive = () => cur === me && me.on && root.isConnected;
  const box = h('div', { class: 'lea-top' }), below = h('section', { class: 'lea-b' }); root.replaceChildren(box, below); let G = null, gen = 0, timer = 0, T = null, V = null, M = await L.myClone(), all = false, home = false; if (!alive()) return;
  const ui = Round(box, { still: true, onLive: () => { if (G && G.live) G.live.resync(); else if (G) put(); } }), { cg, clock } = ui, side = h('section', { class: 'panel cl du lea-p' }); ui.metaEl.hidden = true; ui.side.insertBefore(side, ui.post); ui.root.classList.add('clone-round', 'duel', 'league'); cg.set({ fen: START, viewOnly: true, movable: { color: undefined } }); clock.setup(60, 60);
  side.replaceChildren(h('h1', null, 'Clone League'), h('p', { class: 'cl-p' }, h('i', { class: 'wait-spin sm' }), 'Looking what the clones are doing'));
  const key = String(who || '').toLowerCase(), K = () => key || (M && M.k) || '';
  // ---------- asking the server ----------
  async function load(first = false) {
    try { const k = K(), [t, v] = await Promise.all([L.table(), k ? L.look(k).catch(e => { if (e.status === 404) return null; throw e; }) : null]); if (!alive()) return; T = t; V = v; if (k && !v && M && k === M.k && first) { M = null; } } catch (e) { if (!alive()) return; if (first) { side.replaceChildren(h('h1', null, 'Clone League'), h('p', { class: 'cl-p' }, e.message), h('button', { class: 'button', onclick: () => render(root, who) }, 'Try again')); } return; }
    draw(first); if (!G || G.done) next(); plan();
  }
  // ask again when something should have happened: a game is over, the next one starts; at least every minute while you look
  function plan() { clearTimeout(timer); const t = Date.now(); let w = 60e3; if (V) { if (V.live) w = Math.min(w, L.here(V.live.end) - t + 1500); else if (V.next) w = Math.min(w, Math.max(4e3, L.here(V.next) - t + 5e3)); } timer = setTimeout(function again() { if (!alive()) return; if (document.hidden || (G && G.live)) { timer = setTimeout(again, 3000); return; } load(); }, Math.max(3500, w)); }

  // ---------- the board ----------
  const put = () => { const m = G.m, x = m.last; cg.set({ fen: m.ch.fen(), turnColor: col(m.ch.turn()), lastMove: x ? [x.from, x.to] : undefined, check: m.ch.inCheck() ? col(m.ch.turn()) : false, movable: { color: undefined, dests: new Map() } }); };
  const tag = h('p', { class: 'lea-now' }), noOffer = () => ui.root.querySelectorAll('.du-t').forEach(e => e.remove());
  function halt() { gen++; if (G) { if (G.live) G.live.kill(); else if (G.m) G.m.stop(); } G = null; noOffer(); ui.root.classList.remove('on', 'over'); ui.result('', ''); ui.after(); ui.controls(); }
  // which running game to show: this clone's, else one with a person's clone in it, else the strongest one
  function best() { const t = Date.now(), run = T.live.filter(g => L.here(g.end) > t + 2500); if (V && V.live && L.here(V.live.end) > t + 1500) return V.live; return run.sort((a, b) => (b.w.t === 'u') + (b.b.t === 'u') - (a.w.t === 'u') - (a.b.t === 'u') || b.w.r + b.b.r - a.w.r - a.b.r)[0] || null; }
  async function next() { const g = best(); if (!g) { tag.replaceChildren('The next game starts in a moment.'); setTimeout(() => { if (alive() && (!G || G.done) && !document.hidden) load(); }, 5000); return; } if (G && !G.done && G.id === g.id) return; await watch(g.id, null); }
  async function watch(id, x) { // x: a line of the diary, for a game that is over
    const my = ++gen; let j; try { j = await L.game(id); } catch (e) { if (alive() && my === gen && x) toast('This game is not kept any more.', 'bad'); return; } if (!alive() || my !== gen) return; halt(); const mine = gen, g = openGame(j), at = x ? null : L.here(j.at), c = x ? x.c : V && j.b.k === V.c.k ? 'b' : 'w', o = c === 'w' ? 'b' : 'w', isMine = !x && M && M.own && j[c].k === M.k && !g.took, speed = prefs.get('lgSpeed', 4);
    const m = new Shown({ g, at, speed: x ? speed : 1, onMove: (s, v, quiet) => { const last = [v.from, v.to]; if (ui.live && !quiet) { ui.push(v.san, s.ch.fen(), last); put(); moveSound(v); } else ui.push(v.san, s.ch.fen(), last); }, onEnd: s => over(s, j, x, c) }); G = { id, m, j, x, c, live: null, done: false };
    ui.root.classList.add('on'); ui.orient(c); ui.players(bar(j[o]), bar(j[c])); ui.reset(START, []); clock.setup(60, 60); cg.set({ viewOnly: false }); m.catchUp(); put(); const label = () => tag.replaceChildren(x ? '' : h('i', { class: 'lea-dot' }), x ? h('span', null, `Played ${when(L.here(j.end))}`) : isMine ? 'Your clone is playing right now' : 'Live: two clones, nobody at the board'); if (at && at > Date.now() + 600) { tag.replaceChildren(isMine ? 'Your clone’s game starts in a moment' : 'The next game starts in a moment'); setTimeout(() => { if (alive() && gen === mine && G && !G.live) label(); }, at - Date.now()); } else label();
    if (x) ui.controls(seg('Speed', [[1, 'Real'], [4, '4×'], [12, '12×']], speed, k => { prefs.set('lgSpeed', k); m.speed(k); })); if (isMine && L.here(j.end) > Date.now() + 5000) ui.root.querySelector('.r-bot .r-user').append(h('button', { type: 'button', class: 'du-t', title: 'Play on for your clone', onclick: e => step(e.currentTarget) }, 'Take over'));
    back.hidden = !x; m.run(); const tick = () => { if (!G || G.m !== m || G.live || m.over || !alive() || gen !== mine) return; showClocks(ui, m, c); requestAnimationFrame(tick); }; tick();
  }
  function over(s, j, x, c) {
    if (!G || G.m !== s) return; G.done = true; noOffer(); showClocks(ui, s, c); const g = s.g, w = winner(g), [a, b] = resultText(w, why(g)); ui.result(a, b); ui.controls(); ui.root.classList.add('over'); if (w !== 'd') cg.topple(col(w === 'w' ? 'b' : 'w')); play(w === 'd' ? 'draw' : w === c ? 'win' : 'loss'); review(s, j, c);
    if (!x) setTimeout(() => { if (alive() && G && G.m === s) load(); }, 5200);
  }
  const review = (s, j, c) => { const V2 = s.ch.history(); ui.after(V2.length > 1 ? h('button', { type: 'button', class: 'button button-empty review-btn', onclick: () => import('./review.js').then(m => m.openReview({ white: { name: bar(j.w).name, rating: j.w.r }, black: { name: bar(j.b).name, rating: j.b.r }, moves: V2, clocks: s.log.map(l => l.left), tc: 60, result: j.res === .5 ? '½-½' : j.res ? '1-0' : '0-1', reason: why(j), orient: c, back: '/league' })) }, 'Game review') : null); };
  // you step in for your clone: from here on you play, and the result counts for it
  async function step(b) {
    const g = G; if (!g || g.live || g.m.over) return; b.disabled = true; let r; try { [r] = await Promise.all([L.take(g.id), ready()]); } catch (e) { b.disabled = false; return toast(e.message, 'bad'); } if (!alive() || G !== g || g.m.over) return; const m = g.m, c = g.c, o = c === 'w' ? 'b' : 'w', foe = g.j[o], from = m.log.length; noOffer(); m.stop(); m.over = false;
    m.bots[o] = new Light({ who: r.who, r: r.r, base: 60, side: o, seen: m.log }); ui.players(bar(foe), { name: myName(), pic: myId() ? photo(myId(), 'bar', myName()) : null }); tag.replaceChildren(h('b', null, 'You play on for your clone.'), ' The result counts.');
    const { g: live } = takeOver({ ui, m, side: c, elo: g.j[c].s, bonus: 5, onEnd: async (res, w, line, x) => {
      g.done = true; if (res === 'abort') return load(); const how = /mate$/i.test(line) && !/stale/i.test(line) ? 'mate' : /time/i.test(line) ? 'time' : /resign/i.test(line) ? 'resign' : /stalemate/i.test(line) ? 'stalemate' : /repetition/i.test(line) ? 'repetition' : /fifty|50/i.test(line) ? 'fifty' : 'material', had = { w: 60, b: 60 }, cs = x.log.map((l, i) => { const s = i % 2 ? 'b' : 'w', d = Math.max(0, had[s] - l.left); had[s] = l.left; return Math.round(100 * d); });
      const n = Math.ceil((x.log.length - from) / 2); tag.replaceChildren(h('b', null, res === 'win' ? 'You won it for your clone.' : res === 'draw' ? 'A draw.' : `${of(L.short(foe))} clone won.`), n > 0 ? ` You played the last ${howMany(n, 'move', 'moves')}.` : ''); if (res === 'win') show(cg, { title: 'Won', note: 'For your clone', loser: col(o) }); await L.took({ g: g.id, san: x.ch.history().join(' '), cs, from, res: w === 'w' ? 1 : w === 'b' ? 0 : .5, how, left: [had.w, had.b] }).catch(e => toast(e.message, 'bad')); setTimeout(() => { if (alive() && G === g) load(); }, 5000); } }); g.live = live;
  }
  const back = h('button', { type: 'button', class: 'linkish lea-bk', hidden: true, onclick: () => { halt(); back.hidden = true; load(); } }, 'Back to what is on now');

  // ---------- the panel ----------
  const num = (n, t) => h('span', null, h('b', null, n), t), trend = d => h('em', { class: 'lea-d ' + (d > 0 ? 'up' : d < 0 ? 'dn' : '') }, L.signed(d));
  function draw(first) { if (V) card(first); else intro(first); tableOf(); }
  function card(first) {
    const c = V.c, own = M && M.k === c.k, D = V.diary.map(L.line), name = L.short(c), n = c.w + c.d + c.l; if (own && !AWAY) { AWAY = M.seen || Date.now(); L.keep({ ...M, seen: Date.now() }); } const fresh = own ? D.filter(x => L.here(x.end) > AWAY) : [], away = fresh.length >= 2, list = (away ? fresh : D).slice(0, 30), won = list.filter(x => x.s === 1).length, sum = fresh.reduce((a, x) => a + x.d, 0);
    const r = h('b', { class: 'lea-r' }, String(c.r)), place1 = h('p', { class: 'lea-pl' }, h('b', null, `Number ${fint(V.at)}`), ` of ${fint(V.n)}`, V.home && V.home.n > 1 ? `, ${place(V.home.at)} in ${regionName(c.cc)}` : '');
    const row = x => h('button', { type: 'button', class: 'lea-x ' + (x.s === 1 ? 'w' : x.s ? 'd' : 'l'), onclick: () => { watch(x.g, x); if (matchMedia('(max-width: 760px)').matches) window.scrollTo({ top: 0, behavior: calm() ? 'auto' : 'smooth' }); } }, h('i', { 'aria-label': x.s === 1 ? 'Won' : x.s ? 'Draw' : 'Lost' }), h('span', null, h('b', null, x.n, h('small', null, String(x.r))), h('em', null, x.took ? `You took over at move ${Math.ceil(x.took / 2)} and ${x.s === 1 ? 'won' : x.s ? 'drew' : 'lost'}` : L.said(x))), trend(x.d));
    side.replaceChildren(h('div', { class: 'lea-c' }, L.pic(c, 'xl'), h('div', null, h('h1', null, c.t === 'h' ? c.n : `${of(name)} clone`), h('p', { class: 'lea-n' }, r, c.up ? h('span', null, trend(c.up), ' today') : ''), place1)),
      c.t === 'h' ? h('p', { class: 'cl-p' }, c.x, ' A house clone: made by Hypechess, not one person.') : '', h('div', { class: 'cl-n lea-s' }, num(c.w, 'won'), num(c.d, 'drawn'), num(c.l, 'lost'), num(c.pk, 'best')),
      tag, back, own ? h('a', { class: 'button big', href: '/battle' }, 'Battle a friend’s clone') : h('a', { class: 'button big', href: '/battle/new/' + encodeURIComponent(c.k) }, M ? 'Battle it with your clone' : 'Battle it with a clone of yours'),
      D.length ? h('div', { class: 'lea-l' }, h('h2', null, away ? 'While you were away' : own ? 'Its last games' : 'Last games', away ? h('small', null, `${howMany(fresh.length, 'game', 'games')}, ${won} won, ${L.signed(sum)}`) : ''), h('div', { class: 'lea-xs' }, ...list.map(row))) : h('p', { class: 'cl-p' }, V.live ? 'This is its first game.' : 'It has not played yet.'),
      own ? h('p', { class: 'cl-from' }, V.live ? 'It rests for a while after every game.' : `Next game ${L.here(V.next) - Date.now() < 9e4 ? 'in a moment' : `in about ${Math.max(2, Math.round((L.here(V.next) - Date.now()) / 6e4))} minutes`}. `, ' It plays day and night, also when you are not here. ', M.own ? h('button', { type: 'button', class: 'linkish', onclick: async e => { const b = e.currentTarget; if (!b.dataset.s) { b.dataset.s = '1'; b.textContent = 'Really take it out?'; return; } try { await L.leave(); M = null; AWAY = 0; toast('Your clone has left the league.'); go('/league'); render(root); } catch (x) { toast(x.message, 'bad'); } } }, 'Take it out of the league') : h('button', { type: 'button', class: 'linkish', onclick: async () => { await L.keep(null); M = null; AWAY = 0; render(root); } }, 'This is not me')) : h('p', { class: 'cl-from' }, c.t === 'm' ? 'Made from public games. The person is not involved. ' : '', M ? h('a', { href: '/league' }, 'Back to your clone') : h('a', { href: '/league' }, 'Put your own clone in the league')));
    if (first && !calm()) { roll(r, c.r, { from: Math.max(100, c.r - 60 - Math.abs(sum)), ms: 700 }); land([...side.querySelectorAll('.lea-x')].slice(0, 10), { from: 8, step: 28 }); } if (own) study();
  }
  // nobody's clone yet: what this is, and your name
  function intro(first) {
    if (!first && side.querySelector('.who, .lea-go')) { return; } const id = myId(), hi = key ? `There is no clone of ${nameOf(who)} here yet.` : '';
    const ask = () => whoBox({ pick: x => build(x), placeholder: 'Your chess.com name', hint: '' }), mine = id ? h('button', { type: 'button', class: 'button big lea-go', onclick: () => build(id) }, photo(id, 'sm'), `Put ${of(nameOf(id))} clone in the league`) : null, form = h('div', { class: 'lea-w' }, mine || ask(), mine ? h('button', { type: 'button', class: 'linkish', onclick: e => { mine.replaceWith(ask()); e.currentTarget.remove(); } }, 'Use another name') : '');
    side.replaceChildren(h('h1', null, 'Your clone plays while you sleep'), hi ? h('p', { class: 'cl-p' }, hi) : '', h('p', { class: 'cl-p' }, 'It learns from your own games: your openings, your habits, your speed. Then it plays other people’s clones by itself, day and night. Come back tomorrow and see how far it got.'), form, tag, back, h('p', { class: 'cl-from' }, 'One-minute games, about one every 40 minutes, with a rating that starts at yours. Free, no account needed. You can take it out again at any time.'));
  }
  async function build(id) {
    const i = h('i'), text = h('p', { class: 'cl-p', 'aria-live': 'polite' }, 'Starting'), p = h('div', { class: 'lea-bar' }, i), say = (t, f) => { text.textContent = t; i.style.width = `${Math.round(100 * f)}%`; }; side.replaceChildren(h('div', { class: 'du-e' }, photo(id, 'xl'), h('h1', null, `${of(nameOf(id))} clone`), text, p), tag); window.scrollTo({ top: 0 });
    try { const P = await learnFrom(id, say); if (!alive()) return; say('Taking its place in the league', .95); const r = await L.join(id, P); if (!alive()) return; M = await L.myClone(); AWAY = 0; bus.emit('did', 'league'); if (key && key !== r.k) return go('/league'); if (!r.there) { play('start'); await sleep(500); } if (r.there && !M.own) toast(`${of(nameOf(id))} clone was here already.`); if (alive()) { halt(); load(true); } }
    catch (e) { if (!alive()) return; side.replaceChildren(h('h1', null, 'That did not work'), h('p', { class: 'cl-p' }, e.message), h('button', { type: 'button', class: 'button', onclick: () => { intro(true); } }, 'Back')); }
  }
  // it keeps learning: when you have played since, it reads your newest games (twice a day at most, and not while the page is starting)
  let studied = false; async function study() { if (studied || !M || !M.own || Date.now() - prefs.get('leagueStudy', 0) < 12 * 36e5) return; studied = true; await sleep(9000); if (!alive() || (G && G.live)) return; prefs.set('leagueStudy', Date.now()); try { const c = V.c, P = await learnFrom(L.idOf(c)); if (P.newest > (M.learned || 0)) { await L.relearn(P); M = await L.myClone(); if (alive()) toast('Your clone has learned from your newest games.'); } } catch (e) { console.warn('study', e.message); } }

  // ---------- the table ----------
  function tableOf() {
    const cc = V && V.c.t === 'u' && V.c.cc ? V.c.cc : '', top = T.top.map((c, i) => ({ ...c, at: i + 1 })), P = home && cc ? top.filter(c => c.cc === cc && c.t === 'u') : top, mk = V && V.c.k, L1 = all ? P : P.slice(0, 12), shown = new Set(L1.map(c => c.k)), extra = !home && V && !shown.has(mk) ? V.near.map((c, i) => ({ ...c, at: V.at - V.near.findIndex(x => x.k === mk) + i })).filter(c => !shown.has(c.k)) : [];
    const row = c => h('a', { class: 'lea-row' + (c.k === mk ? ' me' : ''), href: `/league/${encodeURIComponent(c.k)}` }, h('span', { class: 'lea-a' }, fint(c.at)), L.pic(c, 'sm'), h('span', { class: 'lea-w2' }, h('b', null, c.n, c.cc ? h('i', { title: regionName(c.cc) }, ' ' + flagOf(c.cc)) : ''), h('small', null, c.t === 'h' ? c.x : c.t === 'm' ? `${c.ti}, clone made from public games` : isLi(c.k) ? 'Lichess' : 'chess.com')), h('span', { class: 'lea-e' }, fint(c.r)), h('span', { class: 'lea-t2' }, c.up ? trend(c.up) : ''), h('span', { class: 'lea-g' }, `${c.w}–${c.d}–${c.l}`));
    below.replaceChildren(h('div', { class: 'lea-h' }, h('h2', null, 'The table'), h('p', null, `${T.people ? howMany(T.people, 'player’s clone', 'players’ clones') + ', ' : ''}12 masters’ clones and ${T.n - T.people - 12} house clones. ${howMany(T.played, 'game', 'games')} so far.`), cc ? seg('Who', [[false, 'Everyone'], [true, regionName(cc)]], home, k => { home = k; tableOf(); }) : ''), h('div', { class: 'lea-tb' }, ...L1.map(row), extra.length ? h('span', { class: 'lea-gap', 'aria-hidden': 'true' }, '…') : '', ...extra.map(row)), P.length > 12 ? h('button', { type: 'button', class: 'linkish', onclick: () => { all = !all; tableOf(); } }, all ? 'Show less' : `Show ${P.length > 199 ? 'the first 200' : 'all ' + P.length}`) : '');
  }
  const redo = () => { if (alive() && T && !(G && G.live)) { tableOf(); } }; bus.on('faces', redo); load(true).then(() => { if (prefs.get('leagueGo', false)) { prefs.set('leagueGo', false); if (alive() && !V && !key && myId()) build(myId()); } });
}
