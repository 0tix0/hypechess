# how long real players think, by strength, situation and clock (nine steps from fast to slow)
import numpy as np, json
from fitv import *
from leak import Data
D=Data(); X=D.X; R=X[:,12]; k=D.k; T=X[:,3]; tau=X[:,5]; cb=np.select([T>20,T>12,T>6,T>2.5],[0,1,2,3],4); Q=[.04,.12,.25,.4,.5,.6,.75,.88,.96]; out=[]
for lo,hi in ((0,1200),(1200,1600),(1600,2000),(2000,9999)):
    B=[]
    for s in range(8):
        A=[]
        for c in range(5):
            m=(R>=lo)&(R<hi)&(k==s)&(cb==c)
            if m.sum()<40: m=(k==s)&(cb==c)
            if m.sum()<40: m=(cb==c)
            A.append([round(float(x),2) for x in np.quantile(tau[m],Q)])
        B.append(A)
    out.append(B)
json.dump(out,open('tq.json','w'),separators=(',',':'))
r=np.random.default_rng(1); TT=[]
for s in range(8):
    A=[]
    for c in range(5):
        m=(R>=1400)&(R<1800)&(k==s)&(cb==c); m=m if m.sum()>60 else (k==s)&(cb==c); m=m if m.sum()>60 else cb==c; A.append([round(float(x),1) for x in r.choice(tau[m],300)])
    TT.append(A)
json.dump(TT,open('times.json','w')); print([[a[4] for a in b] for b in out[1]])
