# how do costly moves happen? his against 1800-2100 players, same yardstick
from export import *
import feat,glob,chess
def load(files,src,who=None,lo=0,hi=9999,maxg=900):
    E={}
    for f in glob.glob(files):
        for l in open(f):
            try: x=json.loads(l); E[x[0]]=x
            except Exception: pass
    out=[];n=0
    for l in open(src):
        g=json.loads(l)
        if g[0] not in E: continue
        cols=[c for c in (0,1) if (g[1+c]==who if who else lo<=g[3+c]<hi)]
        if cols: out.append((g,E[g[0]],cols))
    out.sort(key=lambda x:-x[0][7]); return out[:maxg]
W=lambda c:1/(1+np.exp(-.00368208*c))
def kinds(S):
    C=collections.Counter(); T=collections.defaultdict(list); games=0; moves=0; by=collections.Counter()
    for g,ev,cols in S:
        b=chess.Board(); c=g[9]; m=ev[1]; e=ev[2]; games+=len(cols)
        for j,u in enumerate(m):
            if j>=len(c): break
            mv=chess.Move.from_uci(u); w=b.turn; me=0 if w else 1
            if me in cols and j>7:
                t=round((c[j-2] if j>1 else 30)-c[j],1); s=1 if w else -1; e1=e[j+1] if e[j+1] is not None else (3000*s if b.gives_check(mv) else 0); d=W(e[j]*s)-W(e1*s); moves+=1
                if d>.12:
                    was=grab_sq(b,not w); could=feat.grab(b,w); cap=feat.PV[b.piece_type_at(mv.to_square) or 0]; b2=b.copy(stack=False); b2.push(mv); now=grab_sq(b2,not w); mate=any_mate(b2)
                    if mate: k='allowed mate in 1'
                    elif now[0]-cap>=2 and now[1]==mv.to_square: k='put a piece where it is taken'
                    elif now[0]-cap>=2 and was[0]>=2 and now[1]==was[1]: k='ignored an attacked piece'
                    elif now[0]-cap>=2: k='left another piece hanging'
                    elif could>=2 and cap<2: k='missed a free piece'
                    else: k='deeper'
                    C[k]+=d; by[k]+=1; T[k].append(t)
            b.push(mv)
    tot=sum(C.values()); print('games',games,'costly moves per game',round(sum(by.values())/games,2),'chances lost per game',round(tot/games,2))
    for k,v in C.most_common(): a=np.array(T[k]); print(f'  {k:32} {by[k]/games:.2f} a game  {100*v/tot:3.0f}% of the loss   premoved/instant (<=0.2s) {100*(a<=.2).mean():.0f}%  under 0.6s {100*(a<.6).mean():.0f}%  over 2s {100*(a>2).mean():.0f}%  median {np.median(a):.1f}s')
def grab_sq(b,side):
    best=(0,None)
    for t in chess.scan_forward(b.occupied_co[not side]&~b.kings):
        if b.is_attacked_by(side,t):
            v=feat.see(b,t,side)
            if v>best[0]: best=(v,t)
    return best
def any_mate(b):
    for m in b.legal_moves:
        if b.gives_check(m):
            b.push(m); x=b.is_checkmate(); b.pop()
            if x: return True
    return False
print('HIM, newest 500'); kinds(load('busev?.ndjson','bus.ndjson',who='bus',maxg=500))
print('1800-2100'); kinds(load('ev?.ndjson','games.ndjson',lo=1800,hi=2100,maxg=500))
