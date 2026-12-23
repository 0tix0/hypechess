# games → flat arrays: moves (uint16), clocks (centiseconds), and one row of facts per game
import ctypes, numpy as np, json, gzip, sys, zlib, time
L = ctypes.CDLL('/home/claude/eng/libhc.so'); P = lambda a: a.ctypes.data_as(ctypes.c_void_p)
RES = {'win': 1, 'checkmated': 0, 'timeout': 0, 'resigned': 0, 'lose': 0, 'abandoned': 0}; HOW = {'win': 0, 'checkmated': 1, 'timeout': 2, 'resigned': 3, 'abandoned': 4, 'agreed': 5, 'repetition': 6, 'stalemate': 7, 'insufficient': 8, '50move': 9, 'timevsinsufficient': 10}
def lines(path):
    d = zlib.decompressobj(31); buf = b''
    with open(path, 'rb') as f:
        while True:
            c = f.read(1 << 22)
            if not c: break
            while c:
                try: buf += d.decompress(c)
                except zlib.error: return
                if d.eof: c = d.unused_data; d = zlib.decompressobj(31)
                else: c = b''
            ls = buf.split(b'\n'); buf = ls.pop(); yield from ls
class Out:
    def __init__(s): s.mv, s.ck, s.off, s.names, s.rows, s.n = [], [], [0], {}, [], 0
    def id(s, n): return s.names.setdefault(n, len(s.names))
    def add(s, mv, ck, *row): s.mv.append(mv); s.ck.append(ck); s.n += len(mv); s.off.append(s.n); s.rows.append(row)
    def save(s, path):
        r = np.array(s.rows, dtype=np.float64); np.savez(path, mv=np.concatenate(s.mv), ck=np.concatenate(s.ck), off=np.array(s.off, np.int64), w=r[:, 0].astype(np.int32), b=r[:, 1].astype(np.int32), wr=r[:, 2].astype(np.float32), br=r[:, 3].astype(np.float32), res=r[:, 4].astype(np.float32), how=r[:, 5].astype(np.int8), end=r[:, 6], base=r[:, 7].astype(np.float32), inc=r[:, 8].astype(np.float32), site=r[:, 9].astype(np.uint8), names=np.array(sorted(s.names, key=s.names.get))); print(path, len(s.rows), 'games', s.n, 'plies', len(s.names), 'players')
def cc(src, dst):
    o = Out(); buf = np.zeros(700, np.uint16); bad = 0; seen = set()
    for l in lines(src):
        try: u, w, b, wr, br, wx, bx, end, tc, rated, t, c = json.loads(l)
        except Exception: bad += 1; continue
        if u in seen: continue
        seen.add(u); n = L.tcn(t.encode(), len(t), P(buf)) if len(t) < 1400 else -1
        if n < 8 or n != len(c): bad += 1; continue
        if len(o.rows) % 50 == 0 and L.check(P(buf), n) != n: bad += 1; continue
        base, inc = (tc.split('+') + ['0'])[:2]; how = HOW.get(bx if wx == 'win' else wx, 5); res = 1 if wx == 'win' else 0 if bx == 'win' else .5
        o.add(buf[:n].copy(), np.array(c, np.int32) * 10, o.id(w), o.id(b), wr, br, res, how, end, float(base), float(inc), 0)
    print('bad', bad); o.save(dst)
def li(srcs, dst, want=lambda b, i: True):
    import pyarrow.parquet as pq; o = Out(); buf = np.zeros(700, np.uint16); ck = np.zeros(700, np.int32); bad = 0
    for s in srcs:
        for bt in pq.ParquetFile(s).iter_batches(4000, columns=['White', 'Black', 'WhiteElo', 'BlackElo', 'Result', 'Termination', 'TimeControl', 'movetext', 'UTCDate']):
            d = bt.to_pydict()
            for w, b, wr, br, r, t, tc, m, dt in zip(d['White'], d['Black'], d['WhiteElo'], d['BlackElo'], d['Result'], d['Termination'], d['TimeControl'], d['movetext'], d['UTCDate']):
                try: base, inc = map(int, tc.split('+'))
                except Exception: continue
                if not want(base, inc) or not wr or not br: continue
                n = L.san(m.encode(), P(buf), P(ck))
                if n < 8 or (ck[:n] < 0).any(): bad += 1; continue
                o.add(buf[:n].copy(), ck[:n].copy(), o.id(w), o.id(b), wr, br, {'1-0': 1, '0-1': 0}.get(r, .5), 2 if t == 'Time forfeit' else 3, dt.toordinal(), base, inc, 1)
    print('bad', bad); o.save(dst)
if __name__ == '__main__':
    t = time.time()
    if sys.argv[1] == 'cc': cc('data/cc.ndjson.gz', sys.argv[2])
    else: li(['data/li2017-0.parquet', 'data/li2017-1.parquet'], sys.argv[2], lambda b, i: b + 40 * i < 180 or (b == 180 and i <= 2 and hash((b, i, time.time_ns())) % 4 == 0))
    print(round(time.time() - t), 's')
