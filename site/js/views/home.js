// Hypechess — Analysis: your last games one click from a review, and what is costing you points (AGPL-3.0-or-later)
// Everything on the first screen comes straight from the results and the clocks, so it is there at once: no engine, no waiting.
import { h, s, fint, toast, prefs, bus, sleep, tick, liveGames, go } from '../util.js';
import { S, view, loadUser, saveLocal, importPgn, mergeGames, setUser, setTc, baseOf, reviewLink, isLi } from '../data.js';
import { analyse, TAG } from '../chesslib.js';
import { analyseGame, Pool } from '../engine.js';
import { clockText } from '../board.js';
import { whoBox, lookup, face, photo } from '../who.js';

const TCN = b => { b = +b; return b < 60 ? b + ' sec' : b % 60 ? (b / 60).toFixed(1) + ' min' : b / 60 + ' min'; };
const V = { p: 1, n: 3, b: 3, r: 5, q: 9 };
const ahead = g => { if (!g.fen) return 0; let d = 0; for (const c of g.fen.split(' ')[0]) { const v = V[c.toLowerCase()]; if (v) d += c === c.toUpperCase() ? v : -v; } return g.c === 'w' ? d : -d; };
const pc = (a, b) => (b ? Math.round(100 * a / b) : 0), mean = a => (a.length ? a.reduce((x, y) => x + y, 0) / a.length : null);
const lastClk = (g, mine) => g.clk ? g.clk.filter((_, i) => (i % 2 === 0) === ((g.c === 'w') === mine)).at(-1) : null;
const ago = t => { const d = (Date.now() / 1000 - t) / 86400; return d < 1 ? (d * 24 < 1 ? Math.max(1, Math.round(d * 1440)) + 'm' : Math.round(d * 24) + 'h') : d < 60 ? Math.round(d) + 'd' : new Date(t * 1000).toLocaleDateString('en-GB', { month: 'short', year: '2-digit' }); };
const ENDS = [['timeout', 'on time'], ['checkmated', 'checkmate'], ['resigned', 'resignation'], ['other', 'other']];

let shown = 20, filt = { kind: '', q: '' }, job = null;
export function cleanup() { if (job) { job.stop = true; job = null; } }

