// Hypechess — company at the board: in an ordinary game, too, somebody sits opposite you (AGPL-3.0-or-later)
// The five levels are the same faces as in the modes. This file only listens: it never touches the game, the clocks or the moves.
import { h, kv } from './util.js';
import { Seat } from './talk.js';
import { face } from './cast.js';
import { FOES } from './foes.js';
import { haunt } from './haunt.js';
import { botLevel, botName } from './config.js';

export const LADDER = ['pawn', 'rook', 'king', 'knight', 'queen', 'bishop', 'traitor'];
export const whoIs = r => (r === 'other' ? 'other' : LADDER[(botLevel(r) || 3) - 1] || 'queen'), nameOf = r => (r === 'other' ? FOES.other.name : botName(r));
// what they are like in ordinary chess
export const STYLE = { pawn: 'New player', rook: 'Casual player', king: 'Club player', knight: 'Strong player', queen: 'Engine, aims at your weak openings', bishop: 'Engine', traitor: 'Engine', other: 'New player. It learns while you play.' };
// how it stands between you: { pawn: { w, l, d, run } }
export const met = () => kv.get('met', {});
export const count = async (who, res) => { const S = await met(), x = { w: 0, l: 0, d: 0, run: 0, ...S[who] }; if (res === 'win') { x.w++; x.run = Math.max(1, x.run + 1); } else if (res === 'loss') { x.l++; x.run = Math.min(-1, x.run - 1); } else x.d++; S[who] = x; await kv.set('met', S); return x; };
export const strange = async () => { const a = (await met()).pawn, b = await kv.get('modes', {}); return !!(a && (a.w || a.l >= 3)) || Object.values(b).some(m => m && m.foes && m.foes.pawn && (m.foes.pawn.w || m.foes.pawn.l >= 3)); };

const KIND = 'pnbrqk', at = (fen, sq) => { const row = fen.split(' ')[0].split('/')[8 - +sq[1]]; let x = sq.charCodeAt(0) - 97; for (const c of row) { if (c > '0' && c < '9') { x -= +c; if (x < 0) return null; } else if (!x--) return c; } return null; };
const score = x => (x && x.w + x.l + x.d ? `${x.w}–${x.l}` : '');
// ui: the game on the page (round.js) · r: which bot · base: seconds on the clock
export async function company(ui, r, { base = 60, tc = '' } = {}) {
  const who = whoIs(r), F = FOES[who], S = (await met())[who], name = nameOf(r), quiet = base <= 30, sum = h('span', { class: 'seat-s', title: 'You against ' + name }, score(S)); let dead = false, done = false, slips = 0;
  const square = s => { const b = ui.boardEl.getBoundingClientRect(), x = s.charCodeAt(0) - 97, y = +s[1] - 1, q = ui.cg.orientation === 'black'; return [b.left + ((q ? 7 - x : x) + .5) * b.width / 8, b.top + ((q ? y : 7 - y) + .5) * b.height / 8]; };
  const seat = Seat(who, { square, quiet, name }), card = h('section', { class: 'panel seat-p', 'aria-label': 'Your opponent' }, h('header', null, h('h2', { class: 'seat-n' }, name), sum, tc ? h('small', null, tc) : null), seat.card);
  ui.root.classList.add('co-round', 'vs-on'); ui.side.prepend(card); ui.root.querySelector('.r-top').append(seat.tip); const set = ui.players; ui.players = (a, b) => set({ ...a, name, pic: seat.small, bot: true }, b);
  const ghost = who === 'other' ? haunt(ui, seat) : null, push = ui.push;
  ui.push = (san, fen, last, mv) => {
    const was = ui.list.length ? ui.list.at(-1).fen : ui.start, out = push(san, fen, last, mv); if (dead || done) return out;
    try {
      const mine = was.split(' ')[1] === ui.me, hit = san.includes('x') ? KIND.indexOf((at(was, last[1]) || 'p').toLowerCase()) : -1, check = /\+$/.test(san);
      if (hit >= 0) seat.hear(mine ? 'took' : 'lost', { k: hit, to: last[1] }); else if (check) seat.hear(mine ? 'checked' : 'check', { to: last[1] }); else seat.hear(mine ? 'moved' : 'answered', { to: last[1] });
      if (ghost && !mine && hit > 0) { slips++; setTimeout(() => (slips === 2 || (hit === 4 && slips > 1) ? ghost.scare() : ghost.strike(1.7)), 300); } if (ghost && ui.list.length === 24) ghost.night(true);
    } catch (e) { console.error(e); } return out;
  };
  return { who, name, seat, card,
    hello() { if (!dead) seat.hear(S && S.run > 0 ? 'won' : S && S.run < 0 ? 'lost' : 'hello'); },
    // the game is over: res is how it went for you
    async over(res) { if (done) return; done = true; if (res === 'abort') return; ui.root.classList.add('over'); seat.hear(res === 'win' ? 'loss' : res === 'loss' ? 'win' : 'even'); if (res === 'win') setTimeout(() => { if (!dead) seat.fall(); }, 500); if (ghost) { ghost.night(false); if (res === 'loss') setTimeout(() => ghost.scare(), 1500); } else if (who === 'pawn' && res === 'win' && !(S && S.w)) setTimeout(() => { if (!dead) seat.glitch(130); }, 3600); const x = await count(who, res); sum.textContent = score(x); },
    end() { if (dead) return; dead = true; ui.push = push; if (ghost) ghost.end(); seat.end(); } };
}
// the button to whoever comes after this one
export const nextButton = (r, bots, onclick) => { const L = bots.slice().sort((a, b) => a.r - b.r), n = L[L.findIndex(b => b.r === +r) + 1]; if (!n) return null; return h('button', { class: 'button big nx', onclick: () => onclick(n.r) }, face(whoIs(n.r), { cls: 'nx-f', still: true }).el, h('span', null, h('small', null, 'Next'), h('b', null, botName(n.r)))); };
