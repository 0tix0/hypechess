import json,collections,random,sys
random.seed(5); G=[json.loads(l) for l in open('games.ndjson')]; by=collections.defaultdict(list)
for g in G: by[g[1]].append(g); by[g[2]].append(g)
import statistics as st
P={}
for u,L in by.items():
    if len(L)>=100: L.sort(key=lambda g:-g[7]); L=L[:100]; P[u]=(st.mean(g[3] if g[1]==u else g[4] for g in L),L)
bands=collections.defaultdict(list)
for u,(r,L) in P.items(): bands[min(12,max(3,int(r//200)))].append(u)
per=int(sys.argv[1]); sel=[]
for b in sorted(bands): random.shuffle(bands[b]); old=set(json.load(open('players0.json'))); s=sorted(bands[b],key=lambda u:(u not in old,u))[:per]; sel+=s; print(b*200,len(bands[b]),end=' | ')
if 'bus' in P and 'bus' not in sel: sel.append('bus')
ids={g[0] for u in sel for g in P[u][1]}; json.dump(sorted(ids),open('pick.json','w')); json.dump({u:P[u][0] for u in sel},open('players.json','w')); print('\nplayers',len(sel),'games',len(ids))
