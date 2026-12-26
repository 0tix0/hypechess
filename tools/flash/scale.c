// the real distance between league players, 200 points at a time: ./scale net games base
#include "roll.c"
#include <stdio.h>
#include <stdlib.h>
#include <math.h>
#include <time.h>
static int hows[8], ends; static double len;
static double match(float ra, float rb, float base, int n, double* us) { double w = 0; clock_t t0 = clock(); int done = 0; while (done < n) for (int side = 0; side < 2; side++) { Pos p; fresh(&p); for (int s = 0; s < 64; s++) S.on[s] = p.on[s]; S.stm = 0; S.cr = 15; S.ep = -1; S.half = 0; S.ply = 0; S.site = 0; S.last = S.mine = 0; S.cap = 0; S.base = base; S.inc = 0; S.left[0] = S.left[1] = base; for (int i = 0; i < 4; i++) S.t[i >> 1][i & 1] = -1; S.r[side] = ra; S.r[side ^ 1] = rb; a_level(side, ra); a_level(side ^ 1, rb); roll(32, 0, -1); for (int i = 0; i < 32; i++) { w += side ? 1 - O[i].res / 2. : O[i].res / 2.; hows[O[i].how]++; ends++; len += O[i].n; } done += 32; } if (us) *us = 1e6 * (clock() - t0) / CLOCKS_PER_SEC / done; return w / done; }
int main(int ac, char** av) { FILE* f = fopen(av[1], "rb"); if (!f || fread(&NETW, sizeof(Net), 1, f) != 1) return 1; fclose(f); a_seed(5, 9); int n = atoi(av[2]); float base = atof(av[3]); double g[20], tot = 0; int k = 0; g[0] = 0;
  for (int r = 400; r < 3400; r += 200) { memset(hows, 0, sizeof hows); ends = 0; len = 0; double us, s = match(r + 200, r, base, n, &us); double d = 400 * log10(s / (1 - s)); tot += d; g[++k] = tot; printf("%d v %d: %.1f%% = %+.0f  total %.0f  %.2f ms a game, %.0f moves | mate %d time %d resigned %d drawn %d long %d (%%)\n", r + 200, r, 100 * s, d, tot, us / 1000, len / ends / 2, 100 * hows[0] / ends, 100 * hows[1] / ends, 100 * hows[2] / ends, 100 * (hows[3] + hows[4] + hows[5] + hows[6]) / ends, 100 * hows[7] / ends); fflush(stdout); } }
