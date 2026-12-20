// hypechess — section tabs (AGPL-3.0-or-later)
import { h } from '../util.js';
export const SECTIONS = {
  play: [],
  clone: [],
  bullet: [['bullet', 'Premove'], ['bullet/flag', 'Flag'], ['bullet/scramble', 'Scramble']],
  puzzles: [['puzzles', 'Rated'], ['puzzles/storm', 'Storm'], ['puzzles/streak', 'Streak'], ['puzzles/themes', 'Your themes']],
  train: [['train/daily', 'Daily 5'], ['train/fix', 'Blunders'], ['train/recap', 'Recaptures'], ['train/won', 'Won positions'], ['train/mates', 'Mates'], ['train/speedrun', 'Openings']],
  analysis: [['analysis', 'Overview'], ['analysis/games', 'Games'], ['analysis/import', 'Review a PGN']],
};
export function tabs(section, active) {
  if (!SECTIONS[section] || !SECTIONS[section].length) return null;
  return h('div', { class: 'tabs', role: 'tablist' }, ...SECTIONS[section].map(([k, t]) => h('a', { href: '/' + k, class: k === active ? 'active' : '', role: 'tab', 'aria-selected': k === active ? 'true' : 'false' }, t)));
}
