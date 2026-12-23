// Fast chess data tools for the Hype engine: decode games, rebuild positions, make network inputs. (AGPL-3.0-or-later)
#include <cstdint>
#include <cstring>
#include <cmath>
#include <algorithm>
#include <vector>
#include <cstdio>
// squares a1=0 … h8=63. pieces: 0 empty, white 1-6 (P N B R Q K), black 7-12
struct Pos { int8_t b[64]; int8_t stm, ep; uint8_t cr; };   // cr: 1 K, 2 Q, 4 k, 8 q
static void start(Pos& p) { memset(&p, 0, sizeof p); const int8_t r[8] = {4, 2, 3, 5, 6, 3, 2, 4}; for (int i = 0; i < 8; i++) { p.b[i] = r[i]; p.b[8 + i] = 1; p.b[48 + i] = 7; p.b[56 + i] = r[i] + 6; } p.cr = 15; p.ep = -1; }
static inline int col(int8_t x) { return x == 0 ? -1 : x > 6; }
static inline int typ(int8_t x) { return x > 6 ? x - 6 : x; }
static const int DN[8][2] = {{1,2},{2,1},{2,-1},{1,-2},{-1,-2},{-2,-1},{-2,1},{-1,2}}, DK[8][2] = {{1,0},{1,1},{0,1},{-1,1},{-1,0},{-1,-1},{0,-1},{1,-1}};
static bool attacked(const Pos& p, int s, int by) { int x = s & 7, y = s >> 3, o = by ? 6 : 0;
  int d = by ? 1 : -1; for (int f = -1; f <= 1; f += 2) { int a = x + f, c = y + d; if (a >= 0 && a < 8 && c >= 0 && c < 8 && p.b[c * 8 + a] == 1 + o) return true; }
  for (auto& v : DN) { int a = x + v[0], c = y + v[1]; if (a >= 0 && a < 8 && c >= 0 && c < 8 && p.b[c * 8 + a] == 2 + o) return true; }
  for (int k = 0; k < 8; k++) { int a = x + DK[k][0], c = y + DK[k][1]; bool first = true; while (a >= 0 && a < 8 && c >= 0 && c < 8) { int q = p.b[c * 8 + a]; if (q) { if (col(q) == by) { int t = typ(q); if (t == 5 || (t == 6 && first) || (t == 4 && !(k & 1)) || (t == 3 && (k & 1))) return true; } break; } first = false; a += DK[k][0]; c += DK[k][1]; } }
  return false; }
static int king(const Pos& p, int c) { int8_t k = c ? 12 : 6; for (int i = 0; i < 64; i++) if (p.b[i] == k) return i; return -1; }
// move: from | to << 6 | promo << 12 (1 q, 2 r, 3 b, 4 n)
static const int8_t PR[5] = {0, 5, 4, 3, 2};
static void make(Pos& p, uint16_t m) { int f = m & 63, t = m >> 6 & 63, pr = m >> 12; int8_t x = p.b[f]; int k = typ(x), c = p.stm; int ep = -1;
  if (k == 1) { if ((f & 7) != (t & 7) && !p.b[t]) p.b[(f & 56) | (t & 7)] = 0; if (abs(t - f) == 16) ep = (f + t) / 2; }
  if (k == 6 && abs((t & 7) - (f & 7)) == 2) { int r = f & 56; if ((t & 7) == 6) { p.b[r + 5] = p.b[r + 7]; p.b[r + 7] = 0; } else { p.b[r + 3] = p.b[r]; p.b[r] = 0; } }
  p.b[t] = pr ? PR[pr] + (c ? 6 : 0) : x; p.b[f] = 0;
  auto cl = [&](int s) { if (s == 0) p.cr &= ~2; else if (s == 7) p.cr &= ~1; else if (s == 56) p.cr &= ~8; else if (s == 63) p.cr &= ~4; else if (s == 4) p.cr &= ~3; else if (s == 60) p.cr &= ~12; }; cl(f); cl(t);
  p.ep = ep; p.stm ^= 1; }
