#!/usr/bin/env python3
"""Cut the puzzle database into small files, so a puzzle loads in one ~10 KB request (AGPL-3.0-or-later).
in : a folder with r<rating>.json ([[id, fen, moves, rating, themes, opening], ...]) and index.json
out: site/data/pz/c/<bucket>/<n>.json   every puzzle, 60 per file
     site/data/pz/t/<theme>/<band>.json up to 60 puzzles of one theme per 100 rating points (7th field: "bucket/n", its home file)
     site/data/pz/q/<tier>/<n>.json     quick ones for the bullet trainer (one or two moves to find)
     site/data/pz/map.json              how many files there are"""
import json, os, random, sys, shutil
src, out = sys.argv[1], sys.argv[2]; random.seed(5)
I = json.load(open(f'{src}/index.json')); TH = I['themes']; PER = 60
FOCUS = 'fork pin skewer hangingPiece mateIn1 mateIn2 mateIn3 backRankMate discoveredAttack doubleCheck deflection attraction sacrifice trappedPiece capturingDefender defensiveMove quietMove intermezzo promotion advancedPawn kingsideAttack exposedKing zugzwang endgame rookEndgame pawnEndgame opening middlegame smotheredMate xRayAttack clearance interference'.split()
QUICK = {'oneMove', 'mateIn1', 'hangingPiece', 'mateIn2', 'short'}
for d in 'ctq': shutil.rmtree(f'{out}/{d}', ignore_errors=True)
def put(p, x): os.makedirs(os.path.dirname(p), exist_ok=True); json.dump(x, open(p, 'w'), separators=(',', ':'))
m = {'themes': TH, 'openings': I['openings'], 'per': PER, 'c': {}, 't': {}, 'q': {}}; themed = {}; quick = {}
for k in sorted(I['buckets'], key=int):
    rows = json.load(open(f'{src}/r{k}.json')); random.shuffle(rows)
    n = max(1, round(len(rows) / PER)); m['c'][k] = n
    for i in range(n):
        part = rows[i::n]; put(f'{out}/c/{k}/{i}.json', part)
        for p in part:
            names = [TH[int(x)] for x in p[4].split('.') if x]; row = p + [f'{k}/{i}']
            for t in names:
                if t in FOCUS: themed.setdefault((t, p[3] // 100 * 100), []).append(row)
            if len(p[2].split()) <= 4 and QUICK & set(names) and 600 <= p[3] < 1650: quick.setdefault((p[3] - 600) // 150, []).append(p)
for (t, b), rows in themed.items():
    random.shuffle(rows); put(f'{out}/t/{t}/{b}.json', rows[:PER]); m['t'].setdefault(t, []).append(b)
for t in m['t']: m['t'][t].sort()
for q, rows in quick.items():
    random.shuffle(rows); n = min(12, len(rows) // 80); m['q'][q] = n
    for i in range(n): put(f'{out}/q/{q}/{i}.json', rows[i * 80:(i + 1) * 80])
json.dump(m, open(f'{out}/map.json', 'w'), separators=(',', ':'))
print({k: len(v) if k != 'per' else v for k, v in m.items()}, m['q'])
