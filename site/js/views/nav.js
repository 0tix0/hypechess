// hypechess — section tabs (AGPL-3.0-or-later)
import { h } from '../util.js';
export const SECTIONS = {
  play: [['', 'Bots'], ['play/clone', 'Clone'], ['play/replay', 'Replay losses']],
  train: [['train/daily', 'Daily 5'], ['train/fix', 'Blunders'], ['train/recap', 'Recaptures'], ['train/won', 'Won positions'], ['train/mates', 'Mates'], ['train/speedrun', 'Openings']],
  analysis: [['analysis', 'Overview'], ['analysis/games', 'Games'], ['analysis/insights', 'Insights'], ['analysis/openings', 'Openings']],
};
export function tabs(section, active) {
  return h('div', { class: 'tabs', role: 'tablist' }, ...SECTIONS[section].map(([k, t]) => h('a', { href: '#/' + k, class: k === active ? 'active' : '', role: 'tab', 'aria-selected': k === active ? 'true' : 'false' }, t)));
}
