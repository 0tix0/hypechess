// Hypechess — somebody sent you a game: the last moves by themselves, the traitor on the table, and then it is your turn (AGPL-3.0-or-later)
import { h } from '../util.js';
import { Round } from '../round.js';
import { Stage, Sky, fen } from '../stage.js';
import { Pos, look, at, side, night, dusk } from '../shared/variant.js';
import { MODES, endText } from '../shared/room.js';
import { read, showSomeone } from '../shown.js';
import { signOf } from '../modesign.js';
import { calm } from '../feel.js';

let vid = 0, stage = null; export function cleanup() { vid++; if (stage) stage.kill(); stage = null; document.body.classList.remove('dark-out'); }
const PIECE = ['pawn', 'knight', 'bishop', 'rook', 'queen', 'king'];

export async function render(root, mode, code) {
  cleanup(); const my = vid, K = MODES[mode], g = K && read(mode, code); if (!g) return root.replaceChildren(h('div', { class: 'box friend-box' }, h('h2', null, 'This game can’t be shown'), h('p', { class: 'muted' }, 'The link is not complete, or it is from before the rules changed. You can play one yourself.'), h('a', { class: 'button big', href: '/modes' }, 'Play')));
  const T = mode === 'traitor', S = g.steps, ui = Round(root, { orientation: g.hero, still: true, onLive: () => see(at0), onView: i => see(i) }), me = g.hero === 'b' ? 1 : 0, foe = g.hero === 'w' ? 'b' : 'w', alive = () => my === vid, wait = ms => new Promise(r => setTimeout(r, ms)), hero = g.names[g.hero], other = g.names[foe], res = !g.win ? 'draw' : g.win === g.hero ? 'win' : 'loss'; let snaps = [g.first], at0 = 0, playing = false; ui.root.classList.add('mo-round', 'mo-' + mode, 'on', 'wt'); ui.metaEl.hidden = true;
  const say = h('p', { class: 'dm-l' }), panel = h('section', { class: 'panel mo-p' }, h('div', { class: 'mo-ph' }, signOf(mode), h('h1', null, K.name), h('a', { class: 'linkish', href: '/rules/' + (T ? 'traitor' : '#' + mode) }, 'Rules')), h('p', null, h('b', null, `${g.names.w} against ${g.names.b}. `), K.line)); ui.side.prepend(panel); ui.boardEl.parentNode.after(say); const sky = T ? Sky() : null; if (sky) ui.boardEl.parentNode.before(sky.el);
  const veil = h('div', { class: 'bl-cover mo-veil low', hidden: true }); ui.boardEl.parentNode.append(veil); ui.players({ name: other }, { name: hero }); ui.root.querySelectorAll('.r-clock').forEach(e => { e.hidden = true; });
  stage = Stage(ui.cg); const D = (p, last, all = false) => { ui.cg.set({ fen: fen(p), turnColor: p.t ? 'black' : 'white', lastMove: last || undefined, check: false, viewOnly: true, movable: { free: false, color: undefined, dests: new Map() } }); stage.dress(p, { me, all }); if (sky) { const n = night(p) && !all; sky.show(p, all); ui.root.classList.toggle('night', n); document.body.classList.toggle('dark-out', n); } };
  // the moment it is about: the last traitor that struck or was caught, else the end
  const keys = S.flatMap((s, i) => (s.spy || (s.acc && s.right) ? [i] : [])), key = keys.length ? keys.at(-1) : S.length - 1, from = Math.max(0, Math.min(key - 8, S.length - 10)), secret = q => (q.spy[me] >= 0 && q.b[q.spy[me]] > 0 ? `the ${PIECE[look(q.b[q.spy[me]])]} on ${at(q.spy[me])}` : null);
  function see(i) { if (playing) return; D(new Pos(snaps[Math.min(i, snaps.length - 1)]), i ? ui.list[i - 1] && ui.list[i - 1].last : null, i >= snaps.length - 1); }
  async function run() {
    playing = true; veil.hidden = true; snaps = [g.first]; ui.reset(fen(new Pos(g.first)), []); ui.result('', ''); const quiet = Stage(ui.cg, { quiet: true }), push = (r, p) => { snaps.push(p.save()); ui.push(r.san, fen(p), r.last); at0 = ui.list.length; };
    for (let i = 0; i < from; i++) if (!S[i].acc) { const p = new Pos(S[i].was); push(quiet.play(p, S[i].m, () => {}), p); } quiet.kill();
    let p = new Pos(S[from].was), z = T ? secret(p) : null; say.textContent = z ? `${z[0].toUpperCase() + z.slice(1)} works for ${hero}` : `Watch how ${g.names[g.win || g.hero]} does it`; D(p, ui.list.at(-1) && ui.list.at(-1).last); await wait(calm() ? 300 : 1200);
    for (let i = from; i < S.length; i++) {
      if (!alive()) return; const s = S[i], next = S[i + 1]; p = new Pos(s.was); if (s.day && i > from) { stage.sunrise(); z = secret(p); say.textContent = z ? `A new day. Now ${z} works for ${hero}` : 'A new day'; D(p, ui.list.at(-1) && ui.list.at(-1).last); await wait(1300); } if (!alive()) return;
      if (s.acc) { const k = PIECE[look(p.b[s.m & 63])], whose = p.t === me ? hero : other; say.textContent = `${whose} accuses the ${k} on ${at(s.m & 63)}`; stage.trial(s.m & 63, s.right, { good: s.right, title: s.right ? 'Traitor' : 'Innocent', sub: s.right ? `It worked for ${p.t === me ? other : hero}` : `${whose} loses the ${k}` }); await wait(2700); if (!alive()) return; const q = new Pos(next ? next.was : g.last); if (!next || !next.day) D(q, ui.list.at(-1) && ui.list.at(-1).last); if (snaps.length) snaps[snaps.length - 1] = q.save(); continue; }
      if (i === key) await wait(600); if (!alive()) return; const r = stage.play(p, s.m, l => D(p, l)); push(r, p); if (r.what === 'spy') { const own = side(new Pos(s.was).b[s.m & 63]) !== me, k = PIECE[r.piece]; say.textContent = own ? `${hero}’s traitor strikes` : `${hero}’s ${k} worked for ${other}`; stage.cinema(s.m >> 6 & 63, own ? 'The traitor strikes' : 'Betrayed', { good: own, storm: true }); await wait(1900); } else if (T && dusk(p) && i < S.length - 1) { stage.nightfall(); say.textContent = 'Night falls. Now the traitors can strike'; await wait(1500); } else await wait(620);
    }
    if (!alive()) return; playing = false; D(new Pos(g.last), ui.list.at(-1) && ui.list.at(-1).last, true); ui.result(g.win === 'w' ? '1-0' : g.win === 'b' ? '0-1' : '½-½', g.win ? `${g.names[g.win]} wins` : 'Draw'); say.textContent = g.win && endText(g.why, res) ? `${g.names[g.win]} wins` : 'Draw'; await wait(1300); if (!alive()) return;
    veil.hidden = false; veil.replaceChildren(h('div', { class: 'mo-share' }, h('b', null, 'Now you'), h('div', { class: 'row' }, h('a', { class: 'button big', href: `/modes/${mode}/friend` }, 'Play a friend'), h('a', { class: 'button button-empty big', href: `/modes/${mode}/play` }, 'Play the computer')), h('span', null, 'Free, no account needed. ', h('button', { class: 'linkish', type: 'button', onclick: run }, 'Watch it again'))));
  }
  ui.after(h('button', { class: 'button button-empty', type: 'button', onclick: () => showSomeone(g, `${g.names.w} against ${g.names.b}, ${K.name}`, location.href) }, 'Send it on')); run();
}
