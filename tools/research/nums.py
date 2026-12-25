import numpy as np, pandas as pd, sys, json
sys.path.insert(0,'/home/claude/study'); import os; os.chdir('/home/claude/study')
H='/home/claude/habits/'; TG=np.array([0,.5,1,2,3,4,5,7,9,12,15,20,25,30.])
def V(b): return np.fromfile(f'{H}V{b}.bin',dtype=np.float32).reshape(25,14,14)
def at(A,m,t,o,b):
    t=min(30,t*30/b); o=min(30,o*30/b)
    def ix(x):
        k=max(0,min(12,np.searchsorted(TG,x,side='right')-1)); return k,(x-TG[k])/(TG[k+1]-TG[k])
    a,fa=ix(t); c,fc=ix(o); m=int(m)+12
    return (A[m,a,c]*(1-fa)*(1-fc)+A[m,a+1,c]*fa*(1-fc)+A[m,a,c+1]*(1-fa)*fc+A[m,a+1,c+1]*fa*fc)
print('A. chance to win for the side to move')
for b,cl in ((30,(20,15,10,5)),(60,(40,30,20,10)),(180,(120,60,30,15)),(600,(300,120,60))):
    A=V(b)
    for c in cl:
        e=at(A,0,c,c,b); row=[round(100*float(at(A,m,c,c,b)),1) for m in (0,1,3,5,9)]
        w=[]
        for m in (1,3,5,9):
            goal=at(A,m,c,c,b); best=None
            for t in np.arange(c,b+.01,.05):
                if at(A,0,t,c,b)>=goal: best=round(float(t-c),1); break
            # or: how much less can the opponent have
            best2=None
            for o in np.arange(c,-.01,-.05):
                if at(A,0,c,max(0,o),b)>=goal: best2=round(float(c-o),1); break
            w.append((m,best,best2))
        print(b,'both',c,'even/+1/+3/+5/+9',row,'| same as extra seconds for you / fewer for them',w)
print('down material but ahead on time, 30 s: -3 with 10 v 5, 8 v 4, 6 v 3; -9 with 10 v 3, 8 v 2'); A=V(30)
for m,t,o in ((-3,10,5),(-3,8,4),(-3,6,3),(-5,10,4),(-9,10,3),(-9,8,2),(-9,6,1),(9,2,8),(9,3,10),(9,1,5),(5,2,8),(3,3,10)): print(m,t,o,round(100*float(at(A,m,t,o,30)),1))
J=json.load(open('/home/claude/hypechess/site/data/habits.json')); R=J['r']; print('B. mistakes per game',R)
for b in ('30','60','180','600'):
    for k in ('into','hang','free','mated','long'): print(b,k,[round(x,2) for x in J[b]['h'][k]['n']][::2])
