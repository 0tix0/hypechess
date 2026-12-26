// Hypechess — the engine itself, wherever it runs: beside the page (flash-worker.js), on our server (worker/src/league.js) or in a test (AGPL-3.0-or-later)
// wasm: tools/flash/roll.c, as bytes or already compiled. net: the network, every row in 8 bits with its own scale
const H1 = 384, H2 = 128, TB = 32, IN = 3447, MR = 832, SHAPE = [[1, H1], [IN, H1], [H1, H2], [1, H2], [MR, H2], [1, MR], [H2, TB], [1, TB], [MR, TB], [H2, 3], [1, 3]], name = i => 'abcdefgh'[i & 7] + ((i >> 3) + 1);
export const dec = m => name(m & 63) + name(m >> 6 & 63) + ['', 'q', 'r', 'b', 'n'][m >> 12];
export const ENDS = ['mate', 'time', 'resign', 'stalemate', 'repetition', 'fifty', 'material', 'long'];
export async function core(wasm, net) {
  const made = await WebAssembly.instantiate(wasm, {}), E = (made.instance || made).exports, n = new DataView(net).getUint32(0, true), sc = new Float32Array(net.slice(8, 8 + 4 * n)), q = new Int8Array(net, 8 + 4 * n), W = new Float32Array(E.memory.buffer, E.net(), E.sizeof_net() >> 2), M = () => E.memory.buffer; let r = 0, k = 0;
  for (const [R, C] of SHAPE) for (let i = 0; i < R; i++) { const s = sc[r++]; for (let j = 0; j < C; j++, k++) W[k] = q[k] * s; } E.seed((Math.random() * 2 ** 32) >>> 0, (Math.random() * 2 ** 32) >>> 0); const SG = E.sizeof_game(), LONG = (SG - 20) / 5;
  const put = s => { const p = E.start(); new Uint8Array(M(), p, 64).set(s.on); new Int32Array(M(), p + 64, 11).set(s.i); new Float32Array(M(), p + 108, 10).set(s.f); };
  const sit = (c, who) => { if (!who) return; new Uint8Array(M(), E.person_blob(), who.length).set(who); if (!E.person_sit(c, who.length)) throw new Error('This clone cannot be read.'); };
  return {
    // what people like these two do here
    look(s) { put(s); const k = E.look(), mv = new Uint16Array(M(), E.moves(), k), p = new Float32Array(M(), E.odds(), k), t = new Float32Array(M(), E.times(), k); return { wdl: [...new Float32Array(M(), E.value(), 3)], moves: Array.from(mv, (u, i) => ({ uci: dec(u), p: p[i], t: t[i] })) }; },
    // the k moves they think of first, each played on n times: how often the side to move wins, and what it loses (pawns) when everything is counted `far` moves deep
    choose(s, k, n, cost, far = 0) { put(s); k = E.choose(k, n, cost, far); const mv = new Uint16Array(M(), E.moves(), k), p = new Float32Array(M(), E.odds(), k), w = new Float32Array(M(), E.times(), k), v = new Float32Array(M(), E.sights(), k); return Array.from(mv, (u, i) => ({ uci: dec(u), p: p[i], w: w[i], v: v[i] })); },
    // k games from here (64 at most), packed
    roll(s, k, first, cost) {
      put(s); E.roll(k, first, cost); const O = E.games(), meta = new Int32Array(5 * k); let tot = 0; for (let i = 0; i < k; i++) { const a = new Int32Array(M(), O + i * SG, 3), f = new Float32Array(M(), O + i * SG + 12, 2); meta.set([a[0], a[1], a[2], f[0] * 100, f[1] * 100], 5 * i); tot += a[0]; }
      const mv = new Uint16Array(tot), cs = new Uint16Array(tot), w = new Uint8Array(tot); let a = 0; for (let i = 0; i < k; i++) { const g = O + i * SG, l = meta[5 * i]; mv.set(new Uint16Array(M(), g + 20, l), a); cs.set(new Uint16Array(M(), g + 20 + 2 * LONG, l), a); w.set(new Uint8Array(M(), g + 20 + 4 * LONG, l), a); a += l; } return { meta, mv, cs, w };
    },
    // ---------- one person (a clone of the league): what they open with, their habits, their pace ----------
    // a whole game: white, black: { r, who (the person's bytes) } → res: 1 white, 0 black, .5; cs: hundredths of a second for each move; w: White's chance after it (0–250)
    game({ white, black, base = 60, inc = 0 }) {
      E.person_stand(); sit(0, white.who); sit(1, black.who); const l = E.game(white.r, black.r, base, inc, 0), g = E.games(), a = new Int32Array(M(), g, 3), f = new Float32Array(M(), g + 12, 2); E.person_stand();
      return { n: l, res: a[1] / 2, how: ENDS[a[2]], left: [f[0], f[1]], mv: new Uint16Array(M(), g + 20, l).slice(), cs: new Uint16Array(M(), g + 20 + 2 * LONG, l).slice(), w: new Uint8Array(M(), g + 20 + 4 * LONG, l).slice() };
    },
    // are these bytes a person?
    check(who) { if (!who || who.length > 16000) return false; new Uint8Array(M(), E.person_blob(), who.length).set(who); const ok = E.person_sit(0, who.length); E.person_stand(); return !!ok; },
    // a game written the usual way (Nf3 exd5 …) → its moves as numbers, or null when one of them is not legal
    read(text) { const t = new TextEncoder().encode(text.trim()).subarray(0, 8000), want = text.trim() ? text.trim().split(/\s+/).length : 0; new Uint8Array(M(), E.person_text(), t.length).set(t); const l = E.person_read(t.length); return l === want ? new Uint16Array(M(), E.person_moves(), l).slice() : null; },
    // their next move here, and the seconds it takes
    play(s, who) { put(s); const c = s.i[0]; E.person_stand(); sit(c, who); const ok = E.play(); E.person_stand(); return ok ? { uci: dec(new Uint16Array(M(), E.moves(), 1)[0]), secs: new Float32Array(M(), E.times(), 1)[0], win: (v => v[0] + v[1] / 2)(new Float32Array(M(), E.value(), 3)) } : null; },
    // learn somebody from their games: [{ san: [], clk: [], base, inc, c: 'w' | 'b', r, or }], newest first. test: how much better the new games are guessed
    learn(list, { limit = 320 } = {}) {
      E.person_new(); let moves = 0, games = 0; const enc = new TextEncoder(); for (const g of list) { const t = enc.encode(g.san.join(' ')).subarray(0, 8000); new Uint8Array(M(), E.person_text(), t.length).set(t); const l = E.person_read(t.length); if (l < 10 || l !== g.san.length) continue; const c = new Float32Array(M(), E.person_clocks(), l); for (let i = 0; i < l; i++) c[i] = g.clk && g.clk[i] != null ? g.clk[i] : -1; const w = g.c === 'w'; new Float32Array(M(), E.person_facts(), 6).set([g.base, g.inc || 0, w ? g.r : g.or, w ? g.or : g.r, w ? 0 : 1, g.li ? 1 : 0]); moves = E.person_game(l); games++; }
      if (!games) return null; E.person_fit(0, moves, 100, 40); E.person_pace(0, moves); const l = E.person_save(limit); return { who: new Uint8Array(M(), E.person_blob(), l).slice(), games, moves };
    },
  };
}
