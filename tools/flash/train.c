// trains flash.h's network on real games. ./train <steps in millions> <out> [from] [lr]
#include "flash.h"
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <math.h>
#include <pthread.h>
#include <fcntl.h>
#include <sys/mman.h>
#include <sys/stat.h>
#include <time.h>
#define TH 2
#define BS 64
static const u16* MV; static const float *CK, *FA; static const long long* OFF; static long NG; static Net *W, *V2; static volatile long done = 0; static long TOTAL; static float LR0 = 1e-3f;
static void* mapf(const char* f, size_t* n) { int d = open(f, O_RDONLY); struct stat s; fstat(d, &s); *n = s.st_size; return mmap(0, s.st_size, PROT_READ, MAP_PRIVATE | MAP_POPULATE, d, 0); }
typedef struct { u64 s; } Rng; INL u64 rn(Rng* r) { r->s ^= r->s << 13; r->s ^= r->s >> 7; r->s ^= r->s << 17; return r->s; } INL float rf(Rng* r) { return (rn(r) >> 40) / 16777216.f; }
typedef struct { Net g; u8 ti[IN], tm[MR]; u16 li[IN], lm[MR]; int ni, nm, n; double lp, lt, lv; long np, nt, hit, nv, vh; } Work;
typedef struct { int nm; u16 mr[256][16]; u8 mn[256]; Rows in; int y, tb, res; } Sample;  // res: 0 win, 1 draw, 2 loss for the side to move
// one sample: loss and, if g, its gradient
static void pass(const Net* w, Sample* s, Work* g, int learn) {
  float a[H1] __attribute__((aligned(64))), h[H1] __attribute__((aligned(64))), u[H2] __attribute__((aligned(64))), z[256], c[MR]; memcpy(a, w->w0, sizeof a);
  for (int i = 0; i < s->in.n; i++) { const float* r = w->w[s->in.r[i]]; float v = s->in.v[i]; for (int k = 0; k < H1; k++) a[k] += v * r[k]; }
  for (int k = 0; k < H1; k++) h[k] = a[k] > 0 ? a[k] : 0; memcpy(u, w->db, sizeof u); for (int i = 0; i < H1; i++) if (h[i] > 0) { const float* d = w->d[i]; float v = h[i]; for (int k = 0; k < H2; k++) u[k] += v * d[k]; } for (int k = 0; k < H2; k++) if (u[k] < 0) u[k] = 0;
  static __thread int stamp[MR], now = 0; static __thread float dot[MR]; now++; float mx = -1e9f;
  for (int j = 0; j < s->nm; j++) { float q = 0; for (int i = 0; i < s->mn[j]; i++) { int r = s->mr[j][i]; if (stamp[r] != now) { stamp[r] = now; const float* m = w->m[r]; float t = w->mb[r]; for (int k = 0; k < H2; k++) t += m[k] * u[k]; dot[r] = t; } q += dot[r]; } z[j] = q; if (q > mx) mx = q; }
  float sum = 0; int best = 0; for (int j = 0; j < s->nm; j++) { if (z[j] == mx) best = j; z[j] = expf(z[j] - mx); sum += z[j]; } for (int j = 0; j < s->nm; j++) z[j] /= sum; g->lp -= logf(z[s->y] + 1e-9f); g->np++; g->hit += best == s->y;
  float tl[TB], gt[TB]; int timed = s->tb >= 0; if (timed) { memcpy(tl, w->tb, sizeof tl); for (int i = 0; i < H2; i++) if (u[i] > 0) for (int k = 0; k < TB; k++) tl[k] += u[i] * w->t[i][k]; for (int i = 0; i < s->mn[s->y]; i++) { const float* r = w->tm[s->mr[s->y][i]]; for (int k = 0; k < TB; k++) tl[k] += r[k]; } float m2 = -1e9f, q = 0; for (int k = 0; k < TB; k++) if (tl[k] > m2) m2 = tl[k]; for (int k = 0; k < TB; k++) q += (tl[k] = expf(tl[k] - m2)); for (int k = 0; k < TB; k++) tl[k] /= q; g->lt -= logf(tl[s->tb] + 1e-9f); g->nt++; }
  float vl[3], gv[3]; memcpy(vl, w->vb, sizeof vl); for (int i = 0; i < H2; i++) for (int k = 0; k < 3; k++) vl[k] += u[i] * w->v[i][k]; { float m3 = fmaxf(vl[0], fmaxf(vl[1], vl[2])), q = 0; for (int k = 0; k < 3; k++) q += (vl[k] = expf(vl[k] - m3)); for (int k = 0; k < 3; k++) vl[k] /= q; g->lv -= logf(vl[s->res] + 1e-9f); g->nv++; if (s->res != 1) g->vh += (vl[0] > vl[2]) == (s->res == 0); }
  if (!learn) return; float du[H2] = {0}; Net* G = &g->g;
  { static __thread int used[1024], st2[MR], n2 = 0; int nu = 0; n2++; for (int j = 0; j < s->nm; j++) { float q = z[j] - (j == s->y); for (int i = 0; i < s->mn[j]; i++) { int r = s->mr[j][i]; if (st2[r] != n2) { st2[r] = n2; c[r] = 0; used[nu++] = r; } c[r] += q; } }
    for (int i = 0; i < nu; i++) { int r = used[i]; float q = c[r]; if (!g->tm[r]) { g->tm[r] = 1; g->lm[g->nm++] = r; } float* m = G->m[r]; const float* wm = w->m[r]; G->mb[r] += q; for (int k = 0; k < H2; k++) { m[k] += q * u[k]; du[k] += q * wm[k]; } } }
  if (timed) { for (int k = 0; k < TB; k++) { gt[k] = .35f * (tl[k] - (k == s->tb)); G->tb[k] += gt[k]; } for (int i = 0; i < H2; i++) if (u[i] > 0) { float q = 0; for (int k = 0; k < TB; k++) { G->t[i][k] += u[i] * gt[k]; q += w->t[i][k] * gt[k]; } du[i] += q; } for (int i = 0; i < s->mn[s->y]; i++) { float* r = G->tm[s->mr[s->y][i]]; for (int k = 0; k < TB; k++) r[k] += gt[k]; } }
  for (int k = 0; k < 3; k++) { gv[k] = .6f * (vl[k] - (k == s->res)); G->vb[k] += gv[k]; } for (int i = 0; i < H2; i++) if (u[i] > 0) for (int k = 0; k < 3; k++) { G->v[i][k] += u[i] * gv[k]; du[i] += w->v[i][k] * gv[k]; }
  for (int k = 0; k < H2; k++) { if (u[k] <= 0) du[k] = 0; G->db[k] += du[k]; } float da[H1]; for (int i = 0; i < H1; i++) { da[i] = 0; if (h[i] > 0) { float* d = G->d[i]; const float* wd = w->d[i]; float v = h[i], q = 0; for (int k = 0; k < H2; k++) { d[k] += v * du[k]; q += wd[k] * du[k]; } da[i] = q; } G->w0[i] += da[i]; }
  for (int i = 0; i < s->in.n; i++) { int r = s->in.r[i]; if (!g->ti[r]) { g->ti[r] = 1; g->li[g->ni++] = r; } float* d = G->w[r]; float v = s->in.v[i]; for (int k = 0; k < H1; k++) d[k] += v * da[k]; } g->n++;
}
INL void upd(float* w, float* v, float* g, int n, float lr, float inv) { for (int i = 0; i < n; i++) { float q = g[i] * inv; v[i] = .9985f * v[i] + .0015f * q * q; w[i] -= lr * q / (sqrtf(v[i]) + 1e-5f); g[i] = 0; } }
static void apply(Work* g, float lr) { Net *G = &g->g; float inv = 1.f / g->n; upd(W->w0, V2->w0, G->w0, H1, lr, inv); for (int i = 0; i < g->ni; i++) { int r = g->li[i]; upd(W->w[r], V2->w[r], G->w[r], H1, lr, inv); g->ti[r] = 0; } for (int i = 0; i < g->nm; i++) { int r = g->lm[i]; upd(W->m[r], V2->m[r], G->m[r], H2, lr, inv); upd(&W->mb[r], &V2->mb[r], &G->mb[r], 1, lr, inv); upd(W->tm[r], V2->tm[r], G->tm[r], TB, lr, inv); g->tm[r] = 0; }
  upd(W->d[0], V2->d[0], G->d[0], H1 * H2, lr, inv); upd(W->db, V2->db, G->db, H2, lr, inv); upd(W->t[0], V2->t[0], G->t[0], H2 * TB, lr, inv); upd(W->tb, V2->tb, G->tb, TB, lr, inv); upd(W->v[0], V2->v[0], G->v[0], H2 * 3, lr, inv); upd(W->vb, V2->vb, G->vb, 3, lr, inv); g->ni = g->nm = g->n = 0; }
