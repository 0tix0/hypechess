// Hypechess — what somebody sees who has never been here: a board with a secret on it, and the move is theirs (AGPL-3.0-or-later)
// Whoever has typed a name, played or signed in goes straight to Play instead (isNew in who.js).
import { h, go, prefs } from '../util.js';
import { whoBox, setMyId } from '../who.js';
import { Demo } from '../demos.js';
import { MODES } from '../shared/room.js';
import { signOf } from '../modesign.js';
import { NEWS } from '../news.js';

let cur = null; export function cleanup() { if (cur) { cur.dead = true; if (cur.demo) cur.demo.end(); if (cur.see) cur.see.disconnect(); } cur = null; }
const enter = path => { prefs.set('beenHere', true); go(path); };
// a mode in one picture: the shadow tells the truth
const pic = k => h('img', { src: `/img/mode/${k}.jpg?v=2`, alt: '', width: 640, height: 400, loading: 'lazy', decoding: 'async' });

export async function render(root) {
  cleanup(); document.title = 'Hypechess · Chess with secrets';
  const cx = cur = { dead: false, demo: null, see: null }, alive = () => cur === cx && !cx.dead;
  const link = (href, t, cls = 'button button-empty') => h('a', { class: cls, href, onclick: e => { if (e.ctrlKey || e.metaKey || e.shiftKey) return; e.preventDefault(); e.stopPropagation(); enter(href); } }, t), out = (href, t) => h('a', { href, target: '_blank', rel: 'noopener' }, t), ask = (t, ...p) => h('div', null, h('h3', null, t), h('p', null, ...p));
  const big = (sign, href, a, b, cls = 'button big md-f') => link(href, [signOf(sign), h('span', null, h('b', null, a), h('small', null, b))], cls);
  const scene = h('div', { class: 'cg-board-el' }), words = h('p', { class: 'dm-l' }), friend = big('link', '/modes/traitor/friend', 'Play a friend', 'Just send a link'), modes = Object.entries(MODES).filter(([, m]) => !m.race);
  root.replaceChildren(h('div', { class: 'fr' },
    h('section', { class: 'fr-1' }, h('div', { class: 'fr-t' }, h('p', { class: 'fr-b' }, h('img', { src: '/img/logo.svg?v=5', alt: '' }), 'Hypechess'), h('h1', null, 'One of their pieces works for you.'),
      h('p', { class: 'fr-s' }, 'Traitor is normal chess with one secret. Pick one of their knights or bishops. From move six on it obeys you, once. They did the same to you.'),
      h('div', { class: 'fr-go' }, friend, big('bot', '/modes/traitor/play', 'Play the computer', 'It starts easy', 'button button-empty big md-f')), h('p', { class: 'fr-o' }, 'Free, in your browser, no account.'),
      h('a', { class: 'fr-v', href: '/film', onclick: e => { if (e.ctrlKey || e.metaKey || e.shiftKey) return; e.preventDefault(); e.stopPropagation(); import('../trailer.js').then(m => m.trailer(enter)); } }, h('span', null, h('img', { src: '/video/traitor-s.jpg', alt: '', width: '168', height: '224', decoding: 'async' })), h('b', null, 'Watch the film'), h('small', null, '17 seconds, with sound')), (navigator.languages || [navigator.language]).some(l => /^ar\b/i.test(l || '')) ? h('a', { class: 'fr-ar', href: '/ar', lang: 'ar', dir: 'rtl' }, 'كيف تُلعب؟ الشرح بالعربية') : ''),
      h('div', { class: 'fr-a' }, h('div', { class: 'board-wrap' }, scene), words)),
    h('section', { class: 'fr-6' }, h('div', { class: 'fr-h' }, h('h2', null, 'Eight modes'), link('/modes', 'All modes', '')), h('div', { class: 'fr-m2' }, ...modes.map(([k, m]) => link('/modes/' + k, [pic(k), h('b', null, m.name), h('span', null, SHORT[k])], 'fr-c')))),
    h('section', { class: 'fr-8' }, link('/party', pic('party'), 'fr-p'), h('div', null, h('h2', null, 'More than two? Open a party.'), h('p', null, 'One link for your friends, your club or your stream. Everybody gets their next game by themselves, and a table keeps score.'), h('div', { class: 'fr-go2' }, link('/party', 'Open a party', 'button'), link('/friday', 'Traitor Friday, every week', 'linkish')))),
    h('section', { class: 'fr-2' },
      h('article', { class: 'fr-w' }, link('/daily', pic('daily'), 'fr-p'), h('div', null, h('h2', null, 'Find the traitor'), h('p', null, 'Every day a new game. Everybody plays well, except one piece: it works for the other side. Watch the moves and find it. You have three guesses.'), link('/daily', 'Play today’s'))),
      h('article', null, link('/clone', pic('clone'), 'fr-p'), h('div', null, h('h2', null, 'Play a clone of anyone'), h('p', null, 'A friend, a rival, Hikaru, or yourself. It plays their openings, at their speed, with their mistakes.'), link('/clone', 'Choose who'))),
      h('article', null, link('/train', pic('train'), 'fr-p'), h('div', null, h('h2', null, 'Train on your own mistakes'), h('p', null, 'For 30-second and 1-minute chess: one moment after another from your own games. The third mistake ends it.'), link('/train', 'Try it, one minute')))),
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
const SHORT = { 'traitor': 'One of their pieces works for you', 'undercover-queen': 'One of your pawns is a queen', 'secret-king': 'One of your pieces is a second king', 'ghost': 'One of your knights can’t be seen', 'bomb': 'One of your pieces blows up whatever takes it', 'level-up': 'Take a piece, learn its moves', 'no-turns': 'Both sides move at the same time', 'powers': 'Pick a new power every six moves' };
