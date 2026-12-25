// Hypechess — what somebody sees who has never been here: a board with a secret on it, and the move is theirs (AGPL-3.0-or-later)
// Whoever has typed a name, played or signed in goes straight to Play instead (isNew in who.js).
import { h, go, prefs } from '../util.js';
import { whoBox, setMyId } from '../who.js';
import { Demo } from '../demos.js';
import { makeBoard } from '../board.js';
import { MODES } from '../shared/room.js';
import { signOf } from '../modesign.js';
import { NEWS } from '../news.js';
import { men } from './lobby.js';

let cur = null; export function cleanup() { if (cur) { cur.dead = true; if (cur.demo) cur.demo.end(); if (cur.see) cur.see.disconnect(); } cur = null; }
const enter = path => { prefs.set('beenHere', true); go(path); };
// a small board that stands still
const still = (fen, last) => { const b = h('div', { class: 'cg-board-el' }); makeBoard(b, { fen, lastMove: last, viewOnly: true, coordinates: false }); return h('div', { class: 'fo-bb' }, b); };
const bar = (name, t, on) => h('p', { class: 'fr-bar' + (on ? ' on' : '') }, h('b', null, name), h('span', { class: 'n' }, t));

export async function render(root) {
  cleanup(); document.title = 'Hypechess · Chess with secrets';
  const cx = cur = { dead: false, demo: null, see: null }, alive = () => cur === cx && !cx.dead;
  const link = (href, t, cls = 'button button-empty') => h('a', { class: cls, href, onclick: e => { if (e.ctrlKey || e.metaKey || e.shiftKey) return; e.preventDefault(); e.stopPropagation(); enter(href); } }, t), out = (href, t) => h('a', { href, target: '_blank', rel: 'noopener' }, t), ask = (t, ...p) => h('div', null, h('h3', null, t), h('p', null, ...p));
  const big = (sign, href, a, b, cls = 'button big md-f') => link(href, [signOf(sign), h('span', null, h('b', null, a), h('small', null, b))], cls);
  const scene = h('div', { class: 'cg-board-el' }), words = h('p', { class: 'dm-l' }), friend = big('link', '/modes/traitor/friend', 'Play a friend', 'Just send a link'), modes = Object.entries(MODES).filter(([k, m]) => !m.race && k !== 'traitor');
  const score = h('p', { class: 'fr-bar tn-v' }, h('b', { class: 'n' }, '14'), h('span', null, men('wP'), men('wP'), h('i', { class: 'man wP off', style: 'background-image:url(/piece/cburnett/wP.svg)' })));
  root.replaceChildren(h('div', { class: 'fr' },
    h('section', { class: 'fr-1' }, h('div', { class: 'fr-t' }, h('p', { class: 'fr-b' }, h('img', { src: '/img/logo.svg?v=4', alt: '' }), 'Hypechess'), h('h1', null, 'One of their pieces works for you.'),
      h('p', { class: 'fr-s' }, 'Traitor is normal chess with one secret. Pick one of their knights or bishops. From move six on it obeys you, once. They did the same to you.'),
      h('div', { class: 'fr-go' }, friend, big('bot', '/modes/traitor/play', 'Play the computer', 'It starts easy', 'button button-empty big md-f')), h('p', { class: 'fr-o' }, 'Free, in your browser, no account.')),
      h('div', { class: 'fr-a' }, h('div', { class: 'board-wrap' }, scene), words)),
    h('section', { class: 'fr-6' }, h('div', { class: 'fr-h' }, h('h2', null, 'Seven more modes'), link('/modes', 'All modes', '')), h('div', { class: 'fr-m2' }, ...modes.map(([k, m]) => link('/modes/' + k, [signOf(k), h('b', null, m.name), h('span', null, SHORT[k])], 'fr-c')))),
    h('section', { class: 'fr-2' },
      h('article', { class: 'fr-w' }, h('div', { class: 'fr-p' }, still('r1bq1rk1/pp3ppp/2n1pn2/2bp4/8/2NBPN2/PPP2PPP/R1BQ1RK1 w - - 0 1', ['f8', 'c5'])), h('div', null, h('h2', null, 'Find the traitor'), h('p', null, 'Every day a new game. Everybody plays well, except one piece: it works for the other side. Watch the moves and find it. You have three guesses.'), link('/daily', 'Play today’s'))),
      h('article', null, h('div', { class: 'fr-p' }, bar('Clone of anyone', '0:19'), still('r1bq1rk1/ppp2ppp/2np1n2/2b1p1B1/2B1P3/2NP1N2/PPP2PPP/R2Q1RK1 b - - 0 1', ['c1', 'g5']), bar('You', '0:21', 1)), h('div', null, h('h2', null, 'Play a clone of anyone'), h('p', null, 'A friend, a rival, Hikaru, or yourself. It plays their openings, at their speed, with their mistakes.'), link('/clone', 'Choose who'))),
      h('article', null, h('div', { class: 'fr-p' }, still('r2qk2r/p1p2ppp/2p2n2/8/3P4/2b5/PP3PPP/R1BQ1RK1 w kq - 0 1', ['b4', 'c3']), score), h('div', null, h('h2', null, 'Train on your own mistakes'), h('p', null, 'For 30-second and 1-minute chess: one moment after another from your own games. The third mistake ends it.'), link('/train', 'Try it, one minute')))),
    h('section', { class: 'fr-7' }, h('div', null, h('h2', null, 'What costs you rating points?'), h('p', null, 'Type your chess.com or Lichess name. Your last games are read in seconds, and you see what loses them.')), whoBox({ big: true, hint: 'Only your name, never a password.', pick: id => { setMyId(id); enter('/train/points'); } })),
    h('section', { class: 'fr-5' }, h('div', null, h('h2', null, 'What 680,000 games show'), h('a', { href: '/research/' }, 'All research')), h('div', { class: 'fr-r' }, ...[['2.2 s', 'How many seconds is a knight worth?', 'knight-in-seconds'], ['−3.2', 'Your first game of the day is your worst', 'first-game'], ['75%', 'How bullet games really end', 'how-bullet-games-end']].map(([n, t, u]) => h('a', { href: '/research/' + u }, h('b', { class: 'n' }, n), h('span', null, t))))),
    h('section', { class: 'fr-3' }, h('h2', null, 'Good to know'), h('div', { class: 'fr-q' },
      ask('Is it really free?', 'Yes, all of it. There is nothing to buy. An ad may pay for the server.'),
      ask('Do I need an account?', 'No. Your friend needs none either. An account only keeps your levels and settings when you change device.'),
      ask('Do I need to be good at chess?', 'You need to know how the pieces move. There is no check in the modes: you win by taking the king.'),
      ask('What happens with my chess name?', 'Your public games are read from chess.com or Lichess, the same ones anyone can open on your profile. They are kept in your browser. ', h('a', { href: '/privacy' }, 'Privacy')),
      ask('Is a clone the real player?', 'No. It is a computer player made from their public games of the last year. They have nothing to do with it.'),
      ask('Who makes this?', 'One person, Tix, who plays 30-second chess every day. The whole code is ', out('https://github.com/0tix0/hypechess', 'open for anyone to read'), '. ', h('button', { type: 'button', class: 'linkish', onclick: () => import('../writeus.js').then(m => m.writeUs()) }, 'Write to him'), '.'))),
    h('section', { class: 'fr-4' }, h('div', null, h('h2', null, 'New here'), h('ul', null, ...NEWS.slice(0, 5).map(([d, t, href]) => h('li', null, h('time', { datetime: d }, new Date(d + 'T12:00').toLocaleDateString('en-GB', { day: 'numeric', month: 'short' })), link(href, t, ''))))), h('div', null, h('h2', null, 'Built on'), h('p', null, out('https://stockfishchess.org', 'Stockfish'), ' checks the moves. The bots and clones start from ', out('https://huggingface.co/UofTCSSLab/Maia3-5M', 'Maia'), ', a network trained on human games. The puzzles come from ', out('https://database.lichess.org/#puzzles', 'Lichess'), '. ', h('a', { href: '/about' }, 'About Hypechess'))))));
  cx.demo = Demo(scene, 'traitor', { line: (t, st) => { words.textContent = t; words.className = 'dm-l ' + st; }, onTry: () => { friend.classList.remove('nudge'); void friend.offsetWidth; friend.classList.add('nudge'); } });
  // it is your move for as long as the board can be seen
  if ('IntersectionObserver' in window) { cx.see = new IntersectionObserver(E => { for (const e of E) if (alive()) e.isIntersecting ? cx.demo.play() : cx.demo.stop(); }, { rootMargin: '40px' }); cx.see.observe(scene); } else cx.demo.play();
}
// the rule of a mode in a few words
const SHORT = { 'undercover-queen': 'One of your pawns is a queen', 'secret-king': 'One of your pieces is a second king', 'ghost': 'One of your knights can’t be seen', 'bomb': 'One of your pieces blows up whatever takes it', 'level-up': 'Take a piece, learn its moves', 'no-turns': 'Both sides move at the same time', 'powers': 'Pick a new power every six moves' };