// a game's positions, one after another. take(i): is this one wanted
typedef int (*Take)(void*, int); typedef void (*Use)(void*, Sample*, const Ctx*, int);
static void game(long g, Take take, Use use, void* me) {
  const u16* m = MV + OFF[g]; const float *c = CK + OFF[g], *f = FA + g * 8; int n = OFF[g + 1] - OFF[g]; Pos p; fresh(&p); float base = f[3], inc = f[4]; if (base < 5) return; u8 cap = 0;
#define LEFT(q) ((q) < 0 || c[q] < 0 ? base : c[q])
#define USED(q) ((q) < 2 || c[q] < 0 || c[(q) - 2] < 0 ? -1.f : fmaxf(0, c[(q) - 2] - c[q] + inc))
  for (int i = 0; i < n; i++) { if (take(me, i)) { Sample s; Ctx x = {LEFT(i - 2), LEFT(i - 1), base, inc, USED(i - 2), USED(i - 4), USED(i - 1), f[i & 1], f[(i & 1) ^ 1], i, f[5] > 0, i ? m[i - 1] : 0, i > 1 ? m[i - 2] : 0, cap}; u16 o[256]; int ck; s.nm = legal(&p, o, &ck); s.y = -1; for (int j = 0; j < s.nm; j++) if (o[j] == m[i]) s.y = j; if (s.y < 0) return;
      u8 st[64]; memset(st, 0, 64); inputs(&p, &x, &s.in, st, ck); int sq = -1, w = worst(&p, st, &sq); for (int j = 0; j < s.nm; j++) s.mn[j] = moverows(&p, &x, st, o[j], ck, w, sq, s.mr[j]); float us = USED(i); s.tb = us < 0 ? -1 : binof(us); float r = f[2]; if (i & 1) r = 1 - r; s.res = r > .9f ? 0 : r < .1f ? 2 : 1; use(me, &s, &x, i); }
    cap = p.on[m[i] >> 6 & 63] != 0; move_(&p, m[i]); } }