export async function render(root) {
  const counts = new Map(); for (const g of S.games) { const b = baseOf(g.tc); counts.set(b, (counts.get(b) || 0) + 1); }
  const tcs = [...counts].sort((a, b) => b[1] - a[1]).slice(0, 5).map(x => x[0]).sort((a, b) => a - b);
  if (!prefs.get('tcSet', false) && S.tc === 'all' && tcs.length) S.tc = [...counts].sort((a, b) => b[1] - a[1])[0][0]; // start with what they play most
  const ALL = view(), G = ALL.slice(-300), base = +S.tc || null;

  // ---------- who, and which time control ----------
  const sync = h('button', { class: 'button button-empty', type: 'button', onclick: async () => { sync.disabled = true; sync.textContent = 'Updating…'; try { await loadUser({ sync: true, onProgress: t => { sync.textContent = t; } }); } catch (e) { toast(e.message, 'bad'); } bus.emit('rerender'); } }, 'Get new games');
  const uid = (S.site === 'lc' ? 'li:' : '') + S.user, pic = h('span'), other = h('div', { class: 'an-other', hidden: true }), more = h('div', { class: 'an-more2' }), top = h('div', { class: 'an-top' });
  const swapWho = () => { other.hidden = !other.hidden; if (!other.hidden) other.replaceChildren(whoBox({ focus: true, placeholder: 'Whose games?', pick: id => go('/u/' + encodeURIComponent(id)) })); };
  const drawWho = p => pic.replaceChildren(face(p || { name: S.user }, 'lg')); drawWho(null); lookup(uid).then(p => { if (p && pic.isConnected) drawWho(p); }).catch(() => {});
  const form = h('div', { class: 'an-who' }, top, other, more); more.append(sync, h('a', { class: 'button button-empty', href: '/analysis/import' }, 'Paste a PGN')); top.append(pic, h('b', { class: 'an-nm' }, S.user), h('button', { class: 'linkish', type: 'button', onclick: swapWho }, 'Someone else'));
  const seg = h('div', { class: 'chips' }, ...tcs.map(b => h('button', { class: 'chip', 'aria-pressed': String(S.tc === b), onclick: () => { prefs.set('tcSet', true); shown = 20; setTc(b); render(root); } }, TCN(b), h('i', null, fint(counts.get(b))))), h('button', { class: 'chip', 'aria-pressed': String(S.tc === 'all'), onclick: () => { prefs.set('tcSet', true); shown = 20; setTc('all'); render(root); } }, 'All', h('i', null, fint(S.games.length))));
  if (!ALL.length) return root.replaceChildren(h('div', { class: 'an' }, h('div', { class: 'an-head' }, form, seg), h('div', { class: 'box empty' }, h('p', null, 'No games here yet.'))));

  // ---------- numbers from results and clocks ----------
  const W = G.filter(g => g.s === 1), L = G.filter(g => g.s === 0), endOf = g => (ENDS.some(e => e[0] === g.how) ? g.how : 'other');
  const rated = ALL.filter(g => g.rated && g.r).slice(-200), rNow = rated.at(-1)?.r;
  const day = new Date().toDateString(), today = ALL.filter(g => new Date(g.end * 1000).toDateString() === day), r0 = rated.filter(g => g.end < (today[0]?.end ?? Infinity)).at(-1);
  const dT = today.length && r0 && rNow ? rNow - r0.r : null;
  const race = []; for (let m = 1; m <= 45; m++) { const a = [], b = []; for (const g of G) { if (!g.clk) continue; const i = 2 * (m - 1), w = g.clk[i], k = g.clk[i + 1]; if (w == null || k == null) continue; a.push(g.c === 'w' ? w : k); b.push(g.c === 'w' ? k : w); } if (a.length < Math.max(8, G.length * 0.12)) break; race.push([m, mean(a), mean(b)]); }
  const at = m => race.find(x => x[0] === m), flagged = L.filter(g => g.how === 'timeout'), thrown = flagged.filter(g => ahead(g) >= 3), last5 = G.filter(g => g.s === 0 && g.how === 'checkmated');

  // ---------- what to work on: the leaks that show without an engine, biggest first ----------
  const work = [];
  if (thrown.length >= 3) work.push([thrown.length / G.length * 3, `${thrown.length}`, `games lost on time while ahead on the board, out of your last ${G.length}`, '/train/winning', 'Train winning positions']);
  if (L.length >= 10 && flagged.length / L.length > 0.35) work.push([flagged.length / G.length, `${pc(flagged.length, L.length)}%`, 'of your losses are on time', '/train/scramble', 'Train time scrambles']);
  const p15 = at(15) || at(10); if (p15 && base && p15[2] - p15[1] > base * 0.03) work.push([(p15[2] - p15[1]) / base * 2, `${(p15[2] - p15[1]).toFixed(1)}s`, `behind on the clock by move ${p15[0]}`, '/train/opening', 'Practise fast openings']);
  if (last5.length / (G.length || 1) > 0.12) work.push([last5.length / G.length, `${pc(last5.length, L.length)}%`, 'of your losses end in checkmate', '/train/answers', 'Train against threats']);
  work.sort((a, b) => b[0] - a[0]);
  const workBox = h('section', { class: 'box an-work' }, h('h2', null, 'Work on this'), ...(work.length ? work.slice(0, 3).map(w => h('a', { class: 'an-leak', href: w[3] }, h('strong', null, w[1]), h('span', null, w[2]), h('em', null, w[4]))) : [h('p', { class: 'muted' }, 'Nothing stands out in these games.')]));

  // ---------- the clock race ----------
  const raceBox = race.length > 6 ? h('section', { class: 'box' }, h('h2', null, 'Clock, move by move', p15 ? h('small', null, Math.abs(p15[1] - p15[2]) < Math.max(0.2, (base || 60) * 0.01) ? `level at move ${p15[0]}` : `${Math.abs(p15[1] - p15[2]).toFixed(1)}s ${p15[1] > p15[2] ? 'ahead' : 'behind'} at move ${p15[0]}`) : null), raceChart(race)) : '';
  // ---------- how games end ----------
  const bar = (list, cls, name) => list.length ? h('div', { class: 'an-end' }, h('span', null, name, h('b', null, `${pc(list.length, G.length)}%`)), h('div', { class: 'an-stack ' + cls }, ...ENDS.map(([k, t], i) => { const n = list.filter(g => endOf(g) === k).length, p = pc(n, list.length); return n ? h('i', { style: `flex:${n};--i:${i}`, title: `${t}: ${n}` }, p >= 14 ? `${p}% ${t}` : '') : null; }))) : null;
  const endBox = h('section', { class: 'box' }, h('h2', null, 'How your games end'), bar(W, 'win', 'Wins'), bar(L, 'loss', 'Losses'));
  const mistakes = h('section', { class: 'box an-mis' });

  // ---------- the games ----------
  const KIND = { '': () => true, loss: g => g.s === 0, win: g => g.s === 1, flag: g => g.s === 0 && g.how === 'timeout', thrown: g => g.s === 0 && g.how === 'timeout' && ahead(g) >= 3, swindle: g => g.s === 1 && g.how === 'timeout' && ahead(g) <= -3 };
  const kind = h('select', { class: 'select', 'aria-label': 'Which games', onchange: () => { filt.kind = kind.value; shown = 20; rows(); } }, ...[['', 'All games'], ['loss', 'Losses'], ['win', 'Wins'], ['flag', 'Lost on time'], ['thrown', 'Lost on time while ahead'], ['swindle', 'Won on time while behind']].map(([v, t]) => h('option', { value: v }, t))); kind.value = filt.kind;
  const q = h('input', { class: 'input', placeholder: 'Opponent', value: filt.q, 'aria-label': 'Opponent', oninput: () => { filt.q = q.value; shown = 20; rows(); } });
  const list = h('div', { class: 'an-list' + (S.tc === 'all' ? ' tcs' : '') });
  const row = g => { const a = lastClk(g, true), b = lastClk(g, false), low = base ? base * 0.12 : 5;
    return h('a', { class: 'an-g', href: reviewLink(uid, g.id) },
      h('i', { class: 'an-res ' + (g.s === 1 ? 'w' : g.s === 0 ? 'l' : 'd') }, g.s === 1 ? '1' : g.s === 0 ? '0' : '½'), h('i', { class: 'an-pc ' + g.c, title: g.c === 'w' ? 'You had white' : 'You had black' }),
      h('span', { class: 'an-op' }, photo((isLi(uid) ? 'li:' : '') + g.opp, 'xs', g.opp), h('b', null, g.opp), g.or ? h('small', null, String(g.or)) : null),
      h('span', { class: 'an-hw' }, endOf(g) === 'other' ? ({ timevsinsufficient: 'no material', insufficient: 'no material', agreed: 'agreed', abandoned: 'left the game' }[g.how] || g.how || '') : ENDS.find(e => e[0] === g.how)[1]),
      h('span', { class: 'an-ck' }, a == null ? '' : h('b', { class: a < low ? 'low' : '' }, clockText(a)), a == null ? '' : h('b', { class: 'op' }, clockText(b ?? 0))),
      h('span', { class: 'an-mv' }, `${Math.ceil(g.san.length / 2)} moves`), S.tc === 'all' ? h('span', { class: 'an-tc' }, TCN(baseOf(g.tc))) : '', h('span', { class: 'an-ago' }, ago(g.end)), h('em', null, 'Review')); };
  function rows() { const f = KIND[filt.kind], t = filt.q.trim().toLowerCase(), M = ALL.filter(g => f(g) && (!t || g.opp.toLowerCase().includes(t))).reverse();
    list.replaceChildren(...M.slice(0, shown).map(row), M.length ? '' : h('p', { class: 'muted an-none' }, 'No games match.'), M.length > shown ? h('button', { class: 'an-more', onclick: () => { shown += 40; rows(); } }, `Show more of ${fint(M.length)}`) : ''); }
  rows();
  const score = pc(W.length + G.filter(g => g.s === 0.5).length / 2, G.length), num = (v, t, cls = '') => h('span', { class: 'an-n' }, h('b', { class: 'n ' + cls }, v), t);
  top.replaceChildren(pic, h('div', { class: 'an-id' }, h('b', { class: 'an-nm' }, S.user), h('button', { class: 'linkish', type: 'button', onclick: swapWho }, 'Someone else')),
    h('div', { class: 'an-ns' }, rNow ? num(String(rNow), S.tc === 'all' ? 'rating' : TCN(S.tc)) : null, num(score + '%', `score, last ${G.length}`), today.length ? num((dT > 0 ? '+' : dT < 0 ? '−' : '') + Math.abs(dT ?? 0), `today, ${today.length} game${today.length > 1 ? 's' : ''}`, dT > 0 ? 'good' : dT < 0 ? 'bad' : '') : null), rated.length > 9 ? spark(rated.map(g => g.r)) : '');
  root.replaceChildren(h('div', { class: 'an' }, h('div', { class: 'an-head' }, form, seg), h('div', { class: 'an-grid' },
    h('section', { class: 'box an-games' }, h('div', { class: 'an-gh' }, h('h2', null, 'Games'), h('div', { class: 'an-f' }, kind, q)), list),
    h('div', { class: 'an-side2' }, workBox, mistakes, raceBox, endBox))));
  drawMistakes();

  // ---------- typical mistakes (needs the engine, so only for games already checked, or when asked) ----------
  async function drawMistakes() {
    const done = ALL.filter(g => S.evals.has(g.id)).slice(-150), recent = ALL.filter(g => g.san.length > 12).slice(-60), todo = recent.filter(g => !S.evals.has(g.id)).reverse();
    const goBtn = todo.length ? h('button', { class: 'button button-empty small', onclick: check }, done.length < 15 ? `Check my last ${recent.length} games` : `Check ${todo.length} new game${todo.length > 1 ? 's' : ''}`) : '';
    if (done.length < 15) return mistakes.replaceChildren(h('h2', null, 'Your usual mistakes'), h('p', { class: 'muted' }, 'Stockfish looks for what you keep getting wrong. Takes about a minute.'), goBtn);
    const cnt = {}; let n = 0, bl = 0;
    for (const [i, g] of done.entries()) { const a = analyse(g, S.evals.get(g.id)); if (a) { n++; for (const m of a.moves) { if (m.loss < 0.2) continue; bl++; const t = m.tags.find(x => !['premove', 'under5', 'capture', 'missedLongMate'].includes(x)); if (t) cnt[t] = (cnt[t] || 0) + 1; } } if (i % 12 === 11) { await tick(); if (!mistakes.isConnected) return; } }
    const top = Object.entries(cnt).sort((a, b) => b[1] - a[1]).slice(0, 4), mx = top[0] ? top[0][1] : 1;
    mistakes.replaceChildren(h('h2', null, 'Your usual mistakes', h('small', null, `${(bl / n).toFixed(1)} blunders a game`)), ...top.map(([k, v]) => h('div', { class: 'an-bar2' }, h('span', null, TAG[k]), h('div', null, h('i', { style: `width:${100 * v / mx}%` })), h('b', null, String(v)))), h('div', { class: 'row' }, h('a', { class: 'button small', href: '/blunders' }, 'Fix them'), goBtn));
    async function check() {
      const J = job = { stop: false }, pool = new Pool(), bar2 = h('div', { class: 'tbar' }, h('i')), txt = h('p', { class: 'muted small' }, 'Starting'); let d = 0;
      mistakes.replaceChildren(h('h2', null, 'Your usual mistakes'), bar2, txt, h('button', { class: 'button button-empty small', onclick: () => { J.stop = true; } }, 'Stop'));
      const next = todo.slice(), work = async () => { while (next.length && !J.stop) { while (liveGames.n > 0) await sleep(500); const g = next.shift(), e = await analyseGame(g, 25000, pool); if (J.stop) return; S.evals.set(g.id, e); d++; bar2.firstChild.style.width = 100 * d / todo.length + '%'; txt.textContent = `${d} of ${todo.length} games`; } };
      await Promise.all(Array.from({ length: pool.n }, work)); pool.end(); await saveLocal(); bus.emit('evals'); if (job === J) job = null; if (mistakes.isConnected) drawMistakes();
    }
  }
}
// rating over the last games: one plain line
function spark(v) { const W = 220, H = 34, lo = Math.min(...v), hi = Math.max(...v), y = r => (H - 3 - (r - lo) / ((hi - lo) || 1) * (H - 6)).toFixed(1); return h('div', { class: 'an-spark', title: `Rating over the last ${v.length} rated games: ${lo} to ${hi}` }, s('svg', { viewBox: `0 0 ${W} ${H}`, preserveAspectRatio: 'none', 'aria-hidden': 'true' }, s('polyline', { points: v.map((r, i) => `${(i / (v.length - 1) * W).toFixed(1)},${y(r)}`).join(' ') }))); }
// average time left after each move: you and your opponents
function raceChart(R) {
  const W = 340, H = 130, L = 26, B = 18, top = Math.max(...R.map(r => Math.max(r[1], r[2]))), X = i => L + (i / (R.length - 1)) * (W - L - 34), Y = v => 6 + (1 - v / top) * (H - B - 6), line = k => R.map((r, i) => `${X(i).toFixed(1)},${Y(r[k]).toFixed(1)}`).join(' ');
  const sv = s('svg', { viewBox: `0 0 ${W} ${H}`, class: 'an-race', role: 'img', 'aria-label': 'Average time left after each move, you against your opponents' }), last = R.at(-1);
  for (const f of [0, .5, 1]) sv.append(s('line', { x1: L, x2: W - 34, y1: Y(top * f), y2: Y(top * f), class: 'g' }), s('text', { x: L - 5, y: Y(top * f) + 3.5, 'text-anchor': 'end' }, Math.round(top * f) + 's'));
  R.forEach((r, i) => { if (r[0] % 10 === 0) sv.append(s('text', { x: X(i), y: H - 4, 'text-anchor': 'middle' }, String(r[0]))); });
  sv.append(s('polyline', { points: line(2), class: 'op' }), s('polyline', { points: line(1), class: 'me' }));
  let a = Y(last[1]), b = Y(last[2]); if (Math.abs(a - b) < 12) { if (a < b) { a -= 6; b += 6; } else { a += 6; b -= 6; } }
  sv.append(s('text', { x: W - 30, y: a + 4, class: 'lm' }, 'You'), s('text', { x: W - 30, y: b + 4, class: 'lo' }, 'Them')); return sv;
}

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
