// hypechess — the trainer: one button (AGPL-3.0-or-later)
// A session is about eight minutes: 90 seconds of safety checks, then moments from your own lost games, played on against the clock.
// When today's is done and you have played since, the button gives at most three positions from your last game instead, twenty seconds in all. Nothing on the page explains any of this:
// at most a dozen words are on the screen. Which positions come, and when they come back, is decided in js/train/.
import { h, $, now, sleep, toast, bus, prefs, shuffle } from '../util.js';
import { myId, setMyId, nameBox } from '../who.js';
import { isLi, nameOf, recordOf } from '../data.js';
import { makeBoard, playerBar, Clock, Live, col } from '../board.js';
import { play, moveSound } from '../sound.js';
import { Eng, Pool } from '../engine.js';
import { Hype } from '../brain/hype.js';
import { plainPlayer } from '../brain/plain.js';
import { bestGrab, mateIn1 } from '../tactics.js';
import { Chess, START } from '../chesslib.js';
import { ready, last as kept, dig } from '../train/games.js';
import { save } from '../train/store.js';
import { dressCheck, dressSprint, checks as checksOf, sprints as sprintsOf } from '../train/items.js';
import { rank, take, learn, pace } from '../train/choose.js';
import { review, gradeOf } from '../train/fsrs.js';
import { guard } from '../train/guard.js';
import { judge, loss } from '../train/verdict.js';
import { readGame, loadHabits, speedOf } from '../habits.js';

const CHECKS = 90, SPRINTS = 12, LONGEST = 510, SHORT = 20, GIVES = .1; // seconds, sprints, seconds for all of it, seconds between two games; a move that gives away more than a tenth is a mistake
const day = t => new Date(t).toDateString();
let life = 0, undo = []; // life: changes when the page is left, so nothing of an old session goes on
export function cleanup() { life++; undo.splice(0).forEach(f => f()); }