static int istest(long g) { return g % 64 == 5; }
typedef struct { Work* g; Rng r; long mine; } Tr;
static float lrnow(void) { double f = (double)done / TOTAL; float warm = f < .01 ? f / .01 : 1; return LR0 * warm * (.02f + .98f * .5f * (1 + cosf(3.14159f * f))); }
static int ttake(void* v, int i) { Tr* t = v; return rf(&t->r) < .3f; }
static void tuse(void* v, Sample* s, const Ctx* x, int i) { Tr* t = v; pass(W, s, t->g, 1); if (t->g->n == BS) { apply(t->g, lrnow()); __sync_fetch_and_add(&done, BS); } }
static void* train(void* v) { Tr* t = v; while (done < TOTAL) { long g = rn(&t->r) % NG; if (istest(g)) continue; game(g, ttake, tuse, t); } return 0; }
typedef struct { Work* g; Rng r; double by[8][4]; long bn[8]; } Te; static int etake(void* v, int i) { Te* t = v; return rf(&t->r) < .1f; }
static void euse(void* v, Sample* s, const Ctx* x, int i) { Te* t = v; Work* g = t->g; double a = g->lp, b = g->lt, c = g->lv; long h = g->hit; pass(W, s, g, 0); int k = x->base < 45 ? 0 : x->base < 150 ? 1 : x->base < 400 ? 2 : 3; if (x->own < 5) k += 4; t->by[k][0] += g->lp - a; t->by[k][1] += g->lt - b; t->by[k][2] += g->lv - c; t->by[k][3] += g->hit - h; t->bn[k]++; }
static void eval(const char* tag, int games) { Te* t = calloc(1, sizeof *t); t->g = calloc(1, sizeof(Work)); t->r.s = 77; for (long g = 5, k = 0; g < NG && k < games; g += 64 * 23, k++) game(g, etake, euse, t); Work* g = t->g; printf("%s  move %.4f (first guess %.1f%%)  time %.4f  result %.4f (%.1f%%)  n=%ld |", tag, g->lp / g->np, 100. * g->hit / g->np, g->lt / g->nt, g->lv / g->nv, 100. * g->vh / g->nv, g->np); const char* N[8] = {"30s", "1m", "3m", "10m", "30s<5", "1m<5", "3m<5", "10m<5"}; for (int k = 0; k < 8; k++) if (t->bn[k] > 50) printf(" %s %.0f%%/%.2f/%.3f", N[k], 100. * t->by[k][3] / t->bn[k], t->by[k][1] / t->bn[k], t->by[k][2] / t->bn[k]); printf("\n"); fflush(stdout); free(t->g); free(t); }
static void gauss(float* w, int n, float s, Rng* r) { for (int i = 0; i < n; i++) w[i] = s * sqrtf(-2 * logf(rf(r) + 1e-7f)) * cosf(6.2831853f * rf(r)); }
int main(int ac, char** av) { chess_init(); size_t n; MV = mapf("mv.u16", &n); CK = mapf("ck.f32", &n); FA = mapf("facts.f32", &n); OFF = mapf("off.i64", &n); NG = n / 8 - 1; TOTAL = atof(av[1]) * 1e6; W = aligned_alloc(64, sizeof(Net) + 64); V2 = aligned_alloc(64, sizeof(Net) + 64); Rng r = {88172645463325252ULL};
  for (size_t i = 0; i < sizeof(Net) / 4; i++) ((float*)V2)[i] = 1e-7f; memset(W, 0, sizeof(Net)); gauss(W->w[0], IN * H1, .04f, &r); for (int i = 0; i < H1; i++) W->w0[i] = .05f; gauss(W->d[0], H1 * H2, .07f, &r); for (int i = 0; i < H2; i++) W->db[i] = .05f; gauss(W->m[0], MR * H2, .03f, &r); gauss(W->t[0], H2 * TB, .01f, &r); gauss(W->v[0], H2 * 3, .01f, &r);
  if (ac > 3 && av[3][0] != '-') { FILE* f = fopen(av[3], "rb"); if (f && fread(W, sizeof(Net), 1, f)) printf("from %s\n", av[3]); if (f) fclose(f); } if (ac > 4) LR0 = atof(av[4]);
  pthread_t T[TH]; Tr t[TH]; struct timespec a, b; clock_gettime(CLOCK_MONOTONIC, &a); for (int i = 0; i < TH; i++) { t[i].g = aligned_alloc(64, sizeof(Work) + 64); memset(t[i].g, 0, sizeof(Work)); t[i].r.s = 1234567 + 7919 * (i + 1) + time(0); pthread_create(&T[i], 0, train, &t[i]); }
  long last = 0; double lp = 0, lt = 0, lv = 0; long np = 0, nt = 0; int k = 0; while (done < TOTAL) { struct timespec z = {30, 0}; nanosleep(&z, 0); clock_gettime(CLOCK_MONOTONIC, &b); double el = b.tv_sec - a.tv_sec; double p1 = 0, t1 = 0, v1 = 0; long n1 = 0, n2 = 0; for (int i = 0; i < TH; i++) { p1 += t[i].g->lp; t1 += t[i].g->lt; v1 += t[i].g->lv; n1 += t[i].g->np; n2 += t[i].g->nt; } printf("%.1fM  %.0fk/s  lr %.5f  move %.4f time %.4f result %.4f\n", done / 1e6, done / el / 1000, lrnow(), (p1 - lp) / (n1 - np), (t1 - lt) / (n2 - nt), (v1 - lv) / (n1 - np)); fflush(stdout); lp = p1; lt = t1; lv = v1; np = n1; nt = n2; if (++k % 10 == 0) { eval("  test", 900); FILE* f = fopen(av[2], "wb"); fwrite(W, sizeof(Net), 1, f); fclose(f); } last = done; } (void)last;
  for (int i = 0; i < TH; i++) pthread_join(T[i], 0); eval("final", 950); FILE* f = fopen(av[2], "wb"); fwrite(W, sizeof(Net), 1, f); fclose(f); }
