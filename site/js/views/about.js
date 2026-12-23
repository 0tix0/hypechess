import { CFG, ready as cfgReady } from '../config.js';
// hypechess — Licences (AGPL-3.0-or-later)
import { h, link } from '../util.js';

const CREDITS = [
  ['chess.js', 'move rules', 'BSD-2-Clause', 'https://github.com/jhlywa/chess.js'],
  ['Stockfish 17.1', 'engine (via stockfish.js)', 'GPL-3.0', 'https://stockfishchess.org'],
  ['Maia-3', 'bots, and the base of our clone engine', 'AGPL-3.0', 'https://huggingface.co/UofTCSSLab/Maia3-5M'],
  ['ONNX Runtime Web', 'runs Maia-3 and our clone engine', 'MIT', 'https://github.com/microsoft/onnxruntime'],
  ['Lichess puzzles', 'puzzles', 'CC0-1.0', 'https://database.lichess.org/#puzzles'],
  ['Kenney impact and casino sounds', 'recordings our own move sounds are made from', 'CC0', 'https://kenney.nl'],
  ['Lichess sounds', 'sounds', 'AGPL-3.0-or-later; standard set with permission', 'https://github.com/lichess-org/lila/tree/master/public/sound'],
  ['Lichess board textures', 'wood, walnut, marble and other boards', 'AGPL-3.0-or-later', 'https://github.com/lichess-org/lila/tree/master/public/images/board'],
  ['cburnett, merida pieces', 'piece sets', 'GPL-2.0-or-later', 'https://github.com/lichess-org/lila/tree/master/public/piece'],
  ['chessnut pieces', 'piece set', 'Apache-2.0', 'https://github.com/lichess-org/lila/tree/master/public/piece'],
  ['pirouetti pieces', 'piece set', 'AGPL-3.0-or-later', 'https://github.com/lichess-org/lila/tree/master/public/piece'],
  ['fantasy pieces', 'piece set', 'MIT', 'https://github.com/maurimo/chess-art'],
  ['Lichess chess-openings', 'opening names', 'CC0-1.0', 'https://github.com/lichess-org/chess-openings'],
  ['Noto Sans', 'font', 'OFL-1.1', 'https://fonts.google.com/noto/specimen/Noto+Sans'],
  ['chess.com Published-Data API', 'your public games', 'chess.com terms', 'https://support.chess.com/en/articles/9650547-published-data-api'],
];

export async function render(root) {
  await cfgReady; const extra = CFG.v.content.about;
  root.replaceChildren(h('div', { class: 'box about' },
    h('h1', null, 'Licences'),
    ...(extra ? extra.split(/\n{2,}/).map(t => h('p', null, t)) : []),
    h('p', null, link('https://github.com/0tix0/hypechess', 'Hypechess source'), ', AGPL-3.0-or-later'),
    h('div', { class: 'tbl' }, h('table', { class: 'slist' },
      h('thead', null, h('tr', null, h('th', null, 'Uses'), h('th', null, 'For'), h('th', null, 'Licence'))),
      h('tbody', null, ...CREDITS.map(([n, f, l, u]) => h('tr', null, h('td', null, link(u, n)), h('td', null, f), h('td', null, l))))))));
}
