// hypechess — about: what this is, a way to write to its owner, and everything it is built with (AGPL-3.0-or-later)
import { h, link } from '../util.js';
import { api } from '../account.js';

const MADE_WITH = [
  ['Stockfish 19 and 17.1', 'chess engine, as stockfish.js', 'GPL-3.0', 'https://github.com/nmrugg/stockfish.js'],
  ['Tournament games since 2020', 'from the Lichess broadcasts. Our packed copy is under the same licence', 'CC BY-SA 4.0', 'https://database.lichess.org/#broadcasts'],
  ['Master games and endgame tables', 'asked live from Lichess', 'Lichess', 'https://lichess.org/api'],
  ['Opening book scores', 'asked live from chessdb.cn', 'Chess Cloud Database', 'https://www.chessdb.cn/queryc_en/'],
  ['Maia-3', 'the network the clones are built on', 'AGPL-3.0', 'https://huggingface.co/UofTCSSLab/Maia3-5M'],
  ['ONNX Runtime Web', 'runs that network in your browser', 'MIT', 'https://github.com/microsoft/onnxruntime'],
  ['chess.js', 'the rules of chess', 'BSD-2-Clause', 'https://github.com/jhlywa/chess.js'],
  ['hash-wasm', 'protects passwords', 'MIT', 'https://github.com/Daninet/hash-wasm'],
  ['cburnett pieces, by Colin M.L. Burnett', 'pieces', 'GPL-2.0-or-later', 'https://github.com/lichess-org/lila/tree/master/public/piece/cburnett'],
  ['Merida pieces, by Armando Hernandez Marroquin', 'pieces', 'GPL-2.0-or-later', 'https://github.com/lichess-org/lila/tree/master/public/piece/merida'],
  ['Chess Set, by Riley Queen', 'the pieces on the table of the match room. The rest of the room is our own', 'CC0-1.0', 'https://polyhaven.com/a/chess_set'],
  ['Lichess standard sounds', 'sounds', 'used with written permission', 'https://github.com/0tix0/hypechess/blob/main/site/sound/standard/PERMISSION.md'],
  ['Lichess chess-openings', 'names of openings', 'CC0-1.0', 'https://github.com/lichess-org/chess-openings'],
  ['Lichess game database', 'the moves in the trainer when you have no games yet', 'CC0-1.0', 'https://database.lichess.org'],
  ['Archivo', 'font of the name and headings', 'OFL-1.1', 'https://fonts.google.com/specimen/Archivo'],
  ['Noto Sans', 'font', 'OFL-1.1', 'https://fonts.google.com/noto/specimen/Noto+Sans'],
];

export function render(root) {
  const text = h('textarea', { class: 'in', required: true, maxlength: 2000, 'aria-label': 'Your message' }), contact = h('input', { class: 'in', maxlength: 120, autocomplete: 'email' }), err = h('p', { class: 'err', role: 'alert' }), b = h('button', { class: 'btn', type: 'submit' }, 'Send message');
  const form = h('form', { onsubmit: async e => { e.preventDefault(); err.textContent = ''; b.disabled = true; try { await api('/message', { text: text.value, contact: contact.value, page: '/about' }); form.replaceChildren(h('p', { class: 'good' }, 'Sent. Thank you.')); } catch (x) { err.textContent = x.message; b.disabled = false; } } }, text, h('label', { class: 'field' }, h('span', null, 'Email or Discord name, if you want an answer (optional)'), contact), err, b);
  root.append(h('section', { class: 'box text' }, h('h1', null, 'About Hypechess'),
    h('p', null, 'Play a computer copy of any chess.com or Lichess player: a friend, a rival, or yourself. There is also a trainer for mouse speed, and analysis for serious preparation: tournament games, opponents, openings and the newest Stockfish.'),
    h('p', null, 'It is made by one person, Tix, who plays 30-second chess. It is free, and the ', link('https://github.com/0tix0/hypechess', 'source code'), ' is open under the AGPL-3.0. You never need an account, and the site never asks for your chess.com or Lichess password.'),
    h('h2', null, 'Clones'), h('p', null, 'A clone is a computer player made from somebody’s public games: their openings, the kind of moves they choose and how they use their time. Two small networks are trained for each person in your own browser, one for their moves and one for their clock. In the chair you meet them in the middle of a real game, as they were at that time. It is not that person, and the person has nothing to do with it. If you do not want to be cloned here, write a message below from your account or with a way to check that it is you, and your name is taken out.'),
    h('h2', null, 'Write to me'), h('p', null, 'Here, to ', h('a', { href: 'mailto:contact@hypechess.pro' }, 'contact@hypechess.pro'), ' or to @benthecreatord on Discord.'), form,
    h('h2', null, 'Built with'), h('div', { class: 'wide' }, h('table', null, h('thead', null, h('tr', null, h('th', null, 'What'), h('th', { class: 'hide-s' }, 'For'), h('th', null, 'Licence'))), h('tbody', null, ...MADE_WITH.map(([n, f, l, u]) => h('tr', null, h('td', null, link(u, n)), h('td', { class: 'hide-s' }, f), h('td', null, l))))))),
    h('p', { class: 'dim small', style: 'text-align:center' }, 'Hypechess is not connected with chess.com or Lichess.'));
}
