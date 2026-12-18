// hypechess — home: profile, sync, today's session, weekly focus (AGPL-3.0-or-later)
import { h, fx, fint, toast, dateStr, link, sleep } from '../util.js';
import { S, view, loadUser, saveLocal, lastSync, tcLabel, importPgn, mergeGames, setUser, key } from '../data.js';
import { basicStats, engineStats, analysedCount, progressLine } from '../ctx.js';
import { focusPlan, scoreOf, dna, insights } from '../stats.js';
import { Eng, analyseMany } from '../engine.js';
import { bus } from '../util.js';

const autoDone = new Set();
let stopFlag = false;
export async function render(root) {
  const G = view();
  const B = basicStats();
  const prof = S.profile;
  const st = prof?.stats?.chess_bullet;

  // --- top: profile + sync ---
  const syncBtn = h('button', { class: 'button' }, S.site === 'cc' ? 'Sync games from chess.com' : 'Import a PGN file');
  const prog = progressLine();
  const ls = await lastSync();
  const head = h('section', { class: 'box hero' },
    h('div', { class: 'hero-l' },
      h('h1', null, prof?.name || S.user, ' ', h('span', { class: 'site-tag' }, S.site === 'cc' ? 'chess.com' : 'Lichess / imported')),
      st ? h('p', { class: 'muted' }, `Bullet ${st.last?.rating ?? '—'} · best ${st.best?.rating ?? '—'} · record ${st.record?.win ?? 0}W ${st.record?.loss ?? 0}L ${st.record?.draw ?? 0}D · times out in ${st.record?.timeout_percent ?? '—'}% of games (last 90 days)`) : null,
      h('p', { class: 'muted small' }, `${fint(S.games.length)} games loaded · ${fint(G.length)} in ${tcLabel[S.tc]} · ${fint(analysedCount())} analysed by the engine` + (ls ? ` · last sync ${new Date(ls).toLocaleString('en-GB')}` : '')),
      h('div', { class: 'row' }, syncBtn, prog)),
  );
  syncBtn.onclick = async () => {
    if (S.site === 'cc') {
      syncBtn.disabled = true;
      try { await loadUser({ sync: true, onProgress: t => prog.set(0, 0, t) }); toast('Games synced', 'ok'); } catch (e) { toast(e.message, 'bad'); }
      syncBtn.disabled = false; location.hash = location.hash;
      bus.emit('rerender');
    } else pickFile();
  };

  // --- engine analysis panel ---
  const todo = G.filter(g => !S.evals.has(g.id) && g.san.length > 6).slice(-400).reverse();
  const n = h('select', { class: 'select' }, ...[25, 50, 100, 200, 400].map(v => h('option', { value: v }, v + ' games')));
  const go = h('button', { class: 'button' }, 'Analyse newest unanalysed');
  const stop = h('button', { class: 'button button-empty', disabled: true }, 'Stop');
  const eprog = progressLine();
  const engBox = h('section', { class: 'box' }, h('h2', null, 'Engine analysis'),
    h('p', { class: 'muted' }, `Leak stats, game review labels and every drill are built from engine-analysed games. ${fint(analysedCount())} of ${fint(G.length)} games here are analysed. ${todo.length ? `${fint(todo.length)} recent ones are waiting.` : 'All caught up.'} Runs in your browser (${Eng.name || 'Stockfish'}), about 2–4 seconds a game.`),
    h('div', { class: 'row' }, n, go, stop, eprog));
  go.onclick = async () => {
    go.disabled = true; stop.disabled = false; stopFlag = false;
    const list = todo.slice(0, +n.value);
    let k = 0;
    await analyseMany(list, 25000, (d, t, g, e) => { S.evals.set(g.id, e); eprog.set(d, t, `${d}/${t} analysed`); if (++k % 5 === 0) saveLocal(); }, () => stopFlag);
    await saveLocal(); bus.emit('evals'); toast('Analysis saved', 'ok');
    go.disabled = false; stop.disabled = true; bus.emit('rerender');
  };
  stop.onclick = () => { stopFlag = true; Eng.stop(); };
  // new players: start analysing the newest 50 automatically so stats and drills fill in without a click
  if (analysedCount() < 40 && todo.length && !autoDone.has(key())) { autoDone.add(key()); n.value = '50'; setTimeout(() => go.click(), 400); }

  // --- today ---
  const today = G.filter(g => new Date(g.end * 1000).toDateString() === new Date().toDateString());
  let streak = 0; for (let i = today.length - 1; i >= 0 && today[i].s === 0; i--) streak++;
  const rated = today.filter(g => g.rated && g.r);
  const before = G.filter(g => g.rated && g.r && g.end < (today[0]?.end ?? 0)).at(-1);
  const delta = rated.length && before ? rated.at(-1).r - before.r : 0;
  const stopHit = streak >= 3 || delta <= -40;
  const todayBox = h('section', { class: 'box' }, h('h2', null, 'Today'),
    today.length ? h('div', { class: 'kpis' },
      kpi('Games', today.length), kpi('Score', scoreOf(today) + '%'), kpi('Rating change', (delta > 0 ? '+' : '') + Math.round(delta), delta >= 0 ? 'good' : 'bad'), kpi('Losses in a row', streak, streak >= 3 ? 'bad' : ''))
      : h('p', { class: 'muted' }, 'No games in this time control today yet. Sync after a session to see it here.'),
    stopHit ? h('p', { class: 'alert' }, streak >= 3 ? 'Stop rule hit: 3 losses in a row. Take a 30-minute break before the next session.' : 'Stop rule hit: −40 today. Done for this session.') : null,
    h('p', { class: 'muted small' }, 'Your session rules: warm up first (2 ultrabullet games + 5 min of your drills), play in blocks of about 25, stop after 3 straight losses or −40.'));

  // --- focus ---
  const E = analysedCount() >= 30 ? await engineStats() : null;
  const plan = focusPlan(B, E);
  const focus = plan[0];
  const focusBox = h('section', { class: 'box focus' }, h('h2', null, 'This week\'s focus'),
    focus ? [h('h3', null, focus.title), h('p', null, focus.why), h('p', { class: 'muted' }, `${focus.metric}: `, h('b', null, focus.value ?? '—'), ` → target ${focus.target}`), h('a', { class: 'button', href: focus.drill }, 'Train it')] : h('p', { class: 'muted' }, 'Sync and analyse some games to get your focus.'),
    plan.length > 1 ? h('div', { class: 'next' }, h('p', { class: 'muted small' }, 'Up next:'), ...plan.slice(1).map(p => h('a', { href: p.drill, class: 'chip' }, p.title))) : null);

  // --- quick numbers ---
  const quick = B ? h('section', { class: 'box' }, h('h2', null, `${tcLabel[S.tc]} at a glance`),
    h('div', { class: 'kpis' }, kpi('Games', fint(B.n)), kpi('Score', B.score + '%'), kpi('Clock @ move 10', fx(B.m10) + 's', '', `opponents ${fx(B.o10)}s`),
      kpi('Lost on time, up material', B.lostTimeUp, 'bad', `of ${B.timeLosses} time losses`), kpi('Won on time, down material', B.wonTimeDown, 'good', `of ${B.timeWins} time wins`),
      E ? kpi('Blunders per game', E.bpg, '', `${E.games} analysed games`) : null),
    h('p', null, h('a', { href: '#/dash' }, 'Open the full leak dashboard →'))) : null;

  const D = dna(B, E);
  const dnaBox = D ? h('section', { class: 'box dna' }, h('div', { class: 'dna-head' }, h('span', { class: 'muted small' }, 'Hyperbullet DNA'), h('h2', null, D.archetype), D.second ? h('p', { class: 'muted' }, 'with a streak of ' + D.second.toLowerCase()) : null),
    h('div', { class: 'traits' }, ...D.traits.map(t => h('a', { class: 'trait' + (t === D.worst ? ' worst' : ''), href: t.fix, title: t.why },
      h('span', { class: 'tn' }, t.name), h('span', { class: 'tb' }, h('i', { style: { width: (t.v ?? 0) + '%' } })), h('span', { class: 'tv' }, t.v ?? '—')))),
    D.worst ? h('p', { class: 'leak' }, 'Biggest leak: ', h('b', null, D.worst.name), ` (${D.worst.why}). `, h('a', { href: D.worst.fix }, 'Fix it →')) : null,
    !E ? h('p', { class: 'muted small' }, 'Analyse games below to unlock Accuracy, Conversion and Premove safety.') : null) : null;
  const ins = insights(B, E);
  const insBox = ins.length ? h('section', { class: 'box' }, h('h2', null, 'What your games say'), ...ins.map(x => h('a', { class: 'insight', href: x.go }, h('p', null, x.t), h('em', null, x.a)))) : null;
  root.replaceChildren(h('div', { class: 'page home' }, head, h('div', { class: 'cols' }, h('div', null, dnaBox, insBox), h('div', null, focusBox, todayBox, engBox))));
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
