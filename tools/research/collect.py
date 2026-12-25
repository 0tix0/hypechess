import sys,os,json,numpy as np,pandas as pd,warnings; warnings.filterwarnings('ignore')
sys.path.insert(0,'/home/claude/study'); os.chdir('/home/claude/study'); from load import load
exec(open('/home/claude/articles/nums.py').read().split("print('A.")[0])
O={}
# seconds a piece is worth, half of the clock left for both
def worth(b,c):
    A=V(b); r={}
    for n,m in (('pawn',1),('knight',3),('rook',5),('queen',9)):
        goal=at(A,m,c,c,b); r[n]=next((round(float(t-c),1) for t in np.arange(c,b+.01,.05) if at(A,0,t,c,b)>=goal),None)
    return r
O['worth']={str(b):{str(c):worth(b,c) for c in cl} for b,cl in ((30,(20,15,10,5,3)),(60,(40,30,20,10,5)),(180,(90,60,30)),(600,(300,120,60)))}
A=V(30); O['queen']={str(o):[[t,round(100*float(at(A,9,t,o,30)),1)] for t in (.5,1,1.5,2,2.5,3,4,5,6,8,10,12,15)] for o in (5,10,15)}
O['down']={'q8v2':round(100*float(at(A,-9,8,2,30))),'q6v1':round(100*float(at(A,-9,6,1,30))),'q2v8':round(100*float(at(A,9,2,8,30))),'n10v5':round(100*float(at(A,-3,10,5,30)))}
for k,b in (('h','30'),('b','60')):
    d=load(k); d=d[d.r>0]; rows=[]
    for lo in range(800,2800,200):
        g=d[(d.r>=lo)&(d.r<lo+200)]; q=g[g.s==0]; f=lambda c:round(100*float((q.how==c).mean()),1)
        rows.append(dict(r=lo,games=len(g),time=f(1),mate=f(2),resign=f(3),left=f(4),draw=round(100*float((g.s==.5).mean()),1),moves=round(float(g.n.mean()/2),1),sec=round(float((g.used/g.mv).mean()),2),pre=round(100*float((g.pre/g.mv).mean()),1),**{c:round(float(g[g[c]>0][c].mean()),1) for c in ('c10','c20','c30')}))
    w=d[(d.s==1)]; fl=w[w.how==1]; O['ends'+b]=rows; O['flag'+b]=dict(more=round(100*float((w.left>w.oleft).mean()),1),median=round(float(fl.left.median()),1),under1=round(100*float((fl.left<1).mean()),1),under3=round(100*float((fl.left<3).mean()),1)); O['n'+b]=dict(games=len(load(k))//2,players=int(d.u.nunique()))
O['first']={'30':[['1',-3.21,.44],['2',-1.52,.48],['3',-.61,.51],['4–5',-.45,.39],['6–8',.02,.35],['9–12',.18,.34],['13–20',.60,.28],['21–35',.99,.29],['36–60',.96,.35],['61–100',.24,.45],['100+',-.54,.52]],'60':[['1',-1.64,.26],['2',-.56,.29],['3',-.35,.31],['4–5',-.31,.24],['6–8',-.16,.22],['9–12',.06,.23],['13–20',.74,.20],['21–35',.46,.21],['36–60',.70,.27],['61–100',.53,.40],['100+',.48,.68]]}
J=json.load(open('/home/claude/hypechess/site/data/habits.json')); O['R']=J['r']; O['mist']={b:{k:[round(x,3) for x in J[b]['h'][k]['n']] for k in ('into','hang','free','mated','long')} for b in ('30','60','180','600')}
O['pace']=json.load(open('/home/claude/hypechess/site/data/pace.json')); json.dump(O,open('/home/claude/articles/numbers.json','w'),indent=0); print(json.dumps(O['worth'])); print(O['down'],O['flag30'],O['flag60'],O['n30'],O['n60']); print(O['queen']['10']); print(O['pace'].keys(), list(O['pace']['30'].keys()))
