// hypechess — section tabs (AGPL-3.0-or-later)
import { h } from '../util.js';
export const SECTIONS = {
  play: [],
  clone: [],
  bullet: [],
  blunders: [],
  puzzles: [],
  train: [],
  analysis: [],
};
export function tabs(section, active) {
  if (!SECTIONS[section] || !SECTIONS[section].length) return null;
  return h('div', { class: 'tabs', role: 'tablist' }, ...SECTIONS[section].map(([k, t]) => h('a', { href: '/' + k, class: k === active ? 'active' : '', role: 'tab', 'aria-selected': k === active ? 'true' : 'false' }, t)));
}
