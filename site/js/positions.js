// Hypechess — positions to train on: your own mistakes, and ordinary moments between them, so you never know (AGPL-3.0-or-later)
import { kv, tick } from './util.js';
import { Chess } from './chesslib.js';
import { risk, bestGrab } from './tactics.js';
import { moments, price, goalOf } from './habits.js';

const DAY = 864e5, GAP = [2, 7, 21], DRILL = ['into', 'hang', 'mated', 'free'], mix = L => { for (let i = L.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [L[i], L[j]] = [L[j], L[i]]; } return L; };
// runs: [{ at, n, sp }] · miss: { id: { q, ok, due } }, positions you got wrong and will see again · seen: { id: when it may come back }
export const loadTrain = async () => ({ runs: [], miss: {}, seen: {}, ...(await kv.get('train', {})) });
export const saveTrain = T => { const S = Object.entries(T.seen), M = Object.entries(T.miss); if (S.length > 1500) T.seen = Object.fromEntries(S.sort((a, b) => b[1] - a[1]).slice(0, 1200)); if (M.length > 150) T.miss = Object.fromEntries(M.sort((a, b) => b[1].due - a[1].due).slice(0, 120)); T.runs = T.runs.slice(-300); return kv.set('train', T); };
export const bestOf = (T, sp, since = 0) => T.runs.reduce((a, r) => (r.sp === sp && r.at >= since ? Math.max(a, r.n) : a), 0);
export const midnight = () => new Date().setHours(0, 0, 0, 0);
export function learn(T, q, ok) {
  const m = T.miss[q.id], t = Date.now(); if (!ok) { T.miss[q.id] = { q: { ...q, again: undefined }, ok: 0, due: t + .7 * DAY }; return; }
  if (m) { m.ok++; if (m.ok > GAP.length) { delete T.miss[q.id]; T.seen[q.id] = t + 60 * DAY; } else m.due = t + GAP[m.ok - 1] * DAY; } else if (q.mine) T.seen[q.id] = t + 30 * DAY;
}

// one moment: pf the position before their last move, u that move, fen what you see, played what was played then, k the habit, lost what it cost
let D = null; const deck = () => (D ||= fetch('/data/mines.json').then(r => { if (!r.ok) throw 0; return r.json(); }).catch(() => { D = null; throw new Error('Could not load the positions. Check your connection.'); }));
const lostOf = (fen, played, k) => { const r = risk(fen, played), g = bestGrab(new Chess(fen)); return k === 'mated' ? (r.mate ? 'mate' : '') : k === 'free' ? (g.gain >= 2 && -r.lose < g.gain - 1 ? g.move.captured : '') : r.lose >= 2 && r.by ? r.by.captured : ''; };
const fromDeck = ([f, u, p, r, k]) => { const ch = new Chess(f + ' 0 1'); ch.move({ from: u.slice(0, 2), to: u.slice(2, 4), promotion: u[4] || 'q' }); const kind = { i: 'into', h: 'hang', m: 'mated', f: 'free' }[k] || '', fen = ch.fen(); return { id: 'd:' + f.split(' ')[0].slice(0, 40), pf: f + ' 0 1', u, fen, side: ch.turn(), played: p, k: kind, mine: !!kind, lost: kind ? lostOf(fen, p, kind) : '', r }; };
function own(g, ply, k) {
  const ch = new Chess(); let pf = '', last = null; try { for (let i = 0; i < ply; i++) { pf = ch.fen(); last = ch.move(g.san[i]); } const fen = ch.fen(), m = new Chess(fen).move(g.san[ply]), played = m.from + m.to + (m.promotion || ''), lost = k ? lostOf(fen, played, k) : ''; if (k && !lost) return null;
    return { id: g.id + ':' + ply, pf, u: last.from + last.to + (last.promotion || ''), fen, side: ch.turn(), played, k, mine: !!k, lost, gid: g.id, ply, opp: g.opp, or: g.or, end: g.end }; } catch (e) { return null; }
}
// an ordinary moment that still has something to step into: a fifth of the moves or more lose something
function tempting(q) {
  const c = new Chess(q.fen), L = c.moves({ verbose: true }); if (L.length < 12 || c.inCheck()) return false; const r0 = risk(q.fen, q.played); if (r0.mate || r0.lose >= 1 || r0.ch.isGameOver() || bestGrab(c).gain >= 2) return false;
  let bad = 0, n = 0; for (let i = 0; i < L.length; i += L.length > 24 ? 2 : 1) { n++; const x = risk(q.fen, L[i].from + L[i].to + (L[i].promotion || '')); if (x.mate || x.lose >= 2) bad++; } return bad / n >= .2;
}

