import { CFG, ready as cfgReady } from '../config.js';
// hypechess — About (AGPL-3.0-or-later)
import { h, link } from '../util.js';

const CREDITS = [
  ['chessground', 'board', 'GPL-3.0-or-later', 'https://github.com/lichess-org/chessground'],
  ['chess.js', 'move rules', 'BSD-2-Clause', 'https://github.com/jhlywa/chess.js'],
  ['Stockfish 17.1', 'engine (via stockfish.js)', 'GPL-3.0', 'https://stockfishchess.org'],
  ['Lichess sfx sounds (Enigmahack)', 'move, capture, start, win, loss, draw, low time', 'AGPL-3.0-or-later', 'https://github.com/lichess-org/lila/tree/master/public/sound/sfx'],
  ['alpha pieces', 'piece set (Eric Bentzen)', 'free for personal non-commercial use', 'https://github.com/lichess-org/lila/tree/master/public/piece'],
  ['Lichess board textures', 'wood, walnut, marble and other boards', 'AGPL-3.0-or-later', 'https://github.com/lichess-org/lila/tree/master/public/images/board'],
  ['cburnett, merida pieces', 'piece sets', 'GPL-2.0-or-later', 'https://github.com/lichess-org/lila/tree/master/public/piece'],
  ['pirouetti pieces', 'piece set', 'AGPL-3.0-or-later', 'https://github.com/lichess-org/lila/tree/master/public/piece'],
  ['chessnut pieces', 'piece set', 'Apache-2.0', 'https://github.com/lichess-org/lila/tree/master/public/piece'],
  ['fantasy pieces', 'piece set', 'MIT', 'https://github.com/lichess-org/lila/tree/master/public/piece'],
  ['Lichess chess-openings', 'opening names', 'CC0-1.0', 'https://github.com/lichess-org/chess-openings'],
  ['Noto Sans', 'font', 'OFL-1.1', 'https://fonts.google.com/noto/specimen/Noto+Sans'],
  ['chess.com Published-Data API', 'your public games', 'chess.com terms', 'https://support.chess.com/en/articles/9650547-published-data-api'],
];

export async function render(root) {
  await cfgReady; const extra = CFG.v.content.about;
  root.replaceChildren(h('div', { class: 'box about' },
    h('h1', null, 'About ' + CFG.v.look.siteName),
    ...(extra ? extra.split(/\n{2,}/).map(t => h('p', null, t)) : []),
    h('p', null, 'Hypechess is a free bullet chess site: play 15s, 30s, 1+0 and 2+0 against human-like bots, analyse your chess.com and Lichess games, and train on your own blunders.'),
    h('p', null, 'Made by ', h('b', null, 'Tix'), '. Discord: ', h('b', null, '@benthecreatord'), '.'),
    h('h2', null, 'How the analysis works'),
    h('ul', null,
      h('li', null, h('b', null, 'Accuracy'), ' uses the Lichess formula: each move is scored from how much winning chance it gave away, then averaged so one blunder counts.'),
      h('li', null, h('b', null, 'With the clock'), ' (in game review) blends the board with each side\'s chance of flagging, from move-time habits in your own games. A fast, nearly-best move can be the practical best when you are low on time. It also picks the one move to fix after each game.'),
      h('li', null, h('b', null, 'Move labels'), ' (Best, Excellent, Good, Inaccuracy, Mistake, Blunder) use winning-chance bands: under 2%, 5%, 10%, 20% and above.'),
      h('li', null, 'Everything runs in your browser with Stockfish. Nothing is uploaded.')),
    h('h2', null, 'Fair play'),
    h('p', null, 'Never use Hypechess during a rated game anywhere. It is for between games.'),
    h('h2', null, 'Open source'),
    h('p', null, 'Hypechess is free software under the AGPL-3.0-or-later. ', link('https://github.com/0tix0/hypechess', 'Source code on GitHub'), '.'),
    h('div', { class: 'tbl' }, h('table', { class: 'slist' },
      h('thead', null, h('tr', null, h('th', null, 'Uses'), h('th', null, 'For'), h('th', null, 'Licence'))),
      h('tbody', null, ...CREDITS.map(([n, f, l, u]) => h('tr', null, h('td', null, link(u, n)), h('td', null, f), h('td', null, l))))))));
}
