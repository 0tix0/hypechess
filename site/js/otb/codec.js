// hypechess — a small fast board for going through many thousand games at once, and the way games are written down in the tournament
// database: one byte a move, its place in the list of possible moves with the likely ones first (AGPL-3.0-or-later)
// tools/otb/*.mjs writes with this file and the site reads with it: a change here needs a new database (site/otb).
// Squares: a1 = 0, h8 = 63. Pieces: P N B R Q K = 1–6, black ones + 8. A move: from | to << 6 | promotion piece << 12
const KN = [], KI = [], RAY = []; // steps of knight and king, and for every square its 8 rays (first 4 straight, then diagonal)
for (let s = 0; s < 64; s++) {
  const f = s & 7, r = s >> 3, on = (x, y) => x >= 0 && x < 8 && y >= 0 && y < 8;
  KN[s] = [[1, 2], [2, 1], [2, -1], [1, -2], [-1, -2], [-2, -1], [-2, 1], [-1, 2]].filter(([x, y]) => on(f + x, r + y)).map(([x, y]) => s + x + 8 * y);
  const D = [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [-1, 1], [1, -1], [-1, -1]]; KI[s] = D.filter(([x, y]) => on(f + x, r + y)).map(([x, y]) => s + x + 8 * y);
  RAY[s] = D.map(([x, y]) => { const L = []; for (let a = f + x, b = r + y; on(a, b); a += x, b += y) L.push(a + 8 * b); return L; });
}
// two 32-bit keys for a position, the same numbers every time
const Z = (() => { let a = 0x9e3779b9; const next = () => { a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return (t ^ (t >>> 14)) | 0; }; return Int32Array.from({ length: 2 * (16 * 64 + 32) }, next); })();
const MID = s => 6 - Math.abs((s & 7) * 2 - 7) / 2 - Math.abs((s >> 3) * 2 - 7) / 2; // how close to the centre, 0–5
const VAL = [0, 1, 3, 3, 5, 9, 0], L = new Int32Array(256), K = new Float64Array(256); let N = 0;

