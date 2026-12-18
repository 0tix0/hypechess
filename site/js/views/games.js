// hypechess — game list and game review with accuracy and clock-aware evaluation (AGPL-3.0-or-later)
import { h, fx, fint, dateStr, link, toast, wp, kv } from '../util.js';
import { S, view, saveLocal, key } from '../data.js';
import { analyse, classify, TAG, replay, spentArr, precise, Chess } from '../chesslib.js';
import { analyseGame } from '../engine.js';
import { makeBoard, col } from '../board.js';
import { gameGraph } from '../charts.js';
import { gameAccuracy, practical, clockModel, label } from '../accuracy.js';
import { openingName } from '../openingbook.js';
import { bus } from '../util.js';
import { empty } from '../ctx.js';

const RES = { 1: 'Win', 0: 'Loss', 0.5: 'Draw' };
let page = 0, filt = { res: '', how: '', q: '', kind: '' };

export function render(root) {
  const all = view().slice().reverse();
  if (!all.length) return root.replaceChildren(empty('No games in this time control. Pick another one at the top.'));
  const sel = (id, opts, cur) => { const s = h('select', { class: 'select', id }, ...opts.map(([v, t]) => h('option', { value: v }, t))); s.value = cur; return s; };
  const fRes = sel('fres', [['', 'All results'], ['1', 'Wins'], ['0', 'Losses'], ['0.5', 'Draws']], filt.res);
  const fKind = sel('fkind', [['', 'All games'], ['analysed', 'Analysed'], ['thrown', 'Flagged, up material'], ['swindle', 'Won on time, down material'], ['stalemate', 'Stalemates'], ['flagwin', 'Flagged, winning']], filt.kind);
  const q = h('input', { class: 'input', placeholder: 'Opponent…', value: filt.q });
  const list = h('div', { class: 'tbl' }); const pager = h('div', { class: 'row pager' });
  const mat = g => { if (!g.fen) return 0; const b = g.fen.split(' ')[0]; let d = 0; const V = { p: 1, n: 3, b: 3, r: 5, q: 9 }; for (const c of b) { const v = V[c.toLowerCase()]; if (v) d += c === c.toUpperCase() ? v : -v; } return g.c === 'w' ? d : -d; };
  const draw = () => {
    filt = { res: fRes.value, kind: fKind.value, q: q.value.trim().toLowerCase() };
    const L = all.filter(g => (!filt.res || String(g.s) === filt.res) && (!filt.q || g.opp.toLowerCase().includes(filt.q)) && (!filt.kind ||
      (filt.kind === 'analysed' && S.evals.has(g.id)) || (filt.kind === 'thrown' && g.s === 0 && g.how === 'timeout' && mat(g) >= 3) ||
      (filt.kind === 'swindle' && g.s === 1 && g.how === 'timeout' && mat(g) <= -3) || (filt.kind === 'stalemate' && g.how === 'stalemate') ||
      (filt.kind === 'flagwin' && g.s === 0 && g.how === 'timeout' && S.evals.has(g.id) && (analyse(g, S.evals.get(g.id))?.final ?? 0) >= 0.676)));
    const pages = Math.max(1, Math.ceil(L.length / 50)); page = Math.min(page, pages - 1);
    list.replaceChildren(h('table', { class: 'slist games' }, h('thead', null, h('tr', null, ...['Date', '', 'Opponent', 'Rating', 'Result', 'Ending', 'Moves', 'Clock left', 'Analysed'].map(x => h('th', null, x)))),
      h('tbody', null, ...L.slice(page * 50, page * 50 + 50).map(g => {
        const tr = h('tr', { class: 'clickable', onclick: () => location.hash = '#/analysis/review/' + encodeURIComponent(g.id) },
          h('td', null, dateStr(g.end)), h('td', null, h('span', { class: 'side ' + g.c })), h('td', null, g.opp), h('td', null, `${g.r ?? '—'} vs ${g.or ?? '—'}`),
          h('td', { class: g.s === 1 ? 'good' : g.s === 0 ? 'bad' : '' }, RES[g.s]), h('td', null, g.how), h('td', null, Math.ceil(g.san.length / 2)),
          h('td', null, (() => { const c = g.clk.filter((_, i) => (i % 2 === 0) === (g.c === 'w')).at(-1); return c != null ? fx(c, 1) + 's' : '—'; })()),
          h('td', null, S.evals.has(g.id) ? '✓' : ''));
        return tr;
      }))));
    pager.replaceChildren(h('button', { class: 'button button-empty', disabled: page === 0, onclick: () => { page--; draw(); } }, '← Newer'),
      h('span', { class: 'muted' }, `Page ${page + 1} of ${pages} · ${fint(L.length)} games`), h('button', { class: 'button button-empty', disabled: page >= pages - 1, onclick: () => { page++; draw(); } }, 'Older →'));
  };
  [fRes, fKind].forEach(e => e.onchange = () => { page = 0; draw(); }); q.oninput = () => { page = 0; draw(); };
  root.replaceChildren(h('div', { class: 'page' }, h('div', { class: 'box' }, h('h1', null, 'Games'), h('div', { class: 'row' }, fRes, fKind, q), list, pager)));
  draw();
}

