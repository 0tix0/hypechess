// Hypechess — What's new: everything that changed lately, by day (AGPL-3.0-or-later)
import { h } from '../util.js';
import { NEWS } from '../news.js';
export function render(root) {
  const days = [...new Set(NEWS.map(n => n[0]))];
  root.replaceChildren(h('div', { class: 'box about nw' }, h('h1', null, 'What’s new'), h('p', { class: 'ab-l' }, 'Something changes here almost every day. These are the things worth knowing.'),
    ...days.map(d => h('section', null, h('h2', null, new Date(d + 'T12:00').toLocaleDateString('en-GB', { day: 'numeric', month: 'long' })), h('ul', null, ...NEWS.filter(n => n[0] === d).map(([, t, href, more]) => h('li', null, h('a', { href }, t), more ? h('p', null, more) : '')))))));
}
