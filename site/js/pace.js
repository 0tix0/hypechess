// hypechess — a small fast board: thousands of games are read on it in a moment (AGPL-3.0-or-later)
// 64 squares, a1 = 0. White pieces above 0, black below: 1 pawn, 2 knight, 3 bishop, 4 rook, 5 queen, 6 king
const VAL = [0, 1, 3, 3, 5, 9, 100], LET = { N: 2, B: 3, R: 4, Q: 5, K: 6 }, KN = [[1, 2], [2, 1], [-1, 2], [-2, 1], [1, -2], [2, -1], [-1, -2], [-2, -1]];
export const fresh = () => { const s = new Int8Array(64); [4, 2, 3, 5, 6, 3, 2, 4].forEach((p, i) => { s[i] = p; s[8 + i] = 1; s[48 + i] = -1; s[56 + i] = -p; }); return s; };
export const sqn = q => 'abcdefgh'[q & 7] + ((q >> 3) + 1);
export function lva(s, sq, c) { // the least valuable piece of side c that attacks sq
  const x = sq & 7, y = sq >> 3; let b = -1, v = 1000; const Y0 = y - c; if (Y0 >= 0 && Y0 < 8) { if (x > 0 && s[Y0 * 8 + x - 1] === c) return Y0 * 8 + x - 1; if (x < 7 && s[Y0 * 8 + x + 1] === c) return Y0 * 8 + x + 1; }
  for (const [a, d] of KN) { const X = x + a, Y = y + d; if (X >= 0 && X < 8 && Y >= 0 && Y < 8 && s[Y * 8 + X] === c * 2) return Y * 8 + X; }
  for (let dx = -1; dx < 2; dx++) for (let dy = -1; dy < 2; dy++) { if (!dx && !dy) continue; let X = x + dx, Y = y + dy, n = 1; while (X >= 0 && X < 8 && Y >= 0 && Y < 8) { const p = s[Y * 8 + X]; if (p) { if (p * c > 0) { const a = Math.abs(p), diag = dx && dy; if ((a === 5 || (a === 3 && diag) || (a === 4 && !diag) || (a === 6 && n === 1)) && VAL[a] < v) { v = VAL[a]; b = Y * 8 + X; } } break; } X += dx; Y += dy; n++; } }
  return b;
}
export function seeAt(s0, sq, c) { // what side c wins on sq if both take in the best order
  let a = lva(s0, sq, c); if (a < 0 || !s0[sq]) return 0; const s = s0.slice(), g = [VAL[Math.abs(s[sq])]]; let cur = VAL[Math.abs(s[a])], side = -c, n = 1; s[sq] = s[a]; s[a] = 0;
  while (n < 30) { const q = lva(s, sq, side); if (q < 0) break; if (cur >= 100) { n--; break; } g[n] = cur - g[n - 1]; cur = VAL[Math.abs(s[q])]; s[sq] = s[q]; s[q] = 0; side = -side; n++; }
  if (n <= 0) return 0; while (--n) g[n - 1] = -Math.max(-g[n - 1], g[n]); return g[0];
}
const checked = (s, c) => { const k = s.indexOf(6 * c); return k >= 0 && lva(s, k, -c) >= 0; };
// play one move written in SAN; returns { a, z, pr, cap } or null when it makes no sense here
export function step(s, san, c) {
  const t = san.replace(/[+#!?]/g, ''); if (t[0] === 'O') { const r = c > 0 ? 0 : 56, long = t.length > 3, a = r + 4, z = r + (long ? 2 : 6); if (s[a] !== 6 * c) return null; s[z] = 6 * c; s[a] = 0; s[r + (long ? 3 : 5)] = 4 * c; s[r + (long ? 0 : 7)] = 0; return { a, z, pr: '', cap: 0 }; }
  const eq = t.indexOf('='), body = eq > 0 ? t.slice(0, eq) : t, pr = eq > 0 ? LET[t[eq + 1]] : 0, z = body.charCodeAt(body.length - 2) - 97 + 8 * (body.charCodeAt(body.length - 1) - 49), type = LET[body[0]] || 1; if (!(z >= 0 && z < 64)) return null; let a = -1, cap = Math.abs(s[z]);
  if (type === 1) { if (body.includes('x')) { a = (z >> 3) * 8 - 8 * c + body.charCodeAt(0) - 97; if (!cap) { s[z - 8 * c] = 0; cap = 1; } } else { a = z - 8 * c; if (s[a] !== c) a -= 8 * c; } if (s[a] !== c) return null; }
  else { const hint = body.slice(1, -2).replace('x', ''), L = [], x = z & 7, y = z >> 3, add = q => { if (hint && ![...hint].every(h => (h > '9' ? h.charCodeAt(0) - 97 === (q & 7) : h.charCodeAt(0) - 49 === q >> 3))) return; L.push(q); };
    if (type === 2) { for (const [p, d] of KN) { const X = x + p, Y = y + d; if (X >= 0 && X < 8 && Y >= 0 && Y < 8 && s[Y * 8 + X] === 2 * c) add(Y * 8 + X); } }
    else for (let dx = -1; dx < 2; dx++) for (let dy = -1; dy < 2; dy++) { if ((!dx && !dy) || (type === 3 && !(dx && dy)) || (type === 4 && dx && dy)) continue; let X = x + dx, Y = y + dy, n = 1; while (X >= 0 && X < 8 && Y >= 0 && Y < 8) { const p = s[Y * 8 + X]; if (p) { if (p === type * c && (type < 6 || n === 1)) add(Y * 8 + X); break; } X += dx; Y += dy; n++; } }
    if (!L.length) return null; a = L[0]; if (L.length > 1) for (const q of L) { const u = s.slice(); u[z] = u[q]; u[q] = 0; if (!checked(u, c)) { a = q; break; } } }
  s[z] = pr ? pr * c : s[a]; s[a] = 0; return { a, z, pr: pr ? 'nbrq'[pr - 2] : '', cap };
}
export const uciOf = m => sqn(m.a) + sqn(m.z) + m.pr;

