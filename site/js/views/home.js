// hypechess — Analysis overview: profile, sync, today's session, weekly focus (AGPL-3.0-or-later)
import { isHidden } from '../features.js';
import { h, fx, fint, toast, dateStr, link, sleep } from '../util.js';
import { S, view, loadUser, saveLocal, lastSync, tcLabel, importPgn, mergeGames, setUser, key, SITE_NAME } from '../data.js';
import { analysedCount, progressLine, core } from '../ctx.js';
import { fixes } from '../core.js';
import { scoreOf } from '../stats.js';
import { Eng, analyseMany } from '../engine.js';
import { bus } from '../util.js';

const autoDone = new Set();
let stopFlag = false;
// one analysis job at a time, shared by every render of this page
const job = { running: false, d: 0, t: 0, text: '', fen: null, side: 'white', ui: null };
function paint() {
  const u = job.ui; if (!u || !u.live.isConnected) return;
  u.live.hidden = !job.running; u.go.hidden = job.running; u.stop.hidden = !job.running;
  u.bar.firstChild.style.width = job.t ? `${(100 * job.d / job.t).toFixed(1)}%` : '0';
  u.now.textContent = job.text; u.drawCount();
  if (job.fen && u.cg()) u.cg().set({ fen: job.fen, orientation: job.side });
}
export async function render(root) {
  const G = view();
  const prof = S.profile, st = prof?.stats?.[{ blitz: 'chess_blitz', '180': 'chess_blitz', '300': 'chess_blitz', rapid: 'chess_rapid' }[S.tc] || 'chess_bullet'];
  // --- header: who, sync, analysis status ---
  const syncBtn = h('button', { class: 'button button-empty' }, S.site !== 'li' ? 'Sync' : 'Import PGN');
  const prog = progressLine();
  const ls = await lastSync();
  // deep analysis: your newest 500 games first, then older ones in blocks of 200 when you ask
  const WINDOW = 500;
  const playable = G.filter(g => g.san.length > 6), recent = playable.slice(-WINDOW);
  const doneRecent = recent.filter(g => S.evals.has(g.id)).length;
  const todoRecent = recent.filter(g => !S.evals.has(g.id)).reverse();
  const todoOlder = playable.slice(0, -WINDOW).filter(g => !S.evals.has(g.id)).reverse();
  const go = h('button', { class: 'button' }, todoRecent.length ? `Analyse my last ${fint(recent.length)}` : `Analyse ${Math.min(200, todoOlder.length)} older games`);
  const stop = h('button', { class: 'button button-empty', hidden: true }, 'Pause');
  const count = h('p', { class: 'an-count' });
  const drawCount = (extra = '') => { const a = analysedCount(); count.replaceChildren(h('b', null, fint(G.length)), ` ${S.tc === 'all' ? '' : tcLabel[S.tc] + ' '}games · `, h('b', null, fint(a)), ` analysed` + (recent.length ? ` (${fint(Math.min(a, recent.length))} of your last ${fint(recent.length)})` : ''), extra); };
  drawCount();
  const mini = h('div', { class: 'board-wrap an-board' }, h('div', { class: 'cg-board-el' })); let miniCg = null;
  const now = h('p', { class: 'muted small an-now' });
  const bar = h('div', { class: 'tbar an-bar' }, h('i'));
  const live = h('div', { class: 'an-live', hidden: true }, mini, h('div', { class: 'an-side' }, h('p', { class: 'an-title' }, 'Analysing your games'), bar, now, h('p', { class: 'muted small' }, 'Runs in the background and pauses while you play. Stats fill in as it goes.')));
  const head = h('section', { class: 'box' },
    h('h1', null, prof?.name || S.user, ' ', h('span', { class: 'muted small' }, SITE_NAME[S.site])),
    count,
    h('p', { class: 'muted small' }, (st ? `${{ blitz: 'Blitz', '180': 'Blitz', '300': 'Blitz', rapid: 'Rapid' }[S.tc] || 'Bullet'} ${st.last?.rating ?? '—'} ${st.best?.rating ? `(best ${st.best.rating})` : ''}` : '') + (ls ? `${st ? ' · ' : ''}synced ${new Date(ls).toLocaleDateString('en-GB')}` : '')),
    h('div', { class: 'row an-actions' }, syncBtn, todoRecent.length || todoOlder.length ? go : null, todoRecent.length || todoOlder.length ? stop : h('span', { class: 'muted small' }, 'Every game here is analysed.'), prog),
    live);
  syncBtn.onclick = async () => {
    if (S.site === 'li') return pickFile();
    syncBtn.disabled = true;
    try { await loadUser({ sync: true, onProgress: t => prog.set(0, 0, t) }); toast('Synced', 'ok'); } catch (e) { toast(e.message, 'bad'); }
    syncBtn.disabled = false; bus.emit('rerender');
  };
  const ensureCg = async () => { if (!miniCg) { const { makeBoard } = await import('../board.js'); miniCg = makeBoard(mini.firstChild, { viewOnly: true, coordinates: false, animation: { enabled: false } }); } };
  job.ui = { live, go, stop, bar, now, drawCount, cg: () => miniCg };
  if (job.running) ensureCg().then(paint);
  go.onclick = async () => {
    if (job.running) return;
    const list = todoRecent.length ? todoRecent : todoOlder.slice(0, 200);
    stopFlag = false; Object.assign(job, { running: true, d: 0, t: list.length, text: 'Starting…', fen: null });
    await ensureCg(); paint(); let k = 0;
    try {
      await analyseMany(list, 25000, (d, t, g, e) => {
        S.evals.set(g.id, e); if (++k % 5 === 0) saveLocal();
        Object.assign(job, { d, t, text: `${fint(d)} / ${fint(t)} · ${g.s === 1 ? 'won' : g.s === 0 ? 'lost' : 'drew'} vs ${g.opp}`, fen: g.fen || null, side: g.c === 'w' ? 'white' : 'black' });
        paint();
      }, () => stopFlag);
    } finally { job.running = false; }
    await saveLocal(); bus.emit('evals'); toast(stopFlag ? 'Paused. Progress saved.' : 'Analysis saved', 'ok');
    bus.emit('rerender');
  };
  stop.onclick = () => { stopFlag = true; Eng.stop(); };
  if (analysedCount() < 40 && todoRecent.length && !autoDone.has(key())) { autoDone.add(key()); setTimeout(() => go.isConnected && go.click(), 400); }
  if (!G.length) { root.replaceChildren(h('div', { class: 'page' }, head, h('div', { class: 'box empty' }, h('p', null, `No ${tcLabel[S.tc]} games. Pick another time control at the top.`)))); return; }

  const p = progressLine();
  root.replaceChildren(h('div', { class: 'page' }, head, h('div', { class: 'box' }, p)));
  const C = await core((d, t) => p.set(d, t, 'Reading games…'));
  const T = (label, v, sub, href, cls = '') => v == null || Number.isNaN(v) ? null : h(isHidden(href.slice(1)) ? 'div' : 'a', { class: 'kpi ' + cls, href: isHidden(href.slice(1)) ? null : href }, h('strong', null, v), h('span', null, label), sub ? h('em', null, sub) : null);
  const sgn = v => (v > 0 ? '+' : '') + Math.round(v);
  const tiles = h('section', { class: 'box' }, h('h2', null, 'Summary'), h('div', { class: 'kpis' },
    T('Rating', C.rating, C.ratingDelta != null ? `${sgn(C.ratingDelta)} in 30 days` : '', '/analysis/insights', C.ratingDelta > 0 ? 'good' : C.ratingDelta < 0 ? 'bad' : ''),
    T('Accuracy', C.accuracy != null ? Math.round(C.accuracy) : null, `${fint(C.analysed)} analysed games`, '/analysis/games'),
    T('Blunders / game', C.blunders != null ? C.blunders.toFixed(1) : null, C.mistakes != null ? `mistakes ${C.mistakes.toFixed(1)}` : '', '/train/fix'),
    T('Time trouble', C.timeTrouble != null ? Math.round(C.timeTrouble) + '%' : null, C.oppTimeTrouble != null ? `opponents ${Math.round(C.oppTimeTrouble)}%` : '', '/analysis/insights'),
    T('Flag rate', C.flagLoss != null ? Math.round(C.flagLoss) + '%' : null, 'of losses on time', '/analysis/insights'),
    T('Conversion', C.conversion != null ? Math.round(C.conversion) + '%' : null, 'wins from winning', '/train/won')),
    C.analysed == null ? h('p', { class: 'muted small' }, 'Accuracy, blunders and conversion appear once games are analysed.') : null);
  const F = fixes(C);
  const fixBox = h('section', { class: 'box fixlist' }, h('h2', null, 'Fix these'),
    F.length ? F.map(x => isHidden((x.go || '').slice(1)) ? h('div', { class: 'insight' }, h('p', null, x.t), h('span', { class: 'muted small' }, x.a)) : h('a', { class: 'insight', href: x.go }, h('p', null, x.t), h('em', null, x.a + ' →'))) : h('p', { class: 'muted' }, 'Nothing stands out yet.'));
  // today + tilt guard
  const today = G.filter(g => new Date(g.end * 1000).toDateString() === new Date().toDateString());
  let streak = 0; for (let i = today.length - 1; i >= 0 && today[i].s === 0; i--) streak++;
  const rated = today.filter(g => g.rated && g.r), before = G.filter(g => g.rated && g.r && g.end < (today[0]?.end ?? 0)).at(-1);
  const delta = rated.length && before ? rated.at(-1).r - before.r : 0;
  const todayBox = h('section', { class: 'box' }, h('h2', null, 'Today'),
    today.length ? h('div', { class: 'kpis small' }, kpi('Games', today.length), kpi('Score', Math.round(scoreOf(today)) + '%'), kpi('Rating', (delta > 0 ? '+' : '') + Math.round(delta), delta >= 0 ? 'good' : 'bad'), kpi('Losses in a row', streak, streak >= 3 ? 'bad' : ''))
      : h('p', { class: 'muted' }, 'No games today yet.'),
    streak >= 3 || delta <= -40 ? h('p', { class: 'alert' }, 'Tilt guard: ' + (streak >= 3 ? '3 losses in a row.' : '−40 today.') + ' Take a break.') : null);
  // recent games, chess.com style: result, opponent, accuracy, and a Review button on each
  const recentG = G.slice(-10).reverse();
  const recentBox = h('section', { class: 'box an-recent' }, h('h2', null, 'Recent games', h('a', { class: 'h2-link', href: '/analysis/games' }, 'All games')),
    h('div', { class: 'an-rows' }, ...recentG.map(g => { const a = g.acc && g.acc[0] != null ? Math.round(g.acc[0]) : null;
      return h('div', { class: 'an-row' },
        h('span', { class: 'rg-mark ' + (g.s === 1 ? 'good' : g.s === 0 ? 'bad' : '') }, g.s === 1 ? 'W' : g.s === 0 ? 'L' : 'D'),
        h('span', { class: 'an-pc ' + g.c }), h('b', { class: 'an-opp' }, g.opp, g.or ? h('span', { class: 'muted' }, ` (${g.or})`) : null),
        h('span', { class: 'muted small an-how' }, g.how), h('span', { class: 'an-acc' }, a != null ? a + '%' : ''),
        h('a', { class: 'button button-empty small review-btn', href: '/review/cc/' + encodeURIComponent(g.id) }, 'Review')); })));
  root.replaceChildren(h('div', { class: 'page' }, head, tiles, h('div', { class: 'cols' }, h('div', null, recentBox, fixBox), h('div', null, todayBox, h('section', { class: 'box' }, h('h2', null, 'Review any game'), h('p', { class: 'muted small' }, 'Paste a PGN from anywhere.'), h('a', { class: 'button button-empty', href: '/analysis/import' }, 'Paste a PGN'))))));
}
function kpi(label, value, cls = '', sub = '') { return h('div', { class: 'kpi ' + cls }, h('strong', null, String(value)), h('span', null, label), sub ? h('em', null, sub) : null); }

export function pickFile() {
  const inp = h('input', { type: 'file', accept: '.pgn,text/plain', style: { display: 'none' } });
  document.body.append(inp);
  inp.onchange = async () => {
    const f = inp.files[0]; inp.remove(); if (!f) return;
    const text = await f.text();
    const name = prompt_like(text);
    const recs = await importPgn(text, name, t => toast(t));
    if (!recs.length) return toast(`No games for "${name}" in that file`, 'bad');
    mergeGames(recs); await saveLocal(); bus.emit('data'); toast(`Imported ${recs.length} games`, 'ok'); bus.emit('rerender');
  };
  inp.click();
}
// The importing player is the current user; if no game matches, guess the most frequent player name
function prompt_like(text) {
  const me = S.user.toLowerCase();
  if (text.toLowerCase().includes(`"${me}"`)) return me;
  const c = {}; for (const m of text.matchAll(/^\[(?:White|Black) "([^"]+)"\]/gm)) c[m[1]] = (c[m[1]] || 0) + 1;
  const top = Object.entries(c).sort((a, b) => b[1] - a[1])[0]; if (top) { setUser(S.site, top[0]); return top[0].toLowerCase(); }
  return me;
}
