import numpy as np, json
G=np.arange(600,3000,200); mids=[]; out={'r':[int(x) for x in G]}
def smooth(v,w): # log-quadratic in rating, weighted
    x=(G-1600)/1000; X=np.c_[np.ones(len(x)),x,x*x]; W=np.sqrt(np.array(w)); c,*_=np.linalg.lstsq(X*W[:,None],np.log(v)*W,rcond=None); y=np.exp(X@c)
    for i in range(1,len(y)):
        if y[i]>y[i-1]*.997: y[i]=y[i-1]*.985 # always a little faster
    return y
for k,base in (('h',30),('b',60)):
    a=np.fromfile(k+'2.bin',dtype=np.float32).reshape(-1,64); b=np.fromfile(k+'.bin',dtype=np.float32).reshape(-1,64); r=a[:,56]; ok=abs(r-a[:,57])<150; R={}; W=[]
    N=['open','take','check','threat','free','end','quiet','won']
    raw={n:[] for n in N+['takeN','checkN','threatN','low','lowN','frz','hang']}; lowp=[]; pawn=[]
    for g in G:
        s=ok&(r>=g-100)&(r<g+100) if g<2800 else ok&(r>=2700); A=a[s].sum(0); B=b[s].sum(0); W.append(float(s.sum())**.5); m=A[41:49]/A[33:41]; pr=A[17:25]/A[1:9]; f=b[s]
        raw['open'].append(f[f[:,31]>0][:,31].mean())
        for i,n in enumerate(N[1:],1): raw[n].append(m[i])
        for i,n in ((1,'takeN'),(2,'checkN'),(3,'threatN')): raw[n].append((m[i]-.1*pr[i])/(1-pr[i]))
        p=B[43]/B[41]; lowp.append(p); raw['low'].append(B[42]/B[41]); raw['lowN'].append((B[42]/B[41]-.1*p)/(1-p)); raw['frz'].append(30*B[3]/B[1]); raw['hang'].append(30*B[14:17].sum()/B[11:14].sum())
    for n,v in raw.items(): R[n]=[round(float(x),3) for x in smooth(v,W)]
    R['lowP']=[round(float(x),3) for x in np.maximum.accumulate(lowp)]; R['pawn']=[round(float(x),2) for x in np.interp(G,[1100,1700,2600],[.47,.78,1.12] if base==30 else [1.76,2.28,2.74])]
    out[str(base)]=R; print(k,{n:(v[0],v[5],v[7],v[-1]) for n,v in R.items()})
json.dump(out,open('pace.json','w'),separators=(',',':')); print(len(json.dumps(out)))
