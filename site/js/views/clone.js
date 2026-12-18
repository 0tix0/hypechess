// hypechess — Play the clone: a bot that plays like one specific person (AGPL-3.0-or-later)
// The persona (their openings, speed, style, mistakes) is built from their real games by brain/persona.js
// and stored in this browser; the moves come from brain/clone.js. Nothing here is Stockfish.
import { h, fx, fint, toast, rnd, prefs } from '../util.js';
import { S, ccSync } from '../data.js';
import { START } from '../chesslib.js';
import { makeBoard, Clock, Live } from '../board.js';
import { ME, POOL } from '../account.js';
import { Maia, BUCKET_NAMES } from '../brain/maia.js';
import { buildPersona, loadPersona, savePersona } from '../brain/persona.js';
import { ClonePlayer } from '../brain/clone.js';
import { TRAITS } from '../brain/features.js';

let game = null;
const top = o => Object.entries(o).sort((a, b) => b[1] - a[1]);

async function gamesOf(name, onP) {
  if (S.user && name.toLowerCase() === S.user.toLowerCase() && S.games.length) return S.games;
  return ccSync(name, onP);
}
// plain-language summary of a persona
function card(P) {
  const fw = top(P.firsts.w), fb = top(P.firsts.b), tw = fw.reduce((s, x) => s + x[1], 0), tb = fb.reduce((s, x) => s + x[1], 0);
  const pct = (x, t) => `${x[0]} ${Math.round(100 * x[1] / t)}%`;
  const traits = P.style.map((w, i) => [i, w]).filter(([, w]) => Math.abs(w) >= 0.15).sort((a, b) => Math.abs(b[1]) - Math.abs(a[1])).slice(0, 4)
    .map(([i, w]) => TRAITS[i][w > 0 ? 0 : 1] + (Math.abs(w) > 0.4 ? ' (a lot)' : ''));
  const errs = P.err.mult.map((m, b) => P.err.n[b] >= 15 ? `${BUCKET_NAMES[b]}: ${m >= 1 ? fx(m, 1) + '× as many' : fx(1 / m, 1) + '× fewer'}` : null).filter(Boolean);
  const c = P.check;
  return h('div', { class: 'clone-card' },
    h('h3', null, P.name, h('span', { class: 'muted' }, ` · ~${P.rating} · ${fint(P.games)} bullet games`)),
    h('p', null, h('b', null, 'As White: '), fw.slice(0, 3).map(x => pct(x, tw)).join(', ') || '—'),
    h('p', null, h('b', null, 'As Black: '), fb.slice(0, 3).map(x => pct(x, tb)).join(', ') || '—'),
    h('p', null, h('b', null, 'Speed: '), `opening ${fx(P.stats.open ?? 0, 2)}s a move, middlegame ${fx(P.stats.mid ?? 0, 2)}s, scramble ${fx(P.stats.low ?? 0, 2)}s · premoves ${Math.round(P.stats.premove * 100)}%`),
    h('p', null, h('b', null, 'Style vs typical players at their level: '), traits.join(', ') || 'very close to typical'),
    h('p', null, h('b', null, 'Mistakes vs typical: '), errs.join(' · ') || 'not enough data'),
    h('p', null, h('b', null, 'Results: '), `wins ${Math.round(100 * P.stats.wins / P.games)}% · flags opponents in ${Math.round(100 * P.stats.flagWins / P.games)}% · gets flagged in ${Math.round(100 * P.stats.flagLosses / P.games)}%`),
    h('p', { class: 'muted small' }, `Accuracy test on their ${c.positions} newest positions (games the clone never saw): the clone's top guess is their exact move ${Math.round(c.clone * 100)}% of the time, and it's in its top 3 ${Math.round(c.top3Clone * 100)}% (a plain human model at their rating: ${Math.round(c.maia * 100)}% / ${Math.round(c.top3Maia * 100)}%). It gives their real moves ${Math.round(100 * (Math.exp(c.llClone - c.llMaia) - 1))}% more probability on average. ${fint(Object.keys(P.tree).length)} opening positions memorised.`));
}

