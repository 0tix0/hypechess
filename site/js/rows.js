// Hypechess — the parts every settings section is made of: a group, a row, a switch, a slider, a colour (AGPL-3.0-or-later)
import { h, prefs } from './util.js';
export const row = (label, help, ...control) => h('div', { class: 'st-r' }, h('div', { class: 'st-l' }, h('b', null, label), help ? h('span', null, help) : null), h('div', { class: 'st-c' }, ...control));
export const group = (title, ...rows) => h('section', { class: 'st-g' }, title ? h('h3', null, title) : null, ...rows);
export const seg = (opts, cur, f, label) => { const el = h('div', { class: 'seg', role: 'group', 'aria-label': label }, ...opts.map(([v, t]) => h('button', { type: 'button', 'aria-pressed': String(v === cur), onclick: e => { el.querySelectorAll('button').forEach(b => b.setAttribute('aria-pressed', String(b === e.currentTarget))); f(v); } }, t))); return el; };
export const pref = (k, def, opts, label, after = () => {}) => seg(opts, prefs.get(k, def), v => { prefs.set(k, v); after(v); }, label);
export const toggle = (label, on, f) => { const b = h('button', { type: 'button', class: 'tg', role: 'switch', 'aria-checked': String(!!on), 'aria-label': label, onclick: () => { const v = b.getAttribute('aria-checked') !== 'true'; b.setAttribute('aria-checked', String(v)); f(v); } }); return b; };
export const flag = (k, def, label, after = () => {}) => toggle(label, prefs.get(k, def), v => { prefs.set(k, v); after(v); });
// done: called when the slider is let go
export const range = (label, v, a, b, step, unit, f, done = null) => { const o = h('b', { class: 'n' }, v + unit), i = h('input', { type: 'range', min: a, max: b, step, value: v, 'aria-label': label, oninput: () => { o.textContent = i.value + unit; f(+i.value); }, onchange: () => done && done(+i.value) }); return h('div', { class: 'st-rg' }, i, o); };
export const paint = (label, value, f) => h('input', { type: 'color', class: 'st-col', value, 'aria-label': label, oninput: e => f(e.target.value) });
