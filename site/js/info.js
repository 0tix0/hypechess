// Hypechess — the small grey ⓘ: click it for the few things worth knowing about a feature (AGPL-3.0-or-later)
import { h } from './util.js';
let open = null;
document.addEventListener('click', e => { if (open && !open.contains(e.target)) { open.querySelector('.ii-pop').hidden = true; open = null; } });
addEventListener('keydown', e => { if (e.key === 'Escape' && open) { open.querySelector('.ii-pop').hidden = true; open = null; } });
// info(title, ...lines): lines are strings or nodes
export function info(title, ...lines) {
  const pop = h('div', { class: 'ii-pop', hidden: true, role: 'dialog' }, h('b', null, title), ...lines.map(l => typeof l === 'string' ? h('p', null, l) : l));
  const btn = h('button', { class: 'ii-btn', type: 'button', 'aria-label': 'About: ' + title, title: 'What should I know?' }, 'i');
  const wrap = h('span', { class: 'ii' }, btn, pop);
  btn.onclick = e => { e.stopPropagation(); const was = !pop.hidden; if (open && open !== wrap) open.querySelector('.ii-pop').hidden = true; pop.hidden = was; open = was ? null : wrap;
    if (!was) { pop.classList.remove('left'); const r = pop.getBoundingClientRect(); if (r.right > innerWidth - 8) pop.classList.add('left'); } };
  return wrap;
}
