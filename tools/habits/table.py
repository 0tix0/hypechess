# habits.json: what a situation is worth in 30-second and 1-minute games, and what every habit costs players of each rating (per 100 games)
import numpy as np,json
R=np.arange(800,2801,100); out={'r':R.tolist(),'t':[0,.5,1,2,3,4,5,7,9,12,15,20,25,30]}
CAT={'into':[0],'hang':[1,2],'free':[3],'mated':[5],'open':[9],'long':[10],'won':[11],'quit':[8]}
for b in (30,60,180,300,600):
    a=np.fromfile(f'c{b}.bin',dtype=np.float32).reshape(-1,34); r=a[:,28]; V=np.fromfile(f'V{b}.bin',dtype=np.float32).reshape(25,14,14); H={}
    for k,ix in CAT.items():
        c=a[:,ix].sum(1); n=a[:,[14+i for i in ix]].sum(1); cost=[]; freq=[]
        for x in R:
            h=110 if len(r)>150000 else 170; w=np.exp(-.5*((r-x)/h)**2); w[np.abs(r-x)>3*h]=0; X=np.c_[np.ones(len(r)),(r-x)/100]; s=w>0; W=w[s][:,None]*X[s]; A=W.T@X[s]; cost.append(float(np.linalg.solve(A,W.T@c[s])[0])*100); freq.append(float(np.linalg.solve(A,W.T@n[s])[0]))
        # a habit gets no worse with rating by accident: smooth once more
        f=lambda v:[round(float(z),3) for z in np.convolve(np.r_[v[0],v,v[-1]],[.25,.5,.25],'valid')]
        H[k]={'c':f(cost),'n':f(freq)}
    out[str(b)]={'v':''.join('%02d'%min(99,max(0,round(100*x))) for x in V.ravel()),'h':H,'sd':{k:round(float(a[(r>1300)&(r<2100)][:,ix].sum(1).std()),3) for k,ix in CAT.items()}}
    print(b,{k:(H[k]['c'][4],H[k]['c'][9],H[k]['c'][13]) for k in H}, out[str(b)]['sd'])
json.dump(out,open('/home/claude/hypechess/site/data/habits.json','w'),separators=(',',':'))
