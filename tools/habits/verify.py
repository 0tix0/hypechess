import json,chess,chess.engine,math,random
from concurrent.futures import ThreadPoolExecutor
D=json.load(open('deck0.json')); wp=lambda s:1.0 if s.is_mate() and s.mate()>0 else 0.0 if s.is_mate() else 1/(1+math.exp(-.00368208*max(-2000,min(2000,s.score()))))
def work(items):
    e=chess.engine.SimpleEngine.popen_uci('/home/claude/study/sf/stockfish/stockfish-ubuntu-x86-64-avx2'); e.configure({'Threads':1,'Hash':32}); out=[]
    for k,(f,u,p,r) in items:
        b=chess.Board(f+' 0 1'); b.push_uci(u); a=e.analyse(b,chess.engine.Limit(nodes=90000),multipv=6); top=wp(a[0]['score'].pov(b.turn)); good=sum(1 for x in a if top-wp(x['score'].pov(b.turn))<.1); m=chess.Move.from_uci(p); b2=b.copy(); b2.push(m); v=1.0 if b2.is_checkmate() else 1-wp(e.analyse(b2,chess.engine.Limit(nodes=60000))['score'].pov(b2.turn)); out.append((k,[f,u,p,r],top,v,good))
    e.quit(); return out
I=[(k,x) for k,L in D.items() for x in L]; random.seed(3); random.shuffle(I); h=len(I)//2
with ThreadPoolExecutor(2) as ex: R=sum(ex.map(work,[I[:h],I[h:]]),[])
keep={'into':[],'hang':[],'mated':[],'free':[],'safe':[]}; seen=set()
for k,x,top,v,good in R:
    key=x[0].split(' ')[0]
    if key in seen: continue
    if k=='safe': ok=top-v<.12 and .12<top<.97
    elif k=='free': ok=top-v>.15 and top>.35
    else: ok=top-v>.2 and top>.3 and good>=2
    if ok: seen.add(key); keep[k].append(x)
print({k:len(v) for k,v in keep.items()})
L=[[x[0],x[1],x[2],x[3],'ihmfs'['into hang mated free safe'.split().index(k)]] for k,v in keep.items() for x in v]
json.dump(L,open('/home/claude/hypechess/site/data/mines.json','w'),separators=(',',':')); print(len(L))
