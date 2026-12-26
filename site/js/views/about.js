import { CFG, ready as cfgReady } from '../config.js';
// hypechess — About: what this is, how the clones work, and what it is built with (AGPL-3.0-or-later)
import { h, link } from '../util.js';

const CREDITS = [
  ['chess.js', 'move rules', 'BSD-2-Clause', 'https://github.com/jhlywa/chess.js'],
  ['A Beautiful Game', 'the 3D pieces in the videos: MaterialX project, Academy Software Foundation; made lighter for the web', 'CC BY 4.0', 'https://github.com/KhronosGroup/glTF-Sample-Assets/tree/main/Models/ABeautifulGame'],
  ['Stockfish 17.1', 'engine (via stockfish.js)', 'GPL-3.0', 'https://stockfishchess.org'],
  ['Maia-3', 'bots, and the base of our clone engine', 'AGPL-3.0', 'https://huggingface.co/UofTCSSLab/Maia3-5M'],
  ['ONNX Runtime Web', 'runs Maia-3 and our clone engine', 'MIT', 'https://github.com/microsoft/onnxruntime'],
  ['Lichess puzzles', 'puzzles', 'CC0-1.0', 'https://database.lichess.org/#puzzles'],
  ['Kenney impact and casino sounds', 'recordings our own move sounds are made from', 'CC0', 'https://kenney.nl'],
  ['Lichess sounds', 'sounds', 'AGPL-3.0-or-later; standard set with permission', 'https://github.com/lichess-org/lila/tree/master/public/sound'],
  ['Lichess board textures', 'wood, walnut, marble and other boards', 'AGPL-3.0-or-later', 'https://github.com/lichess-org/lila/tree/master/public/images/board'],
  ['cburnett, merida pieces', 'piece sets', 'GPL-2.0-or-later', 'https://github.com/lichess-org/lila/tree/master/public/piece'],
  ['chessnut pieces', 'piece set', 'Apache-2.0', 'https://github.com/lichess-org/lila/tree/master/public/piece'],
  ['Celtic, Fantasy and Spatial pieces, by Maurizio Monge', 'piece sets', 'MIT', 'https://github.com/maurimo/chess-art'],
  ['Bold pieces (mpchess), by Maxime Chupin', 'piece set', 'GPL-3.0-or-later', 'https://github.com/chupinmaxime'],
  ['Papercut pieces, by Nikolay Anzarov', 'piece set', 'CC BY 4.0', 'https://nikoichu.itch.io/'],
  ['Line pieces (totoy), by Kosal Sen', 'piece set', 'CC BY 4.0', 'https://github.com/lichess-org/lila/tree/master/public/piece'],
  ['Toy pieces, by RhosGFX', 'piece set', 'CC0-1.0', 'https://rhosgfx.itch.io/'],
  ['Pixel pieces, by therealqtpi', 'piece set', 'AGPL-3.0-or-later', 'https://github.com/lichess-org/lila/tree/master/public/piece'],
  ['Lichess chess-openings', 'opening names', 'CC0-1.0', 'https://github.com/lichess-org/chess-openings'],
  ['Instrument Sans', 'font', 'OFL-1.1', 'https://github.com/Instrument/instrument-sans'],
  ['Noto Sans', 'font, for other alphabets', 'OFL-1.1', 'https://fonts.google.com/noto/specimen/Noto+Sans'],
  ['chess.com Published-Data API', 'your public games', 'chess.com terms', 'https://support.chess.com/en/articles/9650547-published-data-api'],
];

export async function render(root) {
  await cfgReady; const extra = CFG.v.content.about;
  const part = (t, ...p) => h('section', null, h('h2', null, t), ...p.map(x => h('p', null, x)));
  const write = t => h('button', { type: 'button', class: 'linkish', onclick: () => import('../writeus.js').then(m => m.writeUs()) }, t);
  root.replaceChildren(h('div', { class: 'box about' },
    h('h1', null, 'About Hypechess'),
    h('p', { class: 'ab-l' }, 'Hypechess is a free chess site about clones: computer players made from real people’s games. Yours plays in a league while you sleep, the one who beat you last waits for a rematch, and two masters’ clones play each other whenever you like. There is also free game review, a trainer made from your own games, and three modes with one rule changed. It is made by one person, Tix, who plays 30-second chess every day.'),
    ...(extra ? extra.split(/\n{2,}/).map(t => h('p', null, t)) : []),
    h('div', { class: 'ab-g' },
      part('What you can count on', h('span', null, 'It is free, all of it. There is nothing to buy, and an ad may pay for the server.'), 'You never need an account to play, and neither does your friend.', 'We never ask for your chess.com or Lichess password.', ['The whole code is ', link('https://github.com/0tix0/hypechess', 'open for anyone to read'), ', and so is every rule and every number.']),
      part('The Clone League', ['A clone in ', h('a', { href: '/league' }, 'the league'), ' is a small one, a few kilobytes: the openings you play, the kinds of moves you like and how fast you are, learned from your newest fast games in about a second. It plays with an engine of our own, a small network trained on 1.4 million real games with their ratings and clocks. Our server plays a whole game in about a hundredth of a second and then shows it in real time.'], 'Everybody starts at their own rating, and the rating moves like a real one. House clones are made by Hypechess from the games of many people; they are there so that there is always somebody to play.'),
      part('Clones you play against', 'They are built from a year of somebody’s public games: the openings they choose, how careful they are, how long they think and when they premove. Its moves come from a network trained on human games, not from a chess engine. Against someone rated lower it also looks for moves that are hard to answer, the way strong players do.', 'Clones and masters are computer players. The people they are made from have nothing to do with them.'),
      part('The trainer', 'It reads your fast games and looks for eight habits, from pieces left hanging to thinking too long. Each habit gets a price in rating points, and the training is made of moments from your own games.'),
      part('Modes and parties', ['Traitor, Level up and No turns: normal chess with one thing changed, against seven opponents who talk to you, or a friend with a link. ', h('a', { href: '/rules/' }, 'The rules')], [h('a', { href: '/party' }, 'A party'), ' is one link for as many people as you like: a class, a club, a stream.']),
      part('The numbers', ['They come from 680,000 rated games on chess.com, from 30 seconds to 10 minutes, by players rated 800 to 2800. ', h('a', { href: '/research/' }, 'What they show'), ', and ', link('https://github.com/0tix0/hypechess/tree/main/tools/habits', 'how it is measured'), '.']),
      part('Your games', ['They are read from the public archives of chess.com and Lichess and kept in your browser. ', h('a', { href: '/privacy' }, 'Privacy')]),
      part('Write to us', ['Something broken, or an idea? ', write('Send a message'), ', write to ', h('a', { href: 'mailto:contact@hypechess.pro' }, 'contact@hypechess.pro'), ', or to @benthecreatord on Discord. Tix reads everything.'], ['You make videos, run a club or teach chess? Take whatever you like from the site, and ask if something is missing. ', h('a', { href: '/new' }, 'What changed lately')])),
    h('h2', null, 'Built with'), h('p', null, 'Hypechess is free software: ', link('https://github.com/0tix0/hypechess', 'the source'), ' is AGPL-3.0-or-later. It stands on this work:'),
    h('div', { class: 'tbl' }, h('table', { class: 'slist' },
      h('thead', null, h('tr', null, h('th', null, 'Uses'), h('th', null, 'For'), h('th', null, 'Licence'))),
      h('tbody', null, ...CREDITS.map(([n, f, l, u]) => h('tr', null, h('td', null, link(u, n)), h('td', null, f), h('td', null, l))))))));
}
