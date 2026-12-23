# one row per move: what the player faced, both clocks, engine value before and after
import json, sys, chess, numpy as np, glob
PV=[0,1,3,3,5,9,100]
def see(b,t,side,frm=None):
    # what side wins on t, best order for both
    v=b.piece_type_at(t)
    if not v: return 0
    occ=b.occupied; val=PV[v]
    def att(c,occ):
        a=0; bb=chess.BB_SQUARES[t]
        r=chess.BB_RANK_ATTACKS[t][chess.BB_RANK_MASKS[t]&occ]|chess.BB_FILE_ATTACKS[t][chess.BB_FILE_MASKS[t]&occ]; d=chess.BB_DIAG_ATTACKS[t][chess.BB_DIAG_MASKS[t]&occ]
        return ((chess.BB_KING_ATTACKS[t]&b.kings)|(chess.BB_KNIGHT_ATTACKS[t]&b.knights)|(r&(b.rooks|b.queens))|(d&(b.bishops|b.queens))|(chess.BB_PAWN_ATTACKS[not c][t]&b.pawns))&b.occupied_co[c]&occ
    def lva(c,occ):
        a=att(c,occ)
        for p in (b.pawns,b.knights,b.bishops,b.rooks,b.queens,b.kings):
            x=a&p
            if x: return chess.lsb(x)
        return None
    gain=[val]; c=side; s=frm if frm is not None else lva(c,occ)
    if s is None: return 0
    if b.piece_type_at(s)==6 and att(not c,occ&~chess.BB_SQUARES[s]): return 0
    on=PV[b.piece_type_at(s)]; occ&=~chess.BB_SQUARES[s]; c=not c
    while True:
        s=lva(c,occ)
        if s is None or (b.piece_type_at(s)==6 and att(not c,occ&~chess.BB_SQUARES[s])): break
        gain.append(on-gain[-1]); on=PV[b.piece_type_at(s)]; occ&=~chess.BB_SQUARES[s]; c=not c
    for i in range(len(gain)-1,0,-1): gain[i-1]=-max(-gain[i-1],gain[i])
    return gain[0]
def grab(b,side):  # best capture by pieces, without legality of pins (fast)
    best=0; them=b.occupied_co[not side]&~b.kings
    for t in chess.scan_forward(them):
        if b.is_attacked_by(side,t):
            if PV[b.piece_type_at(t)]<=best: continue
            best=max(best,see(b,t,side))
    return best
SIT=['open','check','retake','free','threat','finish','end','mid']
def rows(g,ev):
    id,m,e,bm=ev; c=g[9]; b=chess.Board(); out=[]; n=len(m); nc=len(c); lastcap=-1; lost=0
    rw,rb=g[5],g[6]; z=1. if rw=='win' else 0. if rb=='win' else .5
    for j,u in enumerate(m):
        w=j%2==0; 
        if j>=nc: break
        T=c[j-2] if j>1 else 30.; O=c[j-1] if j>0 else 30.; tau=round(T-c[j],1)
        if tau<0: tau=0.
        mv=chess.Move.from_uci(u); s=1 if w else -1
        e0=e[j]; e1=e[j+1]
        if e1 is None: # game over on the board after this move
            e1=3000*s if b.gives_check(mv) else 0
        npm=lambda col:3*(chess.popcount(b.knights&b.occupied_co[col])+chess.popcount(b.bishops&b.occupied_co[col]))+5*chess.popcount(b.rooks&b.occupied_co[col])+9*chess.popcount(b.queens&b.occupied_co[col])
        a,o=npm(w),npm(not w); pw=lambda col:chess.popcount(b.pawns&b.occupied_co[col])
        cap=b.is_capture(mv)
        if j<16: k=0
        elif b.is_check(): k=1
        elif lastcap>=0 and b.is_attacked_by(w,lastcap) and see(b,lastcap,w)>0: k=2
        elif grab(b,w)>=2: k=3
        elif grab(b,not w)>=2: k=4
        elif e0*s>=500 and o<=5: k=5
        elif a+o<=20: k=6
        else: k=7
        d=chess.square_distance(mv.from_square,mv.to_square)
        out.append((j,k,T,O,tau,e0*s,e1*s,a,o,pw(w),pw(not w),g[3] if w else g[4],g[4] if w else g[3],z if w else 1-z,int(cap),int(bm[j]==u),d,int(tau<=.11)))
        lastcap=mv.to_square if cap else -1; b.push(mv)
    return out
if __name__=='__main__':
    G={}; ids=set(); E={}
    for f in glob.glob('ev?.ndjson'):
        for l in open(f):
            try: x=json.loads(l)
            except Exception: continue
            E[x[0]]=x
    for l in open('games.ndjson'):
        try: g=json.loads(l)
        except Exception: continue
        if g[0] in E: G[g[0]]=g
    from multiprocessing import Pool
    keys=sorted(G)
    def f(i): return rows(G[keys[i]],E[keys[i]])
    with Pool(2) as p: R=p.map(f,range(len(keys)),chunksize=50)
    X=np.array([(i,)+r for i,L in enumerate(R) for r in L],dtype=np.float32)
    np.save('X.npy',X); json.dump([[k,G[k][1],G[k][2],G[k][7],G[k][5],G[k][6]] for k in keys],open('Xg.json','w')); print(X.shape,len(keys))
