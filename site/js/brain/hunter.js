// hypechess — training bots that hunt YOUR weaknesses (AGPL-3.0-or-later)
//
// These bots are not trying to look human, and they don't simply play the best move. Each move:
//   1. Stockfish lists the bot's sound candidates (a few lines, small search: fast). The bot's rating sets
//      how much it may give away objectively (2500: ~2% win chance, 800: ~16%).
//   2. Openings: if one of those moves leads to a position where YOU score badly in your own games,
//      it goes there ("you score 31% from here in 12 games").
//   3. Traps: for each candidate, a model of YOU (Maia-3 at your rating + your personal style weights)
//      predicts your likely replies, and Maia's value head scores the result. Replies that are mistakes
//      get extra weight at your current clock level if you make more mistakes there than a typical player.
//      The bot plays the move with the best expected result AGAINST YOU, minus a penalty for unsoundness.
//   4. If the clock budget is too tight for that (the server decides the bot's think time), it falls back
//      to a soft choice among the Stockfish lines.
import { Eng } from '../engine.js';
import { Chess } from '../chesslib.js';
import { wp as wpOf } from '../util.js';
import { Maia, historyFens, softmax, score, clockBucket, uciOf, sample } from './maia.js';
import { moveFeatures, styled } from './features.js';
import { posKey } from './persona.js';
import { rng, choose } from '../shared/botcore.js';

const GENERIC_ERR = [1, 1, 1.25, 1.7]; // typical players crack under time pressure; used without a persona
// how much objective win chance (0-1) a bot of rating R may give up to set a trap
export const marginFor = R => Math.max(0.015, Math.min(0.16, (2600 - R) / 1800 * 0.16));

