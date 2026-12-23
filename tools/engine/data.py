import numpy as np, ctypes, threading, queue
L = ctypes.CDLL('/home/claude/eng/libhc.so'); P = lambda a: a.ctypes.data_as(ctypes.c_void_p)
TEST = ('bus', 'white_knight_chessing', 'hikaru', 'penguingm1')
class Games:
    def __init__(s, *paths):
        Z = [np.load(p) for p in paths]; s.mv = np.concatenate([z['mv'] for z in Z]); s.ck = np.concatenate([z['ck'] for z in Z]).astype(np.int32); o = [np.zeros(1, np.int64)]; n = 0
        for z in Z: o.append(z['off'][1:] + n); n += z['off'][-1]
        s.off = np.concatenate(o); names = {}; W, B = [], []
        for z in Z:
            pre = 'li:' if z['site'][0] else ''; m = np.array([names.setdefault(pre + x, len(names)) for x in z['names'].tolist()], np.int32); W.append(m[z['w']]); B.append(m[z['b']])
        s.w, s.b = np.concatenate(W), np.concatenate(B); s.names = names
        for k in ('wr', 'br', 'res', 'how', 'end', 'base', 'inc', 'site'): setattr(s, k, np.concatenate([z[k] for z in Z]))
        s.site = s.site.astype(np.uint8); s.len = np.diff(s.off)
    def batch(s, g, ply, mode):
        B = len(g); g = g.astype(np.int64); ply = ply.astype(np.int32); mode = mode.astype(np.uint8); tok = np.empty((B, 64, 96), np.uint8); mask = np.empty((B, 4352), np.uint8); ctx = np.empty((B, 40), np.float32); y = np.empty(B, np.int64); sp = np.empty(B, np.float32); os = np.empty(B, np.float32)
        L.sample(P(s.mv), P(s.ck), P(s.off), P(s.base), P(s.inc), P(s.site), P(g), P(ply), P(mode), B, P(tok), P(mask), P(ctx), P(y), P(sp), P(os))
        me = ply & 1; r = s.res[g]; res = np.where(me == 0, r, 1 - r); return dict(tok=tok, mask=mask, ctx=ctx, y=y, spent=sp, ospent=os, res=(res * 2).astype(np.int64), self=np.where(me == 0, s.wr[g], s.br[g]), opp=np.where(me == 0, s.br[g], s.wr[g]), who=np.where(me == 0, s.w[g], s.b[g]), ply=ply, base=s.base[g], mode=mode, site=s.site[g])
EDGE = np.array([.105, .205, .305, .405, .505, .605, .705, .805, .905, 1.005, 1.205, 1.405, 1.605, 1.805, 2.005, 2.505, 3.005, 3.505, 4.005, 5.005, 6.005, 7.005, 8.005, 10.005, 12.005, 15.005, 20.005, 25.005, 30.005, 40.005, 60.005], np.float32)  # 32 classes; class 0 = instant
def fmt(base): return np.digitize(base, [45, 150, 450])     # 0 hyperbullet, 1 bullet, 2 blitz, 3 rapid
def prefetch(f, n=6):
    q = queue.Queue(n)
    def run():
        while True: q.put(f())
    threading.Thread(target=run, daemon=True).start(); return q
