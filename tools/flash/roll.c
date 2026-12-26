// Hypechess — plays a position on, again and again, the way two people of these ratings with these clocks would (AGPL-3.0-or-later)
// clang --target=wasm32 -O3 -msimd128 -ffast-math → site/engine/flash-2.wasm. The page writes the position into S and reads the games from O.
#include "flash.h"
#ifdef __wasm__
#define API(n) __attribute__((export_name(n)))
void* memset(void* d, int c, unsigned long n) { u8* p = d; while (n--) *p++ = c; return d; }
void* memcpy(void* d, const void* s, unsigned long n) { u8* p = d; const u8* q = s; while (n--) *p++ = *q++; return d; }
#else
#define API(n)
#include <string.h>
#endif
#ifndef MAXP
#define MAXP 220
#endif
#define MAXG 64
static Net NETW __attribute__((aligned(64)));
// what the page writes: the board, whose move, both clocks and ratings, the last moves and think times
typedef struct { u8 on[64]; i32 stm, cr, ep, half, ply, site, last, mine, cap, last2, nkeys; float left[2], base, inc, r[2], t[2][2]; } Start;   // t[c][0]: the last think of colour c
typedef struct { i32 n, res, how; float left[2]; u16 mv[MAXP], cs[MAXP]; u8 w[MAXP]; } Game;   // res: 2 white wins, 1 draw, 0 black wins. cs: hundredths of a second for each move. w: white's chance after it, 0-250
static Start S; static Game O[MAXG]; static float PR_[256]; static u16 PM[256]; static float PT[256]; static float PV[4]; static struct { float heat, beta, gamma; int care, far; } LV[2] = {{1, 0, 0, 0, 0}, {1, 0, 0, 0, 0}}; /* how sure of itself a side is, and how far it looks */ static u64 seed_ = 88172645463325252ULL;
INL float rf(void) { seed_ ^= seed_ << 13; seed_ ^= seed_ >> 7; seed_ ^= seed_ << 17; return (seed_ >> 40) / 16777216.f; }
INL float exp_(float x) { if (x < -40) return 0; if (x > 40) x = 40; float t = x * 1.44269504f; int i = (int)(t < 0 ? t - 1 : t); float f = t - i; union { u32 i; float f; } u; u.i = (u32)(i + 127) << 23; return u.f * (1 + f * (.69314718f + f * (.24022651f + f * (.05550411f + f * (.00961813f + f * .00133336f))))); }
typedef struct { float u[H2]; int nm; u16 mv[256]; float z[256]; u8 st[64]; int chk, worst, wsq; } Mind;
// the network's thoughts about a position: u, and how likely each legal move is
static void think(const Pos* p, const Ctx* x, Mind* m) {
  static Rows in; float a[H1] __attribute__((aligned(16))); memset(m->st, 0, 64); m->nm = legal(p, m->mv, &m->chk); inputs(p, x, &in, m->st, m->chk); memcpy(a, NETW.w0, sizeof a);
  for (int i = 0; i < in.n; i++) { const float* r = NETW.w[in.r[i]]; float v = in.v[i]; if (v == 1) for (int k = 0; k < H1; k++) a[k] += r[k]; else for (int k = 0; k < H1; k++) a[k] += v * r[k]; }
  float* u = m->u; memcpy(u, NETW.db, sizeof m->u); for (int i = 0; i < H1; i++) if (a[i] > 0) { const float* d = NETW.d[i]; float v = a[i]; for (int k = 0; k < H2; k++) u[k] += v * d[k]; } for (int k = 0; k < H2; k++) u[k] = u[k] > 0 ? u[k] : 0;
}
static float LT[TB];
#include "mind.h"
#include "sight.h"
static int WR[256][16]; static u8 WN[256];
static void moves(const Pos* p, const Ctx* x, Mind* m) { const float* own = WHO[p->stm].bias; static int stamp[MR], now = 0; static float dot[MR]; now++; m->wsq = -1; m->worst = worst(p, m->st, &m->wsq); u16 r[16]; float mx = -1e9f;
  for (int j = 0; j < m->nm; j++) { int n = moverows(p, x, m->st, m->mv[j], m->chk, m->worst, m->wsq, r); float q = 0; WN[j] = n; for (int i = 0; i < n; i++) { int k = r[i]; WR[j][i] = k; if (stamp[k] != now) { stamp[k] = now; const float* w = NETW.m[k]; float t = 0; for (int h = 0; h < H2; h++) t += w[h] * m->u[h]; dot[k] = t + NETW.mb[k] + own[k]; } q += dot[k]; } q *= LV[p->stm].heat; m->z[j] = q; if (q > mx) mx = q; }
  float s = 0; for (int j = 0; j < m->nm; j++) s += (m->z[j] = exp_(m->z[j] - mx)); for (int j = 0; j < m->nm; j++) m->z[j] /= s; }
