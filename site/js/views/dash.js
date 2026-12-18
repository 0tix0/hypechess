// hypechess — Insights (AGPL-3.0-or-later)
import { h, fx, fint } from '../util.js';
import { S, view, tcLabel } from '../data.js';
import { basicStats, engineStats, analysedCount, progressLine, empty, core } from '../ctx.js';
import { hbars, line } from '../charts.js';

const scoreCls = r => (r.v >= 55 ? 'good' : r.v != null && r.v < 42 ? 'bad' : '');
const scoreTip = r => [r.k, 'Score ' + fx(r.v) + '%', fint(r.n) + ' games'];
const rows = (list, f = 'score') => list.map(x => ({ k: x.k, v: x[f], n: x.n }));

export async function render(root) {
  const B = basicStats();
  if (!B) return root.replaceChildren(empty('No games in this time control. Pick another one at the top.'));
  const p = progressLine();
  root.replaceChildren(h('div', { class: 'page' }, h('div', { class: 'box' }, h('h1', null, 'Insights'), p)));
  const E = analysedCount() ? await engineStats((d, t) => p.set(d, t, 'Reading analysed games…')) : null;
  const C = await core();
  const sec = (title, sub, ...kids) => h('section', { class: 'box' }, h('h2', null, title), sub ? h('p', { class: 'muted small' }, sub) : null, ...kids);
  const two = (...x) => h('div', { class: 'grid2' }, ...x);
  const card = (t, c) => h('div', { class: 'card' }, h('h3', null, t), c);
  const P = v => (v == null ? null : Math.round(v) + '%');
  const ratingPts = B.rating.map((x, i) => ({ x: i + 1, y: x.r, label: [new Date(x.t * 1000).toLocaleDateString('en-GB'), 'Rating ' + x.r] }));
  const L = [];
  L.push(h('div', { class: 'box' }, h('h1', null, 'Insights'),
    h('p', { class: 'muted small' }, `${tcLabel[S.tc]} · ${fint(B.n)} games · ${fint(analysedCount())} analysed`),
    h('div', { class: 'kpis' },
      k('Score', P(C.score), `${B.W}W ${B.D}D ${B.L}L`),
      k('Accuracy', C.accuracy != null ? Math.round(C.accuracy) : null, C.accuracyClock != null ? `clock-adjusted ${Math.round(C.accuracyClock)}` : ''),
      k('Blunders / game', C.blunders != null ? C.blunders.toFixed(1) : null, C.mistakes != null ? `mistakes ${C.mistakes.toFixed(1)}` : ''),
      k('Time trouble', P(C.timeTrouble), `opponents ${P(C.oppTimeTrouble) ?? '—'}`, C.timeTrouble > C.oppTimeTrouble ? 'bad' : 'good'),
      k('Flag rate', P(C.flagLoss), `wins on time ${P(C.flagWin) ?? '—'}`),
      k('Scramble score', P(C.scramble), `${fint(C.scrambleN)} games with both clocks low`),
      k('Conversion', P(C.conversion), `${fint(C.conversionN)} winning positions`, C.conversion < 75 ? 'bad' : 'good'),
      k('Comebacks', P(C.comebacks), `${fint(C.comebacksN)} losing positions`),
      k('Premove accuracy', P(C.premoveAcc), `${fint(C.premoveN)} premoves`),
      k('Opening time', C.openingTime != null ? C.openingTime.toFixed(1) + 's' : null, C.oppOpeningTime != null ? `first 10 moves · opponents ${C.oppOpeningTime.toFixed(1)}s` : '', C.openingTime > C.oppOpeningTime ? 'bad' : 'good'),
      k('After a loss', C.tilt != null ? (C.tilt > 0 ? '+' : '') + Math.round(C.tilt) : null, 'score vs usual (tilt)', C.tilt < -5 ? 'bad' : ''))));
  if (ratingPts.length > 2) L.push(sec('Rating', null, line(ratingPts, { xfmt: v => '#' + Math.round(v), label: 'Rating history' })));
  L.push(sec('Clock', null, two(
    card('Score by clock lead at move 20', hbars(rows(B.lead), { max: 100, suffix: '%', color: scoreCls, tipFn: scoreTip })),
    C.speed ? card('Accuracy by think time', hbars(C.speed.map(x => ({ k: x.k, v: x.v, n: x.n })), { max: 100, dp: 0, tipFn: r => [r.k, 'Accuracy ' + fx(r.v, 0), fint(r.n) + ' moves'] })) : null,
    card('Seconds per move (you · opponents)', hbars(B.phase.flatMap(x => [{ k: 'moves ' + x.k + ' · you', v: x.me }, { k: 'moves ' + x.k + ' · them', v: x.op, cls: 'alt' }]), { suffix: 's', dp: 2 })),
    card('Premoves (you · opponents)', hbars(B.phase.flatMap(x => [{ k: 'moves ' + x.k + ' · you', v: x.prem }, { k: 'moves ' + x.k + ' · them', v: x.oprem, cls: 'alt' }]), { suffix: '%', max: 100 })))));
  if (E) {
    L.push(sec('Blunders', `${fint(E.blunders)} blunders in ${fint(E.games)} analysed games.`, two(
      card('Blunder types', hbars(E.tags.map(t => ({ k: t.k, v: t.share, n: t.n })), { suffix: '%', tipFn: r => [r.k, fx(r.v) + '% of blunders', fint(r.n) + ' blunders'] })),
      card('Blunder rate by your clock', hbars(E.byClock.map(x => ({ k: x.k, v: x.rate, n: x.n })), { suffix: '%', tipFn: r => [r.k, fx(r.v) + '% blunders', fint(r.n) + ' moves'] })),
      card('Why you lost', hbars(E.causes.map(x => ({ k: x.k, v: x.n, cls: /winning/.test(x.k) ? 'bad' : '' })), { dp: 0 })))));
  }
  L.push(sec('Openings', null, two(
    C.nemesis && C.nemesis.length ? card('Worst openings', h('div', { class: 'tbl' }, table(['Opening', 'Games', 'Score'], C.nemesis.map(r => [r.k, r.n, fx(r.score, 0) + '%']), [2]))) : null,
    C.best && C.best.length ? card('Best openings', h('div', { class: 'tbl' }, table(['Opening', 'Games', 'Score'], C.best.map(r => [r.k, r.n, fx(r.score, 0) + '%']), [2]))) : null,
    card('As Black, by White\'s first move', hbars(rows(B.vsFirst), { max: 100, suffix: '%', color: scoreCls, tipFn: scoreTip })))));
  L.push(sec('Habits', null, two(
    card('Score after losses in a row', hbars(rows(B.tilt), { max: 100, suffix: '%', color: scoreCls, tipFn: scoreTip })),
    card('Score by game number in a session', hbars(rows(B.sess), { max: 100, suffix: '%', color: scoreCls, tipFn: scoreTip })),
    card('Score by time of day', hbars(rows(B.hours), { max: 100, suffix: '%', color: scoreCls, tipFn: scoreTip })),
    card('Score by rating difference', hbars(rows(B.diff), { max: 100, suffix: '%', color: scoreCls, tipFn: scoreTip })))));
  root.replaceChildren(h('div', { class: 'page dash' }, ...L));
}
function k(label, v, sub = '', cls = '') { if (v == null || /^—/.test(String(v)) || /NaN/.test(String(v))) return null; return h('div', { class: 'kpi ' + cls }, h('strong', null, String(v)), h('span', null, label), sub ? h('em', null, sub) : null); }
export function table(head, body, scoreCol = []) {
  return h('table', { class: 'slist' }, h('thead', null, h('tr', null, ...head.map((x, i) => h('th', i ? { class: 'num' } : null, x)))),
    h('tbody', null, ...body.map(r => h('tr', null, ...r.map((c, i) => {
      const td = h('td', i ? { class: 'num' } : null, String(c));
      if (scoreCol.includes(i)) { const v = parseFloat(c); if (v >= 55) td.classList.add('good'); else if (v < 42) td.classList.add('bad'); }
      return td;
    })))));
}
