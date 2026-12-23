import json
from export import *
import feat
E={}
for f in glob.glob('busev?.ndjson') if 'glob' in globals() else __import__('glob').glob('busev?.ndjson'):
    for l in open(f):
        try: x=json.loads(l); E[x[0]]=x
        except Exception: pass
G=[json.loads(l) for l in open('bus.ndjson')]; G=sorted([g for g in G if g[0] in E],key=lambda g:g[7]); R=[(i,)+r for i,g in enumerate(G) for r in feat.rows(g,E[g[0]])]
np.save('/tmp/B.npy',np.array(R,dtype=np.float32)); json.dump([[g[0],g[1],g[2],g[7],g[5],g[6]] for g in G],open('/tmp/B.json','w'))
D0=Data(); B=base(D0); D=Data('/tmp/B.npy','/tmp/B.json'); J=json.load(open('/home/claude/hypechess/site/data/points.json')); bias=np.array(J['bias'])
rt=np.array([g[3] if g[1]=='bus' else g[4] for g in G]); n=len(G); q=n//4
print('games',n)
for a in range(4):   # his own history, always measured against the same yardstick (a 1900)
    M,gs,_=leaks(D,B,'bus',target=1900); M=M.sum(3).reshape(len(M),16)-bias; m=(gs//q==a); T=M[m].mean(0); o=np.argsort(T)[:4]; print('rating',int(rt[a*q:(a+1)*q].mean()),'total',round(100*T.sum(),1),[(SIT[i//2],'clock' if i%2==0 else 'board',round(100*T[i],1)) for i in o])
T=M[-300:]; m=T.mean(0); on=np.argsort(m)[:2]; print('now',[(SIT[i//2],i%2,round(100*m[i],1)) for i in np.argsort(m)[:6]],'premium of top two',round(100*m[on].sum(),1))
r=np.random.default_rng(1)
for cut in (0,.3,.5,.8):
    for N in (60,150,300):
        k=0
        for _ in range(3000):
            b=T[r.integers(0,len(T),200)][:,on].sum(1); a=T[r.integers(0,len(T),N)][:,on].sum(1)-cut*m[on].sum(); z=(a.mean()-b.mean())/np.sqrt(a.var()/N+b.var()/200); k+=z>1.64
        print(f'leak cut by {int(cut*100)}%, {N} games: says "working" {100*k/3000:.0f}%')
