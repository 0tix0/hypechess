# a few positions from each of many more games: more results to learn the winning chances from
import json, sys, random, chess
from ev import *
me,N,MAX=int(sys.argv[1]),int(sys.argv[2]),int(sys.argv[3]); ids=set(json.load(open('pick.json'))); sf=SF(); out=open(f'sp{me}.ndjson','w'); k=0; import collections
band=collections.Counter()
for l in open('games.ndjson'):
    g=json.loads(l)
    if g[0] in ids or int(g[0][:6],16)%2!=me: continue
    b0=min(13,max(3,(g[3]+g[4])//400)); 
    if band[b0]>=MAX/11: continue
    band[b0]+=1; r=random.Random(g[0]); m=tcn(g[8]); c=g[9]; n=min(len(m),len(c)); b=chess.Board(); z=1. if g[5]=='win' else 0. if g[6]=='win' else .5
    js=set(r.sample(range(n),min(8,n))); R=[]
    for j in range(n):
        if j in js:
            cp,_=sf.go(m[:j],N); w=j%2==0; P=lambda col:3*(chess.popcount(b.knights&b.occupied_co[col])+chess.popcount(b.bishops&b.occupied_co[col]))+5*chess.popcount(b.rooks&b.occupied_co[col])+9*chess.popcount(b.queens&b.occupied_co[col])
            pw=lambda col:chess.popcount(b.pawns&b.occupied_co[col])
            R.append([j,c[j-2] if j>1 else 30,c[j-1] if j>0 else 30,cp,P(w),P(not w),pw(w),pw(not w),g[3] if w else g[4],g[4] if w else g[3],z if w else 1-z])
        b.push(chess.Move.from_uci(m[j]))
    out.write(json.dumps(R)+'\n'); k+=1
    if k%500==0: out.flush(); print(k,flush=True)
print('done',k)