// ---------- review ----------
export async function review(root, id) {
  const g = S.games.find(x => x.id === id);
  if (!g) return root.replaceChildren(empty('Game not found. It may belong to another user or time control.'));
  const R = replay(g); const sp = spentArr(g); const pre = precise(g);
  let e = S.evals.get(g.id); let A = e ? analyse(g, e) : null;
  let ply = R.fens.length - 1;
  const boardEl = h('div', { class: 'cg-board-el' });
  const wrap = h('div', { class: 'board-wrap' }, boardEl);
  const cg = makeBoard(boardEl, { viewOnly: true, orientation: col(g.c) });
  const moveList = h('div', { class: 'moves' });
  const info = h('div', { class: 'move-info' });
  const graphBox = h('div');
  const analyseBtn = h('button', { class: 'button' }, 'Analyse this game');
  const keyBox = h('div', { class: 'keys' });
  const accBox = h('div');
  const drawAcc = async () => {
    if (!e || !A) { accBox.replaceChildren(); return; }
    const ac = gameAccuracy(e.ev, !(g.init && g.init.split(' ')[1] === 'b'));
    const prac = practical(g, A, clockModel(view()));
    const op = await openingName(R.fens);
    const cnt = {}; for (const m of A.moves) { const [k2] = label(m); cnt[k2] = (cnt[k2] || 0) + 1; }
    accBox.replaceChildren(h('div', { class: 'acc-row' },
      h('span', null, 'Accuracy'), h('b', null, fx(ac[g.c], 0)), h('span', { class: 'muted small' }, 'opponent ' + fx(ac[g.c === 'w' ? 'b' : 'w'], 0)),
      h('span', null, 'Clock-adjusted'), h('b', null, fx(prac, 0)), h('span'),
      h('span', null, 'Blunders · Mistakes · Inaccuracies'), h('b', null, `${cnt.blunder || 0} · ${cnt.mistake || 0} · ${cnt.inacc || 0}`), h('span')),
      op ? h('p', { class: 'muted small' }, `${op.eco} ${op.name}`) : null);
  };
  const byPly = () => { const m = new Map(); if (A) for (const x of A.moves) m.set(x.ply, x); return m; };
  let MP = byPly();

  const clk = side => g.clk.map((c, i) => ((i % 2 === 0) === (side === 'w') ? c : null));
  const base = +String(g.tc).split('+')[0] || 30;
  const drawGraph = () => {
    if (!e) { graphBox.replaceChildren(h('p', { class: 'muted' }, 'Analyse the game to see the evaluation graph and move labels.'), analyseBtn); return; }
    const wps = e.ev.map(v => wp(v));
    const cw = [null, ...clk('w')], cb = [null, ...clk('b')];
    graphBox.replaceChildren(gameGraph({ wps, clkW: cw, clkB: cb, base, onPly: i => go(i), cursor: ply }));
  };
  const drawMoves = () => {
    moveList.replaceChildren();
    for (let i = 0; i < R.san.length; i++) {
      if (i % 2 === 0) moveList.append(h('span', { class: 'mn' }, (i / 2 + 1) + '.'));
      const m = MP.get(i); const c = m ? label(m) : null;
      const t = sp[i];
      const el = h('span', { class: 'mv' + (i + 1 === ply ? ' cur' : '') + (c ? ' c-' + c[0] : ''), onclick: () => go(i + 1) }, R.san[i],
        t != null ? h('small', { class: 'tspent' + (pre && t <= 0.1 ? ' pre' : t >= 2 ? ' slow' : '') }, pre && t <= 0.1 ? 'pm' : fx(t, 1)) : null);
      moveList.append(el);
    }
    moveList.querySelector('.cur')?.scrollIntoView({ block: 'nearest' });
  };
  const go = i => {
    ply = Math.max(0, Math.min(R.fens.length - 1, i));
    const fen = R.fens[ply]; const lm = ply ? [R.uci[ply - 1].slice(0, 2), R.uci[ply - 1].slice(2, 4)] : undefined;
    const ch = new Chess(fen);
    const shapes = [];
    const m = MP.get(ply - 1);
    if (m && m.best && m.best !== m.uci && m.loss >= 0.05) shapes.push({ orig: m.best.slice(0, 2), dest: m.best.slice(2, 4), brush: 'green' });
    if (m && m.oppBest && m.loss >= 0.1) shapes.push({ orig: m.oppBest.slice(0, 2), dest: m.oppBest.slice(2, 4), brush: 'red' });
    cg.set({ fen, lastMove: lm, check: ch.inCheck() ? col(ch.turn()) : false, drawable: { autoShapes: shapes } });
    info.replaceChildren(moveInfo(g, ply, m, sp, e));
    drawMoves(); graphBox.querySelector('.gamegraph')?.setCursor?.(ply);
  };
  analyseBtn.onclick = async () => {
    analyseBtn.disabled = true; analyseBtn.textContent = 'Analysing…';
    e = await analyseGame(g, 40000); S.evals.set(g.id, e); await saveLocal(); bus.emit('evals');
    A = analyse(g, e); MP = byPly(); drawGraph(); drawKeys(); drawAcc(); go(ply); toast('Analysed', 'ok');
  };
  const drawKeys = () => {
    if (!A) { keyBox.replaceChildren(); return; }
    const ms = A.moves.filter(m => m.loss >= 0.15 || m.tags.includes('missedMate')).sort((a, b) => b.loss - a.loss).slice(0, 6).sort((a, b) => a.ply - b.ply);
    keyBox.replaceChildren(h('h3', null, 'Key moments'), ...(ms.length ? ms.map(m => h('div', { class: 'keym', onclick: () => go(m.ply) }, h('b', null, `${m.n}. ${m.san}`), ' ',
      h('span', { class: 'muted' }, `${Math.round(m.before * 100)}% → ${Math.round(m.after * 100)}% · ${m.tags.filter(t => t !== 'capture').map(t => TAG[t]).join(' · ') || label(m)[1]}`),
      h('button', { class: 'button button-empty small', onclick: ev => { ev.stopPropagation(); addCard(g, m); } }, 'Practise'))) : [h('p', { class: 'muted' }, 'No big swings on your moves.')]),
      verdict(g, A) || '');
  };
  const nav = h('div', { class: 'row navbtns' }, ...[['⏮', () => go(0)], ['◀', () => go(ply - 1)], ['▶', () => go(ply + 1)], ['⏭', () => go(R.fens.length - 1)]].map(([t, f]) => h('button', { class: 'button button-empty', onclick: f, 'aria-label': t }, t)), h('button', { class: 'button button-empty', onclick: () => cg.toggleOrientation() }, 'Flip'));
  const head = h('div', { class: 'box review-head' }, h('h1', null, `${g.c === 'w' ? S.user : g.opp} vs ${g.c === 'w' ? g.opp : S.user}`),
    h('p', { class: 'muted' }, `${dateStr(g.end)} · ${g.tc}s · ${RES[g.s]} by ${g.how} · ${g.r ?? '—'} vs ${g.or ?? '—'}${g.eco ? ' · ' + g.eco : ''} · `, link(g.url, 'Open on ' + (g.site === 'cc' ? 'chess.com' : 'the site'))));
  root.replaceChildren(h('div', { class: 'page review' }, head, h('div', { class: 'review-grid' }, h('div', null, wrap, nav), h('div', { class: 'box side' }, accBox, info, moveList, keyBox)), h('div', { class: 'box' }, graphBox)));
  if (A) practical(g, A, clockModel(view()));
  drawGraph(); drawKeys(); drawAcc(); go(ply);
  const onKey = ev => { if (!document.body.contains(root.querySelector('.review'))) return removeEventListener('keydown', onKey); if (ev.key === 'ArrowLeft') go(ply - 1); if (ev.key === 'ArrowRight') go(ply + 1); };
  addEventListener('keydown', onKey);
}
function moveInfo(g, ply, m, sp, e) {
  if (!ply) return h('p', { class: 'muted' }, 'Start position. Use ← → or click moves.');
  const i = ply - 1; const mine = (i % 2 === 0) === (g.c === 'w');
  const t = sp[i]; const c = m ? label(m) : null;
  return h('div', null,
    h('p', null, h('b', null, `${(i >> 1) + 1}${i % 2 ? '…' : '.'} ${g.san[i]}`), ' ', mine ? '(you)' : '(opponent)', t != null ? ` · ${fx(t, 1)}s` : '', g.clk[i] != null ? ` · ${fx(g.clk[i], 1)}s left` : ''),
    c ? h('p', { class: 'c-' + c[0] + ' lbl' }, c[1], m.tags.length ? ' — ' + m.tags.filter(x => x !== 'capture').map(x => TAG[x]).join(', ') : '') : null,
    m ? h('p', { class: 'muted small' }, `Win chance ${Math.round(m.before * 100)}% → ${Math.round(m.after * 100)}%` + (m.cesB != null ? ` · with the clock ${Math.round(m.cesB * 100)}% → ${Math.round(m.cesA * 100)}%` : '') + (m.flagRisk ? ' · flag risk' : '') + (m.best && m.best !== m.uci ? ' · green arrow = better move' : '') + (m.loss >= 0.1 && m.oppBest ? ' · red arrow = their punishment' : '')) : (e ? null : null));
}
function verdict(g, A) {
  const out = [];
  if (g.how === 'timeout' && g.s === 0) out.push(A.final >= 0.676 ? `You flagged while winning (${Math.round(A.final * 100)}%). Convert faster: trade, push, ladder.` : A.final > 0.324 ? 'You lost the clock race in a balanced position.' : 'Flagged in a lost position.');
  if (g.how === 'timeout' && g.s === 1 && A.final <= 0.324) out.push(`Swindle: won on time from ${Math.round(A.final * 100)}%.`);
  if (A.peak5 >= 0.9 && g.s < 1) out.push(`You were ${Math.round(A.peak5 * 100)}% winning with 5s+ on your clock and didn't win.`);
  const bl = A.moves.filter(m => m.loss >= 0.2);
  if (bl.length) out.push(`${bl.length} blunder${bl.length > 1 ? 's' : ''}, ${bl.filter(m => m.tags.includes('premove')).length} of them premoved.`);
  return out.length ? h('div', { class: 'verdict' }, h('h3', null, 'Summary'), ...out.map(t => h('p', null, t))) : null;
}
async function addCard(g, m) {
  const deck = await kv.get('custom:' + key(), []);
  if (deck.some(c => c.id === g.id + ':' + m.ply)) return toast('Already in Train');
  deck.push({ id: g.id + ':' + m.ply, fen: m.fen, best: m.best, played: m.uci, san: m.san, gid: g.id, url: g.url, n: m.n, clk: m.myClk, before: m.before, after: m.after });
  await kv.set('custom:' + key(), deck); toast('Added to Train · Blunders', 'ok');
}
