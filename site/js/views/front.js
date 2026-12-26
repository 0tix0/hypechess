// Hypechess — what somebody sees who has never been here: somebody who talks, a board with a secret on it, and the move is theirs (AGPL-3.0-or-later)
// Whoever has typed a name, played or signed in goes straight to Play instead (isNew in who.js).
import { h, go, prefs } from '../util.js';
import { whoBox, setMyId } from '../who.js';
import { Demo } from '../demos.js';
import { MODES } from '../shared/room.js';
import { signOf } from '../modesign.js';
import { face } from '../cast.js';
import { FOES, ORDER } from '../foes.js';
import { Seat } from '../talk.js';

let cur = null; export function cleanup() { if (cur) { cur.dead = true; if (cur.demo) cur.demo.end(); if (cur.see) cur.see.disconnect(); for (const f of cur.off) f(); } cur = null; }
const enter = path => { prefs.set('beenHere', true); go(path); };
// a mode in one picture: the shadow tells the truth
const pic = k => h('img', { src: `/img/mode/${k}.jpg?v=2`, alt: '', width: 640, height: 400, loading: 'lazy', decoding: 'async' });
// the rule of a mode in a few words
const SHORT = { 'traitor': 'One of their pieces works for you, and one of yours for them', 'level-up': 'Take a piece and learn its moves', 'no-turns': 'Both sides move at the same time' };

