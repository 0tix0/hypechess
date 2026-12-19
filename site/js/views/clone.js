// hypechess — Play the clone: a bot that plays like one specific person (AGPL-3.0-or-later)
// The persona (their openings, speed, style, mistakes) is built from their real games by brain/persona.js
// and stored in this browser; the moves come from brain/clone.js. Nothing here is Stockfish.
import { h, fx, fint, toast, rnd, prefs, kv } from '../util.js';
import { S, ccSync } from '../data.js';
import { START } from '../chesslib.js';
import { makeBoard, Clock, Live } from '../board.js';
import { ME, POOL } from '../account.js';
import { Maia, BUCKET_NAMES } from '../brain/maia.js';
import { buildPersona, loadPersona, savePersona, speedCounts, MIN_GAMES, SPEEDS } from '../brain/persona.js';
import { ClonePlayer } from '../brain/clone.js';
import { TRAITS } from '../brain/features.js';

let game = null;
const top = o => Object.entries(o).sort((a, b) => b[1] - a[1]);

// downloads start quietly as soon as a name is typed; one download per name, shared by everything that asks
const dl = new Map();
function gamesOf(name) {
  const k = name.toLowerCase();
  if (!dl.has(k)) {
    const st = { f: 0, n: 0, subs: new Set() };
    st.p = (S.user && k === S.user.toLowerCase() && S.games.length ? Promise.resolve(S.games)
      : ccSync(name, (t, f, n) => { st.f = f; st.n = n; for (const s of st.subs) s(st); }))
      .catch(e => { dl.delete(k); throw e; });
    dl.set(k, st);
  }
  return dl.get(k);
}
const CLOCKS = { bullet: ['15', '30', '60', '60+1', '120+1'], blitz: ['180', '180+2', '300', '300+3'], rapid: ['600', '600+5', '900+10'] };
const clockName = tc => { const [b, i] = tc.split('+').map(Number); const m = b >= 60 ? `${b / 60} min` : `${b} sec`; return i ? `${b / 60}+${i}` : m; };
const SPEED_NAME = { bullet: 'Bullet', blitz: 'Blitz', rapid: 'Rapid' };
// plain-language summary of a persona
function card(P) {
  const fw = top(P.firsts.w), fb = top(P.firsts.b), tw = fw.reduce((s, x) => s + x[1], 0), tb = fb.reduce((s, x) => s + x[1], 0);
  const pct = (x, t) => `${x[0]} ${Math.round(100 * x[1] / t)}%`;
  const traits = P.style.map((w, i) => [i, w]).filter(([, w]) => Math.abs(w) >= 0.15).sort((a, b) => Math.abs(b[1]) - Math.abs(a[1])).slice(0, 4)
    .map(([i, w]) => TRAITS[i][w > 0 ? 0 : 1] + (Math.abs(w) > 0.4 ? ' (a lot)' : ''));
  const errs = P.err.mult.map((m, b) => P.err.n[b] >= 15 ? `${BUCKET_NAMES[b]}: ${m >= 1 ? fx(m, 1) + '× as many' : fx(1 / m, 1) + '× fewer'}` : null).filter(Boolean);
  const c = P.check;
  return h('div', { class: 'clone-card' },
    h('h3', null, P.name, h('span', { class: 'muted' }, ` · ${SPEED_NAME[P.cls] || 'Bullet'} ~${P.rating} · ${fint(P.games)} games`)),
    h('p', null, h('b', null, 'As White: '), fw.slice(0, 3).map(x => pct(x, tw)).join(', ') || '—'),
    h('p', null, h('b', null, 'As Black: '), fb.slice(0, 3).map(x => pct(x, tb)).join(', ') || '—'),
    h('p', null, h('b', null, 'Speed: '), `opening ${fx(P.stats.open ?? 0, 2)}s a move, middlegame ${fx(P.stats.mid ?? 0, 2)}s, scramble ${fx(P.stats.low ?? 0, 2)}s · premoves ${Math.round(P.stats.premove * 100)}%`),
    h('p', null, h('b', null, 'Style vs typical players at their level: '), traits.join(', ') || 'very close to typical'),
    h('p', null, h('b', null, 'Mistakes vs typical: '), errs.join(' · ') || 'not enough data'),
    h('p', null, h('b', null, 'Results: '), `wins ${Math.round(100 * P.stats.wins / P.games)}% · flags opponents in ${Math.round(100 * P.stats.flagWins / P.games)}% · gets flagged in ${Math.round(100 * P.stats.flagLosses / P.games)}%`),
    h('p', { class: 'muted small' }, `Accuracy test on their ${c.positions} newest positions (games the clone never saw): the clone's top guess is their exact move ${Math.round(c.clone * 100)}% of the time, and it's in its top 3 ${Math.round(c.top3Clone * 100)}% (a plain human model at their rating: ${Math.round(c.maia * 100)}% / ${Math.round(c.top3Maia * 100)}%)${c.open ? `; openings ${Math.round(c.open[2] * 100)}%, middlegames ${Math.round(c.mid[2] * 100)}%` : ''}. It gives their real moves ${Math.round(100 * (Math.exp(c.llClone - c.llMaia) - 1))}% more probability on average. ${fint(Object.keys(P.tree).length)} opening positions memorised.`));
}