static void value(const Mind* m, float* v) { float q[3] = {NETW.vb[0], NETW.vb[1], NETW.vb[2]}; for (int i = 0; i < H2; i++) if (m->u[i] > 0) for (int k = 0; k < 3; k++) q[k] += m->u[i] * NETW.v[i][k]; float mx = q[0] > q[1] ? q[0] : q[1]; if (q[2] > mx) mx = q[2]; float s = 0; for (int k = 0; k < 3; k++) s += (v[k] = exp_(q[k] - mx)); for (int k = 0; k < 3; k++) v[k] /= s; }
static void timeodds(const Mind* m, int j, int c, float* o) { memcpy(o, NETW.tb, TB * 4); for (int i = 0; i < H2; i++) if (m->u[i] > 0) { const float* w = NETW.t[i]; float v = m->u[i]; for (int k = 0; k < TB; k++) o[k] += v * w[k]; } for (int i = 0; i < WN[j]; i++) { const float* w = NETW.tm[WR[j][i]]; for (int k = 0; k < TB; k++) o[k] += w[k]; } const float* t = WHO[c].tilt; float mx = -1e9f, s = 0; for (int k = 0; k < TB; k++) { o[k] += k ? t[1] * LT[k] + t[2] * LT[k] * LT[k] : t[0]; if (o[k] > mx) mx = o[k]; } for (int k = 0; k < TB; k++) s += (o[k] = exp_(o[k] - mx)); for (int k = 0; k < TB; k++) o[k] /= s; }
static float spend(const float* o) { float x = rf(); int b = 0; while (b < TB - 1 && x > o[b]) x -= o[b++]; if (!b) return .1f; float lo = EDGE[b - 1], hi = b < 31 ? EDGE[b] : 90; return lo + (hi - lo) * rf(); }
static void setup(Pos* p) { chess_init(); memset(p, 0, sizeof *p); for (int s = 0; s < 64; s++) if (S.on[s]) put(p, s, S.on[s]); p->stm = S.stm; p->cr = S.cr; p->ep = S.ep; p->half = S.half; p->key ^= ZC[S.cr]; if (S.stm) p->key ^= ZS; if (S.ep >= 0) p->key ^= ZE[S.ep & 7]; if (LT[1] == 0) for (int i = 1; i < TB; i++) LT[i] = log2_((EDGE[i - 1] + (i < 31 ? EDGE[i] : 90)) / 2) * .6931472f; }
static void ctx(Ctx* x, int c, const float* left, const float (*t)[2], int ply, u16 last, u16 mine, u8 cap) { x->own = left[c]; x->opp = left[c ^ 1]; x->base = S.base; x->inc = S.inc; x->t1 = t[c][0]; x->t2 = t[c][1]; x->o1 = t[c ^ 1][0]; x->rs = S.r[c]; x->ro = S.r[c ^ 1]; x->ply = ply; x->site = S.site; x->last = last; x->mine = mine; x->cap = cap; }
API("start") void* a_start(void) { return &S; } API("net") void* a_net(void) { return &NETW; } API("games") void* a_games(void) { return O; } API("sizeof_game") int a_sg(void) { return sizeof(Game); } API("sizeof_net") int a_sn(void) { return sizeof(Net); } API("moves") void* a_pm(void) { return PM; } API("odds") void* a_pr(void) { return PR_; } API("times") void* a_pt(void) { return PT; } API("value") void* a_pv(void) { return PV; }
API("heat") void a_heat(int c, float h, int care, float beta, int far, float gamma) { c &= 1; LV[c].heat = h; LV[c].care = care > 12 ? 12 : care; LV[c].beta = beta; LV[c].far = far > 4 ? 4 : far; LV[c].gamma = gamma; }
// playing a real game at this rating: stronger players waver less and look further. Without this everybody plays too much alike
INL float mix(float x, const float* a, const float* b, int n) { if (x <= a[0]) return b[0]; for (int i = 1; i < n; i++) if (x < a[i]) return b[i - 1] + (b[i] - b[i - 1]) * (x - a[i - 1]) / (a[i] - a[i - 1]); return b[n - 1]; }
API("level") void a_level(int c, float r) { static const float A[7] = {400, 1000, 1500, 2000, 2500, 2900, 3300}, HE[7] = {.7f, .85f, 1.05f, 1.35f, 1.65f, 1.9f, 2.1f}, BE[7] = {0, 0, 8, 16, 24, 28, 30}, GA[7] = {0, 0, .35f, .9f, 1.5f, 2, 2.4f}; static const float CA[7] = {0, 1, 5.5f, 9, 12, 12, 12}, FA[7] = {0, .15f, 1, 1.75f, 2, 2, 2}; int care = (int)(mix(r, A, CA, 7) + rf()), far = (int)(mix(r, A, FA, 7) + rf()); a_heat(c, mix(r, A, HE, 7), care == 1 ? 2 : care, mix(r, A, BE, 7), far, mix(r, A, GA, 7)); } API("seed") void a_seed(u32 a, u32 b) { seed_ = ((u64)a << 32 | b) * 0x9E3779B97F4A7C15ULL ^ 0x2545F4914F6CDD1DULL; if (!seed_) seed_ = 1; for (int i = 0; i < 8; i++) rf(); }
// a stronger player looks at the moves it likes most one move further: who stands better after them?
static void careful(const Pos* p, const Ctx* x, Mind* m, const float* left, const float (*t)[2]) {
  static Mind y; int c = p->stm, n = LV[c].care, top[12], k = 0; if (n > m->nm) n = m->nm; for (; k < n; k++) { int b = -1; for (int j = 0; j < m->nm; j++) { int in = 0; for (int i = 0; i < k; i++) in |= top[i] == j; if (!in && (b < 0 || m->z[j] > m->z[b])) b = j; } if (m->z[b] < .004f && k) break; top[k] = b; } if (k < 2) return;
  float s = 0, had = 0; for (int i = 0; i < k; i++) had += m->z[top[i]]; for (int i = 0; i < k; i++) { int j = top[i]; Pos q = *p; u16 mv = m->mv[j]; u8 cap = p->on[mv >> 6 & 63] != 0; move_(&q, mv); Ctx z = *x; z.own = left[c ^ 1]; z.opp = left[c]; z.t1 = t[c ^ 1][0]; z.t2 = t[c ^ 1][1]; z.o1 = -1; z.rs = x->ro; z.ro = x->rs; z.ply = x->ply + 1; z.last = mv; z.mine = x->last; z.cap = cap; think(&q, &z, &y); float me; if (!y.nm) me = y.chk ? 1.5f : .5f; else { float v[3]; value(&y, v); me = 1 - v[0] - .5f * v[1]; } m->z[j] *= exp_(LV[c].beta * (me - .5f)); s += m->z[j]; } for (int i = 0; i < k; i++) m->z[top[i]] *= had / s; }