// o: {ch, botR, strength, budgetMs, seed, ply, user: {elo, persona, left, base}}
// returns {uci, why, info}
export async function hunterPick(o) {
  const t0 = performance.now(), left = () => o.budgetMs - (performance.now() - t0);
  const { ch, botR, strength: s } = o, r = rng(o.seed, o.ply, 3), P = o.user.persona;
  const moves = ch.moves({ verbose: true }), ucis = moves.map(uciOf);
  if (moves.length === 1) return { uci: ucis[0], why: 'only move' };

  // 1. Stockfish candidates, time-boxed to under half the budget
  const k = Math.max(3, Math.min(5, s.k + 2));
  const sf = await Eng.go(ch.fen(), { nodes: s.nodes, movetime: Math.max(25, Math.round(left() * 0.45)) }, k, 20, true);
  const lines = Object.keys(sf.pvs).map(Number).sort((a, b) => a - b).map(i => sf.pvs[i]).filter(Boolean)
    .map(p => ({ uci: p.move, cp: p.mate != null ? (p.mate > 0 ? 10000 - p.mate : -10000 - p.mate) : p.cp })).filter(l => ucis.includes(l.uci));
  if (!lines.length) return { uci: ucis[Math.floor(r() * ucis.length)], why: 'no engine' };
  lines.forEach(l => { l.w = wpOf(l.cp); });
  const best = lines[0].w, margin = marginFor(botR);
  // the weakest bots still slip sometimes, otherwise they'd be far too strong for beginners
  if (botR <= 1000 && r() < s.slip * 0.5) { const ok = lines.filter(l => best - l.w < 0.3); const pick = ok[Math.floor(r() * ok.length)]; return { uci: pick.uci, why: 'slip' }; }
  const allowed = lines.filter(l => best - l.w <= margin);
  if (allowed.length === 1) return { uci: allowed[0].uci, why: 'best move' };

  // 2. steer into openings where you score badly
  if (P && P.weak && o.ply < 24) {
    let pick = null, gap = 0.08;
    for (const l of allowed) {
      const c2 = new Chess(ch.fen()); c2.move({ from: l.uci.slice(0, 2), to: l.uci.slice(2, 4), promotion: l.uci[4] || 'q' });
      const node = P.weak[posKey(c2.fen())]; if (!node) continue;
      const [n, sc] = node, d = (n * (0.5 - sc)) / (n + 4); // shrink small samples toward "no weakness"
      if (d > gap) { gap = d; pick = { uci: l.uci, why: `opening: you score ${Math.round(sc * 100)}% from here in ${n} games` }; }
    }
    if (pick) return pick;
  }

  // 3. traps against your personal model
  if (Maia.ready() && left() > Maia.cost(Math.min(3, allowed.length) + 6)) {
    const elo = o.user.elo, base = o.user.base, ub = clockBucket(o.user.left, base);
    const mult = P && P.err && P.err.mult ? P.err.mult[ub] : GENERIC_ERR[ub];
    const after = allowed.slice(0, 3).map(l => { const c2 = copy(ch); c2.move({ from: l.uci.slice(0, 2), to: l.uci.slice(2, 4), promotion: l.uci[4] || 'q' }); return { l, c2, replies: c2.moves({ verbose: true }) }; });
    const live = after.filter(a => a.replies.length);
    const res1 = await Maia.run(live.map(a => ({ hist: historyFens(a.c2), self: elo, oppo: botR, moves: a.replies.map(uciOf) })));
    live.forEach((a, i) => { a.pi = softmax(styled(res1[i].logits, P && P.style ? moveFeatures(a.c2, a.replies, o.ply + 1) : null, P && P.style), P && P.temp || 1); });
    const maxReplies = Math.max(1, Math.min(4, Math.floor((left() / (Maia.perPos || 25) - 1) / Math.max(1, live.length))));
    if (maxReplies >= 2 || left() > Maia.cost(live.length * 2)) {
      const items = [], own = [];
      for (const a of live) {
        const order = a.pi.map((x, i) => i).sort((x, y) => a.pi[y] - a.pi[x]); let cov = 0; a.top = [];
        for (const i of order) { if (cov >= 0.85 || a.top.length >= maxReplies) break; a.top.push(i); cov += a.pi[i]; }
        for (const i of a.top) {
          const c3 = copy(a.c2); c3.move(a.replies[i]);
          const fixed = c3.isCheckmate() ? 0 : c3.isDraw() ? 0.5 : null; // bot is to move: mated = 0
          own.push({ a, i, fixed }); if (fixed == null) items.push({ hist: historyFens(c3), self: botR, oppo: elo, moves: [] });
        }
      }
      const res2 = await Maia.run(items); let j = 0;
      for (const x of own) x.v = x.fixed != null ? x.fixed : score(res2[j++].wdl);
      let bestA = null;
      for (const a of after) {
        if (!a.replies.length) { a.E = a.c2.isCheckmate() ? 1 : 0.5; } // our move ends the game
        else {
          const mine = own.filter(x => x.a === a), worst = Math.min(...mine.map(x => x.v));
          // your mistakes become more likely by your personal factor at this clock level
          const wts = mine.map(x => a.pi[x.i] * (x.v - worst >= 0.15 ? mult : 1)), tw = wts.reduce((p, q) => p + q, 0) || 1;
          const cov = mine.reduce((p, x) => p + a.pi[x.i], 0);
          a.E = cov * mine.reduce((p, x, q) => p + wts[q] / tw * x.v, 0) + (1 - cov) * worst;
          a.trap = a.E - worst; // how much you're expected to go wrong here
        }
        a.score = a.E - 0.5 * (best - a.l.w);
        if (!bestA || a.score > bestA.score + 1e-6 || (Math.abs(a.score - bestA.score) < 1e-6 && r() < 0.5)) bestA = a;
      }
      const top = after.find(a => a.l.uci === lines[0].uci);
      const why = bestA.l.uci !== lines[0].uci && top && bestA.E - top.E > 0.02 ? `trap: you go wrong here about ${Math.round(100 * bestA.trap)}% of the time` : 'pressure';
      return { uci: bestA.l.uci, why, info: { E: bestA.E, mult } };
    }
  }
  // 4. fallback: soft choice among the sound lines
  const pick = choose(o.seed, { ply: o.ply, low: false, legal: ucis.slice().sort(), book: [], lines: allowed, strength: { ...s, slip: 0 } });
  return { uci: pick.uci, why: 'quick' };
}
function copy(ch) { const h = ch.history({ verbose: true }), c = new Chess(h.length ? h[0].before : ch.fen()); for (const m of h) c.move(m); return c; }

