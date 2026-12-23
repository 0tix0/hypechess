# chess.com public games, whole months of active bullet players, spread evenly over ratings (two requests at a time at most)
import json, re, time, random, collections, sys, threading, gzip, requests
random.seed(12); LIM = float(sys.argv[1]) * 60; OUT = gzip.open('data/cc.ndjson.gz', 'at', compresslevel=3); LOCK = threading.Lock(); T0 = time.time()
CLK = re.compile(r'%clk (\d+):(\d+):([\d.]+)'); KEEP = {'15', '20', '30', '60', '60+1', '120+1', '120', '180', '180+1', '180+2', '300', '300+2', '300+3', '300+5', '600', '600+5', '900+10'}
band = lambda r: max(2, min(16, r // 200))     # 400 … 3200+
Q = collections.defaultdict(list); Qh = collections.defaultdict(list); known = set(); hy = set(); done = {}; per = collections.Counter(); games = collections.Counter(); seen = set(); stat = collections.Counter()
def get(s, u):
    for k in range(5):
        try:
            r = s.get(u, timeout=60)
            if r.status_code == 200:
                try: return r.json()
                except Exception: time.sleep(4 * (k + 1)); continue
            if r.status_code == 429: time.sleep(10 * (k + 1)); continue
            return None
        except Exception: time.sleep(2)
def add(n, r, h=False):
    n = n.lower()
    if h and n not in hy: hy.add(n); known.add(n); Qh[band(r)].append(n)
    elif n not in known: known.add(n); Q[band(r)].append(n)
def month(s, u, ym):
    d = get(s, f'https://api.chess.com/pub/player/{u}/games/{ym}'); rows = []
    for g in (d or {}).get('games', []):
        tc = g.get('time_control')
        if tc not in KEEP or g.get('rules') != 'chess' or not g.get('tcn') or 'SetUp' in g.get('pgn', '') or len(g['tcn']) < 16: continue
        w, b = g['white'], g['black']; c = [round((int(x) * 3600 + int(y) * 60 + float(z)) * 10) for x, y, z in CLK.findall(g['pgn'])]
        if len(c) != len(g['tcn']) // 2: continue
        rows.append([g['uuid'], w['username'].lower(), b['username'].lower(), w['rating'], b['rating'], w['result'], b['result'], g['end_time'], tc, int(bool(g.get('rated'))), g['tcn'], c])
    return rows
def player(s, u):
    n = 0; r = 0; fast = 0
    for ym in ('2026/12', '2026/11', '2026/10'):
        rows = month(s, u, ym); new = []
        with LOCK:
            for x in rows:
                if x[1] != u and x[2] != u: continue
                if x[8] in ('15', '20', '30', '60', '60+1', '120+1'): fast += 1; r = x[3] if x[1] == u else x[4]
                h = x[8] in ('30', '15', '20')
                if h or random.random() < .1: add(x[2] if x[1] == u else x[1], x[4] if x[1] == u else x[3], h)
                if x[0] in seen: continue
                seen.add(x[0]); new.append(x); games[x[8]] += 1
            for x in new: OUT.write(json.dumps(x, separators=(',', ':')) + '\n')
        n += len(rows)
        if ym == '2026/12' and fast < 60: break      # not an active bullet player
    with LOCK:
        done[u] = n; stat['players'] += 1
        if fast >= 200: per[band(r)] += 1; stat['good'] += 1
def work():
    s = requests.Session(); s.headers.update({'User-Agent': 'hypechess.pro research (contact@hypechess.pro)', 'Accept-Encoding': 'gzip'})
    while time.time() - T0 < LIM:
        with LOCK:
            q = Qh if random.random() < .85 and any(Qh.values()) else Q; bs = [b for b in q if q[b]]
            if not bs: u = None
            else: b = min(bs, key=lambda b: per[b] + .1 * random.random()); u = q[b].pop(random.randrange(len(q[b])))
            if u in done: continue
            done[u] = 0
        if u is None: time.sleep(1); continue
        player(s, u)
s0 = requests.Session(); s0.headers['User-Agent'] = 'hypechess.pro research (contact@hypechess.pro)'
for x in get(s0, 'https://api.chess.com/pub/leaderboards')['live_bullet']: add(x['username'], x['score'])
for n_, r_ in json.load(open('data/seed30.json')).items(): add(n_, r_, True)
for u in ('bus', 'white_knight_chessing', 'hikaru', 'penguingm1'): known.add(u); player(s0, u)
T = [threading.Thread(target=work, daemon=True) for _ in range(2)]; [t.start() for t in T]
while time.time() - T0 < LIM + 60 and any(t.is_alive() for t in T): time.sleep(60); print(round((time.time() - T0) / 60), 'min', dict(stat), 'games', sum(games.values()), dict(games.most_common(6)), dict(sorted(per.items())), flush=True)
with LOCK: OUT.close()
print('done')
