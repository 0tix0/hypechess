import threading, queue, random, collections, json, chess
src=open('filt.py').read().split("rows=[")[0]; exec(src)
random.seed(3); rows=[l.rstrip('\n').split('\t') for l in open('slip.tsv')]; random.shuffle(rows); B=[800,1200,1600,2000,2400,2800]; per=collections.Counter(); Q=queue.Queue()
for r in rows:
    g=min(B,key=lambda b:abs(b-float(r[2]))); 
    if per[g]<1000: per[g]+=1; Q.put((g,r))
res=collections.defaultdict(list); clip=lambda c:max(-6,min(6,c/100))
def work():
    sf=SF()
    while True:
        try: g,r=Q.get_nowait()
        except queue.Empty: return
        f,u,_,t,bal=r; b=chess.Board(f+' 0 1'); 
        try: b.push_uci(u)
        except Exception: continue
        m=sf.go(f,30000,1); 
        if not m: continue
        if b.is_game_over(): res[g].append((0 if b.is_checkmate() else max(0,clip(m[0][1])),float(t))); continue
        a=sf.go(' '.join(b.fen().split(' ')[:4]),30000,1); d=clip(m[0][1])+clip(a[0][1]); res[g].append((d if d>=1.3 and u!=m[0][0] else 0,float(t)))
th=[threading.Thread(target=work) for _ in range(2)]; [t.start() for t in th]; [t.join() for t in th]
for g in B: L=res[g]; print(g,len(L),'mistakes %.1f%%'%(100*sum(x[0]>0 for x in L)/len(L)),'pawns a move %.3f'%(sum(x[0] for x in L)/len(L)))
