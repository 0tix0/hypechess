# winning chances for the side to move, from the board and both clocks. small net, trained with plain numpy
import numpy as np, sys, json
def inp(cp,T,O,a,o,pa,po,Rm,Ro,ply,clock=True):
    w=2/(1+np.exp(-0.00368208*np.clip(cp,-3000,3000)))-1; z=np.zeros_like(w)
    c=[np.log(T+.3),np.log(O+.3),(T-O)/10,T/30,O/30] if clock else [z]*5
    return np.stack([w,np.tanh(cp/900),*c,a/31,o/31,pa/8,po/8,(Rm-Ro)/400,(Rm+Ro)/2000-1.5,np.minimum(ply,120)/80],1).astype(np.float32)
class Net:
    def __init__(s,sizes,seed=0):
        r=np.random.default_rng(seed); s.W=[(r.normal(size=(a,b))*np.sqrt(1/a)).astype(np.float32) for a,b in zip(sizes,sizes[1:])]; s.b=[np.zeros(b,np.float32) for b in sizes[1:]]
    def f(s,X):
        h=[X]
        for i,(W,b) in enumerate(zip(s.W,s.b)): z=h[-1]@W+b; h.append(np.tanh(z) if i<len(s.W)-1 else z)
        return h
    def p(s,X): return 1/(1+np.exp(-s.f((X-s.mu)/s.sd)[-1][:,0]))
    def fit(s,X,y,ep=14,bs=2048,lr=4e-3,seed=1):
        s.mu=X.mean(0); s.sd=X.std(0)+1e-6; X=(X-s.mu)/s.sd; r=np.random.default_rng(seed); P=s.W+s.b; m=[np.zeros_like(x) for x in P]; v=[np.zeros_like(x) for x in P]; t=0; n=len(X); S=ep*(n//bs)
        for e in range(ep):
            for I in np.array_split(r.permutation(n),max(1,n//bs)):
                h=s.f(X[I]); d=(1/(1+np.exp(-h[-1][:,0]))-y[I])[:,None]/len(I); gW=[];gb=[]
                for i in range(len(s.W)-1,-1,-1):
                    gW.append(h[i].T@d+1e-6*s.W[i]); gb.append(d.sum(0)); 
                    if i: d=(d@s.W[i].T)*(1-h[i]**2)
                g=gW[::-1]+gb[::-1]; t+=1; L=lr*.5*(1+np.cos(np.pi*min(1,t/S)))
                for k,x in enumerate(P): m[k]=.9*m[k]+.1*g[k]; v[k]=.999*v[k]+.001*g[k]**2; x-=(L*(m[k]/(1-.9**t))/(np.sqrt(v[k]/(1-.999**t))+1e-8)).astype(np.float32)
        return s
ll=lambda p,y:float(-np.mean(y*np.log(np.clip(p,1e-5,1))+(1-y)*np.log(np.clip(1-p,1e-5,1))))
if __name__=='__main__':
    X=np.load('X.npy'); g=X[:,0]; te=(g%5==0); y=X[:,14]
    import glob
    S=np.array([r for f in glob.glob('sp?.ndjson') for l in open(f) if l.endswith(']\n') for r in json.loads(l) if r[3] is not None],dtype=np.float32).reshape(-1,11); print('extra positions',len(S))
    ex=lambda c:inp(S[:,3],S[:,1],S[:,2],S[:,4],S[:,5],S[:,6],S[:,7],S[:,8],S[:,9],S[:,0],c)
    cols=lambda c:inp(X[:,6],X[:,3],X[:,4],X[:,8],X[:,9],X[:,10],X[:,11],X[:,12],X[:,13],X[:,1],c)
    for name,c in (('board only',False),('board + clocks',True)):
        A=cols(c); n=Net([A.shape[1],32,16,1]).fit(np.r_[A[~te],ex(c)],np.r_[y[~te],S[:,10]]); p=n.p(A[te]); yt=y[te]; T=X[te,3]
        print(name,'log loss',round(ll(p,yt),4),'| by own clock',[(lo,round(ll(p[(T>=lo)&(T<hi)],yt[(T>=lo)&(T<hi)]),3)) for lo,hi in ((0,2),(2,5),(5,10),(10,20),(20,31))])
    print('no model',round(ll(np.full(te.sum(),y[~te].mean()),y[te]),4))
    print('calibration (said, was, n):'); 
    for lo,hi in ((0,2),(2,5),(5,12),(12,31)):
        q=(T>=lo)&(T<hi); print(f'  clock {lo}-{hi}s',[(round(float(p[q&(p>=k/10)&(p<k/10+.1)].mean()),2),round(float(yt[q&(p>=k/10)&(p<k/10+.1)].mean()),2)) for k in range(10) if (q&(p>=k/10)&(p<k/10+.1)).sum()>150])
    import pickle; pickle.dump(n,open('V.pkl','wb'))
