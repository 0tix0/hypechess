// Hypechess — the film about Traitor, over the page. The same film has its own address: /film (AGPL-3.0-or-later)
import { h } from './util.js';
export function trailer(go) {
  const was = document.activeElement, v = h('video', { src: '/video/traitor.mp4?v=2', poster: '/video/traitor.jpg', controls: true, playsinline: true, autoplay: true, width: '720', height: '1280' });
  const close = () => { v.pause(); v.removeAttribute('src'); v.load(); veil.remove(); removeEventListener('keydown', key); if (was && was.focus) was.focus(); }, key = e => { if (e.key === 'Escape') close(); };
  const veil = h('div', { class: 'tl', role: 'dialog', 'aria-modal': 'true', 'aria-label': 'The film about Traitor', onclick: e => { if (e.target === veil) close(); } }, v,
    h('div', { class: 'tl-b' }, h('a', { class: 'button big', href: '/modes/traitor/friend', onclick: e => { if (e.ctrlKey || e.metaKey || e.shiftKey || !go) return; e.preventDefault(); close(); go('/modes/traitor/friend'); } }, 'Play a friend'), h('button', { class: 'button big button-empty', type: 'button', onclick: close }, 'Close')));
  document.body.append(veil); addEventListener('keydown', key); v.play().catch(() => {}); v.focus();
}