export class Mini {
  constructor() { this.b = new Uint8Array(64); this.reset(); }
  reset() { this.b.fill(0); [4, 2, 3, 5, 6, 3, 2, 4].forEach((p, i) => { this.b[i] = p; this.b[56 + i] = p + 8; this.b[8 + i] = 1; this.b[48 + i] = 9; }); this.t = 0; this.c = 15; this.ep = -1; this.to = -1; return this; }
  // only the first four fields matter
  fen(f) { const [p, t, c, e] = f.split(' '); this.b.fill(0); let s = 56; for (const x of p) { if (x === '/') s -= 16; else if (x > '0' && x < '9') s += +x; else { const k = 'PNBRQK'.indexOf(x.toUpperCase()) + 1; this.b[s++] = x === x.toUpperCase() ? k : k + 8; } } this.t = t === 'b' ? 8 : 0; this.c = ['K', 'Q', 'k', 'q'].reduce((a, k, i) => a | ((c || '').includes(k) ? 1 << i : 0), 0); this.ep = e && e !== '-' ? e.charCodeAt(0) - 97 + 8 * (e.charCodeAt(1) - 49) : -1; this.to = -1; return this; }
  hit(s, by) { // is this square attacked by that side (0 or 8)?
    const b = this.b, f = s & 7, d = by ? 8 : -8, q = s + d; if (q >= 0 && q < 64) { if (f > 0 && b[q - 1] === 1 + by) return true; if (f < 7 && b[q + 1] === 1 + by) return true; }
    for (const x of KN[s]) if (b[x] === 2 + by) return true; for (const x of KI[s]) if (b[x] === 6 + by) return true;
    for (let i = 0; i < 8; i++) for (const x of RAY[s][i]) { const p = b[x]; if (p) { if (p === 5 + by || p === (i < 4 ? 4 : 3) + by) return true; break; } } return false;
  }
  check() { return this.hit(this.b.indexOf(6 + this.t), this.t ^ 8); }
  // all moves that only ignore whether the own king ends up in check → how many; they are in L. sorted: likely ones first
  gen(sorted = true) {
    const b = this.b, t = this.t, o = t ^ 8; N = 0; const own = x => b[x] && (b[x] & 8) === t;
    for (let s = 0; s < 64; s++) { const p = b[s]; if (!p || (p & 8) !== t) continue; const k = p & 7;
      if (k === 1) { const d = t ? -8 : 8, f = s & 7, end = t ? s < 16 : s > 47, put = x => { if (end) for (const q of [5, 2, 4, 3]) L[N++] = s | x << 6 | q << 12; else L[N++] = s | x << 6; };
        if (!b[s + d]) { put(s + d); if ((t ? s > 47 : s < 16) && !b[s + 2 * d]) L[N++] = s | (s + 2 * d) << 6; }
        if (f > 0) { const x = s + d - 1; if (b[x] ? (b[x] & 8) === o : x === this.ep) put(x); } if (f < 7) { const x = s + d + 1; if (b[x] ? (b[x] & 8) === o : x === this.ep) put(x); }
      } else if (k === 2 || k === 6) { for (const x of (k === 2 ? KN : KI)[s]) if (!own(x)) L[N++] = s | x << 6; if (k === 6) { const q = t ? this.c >> 2 : this.c; if (q & 1 && !b[s + 1] && !b[s + 2]) L[N++] = s | (s + 2) << 6; if (q & 2 && !b[s - 1] && !b[s - 2] && !b[s - 3]) L[N++] = s | (s - 2) << 6; } }
      else for (let i = k === 3 ? 4 : 0, e = k === 4 ? 4 : 8; i < e; i++) for (const x of RAY[s][i]) { if (b[x]) { if ((b[x] & 8) === o) L[N++] = s | x << 6; break; } L[N++] = s | x << 6; }
    }
    if (sorted) { const d = t ? -8 : 8; // a pawn of theirs guards a square if it stands one rank ahead of it, one file to the side
      const guard = x => { const q = x + d, f = x & 7; return q >= 0 && q < 64 && ((f > 0 && b[q - 1] === 1 + o) || (f < 7 && b[q + 1] === 1 + o)); };
      for (let i = 0; i < N; i++) { const m = L[i], s = m & 63, x = m >> 6 & 63, q = m >> 12, k = b[s] & 7, v = VAL[b[x] & 7]; let z = MID(x) - MID(s);
        if (k === 6) { z = Math.abs(x - s) === 2 ? 14 : -z / 2 - 2; } else if (k === 1) z += 2.5; else if (k === 2) z = z * 1.5 + 1; else if (k === 3) z += 1.5; else if (k === 5) z -= 1;
        if (v) z += 6 + 2 * v - VAL[k] + (x === this.to ? 12 : 0); if (k !== 1 && k !== 6) { if (guard(x)) z -= 2 * (VAL[k] - Math.min(v, VAL[k])) + 3; if (guard(s)) z += 6 + VAL[k]; } if (q) z += q === 5 ? 20 : -20; K[i] = -z * 64 + i / 256; }
      for (let i = 1; i < N; i++) { const a = K[i], m = L[i]; let j = i - 1; while (j >= 0 && K[j] > a) { K[j + 1] = K[j]; L[j + 1] = L[j]; j--; } K[j + 1] = a; L[j + 1] = m; } }
    return N;
  }
  play(m) {
    const b = this.b, s = m & 63, x = m >> 6 & 63, q = m >> 12, p = b[s], k = p & 7, t = this.t; b[s] = 0; b[x] = q ? q + t : p;
    if (k === 1) { if (x === this.ep) b[x + (t ? 8 : -8)] = 0; } else if (k === 6 && Math.abs(x - s) === 2) { if (x > s) { b[x - 1] = b[x + 1]; b[x + 1] = 0; } else { b[x + 1] = b[x - 2]; b[x - 2] = 0; } }
    this.ep = k === 1 && Math.abs(x - s) === 16 ? (s + x) >> 1 : -1;
    if (this.c) { for (const y of [s, x]) this.c &= y === 0 ? 13 : y === 7 ? 14 : y === 56 ? 7 : y === 63 ? 11 : y === 4 ? 12 : y === 60 ? 3 : 15; } this.to = x; this.t = t ^ 8; return this;
  }
  copy(o) { this.b.set(o.b); this.t = o.t; this.c = o.c; this.ep = o.ep; this.to = o.to; return this; }
  legal(m) { const s = m & 63, x = m >> 6 & 63, t = this.t; if ((this.b[s] & 7) === 6 && Math.abs(x - s) === 2 && (this.hit(s, t ^ 8) || this.hit((s + x) >> 1, t ^ 8))) return false; TRY.copy(this).play(m); return !TRY.hit(TRY.b.indexOf(6 + t), t ^ 8); }
  // the key of this position: en passant counts only when a pawn stands ready to take
  key() { const b = this.b, o = this.t; let h = 0, g = 0; const mix = i => { h ^= Z[2 * i]; g ^= Z[2 * i + 1]; }; for (let s = 0; s < 64; s++) if (b[s]) mix(b[s] * 64 + s); mix(1024 + this.c); if (o) mix(1040);
    if (this.ep >= 0) { const q = this.ep + (o ? 8 : -8), f = q & 7; if ((f > 0 && b[q - 1] === 1 + o) || (f < 7 && b[q + 1] === 1 + o)) mix(1041 + f); } return [h >>> 0, g >>> 0]; }
  // 'Nbd7', 'exd8=Q+' → the move, or -1
  san(t) {
    t = t.replace(/[+#?!]+$/, ''); if (/^[O0]-[O0]/.test(t)) { const s = this.t ? 60 : 4, x = s + (t.length > 3 ? -2 : 2), m = s | x << 6; this.gen(false); for (let i = 0; i < N; i++) if (L[i] === m && (this.b[s] & 7) === 6) return m; return -1; }
    const e = /^([NBRQK])?([a-h])?([1-8])?x?([a-h])([1-8])(?:=?([NBRQ]))?$/.exec(t); if (!e) return -1; const k = e[1] ? 'PNBRQK'.indexOf(e[1]) + 1 : 1, x = e[4].charCodeAt(0) - 97 + 8 * (+e[5] - 1), q = e[6] ? 'PNBRQK'.indexOf(e[6]) + 1 : 0, f = e[2] ? e[2].charCodeAt(0) - 97 : -1, r = e[3] ? +e[3] - 1 : -1;
    this.gen(false); let n = 0, a = -1; const C = []; for (let i = 0; i < N; i++) { const m = L[i], s = m & 63; if ((m >> 6 & 63) === x && (this.b[s] & 7) === k && m >> 12 === q && (f < 0 || (s & 7) === f) && (r < 0 || s >> 3 === r)) { C.push(m); a = m; n++; } } if (n < 2) return a; return C.find(m => this.legal(m)) ?? -1;
  }
  // a move → 'Nbd7' (no + or #)
  name(m) {
    const b = this.b, s = m & 63, x = m >> 6 & 63, q = m >> 12, k = b[s] & 7, at = y => 'abcdefgh'[y & 7] + ((y >> 3) + 1); if (k === 6 && Math.abs(x - s) === 2) return x > s ? 'O-O' : 'O-O-O';
    const cap = b[x] || (k === 1 && (s & 7) !== (x & 7)) ? 'x' : ''; if (k === 1) return (cap ? 'abcdefgh'[s & 7] + 'x' : '') + at(x) + (q ? '=' + ' PNBRQK'[q] : '');
    this.gen(false); const O = []; for (let i = 0; i < N; i++) { const y = L[i] & 63; if (y !== s && (L[i] >> 6 & 63) === x && (b[y] & 7) === k) O.push(L[i]); } const R = O.filter(y => this.legal(y)).map(y => y & 63);
    return ' PNBRQK'[k] + (!R.length ? '' : !R.some(y => (y & 7) === (s & 7)) ? 'abcdefgh'[s & 7] : !R.some(y => y >> 3 === s >> 3) ? (s >> 3) + 1 : at(s)) + cap + at(x);
  }
  uci(m) { const at = y => 'abcdefgh'[y & 7] + ((y >> 3) + 1); return at(m & 63) + at(m >> 6 & 63) + (m >> 12 ? ' pnbrqk'[m >> 12] : ''); }
  // one byte ↔ a move in this position
  write(m) { this.gen(); for (let i = 0; i < N; i++) if (L[i] === m) return i; return -1; }
  read(i) { return i < this.gen() ? L[i] : -1; }
  // the same for the lists of positions: unsorted, so the place of a move does not depend on how the position came about
  place(m) { this.gen(false); for (let i = 0; i < N; i++) if (L[i] === m) return i; return -1; }
  placed(i) { return i < this.gen(false) ? L[i] : -1; }
}
const TRY = new Mini();