export async function render(root, preset) {
  if (game) game.kill();
  const boardEl = h('div', { class: 'cg-board-el' });
  const topRow = h('div', { class: 'clock-row' }, h('span', { class: 'who' }, 'Clone'), h('span', { class: 'clock' }, '—'));
  const botRow = h('div', { class: 'clock-row' }, h('span', { class: 'who' }, 'You'), h('span', { class: 'clock' }, '—'));
  const side = h('div', { class: 'box side' });
  root.replaceChildren(h('div', { class: 'page' }, h('div', { class: 'play-grid' }, h('div', null, topRow, h('div', { class: 'board-wrap' }, boardEl), botRow), side)));
  const cg = makeBoard(boardEl); const clock = new Clock(botRow.querySelector('.clock'), topRow.querySelector('.clock'));
  Maia.load().catch(() => {}); // get the human-move model ready while they type

  const who = h('input', { class: 'input', placeholder: 'any chess.com username', value: preset || prefs.get('cloneLast', S.user || ''), 'aria-label': 'Player to clone', autocomplete: 'off', spellcheck: 'false' });
  const load = h('button', { class: 'button', type: 'submit' }, 'Clone');
  const rebuild = h('button', { class: 'button small button-empty', type: 'button', hidden: true }, 'Rebuild from newest games');
  const msg = h('p', { class: 'muted small clone-msg' }), bar = h('div', { class: 'tbar clone-bar', hidden: true }, h('i')), cardBox = h('div');
  const fb = h('p', { class: 'fb' }), status = h('p', { class: 'muted small' });
  const speeds = h('div', { class: 'seg clone-speeds' }), note = h('p', { class: 'muted small' });
  const tc = h('select', { class: 'select' });
  const color = h('select', { class: 'select' }, h('option', { value: 'r' }, 'Random colour'), h('option', { value: 'w' }, 'I play White'), h('option', { value: 'b' }, 'I play Black'));
  const go = h('button', { class: 'button', disabled: true }, 'Play');
  tc.replaceChildren(...CLOCKS.bullet.map(t => h('option', { value: t }, clockName(t)))); tc.value = '60';
  side.replaceChildren(h('h2', null, 'Play the clone'),
    h('p', null, 'A bot that plays like one real person: their openings move for move, their habits, the mistakes they make when their clock runs low, and their real speed. Scout an opponent, or play yourself.'),
    h('form', { class: 'row', onsubmit: e => { e.preventDefault(); start(); } }, who, load), msg, bar, speeds, note, cardBox, rebuild, h('div', { class: 'row' }, tc, color, go), fb, status);
  rebuild.onclick = () => build(cls, true);

  // the progress bar only ever moves forward, and glides
  let shown = 0;
  const setBar = f => { f = Math.max(shown, Math.min(1, f)); shown = f; bar.hidden = false; bar.firstChild.style.width = (100 * f).toFixed(1) + '%'; };
  const resetBar = () => { shown = 0; bar.firstChild.style.width = '0%'; };

  let P = null, cls = null, name = '', counts = null, run = 0;
  // quietly start downloading while they type
  let typing = null;
  who.oninput = () => { clearTimeout(typing); const v = who.value.trim(); if (v.length >= 3) typing = setTimeout(() => gamesOf(v).p.catch(() => {}), 900); };

  function setSpeeds() {
    const fav = SPEEDS.filter(s => counts[s].n >= MIN_GAMES).sort((a, b) => counts[b].n - counts[a].n)[0];
    speeds.replaceChildren(...SPEEDS.map(s => {
      const n = counts[s].n, okS = n >= MIN_GAMES;
      return h('button', { type: 'button', 'aria-pressed': String(s === cls), disabled: !okS, title: okS ? `${fint(n)} ${s} games` : `Not enough ${s} games`,
        onclick: () => { if (s !== cls) build(s); } }, SPEED_NAME[s], h('small', null, okS ? fint(n) : '—'));
    }));
    const missing = SPEEDS.filter(s => counts[s].n < MIN_GAMES);
    note.textContent = missing.length && fav ? `${name} doesn't play much ${missing.join(' or ')}, so ${missing.length > 1 ? 'those aren\'t' : 'that isn\'t'} available. They mostly play ${fav}.` : '';
  }
  // one clock list for every speed, so bullet is always one click away; speeds they don't play are greyed out
  const speedOfTc = t => { const [b, i] = t.split('+').map(Number), e = b + 40 * (i || 0); return e < 180 ? 'bullet' : e < 600 ? 'blitz' : 'rapid'; };
  function setClocks() {
    const groups = SPEEDS.map(s => {
      const mine = Object.entries(counts[s].tcs).sort((a, b) => b[1] - a[1]).map(x => x[0]), okS = counts[s].n >= MIN_GAMES;
      const list = CLOCKS[s].slice(); for (const t of mine.slice(0, 2)) if (!list.includes(t) && +t.split('+')[0] <= 1800 && speedOfTc(t) === s) list.push(t);
      return h('optgroup', { label: SPEED_NAME[s] + (okS ? '' : ' · not enough games') },
        ...list.map(t => h('option', { value: t, disabled: !okS }, clockName(t) + (t === mine[0] && okS ? ' · their favourite' : ''))));
    });
    tc.replaceChildren(...groups);
    const mine = Object.entries(counts[cls].tcs).sort((a, b) => b[1] - a[1]).map(x => x[0]);
    tc.value = [...tc.options].some(o => o.value === mine[0]) && speedOfTc(mine[0]) === cls ? mine[0] : CLOCKS[cls][1] || CLOCKS[cls][0];
  }
  tc.onchange = () => { if (counts && speedOfTc(tc.value) !== cls) { const keep = tc.value; build(speedOfTc(keep)).then(() => { tc.value = keep; }); } };
  async function start() {
    name = who.value.trim(); if (!name) return who.focus();
    const my = ++run; load.disabled = true; go.disabled = true; rebuild.hidden = true; cardBox.replaceChildren(); speeds.replaceChildren(); note.textContent = ''; P = null; resetBar();
    try {
      const st = gamesOf(name);
      const tickDl = s => { if (my === run) { setBar(0.3 * s.f); msg.textContent = s.n ? `Reading ${name}'s games · ${fint(s.n)}` : `Finding ${name}…`; } };
      st.subs.add(tickDl); tickDl(st);
      const games = await st.p; st.subs.delete(tickDl); if (my !== run) return;
      counts = speedCounts(games);
      const fav = SPEEDS.filter(s => counts[s].n >= MIN_GAMES).sort((a, b) => counts[b].n - counts[a].n)[0];
      if (!fav) throw new Error(`${name} has fewer than ${MIN_GAMES} games at every speed, not enough to clone.`);
      prefs.set('cloneLast', name); kv.set('clonemeta:' + name.toLowerCase(), counts);
      await build(fav, false, games, my);
    } catch (e) { if (my === run) { msg.textContent = e.message; bar.hidden = true; toast(e.message, 'bad'); } }
    finally { load.disabled = false; }
  }
  async function build(s, force = false, games = null, my = ++run) {
    cls = s; prefs.set('cloneSpeed', s); setSpeeds(); setClocks(); go.disabled = true; rebuild.hidden = true; cardBox.replaceChildren();
    try {
      P = force ? null : await loadPersona(name, cls);
      if (!P) {
        games = games || await gamesOf(name).p;
        if (shown >= 1) resetBar(); setBar(0.3);
        msg.textContent = `Learning how ${name} plays ${cls}…`;
        await Maia.load();
        P = await buildPersona(name, games, (t, f) => { if (my === run) { setBar(0.3 + 0.7 * f); msg.textContent = `${name} · ${cls} · ${t.replace(/\s*[:(].*$/, '').replace(/…$/, '')}…`; } }, { cls });
        await savePersona(P);
      }
      if (my !== run) return;
      setBar(1); msg.textContent = ''; setTimeout(() => { if (my === run) bar.hidden = true; }, 500);
      cardBox.replaceChildren(card(P)); rebuild.hidden = false; go.disabled = false;
    } catch (e) { if (my === run) { msg.textContent = e.message; bar.hidden = true; P = null; } }
  }
  go.onclick = () => {
    if (!P) return; if (game) game.kill();
    const me = color.value === 'r' ? rnd(['w', 'b']) : color.value, [T, inc] = tc.value.split('+').map(Number);
    const pool = POOL[T];
    const myR = ME.user && ME.user.ratings && pool && ME.user.ratings[pool] ? ME.user.ratings[pool].r : P.elo;
    const bot = new ClonePlayer(P);
    topRow.querySelector('.who').textContent = `${P.name} (clone)`; fb.className = 'fb'; fb.textContent = 'Go.'; status.textContent = '';
    game = new Live({ cg, clock, fen: START, me, myTime: T, opTime: T, inc: inc || 0,
      pick: async ch => { const r = await bot.pick(ch, { left: clock.left('op'), oppLeft: clock.left('me'), base: T, oppElo: myR }); status.textContent = r.why.startsWith('book') ? `Book: ${r.why.slice(6)}.` : ''; return r.move; },
      delay: () => bot.last ? bot.last.ms : 300,
      onEnd: (res, why) => {
        fb.className = 'fb ' + (res === 'win' ? 'good' : res === 'loss' ? 'bad' : ''); fb.textContent = { win: 'You beat the clone. ', draw: 'Draw. ', loss: 'The clone won. ' }[res] + why;
        const s = bot.stats; status.textContent = `The clone played ${s.book} moves from ${P.name}'s own opening choices and ${s.human} in their style${s.errorsTilted ? `, with their clock-pressure mistake rate applied ${s.errorsTilted} times` : ''}.`;
        go.textContent = 'Rematch'; } });
    game.begin();
  };
  // opening the page never downloads or rebuilds: it just brings back the last clone, if it was built here before
  if (who.value) {
    const nm = who.value.trim(), meta = await kv.get('clonemeta:' + nm.toLowerCase(), null);
    if (meta) {
      name = nm; counts = meta; const want = prefs.get('cloneSpeed', null);
      cls = want && counts[want] && counts[want].n >= MIN_GAMES ? want : SPEEDS.filter(s => counts[s].n >= MIN_GAMES).sort((a, b) => counts[b].n - counts[a].n)[0];
      const p = cls && await loadPersona(name, cls);
      if (p) { P = p; setSpeeds(); setClocks(); cardBox.replaceChildren(card(P)); rebuild.hidden = false; go.disabled = false; }
    }
  }
}
export function cleanup() { if (game) game.kill(); }