static void sight(const Pos* p, Mind* m) { int c = p->stm, n = 12, top[12], k = 0, v[12], best = -2 * WON; if (n > m->nm) n = m->nm; for (; k < n; k++) { int b = -1; for (int j = 0; j < m->nm; j++) { int in = 0; for (int i = 0; i < k; i++) in |= top[i] == j; if (!in && (b < 0 || m->z[j] > m->z[b])) b = j; } if (m->z[b] < .002f && k) break; top[k] = b; } if (k < 2) return; NODES = 0;
  for (int i = 0; i < k; i++) { Pos q = *p; move_(&q, m->mv[top[i]]); int a = best - 9; if (a < -2 * WON) a = -2 * WON; v[i] = -ahead(&q, LV[c].far - 1, -2 * WON, -a, 1); if (v[i] > best) best = v[i]; } float s = 0, had = 0; for (int i = 0; i < k; i++) had += m->z[top[i]]; for (int i = 0; i < k; i++) { int d = best - v[i]; if (d > 9) d = 9; m->z[top[i]] *= exp_(-LV[c].gamma * d); s += m->z[top[i]]; } for (int i = 0; i < k; i++) m->z[top[i]] *= had / s; }
// what people like these two play here: PM moves, PR_ how likely, PT the middle think time of each; PV: win, draw, loss for the side to move
API("look") int look(void) { Pos p; setup(&p); Mind m; Ctx x; ctx(&x, p.stm, S.left, S.t, S.ply, S.last, S.mine, S.cap); think(&p, &x, &m); moves(&p, &x, &m); value(&m, PV); for (int j = 0; j < m.nm; j++) { PM[j] = m.mv[j]; PR_[j] = m.z[j]; float o[TB], s = 0; timeodds(&m, j, p.stm, o); int b = 0; while (b < 31 && (s += o[b]) < .5f) b++; PT[j] = b ? (EDGE[b - 1] + (b < 31 ? EDGE[b] : 90)) / 2 : .1f; } return m.nm; }
// n games from here. first: a move that is played whatever they think (0: none), and what it cost in seconds (below 0: as long as they would take)
API("roll") int roll(int n, int first, float cost) {
  if (n > MAXG) n = MAXG; Pos p0; setup(&p0); static u64 keys[MAXP + 4]; static Mind m; int total = 0;
  for (int g = 0; g < n; g++) { Pos p = p0; Game* G = &O[g]; float left[2] = {S.left[0], S.left[1]}, t[2][2] = {{S.t[0][0], S.t[0][1]}, {S.t[1][0], S.t[1][1]}}; u16 last = S.last, mine = S.mine; u8 cap = S.cap; int k = 0, low[2] = {0, 0}, cut = 0; G->res = -1; G->n = 0; keys[0] = p.key;
    while (G->res < 0) { int c = p.stm; Ctx x; ctx(&x, c, left, t, S.ply + k, last, mine, cap); think(&p, &x, &m); total++;
      if (!m.nm) { G->res = m.chk ? (c ? 2 : 0) : 1; G->how = m.chk ? 0 : 3; break; } if (poor(&p)) { G->res = 1; G->how = 6; break; } if (p.half >= 100) { G->res = 1; G->how = 5; break; } { int same = 0; for (int i = k - 4; i >= cut; i -= 2) if (keys[i] == p.key && ++same == 2) break; if (same == 2) { G->res = 1; G->how = 4; break; } }
      float v[3]; value(&m, v); float me = v[0] + .5f * v[1]; if (k) { float w = c ? 1 - me : me; G->w[k - 1] = (u8)(250 * w + .5f); } if (k >= MAXP - 1) { float q = rf(); G->res = q < v[0] ? (c ? 0 : 2) : q < v[0] + v[1] ? 1 : (c ? 2 : 0); G->how = 7; break; }
      if (me < .025f && k > 1) low[c]++; else low[c] = 0; if (low[c] >= 2 && left[c ^ 1] > 3 && rf() < .3f) { G->res = c ? 2 : 0; G->how = 2; break; }
      moves(&p, &x, &m); if (LV[c].care > 1) careful(&p, &x, &m, left, t); if (LV[c].far > 0) sight(&p, &m); int j = 0; if (!k && first) { while (j < m.nm - 1 && m.mv[j] != first) j++; } else { int b = WHO[c].known && S.ply + k < BOOKP ? book_pick(&WHO[c], p.key, m.mv, m.nm) : -1; if (b >= 0) j = b; else { float q = rf(); while (j < m.nm - 1 && q > m.z[j]) q -= m.z[j++]; } }
      float o[TB], s; timeodds(&m, j, c, o); s = !k && first && cost >= 0 ? cost : spend(o); if (s >= left[c]) { left[c] = 0; G->res = canmate(&p, c ^ 1) ? (c ? 2 : 0) : 1; G->how = 1; break; }
      left[c] += S.inc - s; t[c][1] = t[c][0]; t[c][0] = s; u16 mv = m.mv[j]; G->mv[k] = mv; int cs = (int)(s * 100 + .5f); G->cs[k] = cs > 65535 ? 65535 : cs; mine = last; cap = p.on[mv >> 6 & 63] != 0; last = mv; move_(&p, mv); k++; keys[k] = p.key; if (p.half == 0) cut = k; }
    G->n = k; G->left[0] = left[0]; G->left[1] = left[1]; if (k) G->w[k - 1] = G->res == 2 ? 250 : G->res == 1 ? 125 : 0; }
  return total; }
