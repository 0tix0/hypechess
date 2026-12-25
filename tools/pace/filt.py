import subprocess, sys, random, json, chess, math, threading, queue
random.seed(5); SFP='/home/claude/study/sf/stockfish/stockfish-ubuntu-x86-64-avx2'
class SF:
    def __init__(s): s.p=subprocess.Popen([SFP],stdin=subprocess.PIPE,stdout=subprocess.PIPE,text=True,bufsize=1); s.w('setoption name Hash value 64')
    def w(s,x): s.p.stdin.write(x+'\n')
    def go(s,fen,nodes,k):
        s.w(f'setoption name MultiPV value {k}'); s.w('position fen '+fen+' 0 1'); s.w(f'go nodes {nodes}'); m={}
        for l in s.p.stdout:
            if l.startswith('bestmove'): break
            if ' multipv ' in l and ' pv ' in l and 'bound' not in l:
                t=l.split(); i=int(t[t.index('multipv')+1]); j=t.index('score'); v=int(t[j+2]); m[i]=(t[t.index('pv')+1], v if t[j+1]=='cp' else (30000-v if v>0 else -30000-v))
        return [m[i] for i in sorted(m)]
wp=lambda c:1/(1+math.exp(-.00368208*max(-1500,min(1500,c))))
rows=[l.rstrip('\n').split('\t') for l in open('cand.tsv')]; random.shuffle(rows); WANT={'mid':600,'ans-check':320,'ans-take':320,'ans-threat':320,'won':420,'low':420}; out={k:[] for k in WANT}; seen=set(); Q=queue.Queue(); L=threading.Lock()
for r in rows: Q.put(r)
def work():
    sf=SF()
    while True:
        try: r=Q.get_nowait()
        except queue.Empty: return
        k,pf,u,f,used,T,O,R=r
        if len(out[k])>=WANT[k] or f.split(' ')[0] in seen: continue
        seen.add(f.split(' ')[0]); b=chess.Board(pf+' 0 1'); 
        try: b.push_uci(u)
        except Exception: continue
        if b.board_fen()!=f.split(' ')[0] or b.is_game_over(): continue
        n=b.legal_moves.count(); used,T,O=float(used),float(T),float(O); row=None
        if k=='mid':
            m=sf.go(f,60000,1)
            if m and abs(m[0][1])<=140 and n>=12: row=[pf,u,round(used,1),round(T),round(O)]
        elif k.startswith('ans'):
            if n<2 : continue
            m=sf.go(f,140000,min(n,14)); 
            if not m or abs(m[0][1])>450: continue
            ok=[x[0] for x in m if wp(m[0][1])-wp(x[1])<=.085]
            if len(ok)>(3 if k=='ans-check' else 5) or len(ok)>.45*n+ .6 : continue
            if k=='ans-take' and ok[0][2:4]!=u[2:4]: continue
            row=[pf,u,' '.join(ok)]
        elif k=='won':
            m=sf.go(f,60000,1)
            if m and m[0][1]>=550: row=[pf,u,T,O]
        else:
            m=sf.go(f,60000,1)
            if m and abs(m[0][1])<=170: row=[pf,u]
        if row:
            with L: out[k].append(row)
th=[threading.Thread(target=work) for _ in range(2)]; [t.start() for t in th]; [t.join() for t in th]
print({k:len(v) for k,v in out.items()}); json.dump(out,open('pos.json','w'),separators=(',',':'))