export async function render(root, preset) {
  if (game) game.kill();
  const boardEl = h('div', { class: 'cg-board-el' });
  const topRow = h('div', { class: 'clock-row' }, h('span', { class: 'who' }, 'Clone'), h('span', { class: 'clock' }, '—'));
  const botRow = h('div', { class: 'clock-row' }, h('span', { class: 'who' }, 'You'), h('span', { class: 'clock' }, '—'));
  const side = h('div', { class: 'box side' });
  root.replaceChildren(h('div', { class: 'page' }, h('div', { class: 'play-grid' }, h('div', null, topRow, h('div', { class: 'board-wrap' }, boardEl), botRow), side)));
  const cg = makeBoard(boardEl); const clock = new Clock(botRow.querySelector('.clock'), topRow.querySelector('.clock'));

  const who = h('input', { class: 'input', placeholder: 'any chess.com username', value: preset || prefs.get('cloneLast', S.user || ''), 'aria-label': 'Player to clone' });
  const load = h('button', { class: 'button', type: 'submit' }, 'Build clone');
  const rebuild = h('button', { class: 'button small button-empty', type: 'button', hidden: true }, 'Rebuild from newest games');
  const msg = h('p', { class: 'muted small' }), bar = h('div', { class: 'tbar', hidden: true }, h('i')), cardBox = h('div');
  const fb = h('p', { class: 'fb' }), status = h('p', { class: 'muted small' });
  const tc = h('select', { class: 'select' }, ...[[30, '30 seconds'], [15, '15 seconds'], [60, '1 minute'], [120, '2 minutes']].map(([v, t]) => h('option', { value: v }, t)));
  const color = h('select', { class: 'select' }, h('option', { value: 'r' }, 'Random colour'), h('option', { value: 'w' }, 'I play White'), h('option', { value: 'b' }, 'I play Black'));
  const go = h('button', { class: 'button', disabled: true }, 'Play');
  side.replaceChildren(h('h2', null, 'Play the clone'),
    h('p', null, 'A bot that plays like one real person: their openings move for move, their habits, the mistakes they make when their clock runs low, and their real speed. Scout an opponent, or play yourself.'),
    h('form', { class: 'row', onsubmit: e => { e.preventDefault(); build(false); } }, who, load), msg, bar, cardBox, rebuild, h('div', { class: 'row' }, tc, color, go), fb, status);
  rebuild.onclick = () => build(true);

  let P = null;
  const setBar = f => { bar.hidden = false; bar.firstChild.style.width = Math.round(100 * f) + '%'; };
  async function build(force) {
    const name = who.value.trim(); if (!name) return who.focus();
    load.disabled = true; go.disabled = true; rebuild.hidden = true; cardBox.replaceChildren();
    try {
      P = force ? null : await loadPersona(name);
      if (!P) {
        Maia.onProgress = (g, t) => { msg.textContent = `Downloading the human-move model (${fx(g / 1e6, 1)} of ${fx(t / 1e6, 1)} MB, once)…`; setBar(0.1 * g / t); };
        const games = await gamesOf(name, t => { msg.textContent = t; });
        msg.textContent = 'Starting the model…'; await Maia.load();
        P = await buildPersona(name, games, (t, f) => { msg.textContent = t; setBar(f); });
        await savePersona(P);
      } else await Maia.load();
      prefs.set('cloneLast', name); msg.textContent = ''; bar.hidden = true;
      cardBox.replaceChildren(card(P)); rebuild.hidden = false; go.disabled = false;
    } catch (e) { msg.textContent = e.message; bar.hidden = true; toast(e.message, 'bad'); P = null; }
    finally { load.disabled = false; Maia.onProgress = null; }
  }
  go.onclick = () => {
    if (!P) return; if (game) game.kill();
    const me = color.value === 'r' ? rnd(['w', 'b']) : color.value, T = +tc.value;
    const myR = ME.user && ME.user.ratings && ME.user.ratings[POOL[T]] ? ME.user.ratings[POOL[T]].r : P.elo;
    const bot = new ClonePlayer(P);
    topRow.querySelector('.who').textContent = `${P.name} (clone)`; fb.className = 'fb'; fb.textContent = 'Go.'; status.textContent = '';
    game = new Live({ cg, clock, fen: START, me, myTime: T, opTime: T,
      pick: async ch => { const r = await bot.pick(ch, { left: clock.left('op'), base: T, oppElo: myR }); status.textContent = r.why.startsWith('book') ? `Book: ${r.why.slice(6)}.` : ''; return r.move; },
      delay: () => bot.last ? bot.last.ms : 300,
      onEnd: (res, why) => {
        fb.className = 'fb ' + (res === 'win' ? 'good' : res === 'loss' ? 'bad' : ''); fb.textContent = { win: 'You beat the clone. ', draw: 'Draw. ', loss: 'The clone won. ' }[res] + why;
        const s = bot.stats; status.textContent = `The clone played ${s.book} moves from ${P.name}'s own opening choices and ${s.human} in their style${s.errorsTilted ? `, with their clock-pressure mistake rate applied ${s.errorsTilted} times` : ''}.`;
        go.textContent = 'Rematch'; } });
    game.begin();
  };
  if (who.value) { const p = await loadPersona(who.value.trim()); if (p) { P = p; cardBox.replaceChildren(card(P)); rebuild.hidden = false; go.disabled = false; Maia.load().catch(() => {}); } }
}
export function cleanup() { if (game) game.kill(); }