// the k moves people here think of first, each played on n times: PM the move, PR_ how likely it is, PT how often the side to move wins. cost: seconds the move takes
static float PS[32]; API("sights") void* a_ps(void) { return PS; }
API("choose") int choose(int k, int n, float cost, int far) { int m = look(), me = S.stm; if (k > m) k = m; for (int i = 0; i < k; i++) { int b = i; for (int j = i + 1; j < m; j++) if (PR_[j] > PR_[b]) b = j; u16 t = PM[i]; PM[i] = PM[b]; PM[b] = t; float q = PR_[i]; PR_[i] = PR_[b]; PR_[b] = q; }
  static float w[32]; if (k > 32) k = 32; for (int i = 0; i < k; i++) { float s = 0; int left = n; while (left > 0) { int g = left > MAXG ? MAXG : left; roll(g, PM[i], cost); for (int j = 0; j < g; j++) s += O[j].res / 2.f; left -= g; } s /= n; w[i] = me ? 1 - s : s; } for (int i = 0; i < k; i++) PT[i] = w[i]; if (far > 0) { Pos p; setup(&p); int best = -2 * WON, v[32]; NODES = 0; for (int i = 0; i < k; i++) { Pos q = p; move_(&q, PM[i]); v[i] = -ahead(&q, far - 1, -2 * WON, 2 * WON, 1); if (v[i] > best) best = v[i]; } for (int i = 0; i < k; i++) PS[i] = best - v[i]; } else for (int i = 0; i < k; i++) PS[i] = 0; return k; }
