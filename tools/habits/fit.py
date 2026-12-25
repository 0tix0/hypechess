import numpy as np,sys
from sklearn.ensemble import HistGradientBoostingRegressor
TG=np.array([0,.5,1,2,3,4,5,7,9,12,15,20,25,30]); 
for base in [int(x) for x in sys.argv[1:]] or (30,60):
    a=np.fromfile(f'st{base}.bin',dtype=np.float32).reshape(-1,7); a=a[(np.abs(a[:,3])<=250)&(a[:,6]>=900)]; rng=np.random.default_rng(1); a=a[rng.permutation(len(a))[:2600000]]
    X=np.c_[np.clip(a[:,0],-12,12),a[:,1]*30/base,a[:,2]*30/base,a[:,3],a[:,6]]; y=a[:,4]; n=len(a)*9//10
    m=HistGradientBoostingRegressor(max_iter=220,learning_rate=.12,max_leaf_nodes=48,min_samples_leaf=600 if len(a)>1e6 else 250,monotonic_cst=[1,1,-1,1,0],l2_regularization=2.).fit(X[:n],y[:n]); p=m.predict(X[n:]); q=y[n:].mean()
    print(base,len(a),'brier',round(float(((p-y[n:])**2).mean()),4),'of',round(float(((q-y[n:])**2).mean()),4))
    for r in (1400,1800,2200):
        M,T,O=np.meshgrid(np.arange(-12,13),TG,TG,indexing='ij'); P=m.predict(np.c_[M.ravel(),T.ravel(),O.ravel(),np.zeros(M.size),np.full(M.size,r)]).reshape(25,14,14)
        P=np.clip(P,.003,.997); P[:,0,:]=np.minimum(P[:,0,:],.03)
        np.save(f'V{base}_{r}.npy',P)
        if base==30: print(r,'even 15:15',round(P[12,10,10],3),'+3',round(P[15,10,10],3),'+5',round(P[17,10,10],3),'+9',round(P[21,10,10],3),'-3',round(P[9,10,10],3),'| even 10 v 15',round(P[12,8,10],3),'5 v 10',round(P[12,6,8],3),'+9 with 3 v 10',round(P[21,4,8],3))
    np.stack([np.load(f'V{base}_{r}.npy') for r in (1400,1800,2200)]).mean(0).astype(np.float32).tofile(f'V{base}.bin')
