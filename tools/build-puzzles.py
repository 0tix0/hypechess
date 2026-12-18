# Hypechess — build the puzzle shards from the Lichess puzzle database (CC0, database.lichess.org).
# Keeps well-tested puzzles (rating deviation <= 80, popularity >= 85, 500+ plays), at most PER_BUCKET per
# 50-point rating bucket, and writes site/data/pz/r<rating>.json plus index.json (theme and opening names).
# Usage: python tools/build-puzzles.py lichess_db_puzzle.csv.zst
import sys, io, csv, json, random, collections, os, zstandard
PER_BUCKET = 4500
OUT = os.path.join(os.path.dirname(__file__), '..', 'site', 'data', 'pz')
random.seed(7)
buckets = collections.defaultdict(list); themes = {}; openings = {}
with open(sys.argv[1], 'rb') as f, zstandard.ZstdDecompressor().stream_reader(f) as r:
    rd = csv.reader(io.TextIOWrapper(r, encoding='utf-8')); next(rd)
    for row in rd:
        pid, fen, moves, rating, dev, pop, plays, th, url, op = row[:10]
        rating, dev, pop, plays = int(rating), int(dev), int(pop), int(plays)
        if dev > 80 or pop < 85 or plays < 500 or rating < 600 or rating >= 2900: continue
        b = buckets[rating // 50 * 50]
        item = (pid, fen, moves, rating, th, op.split(' ')[0] if op else '')
        # reservoir sample so every bucket is a fair random pick of good puzzles
        if len(b) < PER_BUCKET: b.append(item)
        else:
            j = random.randint(0, len(b)); j < PER_BUCKET and b.__setitem__(j, item)
os.makedirs(OUT, exist_ok=True)
for name in os.listdir(OUT): os.remove(os.path.join(OUT, name))
tid = lambda t: themes.setdefault(t, len(themes))
oid = lambda o: openings.setdefault(o, len(openings)) if o else -1
counts = {}
for k in sorted(buckets):
    rows = [[pid, fen, moves, rating, '.'.join(str(tid(t)) for t in th.split()), oid(op)] for pid, fen, moves, rating, th, op in buckets[k]]
    with open(os.path.join(OUT, f'r{k}.json'), 'w') as f: json.dump(rows, f, separators=(',', ':'))
    counts[k] = len(rows)
with open(os.path.join(OUT, 'index.json'), 'w') as f:
    json.dump({'themes': list(themes), 'openings': list(openings), 'buckets': counts, 'step': 50, 'source': 'Lichess puzzle database (CC0)'}, f, separators=(',', ':'))
print(sum(counts.values()), 'puzzles in', len(counts), 'files')
