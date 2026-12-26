// Hypechess — a small, fast chess core for playing games on from a position thousands of times (AGPL-3.0-or-later)
// Bitboards, legal moves, who attacks what. Compiles natively (training) and to WebAssembly (the site). No library is needed.
#pragma once
typedef unsigned long long u64; typedef unsigned int u32; typedef unsigned short u16; typedef unsigned char u8; typedef signed char i8; typedef int i32;
#define INL static inline __attribute__((always_inline))
INL int lsb(u64 b) { return __builtin_ctzll(b); } INL int cnt(u64 b) { return __builtin_popcountll(b); }
#define BIT(s) (1ULL << (s))
enum { P, N, B, R, Q, K };                 // piece types
// squares a1=0 … h8=63. c[0] white, c[1] black. on[s]: 0 empty, else 1 + type + 6 * colour
typedef struct { u64 t[6], c[2]; u8 on[64]; u8 stm, cr; i8 ep; u8 half; u64 key; } Pos;   // cr: 1 K, 2 Q, 4 k, 8 q
static u64 KN[64], KI[64], PA[2][64], RAY[8][64], BTW[64][64], LINE[64][64], ZP[13][64], ZC[16], ZE[8], ZS; static int chess_ready = 0;
static const int DX[8] = {1, 1, 0, -1, -1, -1, 0, 1}, DY[8] = {0, 1, 1, 1, 0, -1, -1, -1};   // even: straight, odd: diagonal; 0-3 go up in number except 4,5,6,7
static void chess_init(void) {
  if (chess_ready) return; chess_ready = 1; static const int NX[8] = {1, 2, 2, 1, -1, -2, -2, -1}, NY[8] = {2, 1, -1, -2, -2, -1, 1, 2};
  for (int s = 0; s < 64; s++) { int x = s & 7, y = s >> 3; for (int i = 0; i < 8; i++) { int a = x + NX[i], b = y + NY[i]; if (a >= 0 && a < 8 && b >= 0 && b < 8) KN[s] |= BIT(b * 8 + a); a = x + DX[i]; b = y + DY[i]; if (a >= 0 && a < 8 && b >= 0 && b < 8) KI[s] |= BIT(b * 8 + a);
      u64 r = 0; for (a = x + DX[i], b = y + DY[i]; a >= 0 && a < 8 && b >= 0 && b < 8; a += DX[i], b += DY[i]) r |= BIT(b * 8 + a); RAY[i][s] = r; }
    if (y < 7) { if (x) PA[0][s] |= BIT(s + 7); if (x < 7) PA[0][s] |= BIT(s + 9); } if (y > 0) { if (x) PA[1][s] |= BIT(s - 9); if (x < 7) PA[1][s] |= BIT(s - 7); } }
  for (int s = 0; s < 64; s++) for (int i = 0; i < 8; i++) { u64 r = RAY[i][s], q = r; while (q) { int t = lsb(q); q &= q - 1; BTW[s][t] = r & ~RAY[i][t] & ~BIT(t); LINE[s][t] = RAY[i][s] | RAY[(i + 4) & 7][s] | BIT(s); } }
  u64 z = 0x9E3779B97F4A7C15ULL; 
#define RZ (z ^= z << 13, z ^= z >> 7, z ^= z << 17)
  for (int p = 1; p < 13; p++) for (int s = 0; s < 64; s++) ZP[p][s] = RZ; for (int i = 0; i < 16; i++) ZC[i] = RZ; for (int i = 0; i < 8; i++) ZE[i] = RZ; ZS = RZ;
}
// sliding attacks: along each ray up to the first piece
INL u64 up(int d, int s, u64 occ) { u64 a = RAY[d][s], b = a & occ; if (b) a &= ~RAY[d][lsb(b)]; return a; }
INL u64 dn(int d, int s, u64 occ) { u64 a = RAY[d][s], b = a & occ; if (b) a &= ~RAY[d][63 - __builtin_clzll(b)]; return a; }
INL u64 rook(int s, u64 occ) { return up(0, s, occ) | up(2, s, occ) | dn(4, s, occ) | dn(6, s, occ); }
INL u64 bish(int s, u64 occ) { return up(1, s, occ) | up(3, s, occ) | dn(5, s, occ) | dn(7, s, occ); }
INL u64 occ_(const Pos* p) { return p->c[0] | p->c[1]; }
INL u64 from_(int ty, int c, int s, u64 occ) { switch (ty) { case P: return PA[c][s]; case N: return KN[s]; case B: return bish(s, occ); case R: return rook(s, occ); case Q: return rook(s, occ) | bish(s, occ); default: return KI[s]; } }
// everything of both colours that attacks a square
INL u64 hits(const Pos* p, int s, u64 occ) { return (PA[1][s] & p->t[P] & p->c[0]) | (PA[0][s] & p->t[P] & p->c[1]) | (KN[s] & p->t[N]) | (KI[s] & p->t[K]) | (rook(s, occ) & (p->t[R] | p->t[Q])) | (bish(s, occ) & (p->t[B] | p->t[Q])); }
INL int kingsq(const Pos* p, int c) { return lsb(p->t[K] & p->c[c]); }
INL void put(Pos* p, int s, int pc) { int c = pc > 6, t = (pc - 1) % 6; p->on[s] = pc; p->t[t] |= BIT(s); p->c[c] |= BIT(s); p->key ^= ZP[pc][s]; }
INL void del(Pos* p, int s) { int pc = p->on[s], c = pc > 6, t = (pc - 1) % 6; p->on[s] = 0; p->t[t] &= ~BIT(s); p->c[c] &= ~BIT(s); p->key ^= ZP[pc][s]; }
// move: from | to << 6 | promotion << 12 (1 queen, 2 rook, 3 bishop, 4 knight)
static const u8 PROMO[5] = {0, Q, R, B, N};
static void make(Pos* p, u16 m) {
  int f = m & 63, t = m >> 6 & 63, pr = m >> 12, c = p->stm, pc = p->on[f], ty = (pc - 1) % 6; p->half++; if (p->ep >= 0) { p->key ^= ZE[p->ep & 7]; p->ep = -1; }
  if (p->on[t]) { del(p, t); p->half = 0; } del(p, f);
  if (ty == P) { p->half = 0; if ((f ^ t) == 16) { int e = (f + t) >> 1; if (PA[c][e] & p->t[P] & p->c[c ^ 1]) { p->ep = e; p->key ^= ZE[e & 7]; } } }
  put(p, t, pr ? 1 + PROMO[pr] + 6 * c : pc);
  if (ty == K) { if (t - f == 2) { del(p, f + 3); put(p, f + 1, 1 + R + 6 * c); } else if (f - t == 2) { del(p, f - 4); put(p, f - 1, 1 + R + 6 * c); } }
  static const u8 KEEP[64] = {[0] = 2, [7] = 1, [4] = 3, [56] = 8, [63] = 4, [60] = 12}; int cr = p->cr & ~KEEP[f] & ~KEEP[t]; if (cr != p->cr) { p->key ^= ZC[p->cr] ^ ZC[cr]; p->cr = cr; } p->stm ^= 1; p->key ^= ZS;
}
// the same with en passant told apart (the caller knows the old en passant square)
INL void move_(Pos* p, u16 m) { int f = m & 63, t = m >> 6 & 63, e = p->ep, c = p->stm, pawn = p->on[f] == 1 + P + 6 * c; make(p, m); if (pawn && e >= 0 && t == e) del(p, c ? t + 8 : t - 8); }
static void fresh(Pos* p) { chess_init(); __builtin_memset(p, 0, sizeof *p); static const u8 r[8] = {R, N, B, Q, K, B, N, R}; for (int i = 0; i < 8; i++) { put(p, i, 1 + r[i]); put(p, 8 + i, 1 + P); put(p, 48 + i, 7 + P); put(p, 56 + i, 7 + r[i]); } p->cr = 15; p->ep = -1; p->key ^= ZC[15]; }
// legal moves; returns how many. chk: is the side to move in check
static int legal(const Pos* p, u16* o, int* chk) {
  int c = p->stm, n = 0, k = kingsq(p, c); u64 us = p->c[c], them = p->c[c ^ 1], occ = us | them, ck = hits(p, k, occ) & them; *chk = ck != 0;
  u64 noK = occ & ~BIT(k), q = KI[k] & ~us; while (q) { int t = lsb(q); q &= q - 1; if (!(hits(p, t, noK) & them)) o[n++] = k | t << 6; }
  if (ck & (ck - 1)) return n; u64 want = ck ? BTW[k][lsb(ck)] | ck : ~0ULL;
  u64 pin = 0, sn = ((rook(k, 0) & (p->t[R] | p->t[Q])) | (bish(k, 0) & (p->t[B] | p->t[Q]))) & them; while (sn) { int s = lsb(sn); sn &= sn - 1; u64 b = BTW[k][s] & occ; if (b && !(b & (b - 1))) pin |= b & us; }
  u64 men = us & ~BIT(k) & ~p->t[P]; while (men) { int f = lsb(men); men &= men - 1; u64 a = from_((p->on[f] - 1) % 6, c, f, occ) & ~us & want; if (pin & BIT(f)) a &= LINE[k][f]; while (a) { int t = lsb(a); a &= a - 1; o[n++] = f | t << 6; } }
  u64 pw = us & p->t[P]; int d = c ? -8 : 8, last = c ? 0 : 7, first = c ? 6 : 1; while (pw) { int f = lsb(pw); pw &= pw - 1; u64 a = PA[c][f] & them; if (!(occ & BIT(f + d))) { a |= BIT(f + d); if ((f >> 3) == first && !(occ & BIT(f + 2 * d))) a |= BIT(f + 2 * d); } a &= want; if (pin & BIT(f)) a &= LINE[k][f];
    while (a) { int t = lsb(a); a &= a - 1; if ((t >> 3) == last) for (int r = 1; r < 5; r++) o[n++] = f | t << 6 | r << 12; else o[n++] = f | t << 6; }
    if (p->ep >= 0 && (PA[c][f] & BIT(p->ep))) { int v = p->ep - d; u64 oc = (occ & ~BIT(f) & ~BIT(v)) | BIT(p->ep); if (!((rook(k, oc) & (p->t[R] | p->t[Q]) & them) | (bish(k, oc) & (p->t[B] | p->t[Q]) & them)) && (!ck || (ck & BIT(v)) || (want & BIT(p->ep)))) o[n++] = f | p->ep << 6; } }
  if (!ck) { int r = c ? 56 : 0, m = p->cr >> (2 * c); if ((m & 1) && !(occ & (BIT(r + 5) | BIT(r + 6))) && !(hits(p, r + 5, occ) & them) && !(hits(p, r + 6, occ) & them)) o[n++] = (r + 4) | (r + 6) << 6; if ((m & 2) && !(occ & (BIT(r + 1) | BIT(r + 2) | BIT(r + 3))) && !(hits(p, r + 3, occ) & them) && !(hits(p, r + 2, occ) & them)) o[n++] = (r + 4) | (r + 2) << 6; }
  return n;
}
static const int VAL[7] = {1, 3, 3, 5, 9, 100, 0};
// what a capture on t is worth when both sides keep taking with their cheapest piece
static int see(const Pos* p, u16 m) {
  int f = m & 63, t = m >> 6 & 63, c = p->stm, g[32], d = 0; u64 occ = occ_(p), at; int ty = (p->on[f] - 1) % 6; g[0] = p->on[t] ? VAL[(p->on[t] - 1) % 6] : (ty == P && (f & 7) != (t & 7)) ? 1 : 0; if (m >> 12) { g[0] += VAL[PROMO[m >> 12]] - 1; ty = PROMO[m >> 12]; }
  occ &= ~BIT(f); int on = VAL[ty], s = c ^ 1; for (;;) { at = hits(p, t, occ) & occ & p->c[s]; if (!at) break; int k = P; while (k < K && !(at & p->t[k])) k++; if (k == K && (hits(p, t, occ) & occ & p->c[s ^ 1])) break; d++; g[d] = on - g[d - 1]; on = VAL[k]; occ &= ~BIT(lsb(at & p->t[k])); s ^= 1; if (d > 30) break; }
  while (d) { g[d - 1] = -(-g[d - 1] > g[d] ? -g[d - 1] : g[d]); d--; } return g[0];
}
INL int poor(const Pos* p) { if (p->t[P] | p->t[R] | p->t[Q]) return 0; return cnt(p->t[N] | p->t[B]) < 2; } // nobody can mate any more
INL int canmate(const Pos* p, int c) { u64 u = p->c[c]; if (u & (p->t[P] | p->t[R] | p->t[Q])) return 1; int k = cnt(u & (p->t[N] | p->t[B])); return k >= 2; } // enough left to win on time