// A: your games (habits.js), or null. One colour for the whole run, so the board never turns round. Half of them are mistakes, most of the kind that costs you most
export async function queue({ A = null, T, side = 'w', n = 44, stop = () => false }) {
  const t = Date.now(), bad = [], calm = [], used = new Set(), want = Math.round(n / 2); let t1 = performance.now(); const breathe = async () => { if (performance.now() - t1 > 12) { await tick(); t1 = performance.now(); } return stop(); }, put = (L, q) => { if (!q || used.has(q.id)) return false; used.add(q.id); L.push(q); return true; };
  for (const m of Object.values(T.miss).filter(m => m.due <= t && m.q.side === side).sort((a, b) => a.due - b.due).slice(0, 8)) put(m.q.mine ? bad : calm, { ...m.q, again: true });
  if (A && A.list.length) {
    const now = A.list[0].g.r || 1500, P = price(A, { to: 400, goal: goalOf(now, A.sp) }), W = DRILL.map(k => [k, Math.max(4, (P.list.find(x => x.k === k) || { pts: 0 }).pts)]), sum = W.reduce((a, w) => a + w[1], 0), open = want - bad.length;
    for (const [k, w] of W) { let need = Math.round(open * w / sum); for (const m of mix(moments(A, k).filter(m => m.g.c === side && m.cost >= .05 && !(T.seen[m.g.id + ':' + m.ply] > t) && !T.miss[m.g.id + ':' + m.ply]).slice(0, 70))) { if (need <= 0) break; if (put(bad, own(m.g, m.ply, k))) need--; if (await breathe()) return []; } }
    // ordinary ones: where you stopped to think, then any other from your last games
    for (const m of mix(moments(A, 'long').filter(m => m.g.c === side).slice(0, 40)).slice(0, 14)) { const q = own(m.g, m.ply, ''); if (q && tempting(q)) put(calm, q); if (await breathe()) return []; }
    const G = A.list.slice(0, 200).filter(x => x.g.c === side); for (let i = 0; i < 120 && calm.length < n - want && G.length > 9; i++) { const { g, x } = G[Math.floor(Math.random() * G.length)], ply = (side === 'w' ? 0 : 1) + 2 * Math.floor(5 + Math.random() * 17); if (ply < g.san.length - 3 && !x.e.some(e => Math.abs(e[1] - ply) < 4)) { const q = own(g, ply, ''); if (q && tempting(q)) put(calm, q); } if (await breathe()) return []; }
  }
  if (bad.length < want || calm.length < n - want) { const L = mix((await deck()).filter(d => (d[0].split(' ')[1] === 'w') !== (side === 'w'))); for (const d of L) { const m = d[4] !== 's'; if ((m ? bad : calm).length >= (m ? want : n - want)) continue; const q = fromDeck(d); if (T.seen[q.id] > t || (T.miss[q.id] && T.miss[q.id].due > t) || (m && !q.lost)) continue; put(m ? bad : calm, q); if (await breathe()) return []; } }
  mix(bad); mix(calm); const out = []; // two quiet ones to begin with, and never three mistakes in a row
  while (bad.length || calm.length) { const quiet = out.length < 2 || (out.at(-1).mine && out.at(-2).mine) || Math.random() > bad.length / (bad.length + calm.length); out.push(quiet && calm.length ? calm.pop() : bad.pop() || calm.pop()); }
  return out;
}