export async function render(root) {
  const mine = ++life, gone = () => mine !== life, id = myId();
  if (!id) return welcome(root);
  // ---------- the page: a board, one button, one number ----------
  const top = playerBar('', 'b'), bottom = playerBar('', 'w'), boardEl = h('div', { class: 'board' }), flash = h('div', { class: 'flash' }), bar = h('i'), progress = h('div', { class: 'time' }, bar), quick = h('i'), limit = h('div', { class: 'time fast' }, quick), under = h('div', { class: 'under', 'aria-live': 'polite' });
  const arena = h('div', { class: 'arena' }, progress, top.el, h('div', { style: 'position:relative' }, boardEl, flash), limit, bottom.el, under); root.append(arena);
  const cg = makeBoard(boardEl, { fen: START, viewOnly: true, coordinates: prefs.get('coords', true) }), clock = new Clock(bottom.clock, top.clock); let live = null, bot = null, pool = null, R = kept(id);
  undo.push(() => { if (live) live.kill(); if (bot) bot.end(); if (pool) pool.end(); cg.destroy(); });
  const show = (...on) => { for (const [k, e] of Object.entries({ progress, top: top.el, bottom: bottom.el, limit })) e.hidden = !on.includes(k); };
  const set = (...kids) => under.replaceChildren(...kids.flat().filter(Boolean));
  let fl = 0; const light = (ok, ms) => { clearTimeout(fl); flash.className = 'flash ' + (ok ? 'yes' : 'no'); play(ok ? 'yes' : 'no'); fl = setTimeout(() => { flash.className = 'flash'; }, ms || (ok ? 220 : 600)); };
  const arrow = (a, b) => cg.set({ drawable: { autoShapes: a ? [{ orig: a, dest: b, brush: 'green' }] : [] } });
  const score = n => (n == null ? '' : n > 0 ? '+' + n : n < 0 ? '−' + -n : '0');

  // ---------- standing still ----------
  async function idle() {
    arena.classList.remove('on'); show(); const button = h('button', { class: 'btn big', disabled: !R, onclick: () => session() }, 'Play'), num = h('div', { class: 'score' });
    const paint = () => { if (!R) return; const n = R.D.score; num.replaceChildren(...(n == null ? [h('span', { class: 'dim' }, 'Not enough bullet games yet')] : [h('strong', { title: 'Rating points that unsafe moves cost you in your last 200 games, next to players rated 300 higher' }, score(n)), h('span', { class: 'dim' }, 'Real-game safety')])); button.disabled = !R.D.n; };
    set(num, button); const shot = R && R.D.n && nextMoment(); if (shot) { const s = dressSprint(shot); if (s) cg.set({ fen: s.fen, orientation: col(s.me), viewOnly: true, check: false }); }
    paint(); if (!R) num.replaceChildren(h('span', { class: 'dim' }, 'Getting your games'));
    try { const fresh = await ready(id, { stop: gone, sync: true, onText: t => { if (!R && !gone()) num.replaceChildren(h('span', { class: 'dim' }, t)); } }); if (gone() || arena.classList.contains('on')) return; R = fresh; paint(); if (!R.D.n) return few(); stopSign(); dig(R, gone); if (!shot) { const s = nextMoment() && dressSprint(nextMoment()); if (s) cg.set({ fen: s.fen, orientation: col(s.me) }); } if (!document.querySelector('.stop')) button.focus({ preventScroll: true }); }
    catch (e) { if (!gone()) set(h('span', { class: 'err' }, e.message), h('button', { class: 'btn plain', onclick: () => idle() }, 'Try again')); }
  }
  const nextMoment = () => ['mated', 'hang', 'into'].map(k => (R.sprints[k] || [])[0]).find(Boolean);
  const few = () => set(h('span', null, `${nameOf(id)} has no games with clocks between 30 seconds and 10 minutes.`), h('button', { class: 'btn plain', onclick: () => { setMyId(''); location.reload(); } }, 'Change name'));
  // three losses in a row or 40 points down in your real games
  function stopSign() {
    const s = guard(R.games); if (!s || R.T.quiet === s.id) return; const el = h('div', { class: 'stop', role: 'alertdialog', 'aria-label': 'Stop for today' }, h('h1', null, 'Stop for today'), h('p', { class: 'dim' }, s.why), h('button', { class: 'btn plain', onclick: async () => { el.remove(); R.T.quiet = s.id; await save(id, R.T); } }, 'OK'));
    document.body.append(el); undo.push(() => el.remove()); el.querySelector('button').focus();
  }

  // ---------- a session ----------
  async function session(only = null) { // only: a game to take three positions from
    if (isLi(id) && await fetch('https://lichess.org/api/user/' + encodeURIComponent(nameOf(id))).then(r => r.json()).then(u => !!u.playing).catch(() => false)) return toast('Finish your game first.', 'bad'); // never help during a game
    if (gone()) return; const T = R.T, used = new Set(), done = { at: Date.now(), sn: 0, sok: 0, pn: 0, pok: 0, score: R.D.score }, t0 = now(), newest = R.D.A.list[0].g, today = T.runs.some(r => r.pn >= 6 && day(r.at) === day(Date.now())), between = only || (today && newest.id !== T.game && newest) || null; let halt = false;
    arena.classList.add('on'); const stop = () => { halt = true; if (live) live.kill(); wake(); }; let wake = () => {}; pool ||= new Pool(2); Hype.load().catch(() => {}); Eng.init();
    const esc = e => { if (e.key === 'Escape') stop(); }; addEventListener('keydown', esc); undo.push(() => removeEventListener('keydown', esc));
    const over = () => halt || gone(), step = f => { bar.style.width = Math.min(100, 100 * f) + '%'; }; step(0);
    let cut = false; const cap = between && setTimeout(() => { cut = true; stop(); }, SHORT * 1000); undo.push(() => clearTimeout(cap));
    // what will be played is chosen and looked at by the engine now, while the safety checks run
    let cs, sp;
    if (between) { const one = await fromGame(between); cs = one.checks.slice(0, 1); sp = one.sprints.slice(0, 3 - cs.length).sort((x, y) => /^(quit|won)$/.test(x.k) - /^(quit|won)$/.test(y.k)); T.game = between.id; }
    else {
      cs = null; const S = R.sprints, L = rank(T, R.D.value, S).map(x => x.k), main = L[0]; sp = []; const others = L.slice(1);
      if (main) { const own = take(T, S[main], main, SPRINTS, used); let j = 0; while (sp.length < SPRINTS && (own.length || others.length)) { const k = others.length && (sp.length % 4 === 3 || !own.length) ? others[j++ % others.length] : null; const x = k ? take(T, S[k], k, 1, used)[0] : own.shift(); if (!x) { if (!k || j > 40) break; continue; } if (!sp.includes(x)) sp.push(x); } }
    }
    sp = sp.map(dressSprint).filter(Boolean); for (const s of sp) if (s.k !== 'quit' && s.k !== 'won' && s.yours) judge(pool, s.fen);
    if (!cs || cs.length) await safety(cs, used, done, over, f => step(between ? f * .3 : f * CHECKS / LONGEST), w => { wake = w; }, stop);
    for (let i = 0; i < sp.length && !over() && (between || now() - t0 < LONGEST * 1000); i++) { const from = between ? .3 : CHECKS / LONGEST; step(from + (1 - from) * i / sp.length); await sprint(sp[i], done, over, stop, w => { wake = w; }, !!between); }
    clearTimeout(cap); removeEventListener('keydown', esc); if (gone()) return; step(1); if (live) { live.kill(); live = null; }
    if (done.sn + done.pn) { T.runs.push(done); await save(id, T); bus.emit('did', 'train'); } finish(done, halt && !cut);
  }
  async function fromGame(g) {
    const H = await loadHabits(), x = readGame(H, g, speedOf(g.tc) || 30), A = { H, sp: speedOf(g.tc) || 30, list: x ? [{ g, x }] : [] }, all = Object.values(sprintsOf(A)).flat().sort((a, b) => b.cost - a.cost);
    return { checks: shuffle(await checksOf(A.list)).sort((a, b) => b.was - a.was), sprints: all };
  }

  // ---------- safety: their move lands on the board. Tap your piece in danger, or say it is safe ----------
  async function safety(list, used, done, over, step, onWake, stop) {
    show('progress', 'limit'); const T = R.T, t0 = now(), safe = h('button', { class: 'btn plain big' }, 'Safe'); set(h('span', { class: 'ask-line' }, 'Piece in danger? Tap it.'), safe);
    let answer = null; const say = a => { const f = answer; if (f) { answer = null; f(a); } }; onWake(() => say('stop'));
    const key = e => { if (e.key === ' ') { e.preventDefault(); say('safe'); } }, tap = e => { const r = boardEl.getBoundingClientRect(), x = Math.floor((e.clientX - r.left) / r.width * 8), y = Math.floor((e.clientY - r.top) / r.height * 8), f = cg.orientation === 'black'; if (x >= 0 && x < 8 && y >= 0 && y < 8) say('abcdefgh'[f ? 7 - x : x] + (f ? y + 1 : 8 - y)); }, press = () => say('safe');
    addEventListener('keydown', key); boardEl.addEventListener('pointerdown', tap); safe.addEventListener('pointerdown', press); const off = () => { removeEventListener('keydown', key); boardEl.removeEventListener('pointerdown', tap); cg.set({ highlight: { custom: new Map() } }); arrow(); }; undo.push(() => say('stop'));
    // half of them safe; the mates threatened get a fixed share, they are the dearest to miss
    const by = k => take(T, R.checks.filter(c => c.kind === k), 'safe', k === 'safe' ? 60 : k === 'hang' ? 44 : 20, used), q = list ? list.slice() : []; if (!list) { const S = by('safe'), B = by('hang'), M = by('mate'); while (S.length + B.length + M.length) { const x = Math.random(), from = x < .5 ? S : x < .84 ? B : M, y = (from.length ? from : S.length ? S : B.length ? B : M).shift(); q.push(y); } }
    for (const raw of q) {
      if (over() || (!list && now() - t0 > CHECKS * 1000)) break; const p = dressCheck(raw); if (!p) continue; step(list ? done.sn / q.length : (now() - t0) / CHECKS / 1000);
      arrow(); cg.set({ fen: p.before, orientation: col(p.g.c), viewOnly: true, lastMove: undefined, check: false, highlight: { custom: new Map() } }); await sleep(160); if (over()) break;
      cg.set({ fen: p.fen, lastMove: p.last }); moveSound(p.san); const t = now(), dead = T.dead, run = quick.animate([{ transform: 'scaleX(1)' }, { transform: 'scaleX(0)' }], { duration: dead, fill: 'forwards' }), late = setTimeout(() => say('late'), dead), a = await new Promise(r => { answer = r; }); clearTimeout(late); run.pause(); if (a === 'stop' || over()) break;
      const spent = now() - t, ok = p.kind === 'safe' ? a === 'safe' : p.squares.includes(a); light(ok);
      const marks = new Map(); if (p.kind !== 'safe') marks.set(p.squares[0], ok ? 'yes' : 'no'); if (!ok && /^[a-h]/.test(a)) marks.set(a, 'no'); cg.set({ highlight: { custom: marks } }); if (!ok && p.arrow) arrow(...p.arrow);
      done.sn++; if (ok) done.sok++; T.items[p.key] = review(T.items[p.key], gradeOf(ok, spent / dead)); learn(T, 'safe', p.b, ok); if (!list) pace(T, ok, T.skills.safe.n); await sleep(ok ? 130 : 600); run.cancel();
    }
    off();
  }

  // ---------- a sprint: the moment again, the clock running, until the game is over ----------
  async function sprint(s, done, over, stop, onWake, short) { // short: between two games only the moment itself, not the rest of the game
    show('progress', 'top', 'bottom'); top.side = s.me === 'w' ? 'b' : 'w'; bottom.side = s.me; top.name(s.opp); bottom.name(nameOf(id)); set(h('span', { class: 'ask-line' }, s.k === 'quit' ? 'You resigned here. Play on.' : s.k === 'won' ? 'Win it.' : ''), h('button', { class: 'btn plain', onclick: stop }, 'Stop'));
    const T = R.T, V = s.k === 'quit' || s.k === 'won' || !s.yours ? null : await judge(pool, s.fen), hist = s.ch.history(); if (over()) return; let ok = null, grade = null, tries = 0;
    const settle = (good, share) => { if (ok == null) { ok = good; grade = gradeOf(good, share); } };
    for (let again = true; again && !over();) {
      again = false; const ch = new Chess(s.g.init || START); hist.forEach(m => ch.move(m)); const prev = ch.history({ verbose: true }).at(-1), t0 = now(); if (bot) bot.end(); bot = plainPlayer(s.elo, { base: 30 }); const me = bot, ctx = g => ({ left: g.clock.left('op'), oppLeft: g.clock.left('me'), base: 30, inc: 0, oppElo: s.my }); let pick = null, moves = 0;
      for (const b of [top, bottom]) b.material(s.fen); arrow(); if (prev) { cg.set({ fen: prev.before, orientation: col(s.me), lastMove: undefined, check: false }); await sleep(240); if (over()) return; moveSound(prev); }
      await new Promise(done1 => {
        onWake(done1);
        live = new Live({ cg, clock, ch, me: s.me, myTime: s.T, opTime: s.O, inc: 0, last: prev,
          pick: async c => { pick = await me.pick(c, ctx(live)); return pick.resign ? { resign: true, ms: pick.ms } : pick.move; }, delay: () => (pick ? pick.ms : 300), cost: () => (pick && pick.secs) || .2,
          onMove: (g, mv, by, before) => {
            for (const b of [top, bottom]) b.material(g.ch.fen()); if (by === 'op') { me.ponder(g.ch, ctx(g)); return; } moves++;
            const uci = mv.from + mv.to + (mv.promotion || ''), cost = moves === 1 && V ? loss(V, uci) : null, spent = (now() - t0) / 1000;
            if (cost != null) { // the moment itself
              const good = cost <= GIVES, slow = s.k === 'long' && spent > 2.5; settle(good && !slow, spent / 4); light(good && !slow);
              if (!good && tries++ < 1) { g.kill(); const b = V.best; setTimeout(() => { if (over()) return done1(); cg.set({ fen: before, lastMove: prev ? [prev.from, prev.to] : undefined }); arrow(b.slice(0, 2), b.slice(2, 4)); setTimeout(() => { arrow(); again = true; done1(); }, 600); }, 150); }
              else if (short) { g.kill(); setTimeout(done1, 350); }
            } else if (drops(g.ch)) light(false, 300);
          },
          onEnd: res => { if (s.k === 'quit') settle(res !== 'loss', .6); else if (s.k === 'won') settle(res === 'win', .6); else settle(res !== 'loss', .6); play(res === 'win' ? 'win' : res === 'loss' ? 'loss' : 'draw'); if (V == null) light(ok); setTimeout(done1, 900); } });
        live.begin();
      });
    }
    if (bot) { bot.end(); bot = null; } if (ok == null) return; done.pn++; if (ok) done.pok++; T.items[s.key] = review(T.items[s.key], grade); learn(T, s.k, s.b, ok); await save(id, T);
  }
  // the move just played leaves a piece to take or a mate in one
  const drops = ch => !ch.isGameOver() && (bestGrab(ch).gain >= 2 || !!mateIn1(ch));

  // ---------- the end ----------
  function finish(done, halted) {
    arena.classList.remove('on'); show(); arrow(); cg.set({ viewOnly: true, movable: { color: undefined, dests: new Map() } }); if (halted && !done.pn && done.sn < 10) return idle();
    const first = R.T.runs[0], was = first && first.score, n = R.D.score, diff = was != null && n != null && R.T.runs.length > 1 ? n - was : 0, tomorrow = R.T.runs.filter(r => r.pn >= 6 && day(r.at) === day(Date.now())).length;
    set(h('div', { class: 'score' }, h('strong', null, 'Go.'), h('span', null, score(n)), diff ? h('em', { class: diff > 0 ? 'good' : 'bad' }, `${diff > 0 ? '+' : '−'}${Math.abs(diff)} since you started`) : null, tomorrow ? h('span', { class: 'dim' }, 'Next: tomorrow') : null), h('button', { class: 'btn', onclick: () => idle() }, 'Done'));
  }

  // a game pasted anywhere on this page: three positions from it, without waiting for chess.com to list it
  const paste = e => {
    if (/^(INPUT|TEXTAREA)$/.test(e.target.tagName) || arena.classList.contains('on') || !R || !R.D.n) return; const t = (e.clipboardData || { getData: () => '' }).getData('text'); if (!/\d\.\s*\S/.test(t)) return;
    const g = recordOf(t, nameOf(id)); if (!g) return; if (g.clk[2] == null || g.init) return toast('This game has no clock times.', 'bad'); session(g);
  }; addEventListener('paste', paste); undo.push(() => removeEventListener('paste', paste));
  idle();
}

// nobody has given a name yet
function welcome(root) {
  document.title = 'hypechess: bullet chess trainer'; const el = h('div', { class: 'board' }), cg = makeBoard(el, { fen: 'r1b2rk1/pp3ppp/2n1pn2/q1bp4/2P2B2/P1N1PN2/1P3PPP/2RQKB1R w K - 0 10', viewOnly: true }); undo.push(() => cg.destroy());
  root.append(h('div', { class: 'play' }, el, h('div', { class: 'side' }, h('section', { class: 'box' }, h('h1', null, 'Bullet training from your own games'), nameBox({ pick: id => { setMyId(id); cleanup(); root.replaceChildren(); render(root); }, focus: true }), h('p', { class: 'dim' }, 'Only the name, never a password.')))));
  if ($('#nav a.on')) $('#nav a.on').blur();
}
