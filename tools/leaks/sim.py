# two players in fast-forward: moves from an engine made as weak as a ~1600, thinking times drawn from real 1400-1800 players.
# then the same player with one habit made worse. does the leak finder name it, and is the price it puts on it the real one?
import json,sys,random,chess,numpy as np,time
from ev import SF
from feat import see,grab
TT=json.load(open('times.json'))   # [situation][clock bucket] -> sorted sample of real think times
CB=lambda T:0 if T>20 else 1 if T>12 else 2 if T>6 else 3 if T>2.5 else 4
def npm(b,c): return 3*chess.popcount((b.knights|b.bishops)&b.occupied_co[c])+5*chess.popcount(b.rooks&b.occupied_co[c])+9*chess.popcount(b.queens&b.occupied_co[c])
class SF2(SF):
    def lines(s,b,n,k=4):
        s.w(f'position fen {b.fen()}'); s.w(f'go nodes {n}'); L={}
        while True:
            l=s.p.stdout.readline()
            if l.startswith('info') and ' score ' in l and ' pv ' in l:
                a=l.split(); i=a.index('score'); v=int(a[i+2]); L[int(a[a.index('multipv')+1])]=(a[a.index('pv')+1],v if a[i+1]=='cp' else (3000 if v>0 else -3000))
            elif l.startswith('bestmove'): return [L[k] for k in sorted(L)]
def play(sf,r,plant,pw):  # plant: which habit is worse for the planted player, who has colour pw (or None)
    b=chess.Board(); c=[30.,30.]; clk=[]; ucis=[]; ev=[]; lastcap=-1; j=0
    while True:
        w=b.turn; me=0 if w else 1
        if b.is_checkmate(): return ucis,ev,clk,'checkmated' if w else 'win','win' if w else 'checkmated'
        if b.is_stalemate() or b.is_insufficient_material() or b.is_repetition(3) or b.halfmove_clock>=100: return ucis,ev,clk,'agreed','agreed'
        L=sf.lines(b,3000); e=L[0][1]; ev.append(e if w else -e)
        a,o=npm(b,w),npm(b,not w)
        k=0 if j<16 else 1 if b.is_check() else 2 if lastcap>=0 and b.is_attacked_by(w,lastcap) and see(b,lastcap,w)>0 else 3 if grab(b,w)>=2 else 4 if grab(b,not w)>=2 else 5 if e>=500 and o<=5 else 6 if a+o<=20 else 7
        t=r.choice(TT[k][CB(c[me])]); T=75.; blun=.05+.10*(c[me]<5); P=plant if pw is not None and w==pw else None
        if P=='slow retake' and k==2: t=t*2.2+.25
        if P=='slow endgame' and k==6: t=t*1.6+.08
        if P=='misses threats' and k==4: blun=.45
        if P=='bad openings' and k==0: T=170.; blun=.10
        if P=='weak middlegame' and k==7: blun+=.06; T=110.
        c[me]=round(c[me]-t,1)
        if c[me]<=0:
            dead=not (b.pawns|b.rooks|b.queens)&b.occupied_co[not w] and npm(b,not w)<5; ev.append(ev[-1]) if False else None
            return ucis,ev,clk,*(('timevsinsufficient',)*2 if dead else ('timeout','win') if w else ('win','timeout'))
        if r.random()<blun: u=r.choice(list(b.legal_moves)).uci()
        else:
            x=[np.exp((v-L[0][1])/T) for _,v in L]; q=r.random()*sum(x); i=0
            while q>x[i] and i<len(x)-1: q-=x[i]; i+=1
            u=L[i][0]
        m=chess.Move.from_uci(u); lastcap=m.to_square if b.is_capture(m) else -1; b.push(m); ucis.append(u); clk.append(c[me]); j+=1
if __name__=='__main__':
    plant,N,seed=sys.argv[1],int(sys.argv[2]),int(sys.argv[3]); r=random.Random(seed); sf=SF2(); sf.w('setoption name MultiPV value 4'); out=open(f'sim_{plant.replace(" ","_")}_{seed}.ndjson','w'); t=time.time(); s=0
    for i in range(N):
        pw=None if plant=='none' else bool(i%2); u,ev,c,x,y=play(sf,r,plant,pw); 
        while len(ev)<len(u)+1: ev.append(None)
        A,B=('planted','plain') if pw else ('plain','planted'); 
        if pw is None: A,B='plain','plain2'
        res=1 if x=='win' else 0 if y=='win' else .5; s+=res if pw or pw is None else 1-res
        out.write(json.dumps([[f'{plant}{seed}-{i}',A,B,1600,1600,x,y,i,'',c],[f'{plant}{seed}-{i}',u,ev,['']*len(u)]])+'\n')
        if i%100==99: out.flush(); print(plant,i+1,round(s/(i+1),3),round(time.time()-t),flush=True)
