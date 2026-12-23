# kinds of mistakes you can see at a glance, how often each rating makes them, and what they cost (board AND clocks)
from export import *
import feat,glob,chess
from why_fn import grab_sq,any_mate
KN=['land','ignore','hang','mate','free','deep']
W=lambda c:1/(1+np.exp(-.00368208*c))
def kind(b,mv,e0,e1,t):
    if W(e0)-W(e1)<=.12: return -1
    w=b.turn; cap=feat.PV[b.piece_type_at(mv.to_square) or 0]; b2=b.copy(stack=False); b2.push(mv)
    if any_mate(b2): return 3
    now=grab_sq(b2,not w)
    if now[0]-cap>=2:
        if now[1]==mv.to_square: return 0
        was=grab_sq(b,not w); return 1 if was[0]>=2 and was[1]==now[1] else 2
    return 4 if feat.grab(b,w)>=2 and cap<2 else 5
def codes(files,src):
    E={}; out={}
    for f in glob.glob(files):
        for l in open(f):
            try: x=json.loads(l); E[x[0]]=x
            except Exception: pass
    for l in open(src):
        g=json.loads(l)
        if g[0] not in E: continue
        ev=E[g[0]]; b=chess.Board(); K=[]
        for j,u in enumerate(ev[1][:len(g[9])]):
            mv=chess.Move.from_uci(u); s=1 if b.turn else -1; e1=ev[2][j+1]
            if e1 is None: e1=3000*s if b.gives_check(mv) else 0
            K.append(kind(b,mv,ev[2][j]*s,e1*s,0)); b.push(mv)
        out[g[0]]=K
    return out
def attach(D,C): return np.array([C[D.G[g][0]][j] for g,j in zip(D.g,D.j)])
if __name__=='__main__':
    D=Data(); C=codes('ev?.ndjson','games.ndjson'); K=attach(D,C); q=np.arange(len(D.X)); f=np.full(len(q),REF,np.float32); c,b,_,_=D.parts(q,f,f); B=base(D); E=B.p(state(D,q)); brd=b+c-E[:,1]-(c-E[:,0])   # board price against own level
    R=D.X[:,12]; npl=collections.Counter(zip(D.g,D.w)); bands=[(400,1000),(1000,1400),(1400,1700),(1700,2000),(2000,2300),(2300,2700)]; T=[]
    print('per game      '+'  '.join(f'{a}-{z}' for a,z in bands))
    gp=[len(set(zip(D.g[(R>=a)&(R<z)],D.w[(R>=a)&(R<z)]))) for a,z in bands]
    for k,nm in enumerate(KN):
        rate=[((K==k)&(R>=a)&(R<z)).sum()/n for (a,z),n in zip(bands,gp)]; cost=[b[(K==k)&(R>=a)&(R<z)].sum()/n for (a,z),n in zip(bands,gp)]; T.append((rate,cost)); print(f'{nm:7} rate',[round(x,2) for x in rate],' cost/100',[round(100*x,1) for x in cost])
    us=[u for u,n in collections.Counter(D.who).items() if n>1500]; mr=np.array([R[D.who==u].mean() for u in us]); print('players',len(us))
    vb=[];vw=[]
    for k,nm in enumerate(KN):
        H=[];A=[];V=[]
        for u in us:
            m=D.who==u; gs=np.unique(D.g[m]); v=np.zeros(len(gs)); np.add.at(v,np.searchsorted(gs,D.g[m]),np.where(K[m]==k,b[m],0)); H.append([v[::2].mean(),v[1::2].mean()]); A.append(v.mean()); V.append(v.var()/len(v)*100)
        H=np.array(H);A=np.array(A); fit=np.polyval(np.polyfit(mr,A,2),mr); wv=np.mean(V)/100; bv=max((A-fit).var()-wv,1e-7); vb.append(bv); vw.append(np.mean(V)); r=np.corrcoef(H.T)[0,1]; print(nm,'corr with rating',round(np.corrcoef(mr,A)[0,1],2),'half to half',round(r,2),'beyond rating',round(bv/(bv+wv),2))
    Cb=codes('busev?.ndjson','bus.ndjson'); D2=Data('/tmp/B.npy','/tmp/B.json'); K2=attach(D2,Cb); q=np.arange(len(D2.X)); f=np.full(len(q),REF,np.float32); _,b2,_,_=D2.parts(q,f,f); me=D2.who=='bus'; n=len(D2.G)
    for a in range(4):
        m=me&(D2.g>=a*n//4)&(D2.g<(a+1)*n//4); print('him quarter',a+1,'rating',int(D2.X[m,12].mean()),{nm:(round((K2[m]==k).sum()/(n/4),2),round(100*b2[m&(K2==k) if False else np.where(m&(K2==k))[0]].sum()/(n/4),1)) for k,nm in enumerate(KN)})
    P=json.load(open('/home/claude/hypechess/site/data/points.json')); P['kinds']=dict(r=[sum(x)/2 for x in bands],rate=[[round(float(x),4) for x in t[0]] for t in T],cost=[[round(float(x),4) for x in t[1]] for t in T],vb=[float('%.4g'%x) for x in vb],vw=[float('%.4g'%x) for x in vw]); json.dump(P,open('/home/claude/hypechess/site/data/points.json','w'),separators=(',',':'))
