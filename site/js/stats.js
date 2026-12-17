// hypechess — leak statistics (GPL-3.0-or-later)
import { pct, avg, median } from './util.js';
import { spentArr, precise, material, TAG } from './chesslib.js';

const sc = l => (l.length ? +(100 * l.reduce((a, g) => a + g.s, 0) / l.length).toFixed(1) : null);
export const scoreOf = sc;
export function own(g) { const off = g.c === 'w' ? 0 : 1; const sp = spentArr(g); const out = []; for (let i = off; i < g.san.length; i += 2) out.push({ i, n: (i >> 1) + 1, clk: g.clk[i], spent: sp[i] }); return out; }
export function opp(g) { const off = g.c === 'w' ? 1 : 0; const sp = spentArr(g); const out = []; for (let i = off; i < g.san.length; i += 2) out.push({ i, n: (i >> 1) + 1, clk: g.clk[i], spent: sp[i] }); return out; }
const clkAt = (lst, n) => (lst.length >= n ? lst[n - 1].clk : null);

// Engine-free stats for any player
export function basic(games) {
  const G = games.filter(g => g.san.length > 1);
  const n = G.length; if (!n) return null;
  const W = G.filter(g => g.s === 1).length, D = G.filter(g => g.s === 0.5).length;
  const how = {}; for (const g of G) { const k = (g.s === 1 ? 'win ' : g.s === 0 ? 'loss ' : 'draw ') + g.how; how[k] = (how[k] || 0) + 1; }
  // clocks
  const rows = G.map(g => { const o = own(g), p = opp(g); return { g, m10: clkAt(o, 10), o10: clkAt(p, 10), m20: clkAt(o, 20), o20: clkAt(p, 20) }; });
  const lead = [['3s+ behind', -99, -3], ['1–3s behind', -3, -1], ['level ±1s', -1, 1.0001], ['1–3s ahead', 1.0001, 3.0001], ['3s+ ahead', 3.0001, 99]].map(([k, lo, hi]) => {
    const l = rows.filter(r => r.m20 != null && r.o20 != null && r.m20 - r.o20 >= lo && r.m20 - r.o20 < hi).map(r => r.g); return { k, n: l.length, score: sc(l) }; });
  const base = +String(G[G.length - 1].tc).split('+')[0] || 30;
  const c10cuts = [base * 0.8, base * 0.8667];
  const c10 = [['under ' + c10cuts[0].toFixed(0) + 's', 0, c10cuts[0]], [c10cuts[0].toFixed(0) + '–' + c10cuts[1].toFixed(0) + 's', c10cuts[0], c10cuts[1]], [c10cuts[1].toFixed(0) + 's+', c10cuts[1], 1e9]].map(([k, lo, hi]) => {
    const l = rows.filter(r => r.m10 != null && r.m10 >= lo && r.m10 < hi).map(r => r.g); return { k, n: l.length, score: sc(l) }; });
  // per-move timing
  const prec = G.filter(precise);
  const mine = prec.flatMap(g => own(g)), theirs = prec.flatMap(g => opp(g));
  const phase = [[1, 10], [11, 20], [21, 30], [31, 45], [46, 999]].map(([a, b]) => {
    const m = mine.filter(x => x.n >= a && x.n <= b && x.spent != null), o = theirs.filter(x => x.n >= a && x.n <= b && x.spent != null);
    return { k: b > 900 ? a + '+' : a + '–' + b, me: avg(m.map(x => x.spent)), op: avg(o.map(x => x.spent)), prem: pct(m.filter(x => x.spent <= 0.1).length, m.length), oprem: pct(o.filter(x => x.spent <= 0.1).length, o.length) };
  });
  // tilt & sessions & time of day
  let streak = 0; const tilt = [0, 0, 0, 0, 0].map(() => []);
  let sess = 0, last = 0, idx = 0; const sessIdx = { '1–5': [], '6–10': [], '11–20': [], '21+': [] };
  const hours = Array.from({ length: 8 }, () => []), wd = Array.from({ length: 7 }, () => []);
  for (const g of G) {
    tilt[Math.min(streak, 4)].push(g); streak = g.s === 0 ? streak + 1 : 0;
    if (g.end - last > 20 * 60) { sess++; idx = 0; } idx++; last = g.end;
    (idx <= 5 ? sessIdx['1–5'] : idx <= 10 ? sessIdx['6–10'] : idx <= 20 ? sessIdx['11–20'] : sessIdx['21+']).push(g);
    const d = new Date(g.end * 1000); hours[Math.floor(d.getHours() / 3)].push(g); wd[(d.getDay() + 6) % 7].push(g);
  }
  // material at the end of time-decided games (engine-free "thrown win" proxy)
  const withFen = G.filter(g => g.fen);
  const matDiff = g => { const m = material(g.fen); return g.c === 'w' ? m.w - m.b : m.b - m.w; };
  const lostTimeUp = withFen.filter(g => g.s === 0 && g.how === 'timeout' && matDiff(g) >= 3);
  const wonTimeDown = withFen.filter(g => g.s === 1 && g.how === 'timeout' && matDiff(g) <= -3);
  const stalemated = withFen.filter(g => g.how === 'stalemate' && matDiff(g) >= 3);
  // rating series (rated games of the dominant time control)
  const rating = G.filter(g => g.rated && g.r).map(g => ({ t: g.end, r: g.r }));
  // openings by own first two moves
  const shells = { w: {}, b: {} };
  for (const g of G) { const o = own(g); if (o.length < 2) continue; const k = g.c === 'w' ? g.san[0] + ' ' + g.san[2] : g.san[1] + ' ' + (g.san[3] || ''); (shells[g.c][k] ||= []).push(g); }
  const shellRows = c => Object.entries(shells[c]).filter(([, l]) => l.length >= Math.max(5, n * 0.01)).sort((a, b) => b[1].length - a[1].length).slice(0, 12)
    .map(([k, l]) => ({ k, n: l.length, score: sc(l), clk10: avg(l.map(g => clkAt(own(g), 10))), oclk10: avg(l.map(g => clkAt(opp(g), 10))) }));
  const vsFirst = {}; for (const g of G.filter(g => g.c === 'b')) (vsFirst[g.san[0]] ||= []).push(g);
  // opponents
  const opps = {}; for (const g of G) (opps[g.opp] ||= []).push(g);
  const oppRows = Object.entries(opps).filter(([, l]) => l.length >= 3).sort((a, b) => b[1].length - a[1].length).slice(0, 15).map(([k, l]) => ({ k, n: l.length, score: sc(l), lastR: l[l.length - 1].or }));
  const diff = [['−100 or lower', -1e9, -100], ['−100…−30', -100, -30], ['±30', -30, 30.0001], ['+30…+100', 30.0001, 100], ['+100 or higher', 100, 1e9]].map(([k, lo, hi]) => {
    const l = G.filter(g => g.r && g.or && g.or - g.r >= lo && g.or - g.r < hi); return { k, n: l.length, score: sc(l) }; });
  return {
    n, W, D, L: n - W - D, score: sc(G), how, lead, c10, phase,
    m10: avg(rows.map(r => r.m10)), o10: avg(rows.map(r => r.o10)), m20: avg(rows.map(r => r.m20)), o20: avg(rows.map(r => r.o20)),
    premShare: pct(mine.filter(x => x.spent != null && x.spent <= 0.1).length, mine.filter(x => x.spent != null).length),
    tilt: tilt.map((l, i) => ({ k: i === 4 ? '4+' : String(i), n: l.length, score: sc(l) })),
    sess: Object.entries(sessIdx).map(([k, l]) => ({ k, n: l.length, score: sc(l) })), sessions: sess,
    hours: hours.map((l, i) => ({ k: String(i * 3).padStart(2, '0') + '–' + String(i * 3 + 3).padStart(2, '0'), n: l.length, score: sc(l) })),
    weekdays: wd.map((l, i) => ({ k: ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'][i], n: l.length, score: sc(l) })),
    lostTimeUp: lostTimeUp.length, wonTimeDown: wonTimeDown.length, stalemated: stalemated.length,
    timeLosses: G.filter(g => g.s === 0 && g.how === 'timeout').length, timeWins: G.filter(g => g.s === 1 && g.how === 'timeout').length,
    rating, shellsW: shellRows('w'), shellsB: shellRows('b'),
    vsFirst: Object.entries(vsFirst).sort((a, b) => b[1].length - a[1].length).slice(0, 8).map(([k, l]) => ({ k, n: l.length, score: sc(l) })),
    opps: oppRows, diff,
    lastGames: G.slice(-50),
  };
}

// Engine-based leak stats from analysed games: list of [game, analysis]
export function engine(pairs) {
  if (!pairs.length) return null;
  const moves = pairs.flatMap(([g, a]) => a.moves.map(m => ({ ...m, g })));
  const BL = 0.2, MI = 0.1;
  const bl = moves.filter(m => m.loss >= BL);
  const buckets = (fn, defs) => defs.map(([k, test]) => { const l = moves.filter(m => m.n > 3 && test(fn(m))); return { k, n: l.length, rate: pct(l.filter(m => m.loss >= BL).length, l.length) }; });
  const bySpent = buckets(m => m.spent, [['premove ≤0.1s', v => v != null && v <= 0.1], ['0.2–0.4s', v => v > 0.1 && v <= 0.4], ['0.5–0.9s', v => v > 0.4 && v <= 0.9], ['1–1.9s', v => v > 0.9 && v < 2], ['2s+', v => v >= 2]]);
  const byClock = buckets(m => m.myClk, [['20s+', v => v >= 20], ['12–20s', v => v >= 12 && v < 20], ['6–12s', v => v >= 6 && v < 12], ['3–6s', v => v >= 3 && v < 6], ['under 3s', v => v < 3]]);
  const tagc = {}; for (const m of bl) for (const t of m.tags) tagc[t] = (tagc[t] || 0) + 1;
  const tags = Object.entries(tagc).filter(([k]) => k !== 'capture').sort((a, b) => b[1] - a[1]).map(([k, v]) => ({ k: TAG[k] || k, key: k, n: v, share: pct(v, bl.length) }));
  // loss causes
  const causes = {};
  for (const [g, a] of pairs) {
    if (g.s !== 0) continue; let k;
    if (g.how === 'timeout') k = a.final >= 0.676 ? 'Flagged while winning' : a.final > 0.324 ? 'Flagged in an equal position' : 'Flagged while already lost';
    else if (g.how === 'abandoned') k = 'Abandoned';
    else {
      const w = a.moves.reduce((x, m) => (!x || m.loss > x.loss ? m : x), null);
      if (!w || w.loss < BL) k = 'Outplayed (no single blunder)';
      else { const t = w.tags; k = t.includes('walkedIntoMate') ? 'Walked into mate' : t.includes('fork') ? 'Allowed a fork' : t.includes('movedIntoCapture') ? 'Moved onto an attacked square' : t.includes('leftHanging') ? 'Left a piece hanging' : t.includes('missedMate') ? 'Missed a mate, then lost' : t.includes('missedCapture') ? 'Missed a free piece, then lost' : 'Other tactic'; if (t.includes('premove')) k += ' (premove)'; }
    }
    causes[k] = (causes[k] || 0) + 1;
  }
  const conv = pairs.filter(([, a]) => a.peak5 >= 0.9);
  const convRow = { n: conv.length, won: pct(conv.filter(([g]) => g.s === 1).length, conv.length), lostTime: conv.filter(([g]) => g.s === 0 && g.how === 'timeout').length,
    lostBoard: conv.filter(([g]) => g.s === 0 && g.how !== 'timeout').length, drawn: conv.filter(([g]) => g.s === 0.5).length };
  const trick = (l) => { const x = l.filter(m => m.gainNext != null); return { n: x.length, err: pct(x.filter(m => m.gainNext >= MI).length, x.length), payoff: pct(x.filter(m => m.gainNext >= m.loss * 0.8).length, x.length) }; };
  const good = moves.filter(m => m.loss < 0.03 && m.n > 3), bad = moves.filter(m => m.loss >= MI && m.n > 3);
  const st = s => (s < 0.35 ? 'worse' : s > 0.65 ? 'better' : 'equal');
  const tricks = [
    { k: 'After your good moves', ...trick(good) },
    { k: 'After your risky/bad moves', ...trick(bad) },
    ...['worse', 'equal', 'better'].flatMap(s => [
      { k: `Bad move when ${s}, opponent 6s+`, ...trick(bad.filter(m => st(m.before) === s && m.opClk >= 6)) },
      { k: `Bad move when ${s}, opponent under 6s`, ...trick(bad.filter(m => st(m.before) === s && m.opClk < 6)) }]),
  ];
  const longThinks = moves.filter(m => m.spent != null && m.spent >= 2);
  return {
    games: pairs.length, moves: moves.length, blunders: bl.length, bpg: +(bl.length / pairs.length).toFixed(2), mpg: +(moves.filter(m => m.loss >= MI && m.loss < BL).length / pairs.length).toFixed(2),
    bySpent, byClock, tags, causes: Object.entries(causes).sort((a, b) => b[1] - a[1]).map(([k, n]) => ({ k, n })), losses: pairs.filter(([g]) => g.s === 0).length,
    conv: convRow, tricks, longThinks: longThinks.length, longBlunder: pct(longThinks.filter(m => m.loss >= BL).length, longThinks.length),
    flagWin: pairs.filter(([g, a]) => g.s === 0 && g.how === 'timeout' && a.final >= 0.676).length,
    swindles: pairs.filter(([g, a]) => g.s === 1 && g.how === 'timeout' && a.final <= 0.324).length,
    timeWins: pairs.filter(([g]) => g.s === 1 && g.how === 'timeout').length, timeLosses: pairs.filter(([g]) => g.s === 0 && g.how === 'timeout').length,
    threatShare: pct(bl.filter(m => m.tags.includes('ignoredThreat')).length, bl.length),
    moveIntoShare: pct(bl.filter(m => m.tags.includes('movedIntoCapture')).length, bl.length),
    premBlunders: bl.filter(m => m.tags.includes('premove')).length,
  };
}

// The weekly focus: pick the leak with the most room, from the user's own numbers
export function focusPlan(B, E) {
  const items = [];
  if (E) {
    items.push({ id: 'threat', title: 'Last-moved-piece scan', why: `${E.threatShare ?? '—'}% of your blunders ignore the threat from their last move.`, metric: 'Threat blunders per game', value: +(E.bpg * (E.threatShare || 0) / 100).toFixed(2), target: 'down 25%', drill: '#/drills/scan', weight: (E.threatShare || 0) / 38 });
    items.push({ id: 'convert', title: 'Convert won positions', why: `From 90%+ winning with 5s+ left you win ${E.conv.won ?? '—'}%.`, metric: 'Conversion rate', value: E.conv.won, target: '75%+', drill: '#/convert', weight: E.conv.won != null ? (80 - E.conv.won) / 15 : 0 });
    items.push({ id: 'safe', title: 'Safe squares', why: `${E.moveIntoShare ?? '—'}% of your blunders put a piece on an attacked square.`, metric: 'Share of blunders', value: E.moveIntoShare, target: 'below 25%', drill: '#/drills/safe', weight: (E.moveIntoShare || 0) / 37 });
  }
  if (B) {
    const target = (+String(B.lastGames.at(-1)?.tc || 30).split('+')[0]) * 0.8667;
    items.push({ id: 'clock', title: 'Free opening clock', why: `You reach move 10 with ${B.m10 != null ? B.m10.toFixed(1) : '—'}s (opponents ${B.o10 != null ? B.o10.toFixed(1) : '—'}s).`, metric: 'Clock at move 10', value: B.m10 != null ? +B.m10.toFixed(1) : null, target: target.toFixed(0) + 's+', drill: '#/openings/drill', weight: B.m10 != null ? (target - B.m10) / 1.5 : 0 });
  }
  items.sort((a, b) => b.weight - a.weight);
  return items;
}

// ---- Hyperbullet DNA: six traits on 0–100, archetype, biggest leak ----
const clamp = (v, lo, hi) => (v == null || Number.isNaN(v) ? null : Math.round(100 * Math.max(0, Math.min(1, (v - lo) / (hi - lo)))));
export function dna(B, E) {
  if (!B) return null;
  const base = +String(B.lastGames.at(-1)?.tc || 30).split('+')[0] || 30;
  const lead = B.lead; const ahead = lead.slice(3).reduce((a, r) => a + r.n, 0), tot = lead.reduce((a, r) => a + r.n, 0);
  const T = [
    { k: 'speed', name: 'Speed', v: clamp(B.m10 / base, 0.76, 0.92), why: `${B.m10?.toFixed(1)}s left at move 10`, fix: '#/openings/drill', arche: 'The Sprinter' },
    { k: 'clock', name: 'Clock control', v: clamp(tot ? ahead / tot : null, 0.2, 0.5), why: `ahead on the clock at move 20 in ${tot ? Math.round(100 * ahead / tot) : '—'}% of games`, fix: '#/play', arche: 'The Clock Thief' },
    { k: 'swindle', name: 'Swindling', v: clamp(B.timeWins ? B.wonTimeDown / B.timeWins : null, 0.05, 0.35), why: `${B.wonTimeDown} wins on time while down material`, fix: '#/play', arche: 'The Escape Artist' },
    { k: 'nerves', name: 'Nerves', v: clamp(B.tilt[3].n + B.tilt[4].n > 10 ? ((B.tilt[3].score * B.tilt[3].n + B.tilt[4].score * B.tilt[4].n) / (B.tilt[3].n + B.tilt[4].n)) - B.score : null, -15, 5), why: `score after 3+ losses in a row vs your average`, fix: '#/playbook', arche: 'Ice Veins' },
  ];
  if (E) {
    T.push({ k: 'accuracy', name: 'Accuracy', v: clamp(-E.bpg, -4, -0.8), why: `${E.bpg} blunders per game`, fix: '#/drills/scan', arche: 'The Machine' });
    T.push({ k: 'convert', name: 'Conversion', v: clamp(E.conv.won, 50, 90), why: `wins ${E.conv.won}% of 90%+ positions`, fix: '#/convert/won', arche: 'The Closer' });
    T.push({ k: 'premove', name: 'Premove safety', v: clamp(-E.bySpent[0].rate, -12, -2), why: `${E.bySpent[0].rate}% of premoves are blunders`, fix: '#/drills/recap', arche: 'The Premover' });
  }
  const scored = T.filter(t => t.v != null);
  const top = scored.slice().sort((a, b) => b.v - a.v), worst = top.at(-1);
  return { traits: T, archetype: top[0]?.arche || '—', second: top[1]?.name, worst };
}
// ---- plain-English insights ----
export function insights(B, E) {
  const out = []; if (!B) return out;
  const L = B.lead; if (L[0].n > 10 && L[4].n > 10) out.push({ t: `3+ seconds ahead on the clock at move 20, you score ${L[4].score}%. 3+ seconds behind, ${L[0].score}%.`, a: 'The clock decides more than the board.', go: '#/openings/drill' });
  if (B.timeLosses) out.push({ t: `${B.lostTimeUp} of your ${B.timeLosses} time losses came while you were up 3+ points of material.`, a: 'Those were wins. Convert faster.', go: '#/convert/won' });
  if (E) {
    out.push({ t: `Moves you think on for 2s+ are blunders ${E.bySpent[4].rate}% of the time; premoves ${E.bySpent[0].rate}%.`, a: 'Thinking longer is not saving you. Pattern speed is.', go: '#/drills/scan' });
    if (E.tags[0]) out.push({ t: `Your #1 blunder: "${E.tags[0].k.toLowerCase()}" (${E.tags[0].share}% of blunders).`, a: 'Train exactly that.', go: '#/drills/scan' });
  }
  const t3 = B.tilt[3], t4 = B.tilt[4];
  if (t4.n > 10) out.push({ t: `After 4+ losses in a row you score ${t4.score}% (overall ${B.score}%).`, a: t4.score < B.score - 5 ? 'Stop after 3 losses.' : 'You handle losing streaks well.', go: '#/playbook' });
  const best = B.hours.filter(x => x.n >= 20).sort((a, b) => b.score - a.score)[0], worst = B.hours.filter(x => x.n >= 20).sort((a, b) => a.score - b.score)[0];
  if (best && worst && best !== worst) out.push({ t: `Best hours ${best.k} (${best.score}%), worst ${worst.k} (${worst.score}%).`, a: 'Play when you are sharp.', go: '#/dash' });
  return out;
}