// opening book phase: among the book moves, go where you score worst (if we know your games)
export function steerBook(ch, book, P) {
  if (!P || !P.weak) return null;
  let pick = null, gap = 0.08;
  for (const u of new Set(book)) {
    const c2 = new Chess(ch.fen()); try { c2.move({ from: u.slice(0, 2), to: u.slice(2, 4), promotion: u[4] || 'q' }); } catch (e) { continue; }
    const node = P.weak[posKey(c2.fen())]; if (!node) continue;
    const [n, sc] = node, d = (n * (0.5 - sc)) / (n + 4);
    if (d > gap) { gap = d; pick = { uci: u, why: `opening: you score ${Math.round(sc * 100)}% from here in ${n} games` }; }
  }
  return pick;
}
// one line for the end of the game: what the bot did to you
export function huntSummary(whys, hasPersona) {
  const traps = whys.filter(w => w.startsWith('trap')).length, steer = whys.filter(w => w.startsWith('opening')).length;
  if (!traps && !steer) return hasPersona ? '' : 'Tip: build your profile on the Clone page and the bots will aim at your own weak spots.';
  const parts = []; if (steer) parts.push(`steered into ${steer === 1 ? 'an opening' : steer + ' opening moves'} you score badly in`); if (traps) parts.push(`set ${traps} trap${traps > 1 ? 's' : ''} aimed at how you play`);
  return 'This bot ' + parts.join(' and ') + '.' + (hasPersona ? '' : ' (Using a typical player model: build your profile on the Clone page to make it personal.)');
}

// ---------- human-level bots (Beginner .. Expert) ----------
// Below Master the move comes from the human model (Maia-3) set to the bot's level, so a Beginner
// really hangs pieces and misses mates the way a weak player does, instead of an engine choosing
// among sound moves. Speed is unchanged: the server still sets the think time.
// temp > 1 spreads the choice over more human moves (more blunders); low clock makes weak bots panic.
export const LEVELS = {
  800: { elo: 800, temp: 1.35, panic: 0.45, steer: false, trap: 0 },
  1200: { elo: 1200, temp: 1.08, panic: 0.3, steer: false, trap: 0 },
  1600: { elo: 1600, temp: 1.0, panic: 0.15, steer: true, trap: 0 },
  2000: { elo: 2000, temp: 0.85, panic: 0.1, steer: true, trap: 0.3 },
};
export const levelOf = R => { const ks = Object.keys(LEVELS).map(Number); if (R >= 2400) return null; return LEVELS[ks.reduce((a, b) => Math.abs(b - R) < Math.abs(a - R) ? b : a)]; };

// o: {ch, botR, seed, ply, botLeft, base, user: {elo, persona, left, base}, budgetMs}
export async function humanPick(o) {
  const L = levelOf(o.botR), { ch } = o, r = rng(o.seed, o.ply, 7);
  const moves = ch.moves({ verbose: true }), ucis = moves.map(uciOf);
  if (moves.length === 1) return { uci: ucis[0], why: 'only move' };
  // Expert sometimes plays the hunter's trap move instead of the plain human one
  if (L.trap && r() < L.trap) { try { const p = await hunterPick({ ...o, strength: o.strength }); if (p && p.uci) return { ...p, why: 'trap: ' + p.why }; } catch (e) { /* fall through to the human move */ } }
  const [res] = await Maia.run([{ hist: historyFens(ch), self: L.elo, oppo: o.user.elo || 1500, moves: ucis }]);
  const b = clockBucket(o.botLeft ?? o.base, o.base);
  const T = L.temp * (b >= 2 ? 1 + L.panic : 1);
  const p = softmax(res.logits, T);
  const i = sample(p, r, L.temp > 1 ? 1 : 0.97);
  return { uci: ucis[i], why: `human ${L.elo}` + (b >= 2 ? ' (low clock)' : '') };
}
