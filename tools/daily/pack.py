# Hypechess — picks the games of "Find the traitor" and puts them in the order of the calendar (AGPL-3.0-or-later)
# usage: pack.py games.jsonl site/data/daily.json · once published, a day never changes: days already in the file stay where they are
import json, sys, os, random
src, out = sys.argv[1:3]; KEEP = int(sys.argv[3]) if len(sys.argv) > 3 else 0; R = random.Random(7); A = [json.loads(l) for l in open(src)]
def small(p): return {'f': p['fen'], 'm': p['m'], 'c': p['me'], 't': p['k'] + p['t'], 'b': [{'n': q['n'], 'a': q['a'], 'z': q['b'], 'x': q['best'], **{k: v for k, v in q['why'].items()}} for q in p['bad']]}
def good(p): # the harm can be seen on the board: something is really lost, and it is not over at once
    v = [q['why']['k'] for q in p['bad']]; return sum(k in ('guard', 'open', 'lets', 'mate') for k in v) >= 1 and p['bad'][0]['loss'] >= 120 and len(p['m'].split()) >= 11
G = [p for p in A if good(p)]; seen = set(); G = [p for p in G if not (p['fen'] in seen or seen.add(p['fen']))]; G.sort(key=lambda p: p['hard']); print(len(A), 'games,', len(G), 'good, hard', G[0]['hard'], 'to', G[-1]['hard'])
old = json.load(open(out)) if os.path.exists(out) else {'days': [], 'more': []}; days = old['days'][:KEEP]; used = {d['f'] for d in days}; G = [p for p in G if p['fen'] not in used]
nd = min(int(len(G) * .62), 400 - len(days)); D = G[:]; R.shuffle(D); D = sorted(D[:nd], key=lambda p: p['hard']); M = [p for p in G if p not in D]
# Monday is the easiest, Sunday the hardest; two days in a row never have the same kind of traitor
import datetime as dt; first = dt.date(2026, 12, 26); wk = [[] for _ in range(7)]
for i, p in enumerate(D): wk[min(6, i * 7 // max(1, len(D)))].append(p)
for w in wk: R.shuffle(w)
while any(wk):
    d = first + dt.timedelta(days=len(days)); w = d.weekday() if len(days) > 1 else 0
    for k in [w, w - 1, w + 1, w - 2, w + 2, *range(7)]:
        if 0 <= k < 7 and wk[k]:
            j = next((j for j, p in enumerate(wk[k]) if not days or p['k'] != days[-1]['t'][0]), 0); days.append(small(wk[k].pop(j))); break
json.dump({'days': days, 'more': [small(p) for p in M]}, open(out, 'w'), separators=(',', ':')); print(len(days), 'days,', len(M), 'more,', os.path.getsize(out), 'bytes')
