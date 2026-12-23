// hypechess — section tabs (AGPL-3.0-or-later)
import { h } from '../util.js';
export const SECTIONS = {
  play: [],
  clone: [],
  bullet: [],
  blunders: [],
  puzzles: [['puzzles', 'Puzzles'], ['puzzles/themes', 'Your themes']],
  train: [['train/daily', 'Daily 5'], ['train/fix', 'Blunders'], ['train/recap', 'Recaptures'], ['train/won', 'Won positions'], ['train/mates', 'Mates'], ['train/speedrun', 'Openings']],
  analysis: [],
};
export function tabs(section, active) {
  if (!SECTIONS[section] || !SECTIONS[section].length) return null;
  return h('div', { class: 'tabs', role: 'tablist' }, ...SECTIONS[section].map(([k, t]) => h('a', { href: '/' + k, class: k === active ? 'active' : '', role: 'tab', 'aria-selected': k === active ? 'true' : 'false' }, t)));
}
