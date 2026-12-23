import json,numpy as np
from fitv import *
from leak import *
def build():
    D=Data(); B=base(D); us=[u for u,c in __import__('collections').Counter(D.who).items() if c>1500]; TB={}; Z=[]
    for u in us:
        M=leaks(D,B,u)[0]
        if len(M)>=60: TB[u]=M.sum(3).reshape(len(M),16); Z.append(leaks(D,B,u,up=0)[0].sum(3).reshape(len(M),16).mean(0))
    bias=np.mean(Z,0); print('bias (own level, should be 0):',np.round(100*bias,1)); TB={u:T-bias for u,T in TB.items()}
    m=np.array([T.mean(0) for T in TB.values()]); vw=np.mean([T.var(0) for T in TB.values()],0); n=np.mean([len(T) for T in TB.values()]); vb=np.maximum(m.var(0)-vw/n,1e-7)
    f=lambda a:np.round(np.asarray(a,float),4).tolist()
    N=lambda x:dict(mu=f(x.mu),sd=f(x.sd),W=[f(w) for w in x.W],b=[f(w) for w in x.b])
    e=N(B); e['ym']=[float('%.6g'%v) for v in B.ym]; e['ys']=[float('%.6g'%v) for v in B.ys]
    json.dump(dict(ref=REF,v=N(D.n),e=e,times=json.load(open('tq.json')),bias=[float('%.4g'%x) for x in bias],prior=[[float('%.4g'%x) for x in r] for r in zip(m.mean(0),vb,vw)]),open('/home/claude/hypechess/site/data/points.json','w'),separators=(',',':'))
    print('players',len(TB)); 
    for i in range(16): print(SIT[i//2],'clock' if i%2==0 else 'board',round(m.mean(0)[i],4),'reliability at 100 games',round(vb[i]/(vb[i]+vw[i]/100),2))
    return D,B,TB
if __name__=='__main__': build()
