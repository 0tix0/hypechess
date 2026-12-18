// hypechess — leak dashboard (AGPL-3.0-or-later)
import { h, fx, fint } from '../util.js';
import { S, view, tcLabel } from '../data.js';
import { basicStats, engineStats, analysedCount, progressLine, empty } from '../ctx.js';
import { hbars, line } from '../charts.js';

const scoreCls = r => (r.v >= 55 ? 'good' : r.v != null && r.v < 42 ? 'bad' : '');
const scoreTip = r => [r.k, 'Score ' + fx(r.v) + '%', fint(r.n) + ' games'];
const rows = (list, f = 'score') => list.map(x => ({ k: x.k, v: x[f], n: x.n }));

export async function render(root) {
  const B = basicStats();
  if (!B) return root.replaceChildren(empty('No games in this time control yet. Sync on the home page or switch the time control at the top.'));
  const p = progressLine();
  root.replaceChildren(h('div', { class: 'page' }, h('div', { class: 'box' }, h('h1', null, 'Leak dashboard'), p)));
  const E = analysedCount() ? await engineStats((d, t) => p.set(d, t, 'Reading analysed games…')) : null;

  const sec = (title, sub, ...kids) => h('section', { class: 'box' }, h('h2', null, title), sub ? h('p', { class: 'muted' }, sub) : null, ...kids);
  const two = (...k) => h('div', { class: 'grid2' }, ...k);
  const card = (t, c) => h('div', { class: 'card' }, h('h3', null, t), c);

  const ratingPts = B.rating.map((x, i) => ({ x: i + 1, y: x.r, label: [new Date(x.t * 1000).toLocaleDateString('en-GB'), 'Rating ' + x.r] }));
  const L = [];
  L.push(h('div', { class: 'box' }, h('h1', null, 'Leak dashboard'),
    h('p', { class: 'muted' }, `${tcLabel[S.tc]} · ${fint(B.n)} games · score ${B.score}% · ${fint(analysedCount())} engine-analysed`),
    h('div', { class: 'kpis' },
      k('Clock at move 10', fx(B.m10) + 's', `opponents ${fx(B.o10)}s`, B.m10 < B.o10 ? 'bad' : 'good'),
      k('Premoved moves', fx(B.premShare) + '%'),
      k('Lost on time, up 3+ material', B.lostTimeUp, `of ${B.timeLosses} time losses`, 'bad'),
      k('Won on time, down 3+', B.wonTimeDown, `of ${B.timeWins} time wins`, 'good'),
      k('Stalemated a lost opponent', B.stalemated, 'up 3+ material', B.stalemated ? 'bad' : ''),
      E ? k('Blunders / game', E.bpg, `mistakes ${E.mpg}`) : null,
      E ? k('Converted 90%+ wins', fx(E.conv.won) + '%', `${E.conv.n} games`, E.conv.won < 75 ? 'bad' : 'good') : null)));
  if (ratingPts.length > 2) L.push(sec('Rating', 'After each rated game in this time control.', line(ratingPts, { xfmt: v => '#' + Math.round(v), label: 'Rating history' })));

  L.push(sec('The clock', 'How the clock race decides your games.', two(
    card('Score by clock lead after move 20', hbars(rows(B.lead).map(r => ({ ...r })), { max: 100, suffix: '%', color: scoreCls, tipFn: scoreTip })),
    card('Score by your clock after move 10', hbars(rows(B.c10), { max: 100, suffix: '%', color: scoreCls, tipFn: scoreTip })),
    card('Seconds per move by phase (you vs opponents)', hbars(B.phase.flatMap(x => [{ k: 'moves ' + x.k + ' · you', v: x.me }, { k: 'moves ' + x.k + ' · them', v: x.op, cls: 'alt' }]), { suffix: 's', dp: 2 })),
    card('Premoved share by phase', hbars(B.phase.flatMap(x => [{ k: 'moves ' + x.k + ' · you', v: x.prem }, { k: 'moves ' + x.k + ' · them', v: x.oprem, cls: 'alt' }]), { suffix: '%', max: 100 })),
  )));

  if (E) {
    L.push(sec('Blunders', `${fint(E.blunders)} blunders (a move that drops your win chance by 20+ points) in ${fint(E.games)} analysed games.`, two(
      card('What your blunders have in common', hbars(E.tags.map(t => ({ k: t.k, v: t.share, n: t.n })), { suffix: '%', tipFn: r => [r.k, fx(r.v) + '% of blunders', fint(r.n) + ' blunders'] })),
      card('Blunder rate by time spent on the move', hbars(E.bySpent.map(x => ({ k: x.k, v: x.rate, n: x.n })), { suffix: '%', tipFn: r => [r.k, fx(r.v) + '% blunders', fint(r.n) + ' moves'] })),
      card('Blunder rate by your clock', hbars(E.byClock.map(x => ({ k: x.k, v: x.rate, n: x.n })), { suffix: '%', tipFn: r => [r.k, fx(r.v) + '% blunders', fint(r.n) + ' moves'] })),
      card('What decided each loss', hbars(E.causes.map(x => ({ k: x.k, v: x.n, cls: /winning/.test(x.k) ? 'bad' : '' })), { dp: 0 })),
    )));
    L.push(sec('Converting and flagging', null, h('div', { class: 'kpis' },
      k('Reached 90%+ with 5s+ left', fint(E.conv.n)), k('…and won', fx(E.conv.won) + '%', '', E.conv.won < 75 ? 'bad' : 'good'), k('…lost on time', E.conv.lostTime, '', 'bad'), k('…lost on the board', E.conv.lostBoard, '', 'bad'), k('…drawn', E.conv.drawn),
      k('Flagged while winning', E.flagWin, `of ${E.timeLosses} time losses`, 'bad'), k('Won on time from lost', E.swindles, `of ${E.timeWins} time wins`, 'good'))));
    L.push(sec('Tricks: does risky play pay?', 'How often your opponent erred right back (lost 10+ points of win chance) on their very next move, and how often they gave back everything you lost.',
      h('div', { class: 'tbl' }, table(['After…', 'Moves', 'Opponent errs back', 'Fully pays off'], E.tricks.map(t => [t.k, fint(t.n), fx(t.err) + '%', fx(t.payoff) + '%'])))));
  } else L.push(empty('Engine-based leaks appear here once some games are analysed. Start it on the home page.', h('a', { class: 'button', href: '#/' }, 'Go to analysis')));

  L.push(sec('Openings', 'By your first two moves. Clock = your average clock after move 10.', two(
    card('As White', h('div', { class: 'tbl' }, table(['Setup', 'Games', 'Score', 'Clock @10', 'Opp @10'], B.shellsW.map(r => [r.k, r.n, fx(r.score) + '%', fx(r.clk10) + 's', fx(r.oclk10) + 's']), [2]))),
    card('As Black', h('div', { class: 'tbl' }, table(['Setup', 'Games', 'Score', 'Clock @10', 'Opp @10'], B.shellsB.map(r => [r.k, r.n, fx(r.score) + '%', fx(r.clk10) + 's', fx(r.oclk10) + 's']), [2]))),
    card('As Black, by White\'s first move', hbars(rows(B.vsFirst), { max: 100, suffix: '%', color: scoreCls, tipFn: scoreTip })),
  )));
  L.push(sec('Tilt, sessions and timing', null, two(
    card('Score after losses in a row', hbars(rows(B.tilt), { max: 100, suffix: '%', color: scoreCls, tipFn: scoreTip })),
    card('Score by game number in a session', hbars(rows(B.sess), { max: 100, suffix: '%', color: scoreCls, tipFn: scoreTip })),
    card('Score by time of day (your local time)', hbars(rows(B.hours), { max: 100, suffix: '%', color: scoreCls, tipFn: scoreTip })),
    card('Score by weekday', hbars(rows(B.weekdays), { max: 100, suffix: '%', color: scoreCls, tipFn: scoreTip })),
  )));
  L.push(sec('Opponents', null, two(
    card('Score by rating difference (opponent − you)', hbars(rows(B.diff), { max: 100, suffix: '%', color: scoreCls, tipFn: scoreTip })),
    card('Opponents you meet most', h('div', { class: 'tbl' }, table(['Opponent', 'Games', 'Your score', 'Their rating'], B.opps.map(r => [r.k, r.n, fx(r.score) + '%', r.lastR ?? '—']), [2]))),
  )));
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
