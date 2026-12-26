// Hypechess — what somebody sees who has never been here: a clone plays, nobody sits at the board, and yours could be next (AGPL-3.0-or-later)
// Whoever has typed a name, played or signed in goes straight to Play instead (isNew in who.js).
import { h, go, prefs } from '../util.js';
import { whoBox, setMyId } from '../who.js';
import { LiveGame } from '../livegame.js';
import { Seat } from '../talk.js';

let cur = null; export function cleanup() { if (cur) { cur.dead = true; for (const f of cur.off) f(); } cur = null; }
const enter = path => { prefs.set('beenHere', true); go(path); };
const pic = k => h('img', { src: `/img/mode/${k}.jpg?v=3`, alt: '', width: 640, height: 400, loading: 'lazy', decoding: 'async' });

export async function render(root) {
  cleanup(); document.title = 'Hypechess · Your clone plays while you sleep';
  const cx = cur = { dead: false, off: [] }, alive = () => cur === cx && !cx.dead;
  const link = (href, t, cls = 'button button-empty') => h('a', { class: cls, href, onclick: e => { if (e.ctrlKey || e.metaKey || e.shiftKey) return; e.preventDefault(); e.stopPropagation(); enter(href); } }, t), out = (href, t) => h('a', { href, target: '_blank', rel: 'noopener' }, t), ask = (t, ...p) => h('div', null, h('h3', null, t), h('p', null, ...p));
  const card = (href, k, t, p) => link(href, [pic(k), h('b', null, t), h('span', null, p)], 'fr-c'), live = LiveGame(), seat = Seat('pawn'); cx.off.push(() => live.end(), () => seat.end());

  root.replaceChildren(h('div', { class: 'fr' },
    h('section', { class: 'fr-1' }, h('div', { class: 'fr-t' }, h('p', { class: 'fr-b' }, h('img', { src: '/img/logo.svg?v=6', alt: '' }), 'Hypechess'), h('h1', null, 'Your clone plays while you sleep.'),
      h('p', { class: 'fr-s' }, 'Type your chess name. We make a computer player from your real games: your openings, your speed, your mistakes. It plays other people’s clones by itself, day and night.'),
      whoBox({ big: true, hint: 'Only your name, never a password.', pick: id => { setMyId(id); prefs.set('leagueGo', true); enter('/league'); } }), h('p', { class: 'fr-o' }, 'Free, in your browser, no account. ', link('/play', 'I just want to play', '')),
      (navigator.languages || [navigator.language]).some(l => /^ar\b/i.test(l || '')) ? h('a', { class: 'fr-ar', href: '/ar', lang: 'ar', dir: 'rtl' }, 'ما هو هايب تشيس؟ الشرح بالعربية') : ''),
      h('div', { class: 'fr-a' }, live.el)),
    h('section', { class: 'fr-6' }, h('div', { class: 'fr-h' }, h('h2', null, 'What you can do with clones')), h('div', { class: 'fr-m2 three' },
      card('/battle', 'battle', 'Your clone against a friend’s', 'Ten games at once, over in half a minute. Send them the result.'),
      card('/clone', 'clone', 'Beat the one who beat you', 'The people you lost to last wait for you as computer players. Beat them back.'),
      card('/duel', 'duel', 'Hikaru against Magnus?', 'Two clones, one board. Say who wins, and take over whenever you like.'))),
    h('section', { class: 'fr-6' }, h('div', { class: 'fr-h' }, h('h2', null, 'And everything around it')), h('div', { class: 'fr-m2 three' },
      card('/play', 'friend', 'Play', 'The computer from easy to very hard, people who are here, or a friend with a link.'),
      card('/train', 'train', 'Train on your own mistakes', 'Moments from your own fast games, one after the other.'),
      card('/analysis', 'analysis', 'See where it went wrong', 'Free game review and analysis with Stockfish, as often as you like.'))),
    h('section', { class: 'fr-10' }, seat.card, h('div', null, h('h2', null, 'Chess with a twist'), h('p', null, 'Three modes where one rule is different, and seven opponents who talk to you. Start with the Pawn. It is new here, and very kind.'), h('div', { class: 'fr-go2' }, link('/modes/traitor/pawn', 'Play the Pawn', 'button'), link('/modes', 'All modes')))),
    h('section', { class: 'fr-3' }, h('h2', null, 'Good to know'), h('div', { class: 'fr-q' },
      ask('Is it really free?', 'Yes, all of it. There is nothing to buy. An ad may pay for the server.'),
      ask('Do I need an account?', 'No. Your friend needs none either. An account only keeps your progress when you change device.'),
      ask('Is a clone the real player?', 'No. It is a computer player that has learned from their public games. They have nothing to do with it.'),
      ask('What happens with my chess name?', 'Your public games are read from chess.com or Lichess, the same ones anyone can open on your profile. Your clone is on our server only if you put it in the league, and you can take it out at any time. ', h('a', { href: '/privacy' }, 'Privacy')),
      ask('Can I use this during a real game?', 'No. That is cheating. Everything here is for before and after your games.'),
      ask('Who makes this?', 'One person, Tix, who plays 30-second chess every day. The whole code is ', out('https://github.com/0tix0/hypechess', 'open for anyone to read'), '. ', h('button', { type: 'button', class: 'linkish', onclick: () => import('../writeus.js').then(m => m.writeUs()) }, 'Write to him'), '.')))));

  // the Pawn watches your hand. It is very kind
  const eyes = e => seat.look(e.clientX, e.clientY); addEventListener('pointermove', eyes, { passive: true }); cx.off.push(() => removeEventListener('pointermove', eyes));
  if ('IntersectionObserver' in window) { let n = 0; const see = new IntersectionObserver(E => { if (!E.at(-1).isIntersecting || n++ || !alive()) return; seat.say('Hi! I’m the Pawn. Are you new too?', 'hello'); const t = [setTimeout(() => { if (alive()) seat.glitch(140); }, 5200), setTimeout(() => { if (alive()) seat.say('Did you see something? I didn’t.', 'idle'); }, 6400)]; cx.off.push(() => t.forEach(clearTimeout)); }, { threshold: .6 }); see.observe(seat.card); cx.off.push(() => see.disconnect()); }
}
