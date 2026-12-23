import json,glob,sys
from fitv import *; import leak; from leak import *; from feat import rows
def load(p):
    R=[];G=[];S=[]
    for f in sorted(glob.glob(f'sim_{p}_*.ndjson')):
        for l in open(f):
            try: g,e=json.loads(l)
            except Exception: continue
            if len(e[1])<6: continue
            R+= [(len(G),)+x for x in rows(g,e)]; G.append([g[0],g[1],g[2],g[7],g[5],g[6]])
    np.save('/tmp/S.npy',np.array(R,dtype=np.float32)); json.dump(G,open('/tmp/S.json','w')); return Data('/tmp/S.npy','/tmp/S.json')
D0=load('none'); B=base(D0)
for p in sys.argv[1:]:
    D=load(p); M,gs,_=leaks(D,B,'planted',up=0,target=1600); P,_,_=leaks(D,B,'plain',up=0,target=1600)
    z=np.array([1. if (g[4]=='win')==(g[1]=='planted') and 'win' in (g[4],g[5]) else .5 if 'win' not in (g[4],g[5]) else 0. for g in D.G]); T=M.sum(3).reshape(len(M),16).mean(0)-P.sum(3).reshape(len(P),16).mean(0); o=np.argsort(T)[:3]
    print(f'{p:16} games {len(z)}  real loss {100*(z.mean()-.5):6.1f}/100 ±{100*z.std()/len(z)**.5:.1f}   leak total {100*T.sum():6.1f}  biggest:',[(SIT[i//2],'clock' if i%2==0 else 'board',round(100*T[i],1)) for i in o])
