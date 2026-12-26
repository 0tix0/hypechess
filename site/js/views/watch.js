// Hypechess — somebody sent you a game: the last moves by themselves, the secret on the table, and then it is your turn (AGPL-3.0-or-later)
import { h } from '../util.js';
import { Round } from '../round.js';
import { Stage, fen } from '../stage.js';
import { Pos, look, at } from '../shared/variant.js';
import { MODES, endText } from '../shared/room.js';
import { read, showSomeone } from '../shown.js';
import { signOf } from '../modesign.js';
import { calm } from '../feel.js';

let vid = 0, stage = null; export function cleanup() { vid++; if (stage) stage.kill(); stage = null; }
const PIECE = ['pawn', 'knight', 'bishop', 'rook', 'queen', 'king'], WORD = { traitor: 'traitor', 'undercover-queen': 'secret queen', 'secret-king': 'second king', bomb: 'bomb' }, SAY = { spy: 'The traitor strikes', open: 'That was no pawn', king: 'That was a king', boom: 'Boom!', queen: 'A queen in disguise' };

export async function render(root, mode, code) {
  cleanup(); const my = vid, g = read(mode, code), K = MODES[mode]; if (!g) return root.replaceChildren(h('div', { class: 'box friend-box' }, h('h2', null, 'This link is not complete'), h('p', { class: 'muted' }, 'Ask for it again, or play a game yourself.'), h('a', { class: 'button big', href: '/modes' }, 'Choose a mode')));
  const ui = Round(root, { orientation: g.hero, still: true, onLive: () => see(at0), onView: i => see(i) }), me = g.hero === 'b' ? 1 : 0, foe = g.hero === 'w' ? 'b' : 'w', snaps = [g.first], alive = () => my === vid, wait = ms => new Promise(r => setTimeout(r, ms)); let at0 = 0, playing = false; ui.root.classList.add('mo-round', 'on', 'wt'); ui.metaEl.hidden = true;
  const p0 = new Pos(g.first), whose = c => { const s = p0.spy[c === 'b' ? 1 : 0]; return s < 0 || !WORD[mode] ? null : `${PIECE[look(p0.b[s])]} on ${at(s)}`; }, sec = whose(g.hero), res = !g.win ? 'draw' : g.win === g.hero ? 'win' : 'loss';
  const say = h('p', { class: 'dm-l' }), panel = h('section', { class: 'panel mo-p' }, h('div', { class: 'mo-ph' }, signOf(mode), h('h1', null, K.name), h('a', { class: 'linkish', href: '/rules/' + (mode === 'traitor' ? 'traitor' : '#' + mode) }, 'Rules')), h('p', null, h('b', null, `${g.names.w} against ${g.names.b}. `), K.line), sec ? h('p', null, `${g.names[g.hero]}’s ${WORD[mode]} is the ${sec}.`) : ''); ui.side.prepend(panel); ui.boardEl.parentNode.after(say);
  const veil = h('div', { class: 'bl-cover mo-veil low', hidden: true }); ui.boardEl.parentNode.append(veil); ui.players({ name: g.names[foe] }, { name: g.names[g.hero] }); ui.root.querySelectorAll('.r-clock').forEach(e => { e.hidden = true; });
  stage = Stage(ui.cg); const D = (p, last, all = false) => { ui.cg.set({ fen: fen(p), turnColor: p.t ? 'black' : 'white', lastMove: last || undefined, check: false, viewOnly: true, movable: { free: false, color: undefined, dests: new Map() } }); stage.dress(p, { me, all }); };
  // the moment it is about: the last secret that came out, else the end
  const T = new Pos(g.first), quietly = []; { const hush = Stage(ui.cg, { quiet: true }); for (const m of g.raw) { const was = T.b[m >> 6 & 63], spy = T.traitor && T.spy[T.t] === (m & 63) && (T.b[m & 63] & 1 << 14 ? 1 : 0) !== T.t, bomb = T.bomb && T.spy[1 - T.t] === (m >> 6 & 63) && was > 0, king = was > 0 && was & 1 << 13 && look(was) !== 5; quietly.push(spy ? 'spy' : m >> 12 === 6 ? 'open' : bomb ? 'boom' : king ? 'king' : ''); T.make(m); } hush.kill(); } const keys = quietly.flatMap((w, i) => (w ? [i] : [])), key = keys.length ? keys.at(-1) : g.raw.length - 1, from = Math.max(0, Math.min(key - 8, g.raw.length - 10));
  function see(i) { if (playing) return; const p = new Pos(snaps[Math.min(i, snaps.length - 1)]); D(p, i ? ui.list[i - 1] && ui.list[i - 1].last : null, i >= g.raw.length); }
  async function run() {
    playing = true; veil.hidden = true; snaps.length = 1; const p = new Pos(g.first); ui.reset(fen(p), []); ui.result('', ''); say.textContent = sec ? `Keep an eye on the ${PIECE[look(p0.b[p0.spy[me]])]} that starts on ${at(p0.spy[me])}` : `Watch how ${g.names[g.win || g.hero]} does it`; const quiet = Stage(ui.cg, { quiet: true });
    for (let i = 0; i < from; i++) { const r = quiet.play(p, g.raw[i], () => {}); snaps.push(p.save()); ui.push(r.san, fen(p), r.last); } quiet.kill(); at0 = ui.list.length; D(p, ui.list.at(-1) && ui.list.at(-1).last); await wait(calm() ? 300 : 1100);
    for (let i = from; i < g.raw.length; i++) { if (!alive()) return; if (i === key && quietly[i]) await wait(650); const r = stage.play(p, g.raw[i], l => D(p, l)); snaps.push(p.save()); ui.push(r.san, fen(p), r.last); at0 = ui.list.length; const t = SAY[r.what]; if (t && i >= key - 1) { say.textContent = t; stage.cinema(g.raw[i] >> 6 & 63, t, { good: true }); await wait(1900); } else await wait(620); }
    if (!alive()) return; playing = false; D(p, ui.list.at(-1).last, true); ui.result(g.win === 'w' ? '1-0' : g.win === 'b' ? '0-1' : '½-½', g.win ? `${g.names[g.win]} wins` : 'Draw'); say.textContent = sec && whose(foe) ? `${g.names[foe]}’s ${WORD[mode]} was the ${whose(foe)}` : endText(g.why, res) && g.win ? `${g.names[g.win]} wins` : ''; await wait(1300); if (!alive()) return;
    veil.hidden = false; veil.replaceChildren(h('div', { class: 'mo-share' }, h('b', null, 'Now you'), h('div', { class: 'row' }, h('a', { class: 'button big', href: `/modes/${mode}/friend` }, 'Play a friend'), h('a', { class: 'button button-empty big', href: `/modes/${mode}/play` }, 'Play the computer')), h('span', null, 'Free, no account needed. ', h('button', { class: 'linkish', type: 'button', onclick: run }, 'Watch it again'))));
  }
  ui.after(h('button', { class: 'button button-empty', type: 'button', onclick: () => showSomeone(g, `${g.names.w} against ${g.names.b}, ${K.name}`) }, 'Send it on')); run();
}