static bool safe(const Pos& p, uint16_t m) { Pos q = p; make(q, m); int k = king(q, p.stm); return k >= 0 && !attacked(q, k, p.stm ^ 1); }
// pseudo-legal moves; free = squares a piece could go to whatever stands in the way (what a premove may aim at)
static int gen(const Pos& p, uint16_t* o, bool free = false) { int n = 0, c = p.stm; auto add = [&](int f, int t, bool pawn) { int y = t >> 3; if (pawn && (y == 0 || y == 7)) for (int q = 1; q <= 4; q++) o[n++] = f | t << 6 | q << 12; else o[n++] = f | t << 6; };
  for (int f = 0; f < 64; f++) { int8_t x = p.b[f]; if (col(x) != c) continue; int k = typ(x), a = f & 7, y = f >> 3;
    if (k == 1) { int d = c ? -1 : 1, t = f + 8 * d; if (free || !p.b[t]) { add(f, t, true); if (y == (c ? 6 : 1) && (free || !p.b[t + 8 * d])) add(f, t + 8 * d, true); }
      for (int g = -1; g <= 1; g += 2) { int b = a + g; if (b < 0 || b > 7) continue; int s = (y + d) * 8 + b; if (free || (p.b[s] && col(p.b[s]) != c) || s == p.ep) add(f, s, true); } }
    else if (k == 2 || k == 6) { for (int i = 0; i < 8; i++) { int b = a + (k == 2 ? DN[i][0] : DK[i][0]), z = y + (k == 2 ? DN[i][1] : DK[i][1]); if (b < 0 || b > 7 || z < 0 || z > 7) continue; int s = z * 8 + b; if (free || col(p.b[s]) != c) add(f, s, false); }
      if (k == 6) { int r = c ? 56 : 0; if (f == r + 4) { if ((p.cr & (c ? 4 : 1)) && p.b[r + 7] == (c ? 10 : 4) && (free || (!p.b[r + 5] && !p.b[r + 6] && !attacked(p, r + 4, c ^ 1) && !attacked(p, r + 5, c ^ 1)))) add(f, r + 6, false);
        if ((p.cr & (c ? 8 : 2)) && p.b[r] == (c ? 10 : 4) && (free || (!p.b[r + 1] && !p.b[r + 2] && !p.b[r + 3] && !attacked(p, r + 4, c ^ 1) && !attacked(p, r + 3, c ^ 1)))) add(f, r + 2, false); } } }
    else for (int i = 0; i < 8; i++) { if (k == 4 && (i & 1)) continue; if (k == 3 && !(i & 1)) continue; int b = a + DK[i][0], z = y + DK[i][1]; while (b >= 0 && b < 8 && z >= 0 && z < 8) { int s = z * 8 + b; if (!free && col(p.b[s]) == c) break; add(f, s, false); if (!free && p.b[s]) break; b += DK[i][0]; z += DK[i][1]; } } }
  return n; }
