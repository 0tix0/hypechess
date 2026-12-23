# choose the three biggest leaks from half of a player's games; how much do they really cost in the OTHER half?
from export import *
D,B,TB=build(); r=np.random.default_rng(0); res=collections.defaultdict(list)
# what engine-only sites rank: board mistakes by how much evaluation they lose, same eight situations, no clock
def board_only(u):
    q=np.where(D.who==u)[0]; X=D.X[q]; w=lambda c:1/(1+np.exp(-.00368208*c)); L=np.minimum(w(X[:,7])-w(X[:,6]),0); gs=np.unique(D.g[q]); M=np.zeros((len(gs),8)); np.add.at(M,(np.searchsorted(gs,D.g[q]),D.k[q]),L); return M
pm=np.array([T.mean(0) for T in TB.values()]).mean(0)
for u,T in TB.items():
    E=board_only(u); n=len(T); others=np.array([t.mean(0) for v,t in TB.items() if v!=u]); m=others.mean(0); vb=np.maximum(others.var(0)-T.var(0)/n,1e-6)
    for rep in range(20):
        p=r.permutation(n); a,b=p[:n//2],p[n//2:]; x=T[a].mean(0); w=vb/(vb+T[a].var(0)/len(a)); s=m+(x-m)*w; y=T[b].mean(0)
        res['mine'].append(y[np.argsort(s)[:3]].sum()); res['no shrinking'].append(y[np.argsort(x)[:3]].sum()); res['engine mistakes only'].append(y[np.argsort(E[a].mean(0))[:3]*2+1].sum()); res['same for everyone'].append(y[np.argsort(m)[:3]].sum()); res['random'].append(y[r.permutation(16)[:3]].sum())
for k,v in res.items(): print(f'{k:22} {100*np.mean(v):6.2f} points per 100 games')
