// Hypechess — a small board with whatever is being played in the Clone League right now, one game after the other (AGPL-3.0-or-later)
import { h, bus } from './util.js';
import { makeBoard, clockText, col } from './board.js';
import { Shown, openGame, why, winner } from './showgame.js';
import { of } from './clones.js';
import * as L from './league.js';
export function LiveGame() {
  const line = () => { const pic = h('span', { class: 'lv-p' }), name = h('b'), r = h('small'), t = h('em'); return { el: h('div', { class: 'lv-n' }, pic, name, r, t), set(c) { pic.replaceChildren(L.pic(c, 'sm')); name.textContent = L.short(c); r.textContent = c.r; }, t }; }, up = line(), dn = line(), el = h('div', { class: 'cg-board-el' }), say = h('p', { class: 'lv-s' }), box = h('div', { class: 'lv' }, up.el, h('div', { class: 'board-wrap' }, el), dn.el, say); const bd = makeBoard(el, { viewOnly: true, coordinates: false });
  let m = null, dead = false, timer = 0, raf = 0, seen = true, id = 0; const later = ms => { clearTimeout(timer); if (!dead) timer = setTimeout(next, ms); };
  const tick = () => { cancelAnimationFrame(raf); if (!m || dead) return; up.t.textContent = clockText(m.left('b')); dn.t.textContent = clockText(m.left('w')); const w = m.ch.turn() === 'w' && !m.over; up.el.classList.toggle('on', !w && !m.over); dn.el.classList.toggle('on', w); if (!m.over && seen) raf = requestAnimationFrame(tick); };
  async function next() {
    if (dead) return; if (document.hidden || !seen) return later(2000); try {
      const T = await L.table(), t = Date.now(), run = T.live.filter(g => g.id !== id && L.here(g.end) > t + 6000 && L.here(g.at) < t + 3000).sort((a, b) => (b.w.t !== 'h') + (b.b.t !== 'h') - (a.w.t !== 'h') - (a.b.t !== 'h') || b.end - a.end)[0]; if (dead) return; if (!run) return later(T.soon.length ? Math.max(2500, L.here(Math.min(...T.soon)) - t + 1500) : 9000);
      const j = await L.game(run.id); if (dead) return; if (m) m.stop(); id = j.id; const g = openGame(j); up.set(j.b); dn.set(j.w); m = new Shown({ g, at: L.here(j.at), onMove: (s, v, quiet) => { if (!quiet) bd.set({ fen: s.ch.fen(), lastMove: [v.from, v.to], check: s.ch.inCheck() ? col(s.ch.turn()) : false }); }, onEnd: () => { tick(); const w = winner(g); say.replaceChildren(h('b', null, w === 'd' ? 'A draw.' : `${of(L.short(w === 'w' ? j.w : j.b))} clone wins.`), ' ', why(g) + '.'); later(4500); } }); const x = () => m.last;
      m.catchUp(); bd.set({ fen: m.ch.fen(), lastMove: x() ? [x().from, x().to] : undefined, check: false }); say.replaceChildren(h('i', { class: 'lea-dot' }), 'Live from the league. Nobody is sitting at this board.'); m.run(); tick();
    } catch (e) { later(12000); }
  }
  const see = 'IntersectionObserver' in window ? new IntersectionObserver(E => { seen = E.at(-1).isIntersecting; if (seen) tick(); }) : null; if (see) see.observe(box); next(); const faces = bus.on('faces', () => {}); void faces;
  return { el: box, end() { dead = true; clearTimeout(timer); cancelAnimationFrame(raf); if (m) m.stop(); if (see) see.disconnect(); } };
}