export async function render(root) {
  cleanup(); document.title = 'Hypechess · Chess with secrets';
  const cx = cur = { dead: false, demo: null, see: null, off: [] }, alive = () => cur === cx && !cx.dead;
  const link = (href, t, cls = 'button button-empty') => h('a', { class: cls, href, onclick: e => { if (e.ctrlKey || e.metaKey || e.shiftKey) return; e.preventDefault(); e.stopPropagation(); enter(href); } }, t), out = (href, t) => h('a', { href, target: '_blank', rel: 'noopener' }, t), ask = (t, ...p) => h('div', null, h('h3', null, t), h('p', null, ...p));
  const scene = h('div', { class: 'cg-board-el' }), words = h('p', { class: 'dm-l' }), seat = Seat('pawn'), mini = face('pawn'), play = link('/modes/traitor/pawn', [mini.el, h('span', null, h('b', null, 'Play the Pawn'), h('small', null, 'It is new here too'))], 'button big nx'), modes = Object.entries(MODES).filter(([, m]) => !m.race);
  cx.off.push(() => seat.end(), () => mini.end());

  // the seven: point at one and it introduces itself
  const line = h('p', { class: 'fr-i' }), cast = ORDER.map(k => { const f = face(k); cx.off.push(() => f.end()); return { k, f }; }), intro = (k, by) => { const F = FOES[k]; line.replaceChildren(h('b', null, F.name), ' ', F.line); for (const c of cast) c.b.classList.toggle('on', c.k === k); if (by) cast.find(c => c.k === k).f.feel({ pawn: 'happy', rook: 'smug', king: 'worry', knight: 'smug', queen: 'bored', bishop: 'happy', traitor: 'smug' }[k], 1600); };
  const row = h('div', { class: 'fr-c7' }, ...cast.map(c => c.b = h('button', { type: 'button', class: 'cf', 'aria-label': FOES[c.k].name, onpointerenter: () => intro(c.k, true), onfocus: () => intro(c.k), onclick: () => (c.k === 'pawn' ? enter('/modes/traitor/pawn') : intro(c.k, true)) }, c.f.el))); intro('pawn');

  root.replaceChildren(h('div', { class: 'fr' },
    h('section', { class: 'fr-1' }, h('div', { class: 'fr-t' }, h('p', { class: 'fr-b' }, h('img', { src: '/img/logo.svg?v=6', alt: '' }), 'Hypechess'), h('h1', null, 'One of their pieces works for you.'),
      seat.card, h('div', { class: 'fr-go' }, play, link('/modes/traitor/friend', [signOf('link'), h('span', null, h('b', null, 'Play a friend'), h('small', null, 'Just send a link'))], 'button button-empty big md-f')), h('p', { class: 'fr-o' }, 'Free, in your browser, no account.'),
      (navigator.languages || [navigator.language]).some(l => /^ar\b/i.test(l || '')) ? h('a', { class: 'fr-ar', href: '/ar', lang: 'ar', dir: 'rtl' }, 'كيف تُلعب؟ الشرح بالعربية') : ''),
      h('div', { class: 'fr-a' }, h('div', { class: 'board-wrap' }, scene), words)),
    h('section', { class: 'fr-9' }, h('div', { class: 'fr-h' }, h('h2', null, 'Seven to beat'), h('span', null, 'Beat one to meet the next')), row, line),
    h('section', { class: 'fr-6' }, h('div', { class: 'fr-h' }, h('h2', null, 'Three ways to play them'), h('span', null, 'Or a friend')), h('div', { class: 'fr-m2 three' }, ...modes.map(([k, m]) => link('/modes/' + k, [pic(k), h('b', null, m.name), h('span', null, SHORT[k])], 'fr-c')))),
    h('section', { class: 'fr-7' }, h('div', null, h('h2', null, 'Who beat you last?'), h('p', null, 'Type your chess.com or Lichess name. The people who beat you are waiting as computer players, with their openings, their speed and their mistakes. Beat them back.')), whoBox({ big: true, hint: 'Only your name, never a password.', pick: id => { setMyId(id); enter('/clone'); } })),
    h('section', { class: 'fr-2 three' },
      h('article', null, link('/daily', pic('daily'), 'fr-p'), h('div', null, h('h2', null, 'Find the traitor'), h('p', null, 'A new game every day. Everybody plays well, except one piece. You have three guesses.'), link('/daily', 'Play today’s'))),
      h('article', null, link('/analysis', pic('analysis'), 'fr-p'), h('div', null, h('h2', null, 'See where it went wrong'), h('p', null, 'Free game review and analysis with Stockfish, as often as you like.'), link('/analysis', 'Open the board'))),
      h('article', null, link('/train', pic('train'), 'fr-p'), h('div', null, h('h2', null, 'Train on your own mistakes'), h('p', null, 'For 30-second and 1-minute chess: moments from your own games, one after the other.'), link('/train', 'Try it, one minute')))),
    h('section', { class: 'fr-8' }, link('/party', pic('party'), 'fr-p'), h('div', null, h('h2', null, 'More than two? Open a party.'), h('p', null, 'One link for your friends, your club or your stream. Everybody gets their next game by themselves, and a table keeps score.'), h('div', { class: 'fr-go2' }, link('/party', 'Open a party', 'button')))),
    h('section', { class: 'fr-3' }, h('h2', null, 'Good to know'), h('div', { class: 'fr-q' },
      ask('Is it really free?', 'Yes, all of it. There is nothing to buy. An ad may pay for the server.'),
      ask('Do I need an account?', 'No. Your friend needs none either. An account only keeps your progress when you change device.'),
      ask('Do I need to be good at chess?', 'You need to know how the pieces move. In the three modes there is no check: you win by taking the king.'),
      ask('What happens with my chess name?', 'Your public games are read from chess.com or Lichess, the same ones anyone can open on your profile. They are kept in your browser. ', h('a', { href: '/privacy' }, 'Privacy')),
      ask('Is a clone the real player?', 'No. It is a computer player made from their public games of the last year. They have nothing to do with it.'),
      ask('Who makes this?', 'One person, Tix, who plays 30-second chess every day. The whole code is ', out('https://github.com/0tix0/hypechess', 'open for anyone to read'), '. ', h('button', { type: 'button', class: 'linkish', onclick: () => import('../writeus.js').then(m => m.writeUs()) }, 'Write to him'), '.')))));

  // the Pawn says hello, watches your hand, and is shocked every time
  const eyes = e => { seat.look(e.clientX, e.clientY); mini.look(e.clientX, e.clientY); }; addEventListener('pointermove', eyes, { passive: true }); cx.off.push(() => removeEventListener('pointermove', eyes)); setTimeout(() => { if (alive()) seat.say('Hi! I’m the Pawn. My own knight, working for you? No way.', 'hello'); }, 500); let n = 0; const SHOCK = ['My own knight! But we had lunch together!', 'Again?! I trusted him!', 'Okay, okay. I believe you now.'];
  cx.demo = Demo(scene, 'traitor', { line: (t, st) => { words.textContent = t; words.className = 'dm-l ' + st; }, onTry: () => { setTimeout(() => { if (alive()) seat.say(SHOCK[Math.min(n++, SHOCK.length - 1)], 'struck'); }, 500); play.classList.remove('nudge'); void play.offsetWidth; play.classList.add('nudge'); } });
  // it is your move for as long as the board can be seen
  if ('IntersectionObserver' in window) { cx.see = new IntersectionObserver(E => { for (const e of E) if (alive()) e.isIntersecting ? cx.demo.play() : cx.demo.stop(); }, { rootMargin: '40px' }); cx.see.observe(scene); } else cx.demo.play();
}
