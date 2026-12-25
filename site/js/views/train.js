// Hypechess — the addresses under /train: the run itself, what costs you points, games to win back, and the other exercises (AGPL-3.0-or-later)
import { h, go, kv } from '../util.js';
import { stageOf } from '../pace.js';

let cur = null; export function cleanup() { if (cur) { cur.dead = true; cur.stop && cur.stop(); } cur = null; }
const VIEW = { '': () => import('./run.js'), points: () => import('./points.js'), back: () => import('./back.js') }, RUNS = { 'missed-mates': 'mates', 'free-or-trap': 'traps' };

export async function render(root, which = '', arg) {
  cleanup(); const cx = cur = { dead: false, stop: null }; if (['today', 'warmup', 'minefield'].includes(which)) return go('/train', true); if (which === 'more') return more(root);
  const run = RUNS[which], load = VIEW[which] || (run ? () => import('./rush.js') : stageOf(which) ? () => import('./race.js') : null); if (!load) return go('/train', true);
  const m = await load(); if (cx.dead) return; cx.stop = m.cleanup; return m.render(root, ...(run ? [run] : VIEW[which] ? [arg] : [which]));
}
async function more(root) {
  const M = await kv.get('modes', {}), row = (href, t, sub) => h('a', { href }, h('b', null, t), h('span', null, sub)), part = (t, ...rows) => h('section', null, h('h2', null, t), ...rows);
  root.replaceChildren(h('div', { class: 'cp mo3' }, h('header', null, h('div', null, h('h1', null, 'More exercises'))), h('div', { class: 'mo3-l' },
    part('Speed, for bullet', row('/train/opening', 'Opening sprint', 'Your own first eight moves, fast'), row('/train/answers', 'Reactions', 'They take, check or attack: answer at once'), row('/train/winning', 'Winning positions', 'A rook up: finish it on the clock'), row('/train/scramble', 'Time scramble', 'Five seconds left')),
    part('Eyes', row('/train/missed-mates', 'Missed mates', M.mates && M.mates.best ? `Your best is ${M.mates.best} in a minute` : 'Mate in one, one minute'), row('/train/free-or-trap', 'Free or trap', M.traps && M.traps.best ? `Your best is ${M.traps.best} in a minute` : 'Take the piece, or leave it'), row('/puzzles', 'Puzzles', 'Picked for your level')),
    part('Your games', row('/train', 'Train', 'Moments from your own games'), row('/train/back', 'Win it back', 'Games you were winning and lost'), row('/blunders', 'Your blunders', 'One by one, until you find the right move')))));
}
