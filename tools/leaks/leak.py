# leak = how much worse my move left me, seen by a player at my target rating. Added up it is exactly the score gap between us
import numpy as np, json, pickle, collections, sys
from fitv import *
SIT=['open','check','retake','free','threat','finish','end','mid']
class Reg(Net):  # same net, squared error: the clock part a typical player pays here
    def p(s,X): return s.f((X-s.mu)/s.sd)[-1]*s.ys+s.ym
    def fit(s,X,Y,ep=10,bs=4096,lr=3e-3):
        s.ym=Y.mean(0); s.ys=Y.std(0); Y=(Y-s.ym)/s.ys; s.mu=X.mean(0); s.sd=X.std(0)+1e-6; X=(X-s.mu)/s.sd; r=np.random.default_rng(2); P=s.W+s.b; m=[np.zeros_like(x) for x in P]; v=[np.zeros_like(x) for x in P]; t=0; n=len(X); S=ep*max(1,n//bs)
        for e in range(ep):
            for I in np.array_split(r.permutation(n),max(1,n//bs)):
                h=s.f(X[I]); d=(h[-1]-Y[I])/len(I); gW=[];gb=[]
                for i in range(len(s.W)-1,-1,-1):
                    gW.append(h[i].T@d); gb.append(d.sum(0))
                    if i: d=(d@s.W[i].T)*(1-h[i]**2)
                g=gW[::-1]+gb[::-1]; t+=1; L=lr*.5*(1+np.cos(np.pi*min(1,t/S)))
                for k,x in enumerate(P): m[k]=.9*m[k]+.1*g[k]; v[k]=.999*v[k]+.001*g[k]**2; x-=(L*(m[k]/(1-.9**t))/(np.sqrt(v[k]/(1-.999**t))+1e-8)).astype(np.float32)
        return s
class Data:
    def __init__(s,Xf='X.npy',Gf='Xg.json',V='V.pkl'):
        X=s.X=np.load(Xf); s.G=json.load(open(Gf)); s.n=pickle.load(open(V,'rb')); s.g=X[:,0].astype(int); s.j=X[:,1].astype(int); s.k=X[:,2].astype(int); s.w=s.j%2==0
        U=np.array([g[1] for g in s.G]); B=np.array([g[2] for g in s.G]); s.who=np.where(s.w,U[s.g],B[s.g]); s.nxt=np.r_[s.g[1:]==s.g[:-1],False]; s.res=X[:,14]
        # on whom does the end of the game fall: the side to move when it ended (time, resignation), unless the last move ended it
        s.endby=np.zeros(len(X),bool); s.bytime=np.zeros(len(X),bool)
        for q in np.where(~s.nxt)[0]:
            r=s.G[s.g[q]][5 if s.w[q] else 4]; s.endby[q]=r in('timeout','timevsinsufficient','resigned','abandoned'); s.bytime[q]=r!='resigned'
    def V(s,q,view,Rm,Ro,cp=None,T=None):  # view 'before' mover, 'after' as the next side to move sees it
        X=s.X[q]; return s.n.p(inp(X[:,6] if cp is None else cp,X[:,3] if T is None else T,X[:,4],X[:,8],X[:,9],X[:,10],X[:,11],Rm,Ro,X[:,1]))
    def parts(s,q,Rm,Ro):
        X=s.X[q]; T=X[:,3]; T1=np.maximum(T-X[:,5],0); v0=s.V(q,0,Rm,Ro); v1=s.V(q,0,Rm,Ro,T=T1)
        v2=1-s.n.p(inp(-X[:,7],X[:,4],T1,X[:,9],X[:,8],X[:,11],X[:,10],Ro,Rm,X[:,1]+1)); fin=~s.nxt[q]&~s.endby[q]; v2[fin]=s.res[q][fin]
        return v1-v0,v2-v1,v0,v2
REF=1600.
def state(D,q,R=None):   # the position as faced, and how strong the player is; the opponent's strength is left out
    X=D.X[q]; A=inp(X[:,6],X[:,3],X[:,4],X[:,8],X[:,9],X[:,10],X[:,11],X[:,12]*0,X[:,12]*0,X[:,1]); r=(X[:,12] if R is None else np.full(len(X),R,np.float32))
    return np.concatenate([A[:,:-3],A[:,-1:],(r[:,None]-1600)/800,np.eye(8,dtype=np.float32)[D.k[q]]],1).astype(np.float32)
def base(D,q=None,ref=REF):
    q=np.arange(len(D.X)) if q is None else q; f=np.full(len(q),ref,np.float32); c,b,_,_=D.parts(q,f,f); A=state(D,q); return Reg([A.shape[1],48,24,2]).fit(A,np.stack([c,c+b],1))
def leaks(D,B,u,up=300,ref=REF,target=None):  # per game: [situation][clock,board][early,late]
    q=np.where(D.who==u)[0]; X=D.X[q]; f=np.full(len(q),ref,np.float32); c,b,v0,v2=D.parts(q,f,f); t=target or X[:,12].mean()+up; E=B.p(state(D,q,t)); lc=c-E[:,0]; lb=(c+b-E[:,1])-lc
    gs=np.unique(D.g[q]); ix=np.searchsorted(gs,D.g[q]); M=np.zeros((len(gs),8,2,2)); late=(X[:,3]<=12).astype(int); np.add.at(M,(ix,D.k[q],0,late),lc); np.add.at(M,(ix,D.k[q],1,late),lb)
    o=np.where((D.who!=u)&D.endby&~D.nxt)[0]; o=o[np.isin(D.g[o],gs)]
    for e in o:
        Y=D.X[e]; v=D.n.p(inp(-Y[7:8],Y[4:5],np.maximum(Y[3:4]-Y[5:6],0),Y[9:10],Y[8:9],Y[11:12],Y[10:11],np.array([ref]),np.array([ref]),Y[1:2]+1))[0]; z=1-D.res[e]
        M[np.searchsorted(gs,D.g[e]),6 if Y[8]+Y[9]<=20 else 7,0 if D.bytime[e] else 1,int(Y[4]<=12)]+=z-v
    return M,gs,(q,lc,lb,v0,v2)
if __name__=='__main__':
    D=Data(); B=base(D); PL=json.load(open('players.json')); TB={u:leaks(D,B,u)[0] for u in PL if (D.who==u).any()}; us=[u for u in TB if len(TB[u])>=60]; R=np.array([PL[u] for u in us]); print('players',len(us))
    print('sum of leaks against +300:',[(int(r),round(TB[u].sum((1,2,3)).mean(),3)) for u,r in list(zip(us,R))[::max(1,len(us)//8)]])
    H=lambda s,t,l:np.array([[TB[u][h::2][:,s][:,t][:,l].reshape(len(TB[u][h::2]),-1).sum(1).mean() for h in (0,1)] for u in us]); al=slice(None)
    print('situation type   mean cost/game   sd between players   split-half r')
    for s in range(8):
        for t in (0,1):
            h=H(s,t,al); m=h.mean(1); print(f'{SIT[s]:8}{["clock","board"][t]}  {m.mean():7.4f}  {m.std():.4f}  {np.corrcoef(h.T)[0,1]:.2f}   corr with rating {np.corrcoef(R,m)[0,1]:.2f}')
    for u in ('bus',):
        if u in TB: 
            M=TB[u]; print(u,len(M),'games, total',round(M.sum((1,2,3)).mean(),3)); L=sorted([(M[:,s,t,l].mean(),M[:,s,t,l].std()/len(M)**.5,SIT[s],'clock' if t==0 else 'board','late' if l else 'early') for s in range(8) for t in (0,1) for l in (0,1)]); print(*[f'  {a:.4f} ±{e:.4f} {x} {y} {z}' for a,e,x,y,z in L[:9]],sep='\n')