static int legal(const Pos& p, uint16_t* o) { uint16_t t[512]; int n = gen(p, t), m = 0; for (int i = 0; i < n; i++) if (safe(p, t[i])) o[m++] = t[i]; return m; }
static inline int flip(int s) { return s ^ 56; }
// index in the network's 4352 outputs, from the mover's side
static inline int idx(uint16_t m, int persp) { int f = m & 63, t = m >> 6 & 63, q = m >> 12; if (persp) f ^= 56, t ^= 56; return q ? 4096 + ((f & 7) * 8 + (t & 7)) * 4 + q - 1 : f * 64 + t; }
static inline float hat(float x, float a, float b, float c) { return x <= a || x >= c ? 0.f : x < b ? (x - a) / (b - a) : (c - x) / (c - b); }
extern "C" {
int tcn(const char* s, int n, uint16_t* o) { static int8_t T[256]; static bool ok = false; if (!ok) { memset(T, -1, 256); const char* A = "abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789!?{~}(^)[_]@#$,./&-*++="; for (int i = 0; A[i]; i++) T[(uint8_t)A[i]] = i; ok = true; }
  for (int i = 0; i + 1 < n; i += 2) { int f = T[(uint8_t)s[i]], t = T[(uint8_t)s[i + 1]], q = 0; if (f < 0 || t < 0 || f > 63) return -1; if (t > 63) { static const int8_t P[4] = {1, 4, 2, 3}; int k = t - 64; q = P[std::min(3, k / 3)]; t = f + (f < 16 ? -8 : 8) + k % 3 - 1; } o[i / 2] = f | t << 6 | q << 12; }
  return n / 2; }
// check that every move is legal; returns the number of good plies
int check(const uint16_t* m, int n) { Pos p; start(p); uint16_t o[512]; for (int i = 0; i < n; i++) { if (col(p.b[m[i] & 63]) != p.stm) return i; int k = gen(p, o); bool hit = false; for (int j = 0; j < k && !hit; j++) hit = o[j] == m[i]; if (!hit || !safe(p, m[i])) return i; make(p, m[i]); } return n; }
// Lichess movetext with [%clkc centiseconds] → moves and clocks
int san(const char* s, uint16_t* mv, int32_t* clk) { Pos p; start(p); int n = 0; uint16_t o[512];
  while (*s) { while (*s == ' ' || *s == '\n') s++; if (!*s) break;
    if (*s == '{') { const char* c = strstr(s, "%clkc "); const char* e = strchr(s, '}'); if (!e) break; if (c && c < e && n) { int v = 0; for (c += 6; *c >= '0' && *c <= '9'; c++) v = v * 10 + *c - '0'; clk[n - 1] = v; } s = e + 1; continue; }
    if (*s >= '0' && *s <= '9') { while (*s && *s != ' ') s++; continue; } if (*s == '$' || *s == '*') { while (*s && *s != ' ') s++; continue; }
    const char* t = s; while (*s && *s != ' ') s++; int len = s - t; char w[16]; int l = 0; for (int i = 0; i < len && l < 15; i++) if (!strchr("+#!?x", t[i])) w[l++] = t[i]; w[l] = 0;
    int k = 1, ff = -1, fr = -1, to = -1, pr = 0; int r = p.stm ? 56 : 0; uint16_t m = 0; bool have = false;
    if (w[0] == 'O') { m = (r + 4) | (l > 3 ? r + 2 : r + 6) << 6; have = true; }
    else { int i = 0; const char* P = " PNBRQK"; if (w[0] >= 'A' && w[0] <= 'Z') { k = strchr(P, w[0]) - P; i = 1; } char* e = strchr(w, '='); if (e) { pr = e[1] == 'Q' ? 1 : e[1] == 'R' ? 2 : e[1] == 'B' ? 3 : 4; *e = 0; l = e - w; } if (l < 2) return -1; to = (w[l - 2] - 'a') + (w[l - 1] - '1') * 8; for (; i < l - 2; i++) { if (w[i] >= 'a' && w[i] <= 'h') ff = w[i] - 'a'; else if (w[i] >= '1' && w[i] <= '8') fr = w[i] - '1'; } }
    if (!have) { int c = gen(p, o); for (int j = 0; j < c; j++) { int f = o[j] & 63; if ((o[j] >> 6 & 63) != to || typ(p.b[f]) != k || (o[j] >> 12) != pr) continue; if (ff >= 0 && (f & 7) != ff) continue; if (fr >= 0 && (f >> 3) != fr) continue; if (!safe(p, o[j])) continue; m = o[j]; have = true; break; } if (!have) return -1; }
    clk[n] = -1; mv[n++] = m; make(p, m); if (n >= 600) break; }
  return n; }
// what the clock looked like: 40 numbers. own/opp seconds left before the move, last think times (−1 unknown)
void context(float own, float opp, float base, float inc, int ply, const float* to, const float* tp, int site, int mode, float* v) { int k = 0;
  static const float C[12] = {-2.5, -1, 0, 1, 2, 3, 4, 5, 6, 7.5, 9, 11}, O[7] = {-2, 0, 2, 4, 6, 8, 11}, Bc[7] = {2.5, 3.9, 4.9, 5.9, 7.5, 9.2, 11};
  float x = log2f(std::max(own, .1f)); x = std::min(std::max(x, -1.f), 9.f); for (int i = 1; i < 11; i++) v[k++] = hat(x, C[i - 1], C[i], C[i + 1]);
  x = log2f(std::max(opp, .1f)); x = std::min(std::max(x, 0.f), 8.f); for (int i = 1; i < 6; i++) v[k++] = hat(x, O[i - 1], O[i], O[i + 1]);
  v[k++] = own / base; v[k++] = opp / base; v[k++] = std::min(2.f, std::max(-2.f, (own - opp) / base * 2));
  x = log2f(base); x = std::min(std::max(x, 3.9f), 9.2f); for (int i = 1; i < 6; i++) v[k++] = hat(x, Bc[i - 1], Bc[i], Bc[i + 1]);
  v[k++] = inc / 10; v[k++] = inc > 0;
  for (int i = 0; i < 3; i++) { v[k++] = to[i] < 0 ? 0 : (logf(to[i] + .05f) + 1) / 2; v[k++] = to[i] >= 0 && to[i] <= .105f; }
  for (int i = 0; i < 2; i++) { v[k++] = tp[i] < 0 ? 0 : (logf(tp[i] + .05f) + 1) / 2; v[k++] = tp[i] >= 0 && tp[i] <= .105f; }
  v[k++] = std::min(ply, 100) / 100.f; v[k++] = 1 / (1 + ply / 10.f); v[k++] = site; v[k++] = mode; v[k++] = 1; }
// B samples → board inputs (B×64×96 bytes), mask of allowed moves (B×4352), context (B×40), target index, think time in seconds (−1 unknown), opponent's think time
// mode 0: the position before ply i. mode 1: the position one ply earlier (the opponent is to move), seen by the player who will answer: a premove
void sample(const uint16_t* mv, const int32_t* clk, const int64_t* off, const float* base, const float* inc, const uint8_t* site, const int64_t* gi, const int32_t* pl, const uint8_t* mode, int B, uint8_t* tok, uint8_t* mask, float* ctx, int64_t* y, float* spent, float* ospent) {
  memset(tok, 0, (size_t)B * 6144); memset(mask, 0, (size_t)B * 4352);
#pragma omp parallel for schedule(dynamic, 8)
  for (int j = 0; j < B; j++) { int64_t g = gi[j]; const uint16_t* m = mv + off[g]; const int32_t* c = clk + off[g]; int i = pl[j], pre = mode[j], at = i - pre, me = i & 1; Pos p; start(p); int8_t H[8][64]; int n = 0;
    for (int k = 0;; k++) { if (k >= at - 7) memcpy(H[n++], p.b, 64); if (k == at) break; make(p, m[k]); }
    for (int s = 0; s < 8; s++) { const int8_t* b = H[std::max(0, s - (8 - n))]; for (int q = 0; q < 64; q++) if (b[q]) { int hb = s >= 8 - n ? n - 8 + s : 0, tn = (me + n - 1 - hb) & 1, sq = tn ? q ^ 56 : q, ch = typ(b[q]) - 1 + (col(b[q]) == tn ? 0 : 6); tok[(size_t)j * 6144 + sq * 96 + s * 12 + ch] = 1; } }
    uint16_t o[512]; Pos r = p; if (pre) { r.stm = me; r.ep = -1; } int k = pre ? gen(r, o, true) : legal(r, o); for (int a = 0; a < k; a++) mask[(size_t)j * 4352 + idx(o[a], me)] = 1;
    y[j] = idx(m[i], me); mask[(size_t)j * 4352 + y[j]] = 1;
    float bs = base[g], ic = inc[g]; auto left = [&](int q) { return q < 0 ? bs : c[q] < 0 ? bs : c[q] / 100.f; }; auto used = [&](int q) { return q < 2 || c[q] < 0 || c[q - 2] < 0 ? -1.f : std::max(0.f, (c[q - 2] - c[q]) / 100.f + ic); };
    float to[3] = {used(i - 2), used(i - 4), used(i - 6)}, tp[2] = {pre ? used(i - 3) : used(i - 1), pre ? used(i - 5) : used(i - 3)};
    context(left(i - 2), pre ? left(i - 3) : left(i - 1), bs, ic, i, to, tp, site[g], pre, ctx + (size_t)j * 40); spent[j] = used(i); ospent[j] = used(i - 1); } }
void ctx1(float own, float opp, float base, float inc, int ply, const float* to, const float* tp, int site, int mode, float* v) { context(own, opp, base, inc, ply, to, tp, site, mode, v); }
}
