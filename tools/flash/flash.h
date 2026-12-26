// Hypechess — a small network that knows how people play: which move, how long they think, who wins (AGPL-3.0-or-later)
// Trained by us on 1.4 million real games with both ratings and both clocks (tools/flash). It is tiny on purpose: about 30 microseconds a move,
// so a game can be played on from any position a thousand times on a phone.
#pragma once
#include "chess.h"
#define H1 384
#define H2 128
#define TB 32                                    // think-time steps
enum { R_ST = 768, R_LT = R_ST + 2304, R_LF = R_LT + 64, R_LC = R_LF + 64, R_MT = R_LC + 64, R_CR = R_MT + 64, R_CK = R_CR + 4, R_CTX = R_CK + 1, C_RS = R_CTX, C_RO = C_RS + 10, C_RD = C_RO + 10, C_OWN = C_RD + 7, C_OPP = C_OWN + 13, C_RAT = C_OPP + 13, C_BASE = C_RAT + 7, C_INC = C_BASE + 7, C_O1 = C_INC + 1, C_T1 = C_O1 + 9, C_T2 = C_T1 + 9, C_PLY = C_T2 + 9, C_SITE = C_PLY + 9, C_MAT = C_SITE + 1, IN = C_MAT + 9 };
enum { M_F = 0, M_T = 384, M_CAP = 768, M_HANG = M_CAP + 15, M_CHK = M_HANG + 7, M_MATE = M_CHK + 2, M_RUN = M_MATE + 1, M_RECAP = M_RUN + 8, M_EP = M_RECAP + 1, M_CAS = M_EP + 1, M_PRO = M_CAS + 2, M_THR = M_PRO + 4, M_BACK = M_THR + 6, M_SAME = M_BACK + 1, M_LEFT = M_SAME + 1, M_EVA = M_LEFT + 5, M_DIST = M_EVA + 3, MR = M_DIST + 7 };
typedef struct { float own, opp, base, inc, t1, t2, o1, rs, ro; int ply, site; u16 last, mine; u8 cap; } Ctx;   // seconds; t1, t2: your last two thinks, o1: theirs (-1: unknown); last: their move, mine: yours (0: none)
typedef struct { int n; u16 r[128]; float v[128]; } Rows;
typedef struct { float w0[H1], w[IN][H1], d[H1][H2], db[H2], m[MR][H2], mb[MR], t[H2][TB], tb[TB], tm[MR][TB], v[H2][3], vb[3]; } Net;
INL float log2_(float x) { union { float f; u32 i; } u = {x}; float e = (float)((int)(u.i >> 23) - 127); u.i = (u.i & 0x7fffff) | 0x3f800000; float m = u.f; return e + (-1.7417939f + (2.8212026f + (-1.4699568f + (0.44717955f - 0.056570851f * m) * m) * m) * m); }
INL void hat(Rows* o, int at, const float* c, int n, float x) { if (x <= c[0]) { o->r[o->n] = at; o->v[o->n++] = 1; return; } for (int i = 1; i < n; i++) if (x < c[i]) { float f = (x - c[i - 1]) / (c[i] - c[i - 1]); o->r[o->n] = at + i - 1; o->v[o->n++] = 1 - f; o->r[o->n] = at + i; o->v[o->n++] = f; return; } o->r[o->n] = at + n - 1; o->v[o->n++] = 1; }
INL void one(Rows* o, int r) { o->r[o->n] = r; o->v[o->n++] = 1; }
static const float KR_[10] = {400, 700, 1000, 1300, 1600, 1900, 2200, 2500, 2800, 3100}, KD_[7] = {-600, -300, -100, 0, 100, 300, 600}, KC_[13] = {-2, -1, 0, 1, 1.58f, 2.32f, 3, 3.8f, 4.64f, 5.49f, 6.49f, 7.49f, 8.64f}, KQ_[7] = {-3, -1.5f, -.5f, 0, .5f, 1.5f, 3}, KB_[7] = {3.9f, 4.9f, 5.9f, 6.9f, 7.49f, 8.23f, 9.23f}, KT_[8] = {-3.3f, -1.7f, -.5f, .58f, 1.58f, 2.8f, 3.9f, 5.3f}, KP_[9] = {0, 6, 12, 20, 30, 44, 60, 90, 140}, KM_[9] = {-12, -6, -3, -1, 0, 1, 3, 6, 12};
// every piece: 0 not attacked, 1 attacked and covered, 2 attacked and not covered, 3 attacked by something cheaper
static void inputs(const Pos* p, const Ctx* x, Rows* o, u8* st, int chk) {
  o->n = 0; int c = p->stm, fl = c ? 56 : 0, mat = 0; u64 occ = occ_(p), all = occ; static const int CH[7] = {0, 1, 1, 2, 3, 4, 0};
  while (all) { int s = lsb(all); all &= all - 1; int pc = p->on[s] - 1, ty = pc % 6, col = pc > 5, own = col == c, ix = ((own ? 0 : 6) + ty) * 64 + (s ^ fl); one(o, ix); if (ty < K) mat += own ? VAL[ty] : -VAL[ty]; u64 h = hits(p, s, occ), a = h & p->c[col ^ 1]; int q = 0;
    if (a && ty < K) { q = (h & p->c[col]) ? 1 : 2; if (ty > P) { u64 ch = p->t[P]; if (ty >= R) ch |= p->t[N] | p->t[B]; if (ty == Q) ch |= p->t[R]; if (a & ch) q = 3; } one(o, R_ST + ix * 3 + q - 1); } st[s] = q; }
  (void)CH; if (x->last) { one(o, R_LT + ((x->last >> 6 & 63) ^ fl)); one(o, R_LF + ((x->last & 63) ^ fl)); if (x->cap) one(o, R_LC + ((x->last >> 6 & 63) ^ fl)); } if (x->mine) one(o, R_MT + ((x->mine >> 6 & 63) ^ fl));
  int cr = c ? (p->cr >> 2 | p->cr << 2) & 15 : p->cr; for (int i = 0; i < 4; i++) if (cr >> i & 1) one(o, R_CR + i); if (chk) one(o, R_CK);
  hat(o, C_RS, KR_, 10, x->rs); hat(o, C_RO, KR_, 10, x->ro); hat(o, C_RD, KD_, 7, x->rs - x->ro); float a = log2_(x->own < .05f ? .05f : x->own), b = log2_(x->opp < .05f ? .05f : x->opp); hat(o, C_OWN, KC_, 13, a); hat(o, C_OPP, KC_, 13, b); hat(o, C_RAT, KQ_, 7, a - b); hat(o, C_BASE, KB_, 7, log2_(x->base)); if (x->inc > 0) one(o, C_INC);
  if (x->o1 < 0) one(o, C_O1 + 8); else hat(o, C_O1, KT_, 8, log2_(x->o1 + .001f)); if (x->t1 < 0) one(o, C_T1 + 8); else hat(o, C_T1, KT_, 8, log2_(x->t1 + .001f)); if (x->t2 < 0) one(o, C_T2 + 8); else hat(o, C_T2, KT_, 8, log2_(x->t2 + .001f));
  hat(o, C_PLY, KP_, 9, x->ply); if (x->site) one(o, C_SITE); hat(o, C_MAT, KM_, 9, mat);
}
// what there is to say about one move. left: the biggest of your pieces that stands badly (type + 1, and its square)
static int moverows(const Pos* p, const Ctx* x, const u8* st, u16 m, int chk, int left, int leftsq, u16* o) {
  int n = 0, c = p->stm, fl = c ? 56 : 0, f = m & 63, t = m >> 6 & 63, ty = (p->on[f] - 1) % 6, pr = m >> 12, now = pr ? PROMO[pr] : ty; u64 occ = occ_(p), us = p->c[c], them = p->c[c ^ 1], oc2 = (occ & ~BIT(f)) | BIT(t); int ep = ty == P && t == p->ep && (f & 7) != (t & 7); if (ep) oc2 &= ~BIT(c ? t + 8 : t - 8);
  o[n++] = M_F + ty * 64 + (f ^ fl); o[n++] = M_T + ty * 64 + (t ^ fl); int cap = p->on[t] ? (p->on[t] - 1) % 6 : ep ? P : -1, s = 0; u64 at = hits(p, t, occ & ~BIT(f)) & them; if (cap >= 0 || at || pr) s = see(p, m);
  if (cap >= 0) o[n++] = M_CAP + cap * 3 + (s < 0 ? 0 : s ? 2 : 1); else if (s < 0) o[n++] = M_HANG + ty; else if (at) o[n++] = M_HANG + 6;
  int k2 = kingsq(p, c ^ 1); u64 mine = us & ~BIT(f), dir = from_(now, c, t, oc2), g = (dir & BIT(k2)) | (rook(k2, oc2) & mine & (p->t[R] | p->t[Q])) | (bish(k2, oc2) & mine & (p->t[B] | p->t[Q]));
  if (g) { o[n++] = M_CHK + (s < 0); Pos q = *p; move_(&q, m); u16 z[256]; int ck; if (!legal(&q, z, &ck)) o[n++] = M_MATE; }
  o[n++] = M_RUN + st[f] * 2 + (s < 0); if (cap >= 0 && x->last && t == (x->last >> 6 & 63)) o[n++] = M_RECAP; if (ep) o[n++] = M_EP; if (ty == K && (t - f == 2 || f - t == 2)) o[n++] = M_CAS + (t < f); if (pr) o[n++] = M_PRO + pr - 1;
  if (s >= 0) { u64 v = dir & them & ~p->t[K]; int best = -1; while (v) { int q = lsb(v); v &= v - 1; int w = (p->on[q] - 1) % 6; if (w > best && (VAL[w] > VAL[now] || !(hits(p, q, oc2) & them))) best = w; } if (best >= 0) o[n++] = M_THR + best; }
  if (x->mine) { int mf = x->mine & 63, mt = x->mine >> 6 & 63; if (f == mt) { o[n++] = M_SAME; if (t == mf) o[n++] = M_BACK; } }
  if (left && leftsq != f) o[n++] = M_LEFT + left - 1; if (chk) o[n++] = M_EVA + (ty == K ? 0 : cap >= 0 ? 1 : 2);
  int dx = (f & 7) - (t & 7), dy = (f >> 3) - (t >> 3); dx = dx < 0 ? -dx : dx; dy = dy < 0 ? -dy : dy; o[n++] = M_DIST + (dx > dy ? dx : dy) - 1; return n;
}
INL int worst(const Pos* p, const u8* st, int* sq) { int c = p->stm, b = 0; u64 u = p->c[c] & ~p->t[K]; while (u) { int s = lsb(u); u &= u - 1; if (st[s] >= 2) { int t = (p->on[s] - 1) % 6 + 1; if (t > b) { b = t; *sq = s; } } } return b; }
static const float EDGE[31] = {.105f, .205f, .305f, .405f, .505f, .605f, .705f, .805f, .905f, 1.005f, 1.205f, 1.405f, 1.605f, 1.805f, 2.005f, 2.505f, 3.005f, 3.505f, 4.005f, 5.005f, 6.005f, 7.005f, 8.005f, 10.005f, 12.005f, 15.005f, 20.005f, 25.005f, 30.005f, 40.005f, 60.005f};
INL int binof(float s) { int i = 0; while (i < 31 && s > EDGE[i]) i++; return i; }
