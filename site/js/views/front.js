// Hypechess — what somebody sees who has never been here: what the site does, on a real position, and their own result one name away (AGPL-3.0-or-later)
// Whoever has typed a name, played or signed in goes straight to Play instead (isNew in who.js).
import { h, go, prefs } from '../util.js';
import { whoBox, setMyId } from '../who.js';
import { Moments } from '../moment.js';
import { Demo } from '../demos.js';
import { makeBoard } from '../board.js';
import { MODES } from '../shared/room.js';
import { NEWS } from '../news.js';
import { men } from './lobby.js';

let cur = null; export function cleanup() { if (cur) { cur.dead = true; if (cur.demo) cur.demo.end(); if (cur.see) cur.see.disconnect(); } cur = null; }
const enter = path => { prefs.set('beenHere', true); go(path); };
// a small board that stands still, with something above and below it
const still = (fen, last) => { const b = h('div', { class: 'cg-board-el' }); makeBoard(b, { fen, lastMove: last, viewOnly: true, coordinates: false }); return h('div', { class: 'fo-bb' }, b); };
const bar = (name, t, on) => h('p', { class: 'fr-bar' + (on ? ' on' : '') }, h('b', null, name), h('span', { class: 'n' }, t));

export async function render(root) {
  cleanup(); document.title = 'Hypechess · Find out what costs you rating points';
  const cx = cur = { dead: false, demo: null, see: null }, alive = () => cur === cx && !cx.dead;
  const link = (href, t, cls = 'button button-empty') => h('a', { class: cls, href, onclick: e => { if (e.ctrlKey || e.metaKey || e.shiftKey) return; e.preventDefault(); e.stopPropagation(); enter(href); } }, t), out = (href, t) => h('a', { href, target: '_blank', rel: 'noopener' }, t), ask = (t, ...p) => h('div', null, h('h3', null, t), h('p', null, ...p));
  const art = h('div', { class: 'fr-a' }), scene = h('div', { class: 'cg-board-el' }), modes = Object.entries(MODES).filter(([, m]) => !m.race);
  const score = h('p', { class: 'fr-bar tn-v' }, h('b', { class: 'n' }, '14'), h('span', null, men('wP'), men('wP'), h('i', { class: 'man wP off', style: 'background-image:url(/piece/cburnett/wP.svg)' })));
  root.replaceChildren(h('div', { class: 'fr' },
    h('section', { class: 'fr-1' }, h('div', { class: 'fr-t' }, h('p', { class: 'fr-b' }, h('img', { src: '/img/logo.svg', alt: '' }), 'Hypechess'), h('h1', null, 'Find out what costs you rating points.'), h('p', { class: 'fr-s' }, 'Type your chess.com or Lichess name. Your games are read in seconds, and you train on the positions you got wrong.'),
      whoBox({ big: true, hint: 'Free, and no account. Only your name, never a password.', pick: id => { setMyId(id); enter('/train/points'); } }), h('p', { class: 'fr-o' }, 'Or just ', link('/play', 'play a game', ''), ', or ', link('/train', 'try the training', ''), '.')), art),
    h('section', { class: 'fr-2' },
      h('article', null, h('div', { class: 'fr-p' }, still('r2qk2r/p1p2ppp/2p2n2/8/3P4/2b5/PP3PPP/R1BQ1RK1 w kq - 0 1', ['b4', 'c3']), score), h('div', null, h('h2', null, 'Train on your own mistakes'), h('p', null, 'One moment after another from your own games. In half of them you went wrong, and you are not told which. The third mistake ends it.'), link('/train', 'Try it, one minute'))),
      h('article', null, h('div', { class: 'fr-p' }, bar('Clone of anyone', '0:19'), still('r1bq1rk1/ppp2ppp/2np1n2/2b1p1B1/2B1P3/2NP1N2/PPP2PPP/R2Q1RK1 b - - 0 1', ['c1', 'g5']), bar('You', '0:21', 1)), h('div', null, h('h2', null, 'Play a clone of anyone'), h('p', null, 'A friend, a rival, or yourself. It plays their openings, at their speed, with their mistakes.'), link('/clone', 'Choose who'))),
      h('article', { class: 'fr-w' }, h('div', { class: 'fr-p' }, h('div', { class: 'fo-bb' }, scene)), h('div', null, h('h2', null, 'Chess with one rule changed'), h('p', null, 'The edge of the board falls away. One of their pieces is secretly yours. You may say no to a move. Play the computer, a friend through a link, or anyone.'), h('div', { class: 'fr-ms' }, ...modes.map(([k, m]) => link('/modes/' + k, m.name, 'fr-m')))))),
    h('section', { class: 'fr-5' }, h('div', null, h('h2', null, 'What 680,000 games show'), h('a', { href: '/research/' }, 'All research')), h('div', { class: 'fr-r' }, ...[['2.2 s', 'How many seconds is a knight worth?', 'knight-in-seconds'], ['−3.2', 'Your first game of the day is your worst', 'first-game'], ['75%', 'How bullet games really end', 'how-bullet-games-end']].map(([n, t, u]) => h('a', { href: '/research/' + u }, h('b', { class: 'n' }, n), h('span', null, t))))),
    h('section', { class: 'fr-3' }, h('h2', null, 'Before you type your name'), h('div', { class: 'fr-q' },
      ask('What happens with it?', 'Your public games are read from chess.com or Lichess, the same ones anyone can open on your profile. They are kept in your browser, not on our server. ', h('a', { href: '/privacy' }, 'Privacy')),
      ask('Is it really free?', 'Yes, all of it. There is nothing to buy. An ad may pay for the server.'),
      ask('Do I need an account?', 'No. An account only keeps your training and settings when you change device.'),
      ask('Who makes this?', 'One person, Tix, who plays 30-second chess every day. The whole code is ', out('https://github.com/0tix0/hypechess', 'open for anyone to read'), '. Something wrong or missing? ', h('button', { type: 'button', class: 'linkish', onclick: () => import('../writeus.js').then(m => m.writeUs()) }, 'Write to him'), '.'),
      ask('Where do the numbers come from?', 'From 680,000 rated games on chess.com, by players rated 800 to 2800. ', h('a', { href: '/research/' }, 'What they show')),
      ask('Is a clone the real player?', 'No. It is a computer player made from their public games of the last year. They have nothing to do with it.'))),
    h('section', { class: 'fr-4' }, h('div', null, h('h2', null, 'New here'), h('ul', null, ...NEWS.slice(0, 5).map(([d, t, href]) => h('li', null, h('time', { datetime: d }, new Date(d + 'T12:00').toLocaleDateString('en-GB', { day: 'numeric', month: 'short' })), link(href, t, ''))))), h('div', null, h('h2', null, 'Built on'), h('p', null, out('https://stockfishchess.org', 'Stockfish'), ' checks the moves. The bots and clones start from ', out('https://huggingface.co/UofTCSSLab/Maia3-5M', 'Maia'), ', a network trained on human games. The puzzles come from ', out('https://database.lichess.org/#puzzles', 'Lichess'), '. ', h('a', { href: '/about' }, 'About Hypechess'))))));
  Moments(art, alive).catch(() => art.remove());
  // the scene plays while it can be seen
  cx.demo = Demo(scene, 'falling-board'); if ('IntersectionObserver' in window) { cx.see = new IntersectionObserver(E => { for (const e of E) if (alive()) e.isIntersecting ? cx.demo.play() : cx.demo.stop(); }, { rootMargin: '40px' }); cx.see.observe(scene); } else cx.demo.play();
}
