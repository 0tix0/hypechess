// hypechess — Maia-3 board encoding and move vocabulary, shared by the browser worker and the test bench (AGPL-3.0-or-later)
// Board encoding and move vocabulary follow maia3-js (MIT, github.com/CSSLab/maia3 reference code).
const FILES = 'abcdefgh', PROMO = ['q', 'r', 'b', 'n'];
const CH = { p: 0, n: 1, b: 2, r: 3, q: 4, k: 5 };

// move vocabulary: index = from*64 + to (a1=0 … h8=63), then 256 white promotions a7a8q … h7h8n
const M2I = new Map();
{ let i = 0;
  for (let f = 0; f < 64; f++) for (let t = 0; t < 64; t++) M2I.set(FILES[f & 7] + ((f >> 3) + 1) + FILES[t & 7] + ((t >> 3) + 1), i++);
  for (let f = 0; f < 8; f++) for (let t = 0; t < 8; t++) for (const p of PROMO) M2I.set(`${FILES[f]}7${FILES[t]}8${p}`, i++); }
// the model always sees the side to move as White: for Black we flip ranks
const flip = s => s[0] + (9 - +s[1]);
export const moveIndex = (uci, turn) => M2I.get(turn === 'b' ? flip(uci.slice(0, 2)) + flip(uci.slice(2, 4)) + uci.slice(4) : uci);

// one board → 64 squares × 12 channels, mirrored (ranks flipped, colours swapped) when Black is to move
function tokenize(fen, out, slot) {
  const [placement, turn] = fen.split(' '), rows = placement.split('/');
  for (let ri = 0; ri < 8; ri++) {
    let file = 0; const rank = 7 - ri;
    for (const c of rows[ri]) {
      if (c >= '1' && c <= '8') { file += +c; continue; }
      const white = c < 'a';
      const sq = turn === 'b' ? (7 - rank) * 8 + file : rank * 8 + file;
      const colour = (turn === 'b') === white ? 6 : 0; // "own" pieces go in channels 0-5
      out[sq * 96 + slot * 12 + CH[c.toLowerCase()] + colour] = 1;
      file++;
    }
  }
}
// hist: fens oldest → current (up to 8). Fewer than 8 are padded at the front with the oldest one.
export function encode(hist, out, off) {
  const h = hist.slice(-8), pad = 8 - h.length, view = out.subarray(off, off + 6144);
  for (let s = 0; s < 8; s++) tokenize(h[Math.max(0, s - pad)], view, s);
}


// items: [{hist:[fen…], self, oppo, moves:[uci…]}] → feeds for one batch
export function feeds(chunk, Tensor) {
  const B = chunk.length, tok = new Float32Array(B * 6144), se = new BigInt64Array(B), oe = new BigInt64Array(B);
  chunk.forEach((p, j) => { encode(p.hist, tok, j * 6144); se[j] = BigInt(Math.round(p.self)); oe[j] = BigInt(Math.round(p.oppo)); });
  return { tokens: new Tensor('float32', tok, [B, 64, 96]), self_elo: new Tensor('int64', se, [B]), oppo_elo: new Tensor('int64', oe, [B]) };
}
// model outputs for one batch → [{logits: Float32Array (one per listed move), wdl:[loss, draw, win]}]
export function decode(chunk, r) {
  const L = r.logits_move.data, V = r.logits_value.data;
  return chunk.map((p, j) => {
    const turn = p.hist.at(-1).split(' ')[1];
    const logits = new Float32Array(p.moves.length);
    p.moves.forEach((u, k) => { const ix = moveIndex(u, turn); logits[k] = ix == null ? -30 : L[j * 4352 + ix]; });
    const v = [V[j * 3], V[j * 3 + 1], V[j * 3 + 2]], m = Math.max(...v), e = v.map(x => Math.exp(x - m)), s = e[0] + e[1] + e[2];
    return { logits, wdl: e.map(x => x / s) };
  });
}
