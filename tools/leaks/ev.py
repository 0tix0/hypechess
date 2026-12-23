# engine value before every move (white's view, pawns*100, mates as +-3000), for chosen games
import json, sys, subprocess, collections, random, time, os
A="abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789!?{~}(^)[_]@#$,./&-*++="
def tcn(s):
    o=[]
    for i in range(0,len(s)-1,2):
        f=A.index(s[i]); t=A.index(s[i+1]); p=''
        if t>63: p="qnrbkp"[(t-64)//3]; t=f+(8 if f>8*2 and f>=48 else -8)+((t-1)%3)-1 if False else f+(-8 if f<16 else 8)+((t-1)%3)-1
        q=lambda x:'abcdefgh'[x%8]+str(x//8+1); o.append(q(f)+q(t)+p)
    return o
class SF:
    def __init__(s):
        s.p=subprocess.Popen(['/home/claude/bench/sf/stockfish/stockfish-ubuntu-x86-64-avx2'],stdin=subprocess.PIPE,stdout=subprocess.PIPE,text=True,bufsize=1); s.w('setoption name Hash value 32'); 
    def w(s,x): s.p.stdin.write(x+'\n'); s.p.stdin.flush()
    def go(s,moves,n):
        s.w('position startpos'+(' moves '+' '.join(moves) if moves else '')); s.w(f'go nodes {n}'); cp=None
        while True:
            l=s.p.stdout.readline()
            if l.startswith('info') and ' score ' in l:
                a=l.split(); i=a.index('score'); v=int(a[i+2]); cp=(v if a[i+1]=='cp' else (3000 if v>0 else -3000)); cp=max(-3000,min(3000,cp))
            elif l.startswith('bestmove'): return cp,l.split()[1]
if __name__=='__main__':
    me,W,N=int(sys.argv[1]),int(sys.argv[2]),int(sys.argv[3]); sf=SF(); done=set(); fn=os.environ.get('OUT','ev')+f'{me}.ndjson'
    if os.path.exists(fn): done={json.loads(l)[0] for l in open(fn)}
    SRC=os.environ.get('SRC','games.ndjson'); ids=set(json.load(open('pick.json'))) if SRC=='games.ndjson' else {json.loads(l)[0] for l in open(SRC)}; out=open(fn,'a'); t=time.time(); k=0
    for i,l in enumerate(open(SRC)):
        g=json.loads(l)
        if g[0] not in ids or hash(g[0].__len__()) is None or int(g[0][:6],16)%W!=me or g[0] in done: continue
        m=tcn(g[8]); sf.w('ucinewgame'); e=[]; b=[]
        for j in range(len(m)+1):
            cp,bm=sf.go(m[:j],N)
            if cp is None: cp,bm=(None,'')  # mate or stalemate on the board
            e.append(None if cp is None else (cp if j%2==0 else -cp)); b.append(bm)
        out.write(json.dumps([g[0],m,e,b],separators=(',',':'))+'\n'); k+=1
        if k%50==0: out.flush(); print(k,round(time.time()-t),flush=True)
    print('done',k)
