// hypechess — Analysis overview: profile, sync, today's session, weekly focus (AGPL-3.0-or-later)
import { isHidden } from '../features.js';
import { h, fx, fint, toast, dateStr, link, sleep } from '../util.js';
import { S, view, loadUser, saveLocal, lastSync, tcLabel, importPgn, mergeGames, setUser, key } from '../data.js';
import { analysedCount, progressLine, core } from '../ctx.js';
import { fixes } from '../core.js';
import { scoreOf } from '../stats.js';
import { Eng, analyseMany } from '../engine.js';
import { bus } from '../util.js';

const autoDone = new Set();
let stopFlag = false;
export async function render(root) {
  const G = view();
  const prof = S.profile, st = prof?.stats?.chess_bullet;
  // --- header: who, sync, analysis status ---
  const syncBtn = h('button', { class: 'button button-empty' }, S.site === 'cc' ? 'Sync' : 'Import PGN');
  const prog = progressLine();
  const ls = await lastSync();
  const todo = G.filter(g => !S.evals.has(g.id) && g.san.length > 6).slice(-400).reverse();
  const n = h('select', { class: 'select', 'aria-label': 'How many games to analyse' }, ...[25, 50, 100, 200, 400].map(v => h('option', { value: v }, v + ' games')));
  const go = h('button', { class: 'button' }, 'Analyse');
  const stop = h('button', { class: 'button button-empty', disabled: true }, 'Stop');
  const eprog = progressLine();
  const head = h('section', { class: 'box' },
    h('h1', null, prof?.name || S.user, ' ', h('span', { class: 'muted small' }, S.site === 'cc' ? 'chess.com' : 'imported')),
    h('p', { class: 'muted small' }, `${fint(G.length)} ${tcLabel[S.tc]} games · ${fint(analysedCount())} analysed` + (st ? ` · bullet ${st.last?.rating ?? '—'} (best ${st.best?.rating ?? '—'})` : '') + (ls ? ` · synced ${new Date(ls).toLocaleDateString('en-GB')}` : '')),
    h('div', { class: 'row' }, syncBtn, prog),
    todo.length ? h('div', { class: 'row' }, n, go, stop, eprog) : null);
  syncBtn.onclick = async () => {
    if (S.site !== 'cc') return pickFile();
    syncBtn.disabled = true;
    try { await loadUser({ sync: true, onProgress: t => prog.set(0, 0, t) }); toast('Synced', 'ok'); } catch (e) { toast(e.message, 'bad'); }
    syncBtn.disabled = false; bus.emit('rerender');
  };
  go.onclick = async () => {
    go.disabled = true; stop.disabled = false; stopFlag = false;
    const list = todo.slice(0, +n.value); let k = 0;
    await analyseMany(list, 25000, (d, t, g, e) => { S.evals.set(g.id, e); eprog.set(d, t, `${d}/${t}`); if (++k % 5 === 0) saveLocal(); }, () => stopFlag);
    await saveLocal(); bus.emit('evals'); toast('Analysis saved', 'ok');
    go.disabled = false; stop.disabled = true; bus.emit('rerender');
  };
  stop.onclick = () => { stopFlag = true; Eng.stop(); };
  if (analysedCount() < 40 && todo.length && !autoDone.has(key())) { autoDone.add(key()); n.value = '50'; setTimeout(() => go.isConnected && go.click(), 400); }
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
    F.length ? F.map(x => isHidden((x.go || '').slice(1)) ? h('div', { class: 'insight' }, h('p', null, x.t), h('em', null, x.a)) : h('a', { class: 'insight', href: x.go }, h('p', null, x.t), h('em', null, x.a + ' →'))) : h('p', { class: 'muted' }, 'Nothing stands out yet.'));
  // today + tilt guard
  const today = G.filter(g => new Date(g.end * 1000).toDateString() === new Date().toDateString());
  let streak = 0; for (let i = today.length - 1; i >= 0 && today[i].s === 0; i--) streak++;
  const rated = today.filter(g => g.rated && g.r), before = G.filter(g => g.rated && g.r && g.end < (today[0]?.end ?? 0)).at(-1);
  const delta = rated.length && before ? rated.at(-1).r - before.r : 0;
  const todayBox = h('section', { class: 'box' }, h('h2', null, 'Today'),
    today.length ? h('div', { class: 'kpis small' }, kpi('Games', today.length), kpi('Score', Math.round(scoreOf(today)) + '%'), kpi('Rating', (delta > 0 ? '+' : '') + Math.round(delta), delta >= 0 ? 'good' : 'bad'), kpi('Losses in a row', streak, streak >= 3 ? 'bad' : ''))
      : h('p', { class: 'muted' }, 'No games today yet.'),
    streak >= 3 || delta <= -40 ? h('p', { class: 'alert' }, 'Tilt guard: ' + (streak >= 3 ? '3 losses in a row.' : '−40 today.') + ' Take a break.') : null);
  root.replaceChildren(h('div', { class: 'page' }, head, tiles, h('div', { class: 'cols' }, h('div', null, fixBox), h('div', null, todayBox))));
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