// a whole game from the first move between the two who sit at the board (person_sit, level)
API("game") int game(float rw, float rb, float base, float inc, int site) { Pos p; fresh(&p); memset(&S, 0, sizeof S); for (int s = 0; s < 64; s++) S.on[s] = p.on[s]; S.cr = 15; S.ep = -1; S.site = site; S.base = base; S.inc = inc; S.left[0] = S.left[1] = base; for (int i = 0; i < 4; i++) S.t[i >> 1][i & 1] = -1; S.r[0] = rw; S.r[1] = rb; a_level(0, rw); a_level(1, rb); roll(1, 0, -1); a_heat(0, 1, 0, 0, 0, 0); a_heat(1, 1, 0, 0, 0, 0); return O[0].n; }
// one move of somebody who plays a real game: PM[0], and PT[0] the seconds it takes. Asked for the position in S
API("play") int play(void) { Pos p; setup(&p); int c = p.stm; static Mind m; Ctx x; ctx(&x, c, S.left, S.t, S.ply, S.last, S.mine, S.cap); a_level(c, S.r[c]); think(&p, &x, &m); if (!m.nm) return 0; value(&m, PV); moves(&p, &x, &m); if (LV[c].care > 1) careful(&p, &x, &m, S.left, S.t); if (LV[c].far > 0) sight(&p, &m); int j = 0, b = WHO[c].known && S.ply < BOOKP ? book_pick(&WHO[c], p.key, m.mv, m.nm) : -1; if (b >= 0) j = b; else { float q = rf(); while (j < m.nm - 1 && q > m.z[j]) q -= m.z[j++]; } float o[TB]; timeodds(&m, j, c, o); PM[0] = m.mv[j]; PT[0] = spend(o); a_heat(c, 1, 0, 0, 0, 0); return 1; }
