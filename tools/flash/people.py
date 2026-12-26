# the players of the Clone League that Hypechess brings itself: the masters, and house clones with a habit each. → league-people.bin
import ctypes, json, numpy as np, struct, sys, os
F=ctypes.CDLL('./libflash.so')
for f in ['a_net','a_gm','a_gc','a_gi','a_bl','a_tx','person_fit','person_test','person_pace']: getattr(F,f).restype=ctypes.c_void_p
F.person_test.argtypes=[ctypes.c_int,ctypes.c_int,ctypes.c_void_p]; F.person_fit.argtypes=[ctypes.c_int,ctypes.c_int,ctypes.c_float,ctypes.c_int]; F.a_seed(1,2); b=open('flash1.bin.q8','rb').read(); ctypes.memmove(F.a_net(),b,len(b))
GM=np.ctypeslib.as_array((ctypes.c_uint16*1024).from_address(F.a_gm())); GC=np.ctypeslib.as_array((ctypes.c_float*1024).from_address(F.a_gc())); GI=np.ctypeslib.as_array((ctypes.c_float*6).from_address(F.a_gi())); MR=832
def text(san):
    t=' '.join(san).encode(); ctypes.memmove(F.a_tx(),t,len(t)); return F.person_read(len(t))
def game(n,clk,base,inc,wr,br,black,site): GC[:n]=clk[:n]; GI[:]=[base,inc,wr,br,1 if black else 0,site]; return F.person_game(n)
def finish(ns,limit,tweak=None,pace=None,pull=100.):
    w=np.ctypeslib.as_array((ctypes.c_float*MR).from_address(F.person_fit(0,ns,pull,40))); q=np.ctypeslib.as_array((ctypes.c_float*3).from_address(F.person_pace(0,ns)))
    if tweak: tweak(w)
    if pace: q[:]=[q[i]+pace[i] for i in range(3)]
    n=F.person_save(limit); return ctypes.string_at(F.a_bl(),n)
OUT=[]; 
# ---------- masters ----------
FAM=json.load(open('../../site/data/clones/list.json'))['list']
for f in FAM:
    G=[g for g in json.load(open('masters/%s.json'%f['id'])) if g.get('san') and g.get('clk') and not g.get('init')]; B=[g for g in G if str(g['tc']).split('+')[0] in ('60','30','120')]; G=B if len(B)>250 else [g for g in G if str(g['tc']).split('+')[0] in ('60','30','120','180')]; G.sort(key=lambda g:-g['end']); F.person_new(); ns=0; k=0
    for g in G[:320]:
        n=text(g['san'])
        if n<10 or n!=len(g['san']): continue
        b,_,i=str(g['tc']).partition('+'); c=[(-1 if x is None else x) for x in g['clk']][:n]; c+=[-1]*(n-len(c)); w=g['c']=='w'; r,o=g.get('r') or 2800,g.get('or') or 2800; ns=game(n,c,float(b),float(i or 0),r if w else o,o if w else r,not w,0); k+=1
    blob=finish(ns,420); OUT.append(({'k':f['id'].lower(),'n':f['name'],'t':'m','r':f['r'],'x':f['title'],'id':f['id']},blob)); print(f['name'],k,'games',ns,'moves',len(blob),'bytes')
# ---------- house clones ----------
A=np.fromfile('facts.f32',np.float32).reshape(-1,8); off=np.fromfile('off.i64',np.int64); MV=np.memmap('mv.u16',np.uint16,'r'); CK=np.memmap('ck.f32',np.float32,'r'); N=len(A); L=np.diff(off); ok=(A[:,5]==0)&(A[:,3]>=60)&(A[:,3]<=180)&(A[:,4]<=2)&(L>=30)&(L<=400)
idx=np.nonzero(ok)[0]; first=np.stack([MV[off[idx]+i] for i in range(20)],1); print(len(idx),'games to choose from')
s=lambda t:(ord(t[0])-97)+(int(t[1])-1)*8
u=lambda m:s(m[:2])|s(m[2:4])<<6
rng=np.random.default_rng(7)
def pick(c,r,own=(),k=4,opp=None,width=150,n=130,fast=None):
    R=A[idx,1 if c else 0]; m=np.abs(R-r)<width; O=first[:,c::2]; V=first[:,1-c::2]
    for x in own: m&=(O[:,:k]==u(x)).any(1)
    if opp: m&=V[:,0]==u(opp)
    q=idx[m]
    if fast is not None and len(q): # how much of the clock is gone after 20 moves
        p=off[q]+np.minimum(L[q]-1,38+c); p-= (p-off[q])%2!=c; used=1-CK[p]/A[q,3]; o=np.argsort(used); q=q[o[:len(o)//6]] if fast else q[o[-len(o)//6:]]
    return rng.choice(q,min(n,len(q)),replace=False)
def feed(games,c):
    ns=0
    for g in games:
        n=int(L[g]); a=off[g]; GM[:n]=MV[a:a+n]; ns=game(n,CK[a:a+n],A[g,3],A[g,4],A[g,0],A[g,1],c==1,0)
    return ns
P,Kn,Bi,Ro,Qu,Ki=range(6)
def add(**kw):
    def t(w):
        for k,v in kw.items():
            if k=='cap_even': w[[768+3*i+1 for i in range(5)]]+=v
            elif k=='cap_good': w[[768+3*i+2 for i in range(5)]]+=v
            elif k=='castle': w[803:805]+=v
            elif k=='check': w[790]+=v; w[791]+=v*.4
            elif k=='pawn': w[0:64]+=v
            elif k=='knight': w[64:128]+=v
            elif k=='bishop': w[128:192]+=v
            elif k=='rook': w[192:256]+=v
            elif k=='queen': w[256:320]+=v
            elif k=='king': w[320:384]+=v
            elif k=='storm': # pawns on the king's side run
                for f in (5,6,7):
                    for r in range(1,6): w[r*8+f]+=v
            elif k=='edge':
                for f in (0,7):
                    for r in range(1,6): w[r*8+f]+=v
            elif k=='far': w[827:832]+=v
        np.clip(w,-3.1,3.1,out=w)
    return t
H=[ # name, rating, what it does (shown on the site), piece, White: own moves, Black: own moves (against), habits, pace
 ('Beginner’s Luck',420,'Has just learned how the pieces move.','p',{},{},None,None),
 ('Scholar’s Mate',560,'Goes for mate on f7. Every single game.','q',dict(own=['e2e4','f1c4'],k=4),{},add(queen=.5),None),
 ('Queen First',700,'Brings the queen out before anything else.','q',dict(own=['e2e4','d1h5'],k=3),dict(own=['d8f6'],k=5),add(queen=1.0),None),
 ('Pawn Pusher',820,'Moves pawns. Then more pawns.','p',{},{},add(pawn=1.0),None),
 ('Never Castles',940,'The king stays where it is.','k',{},{},add(castle=-3,king=.3),None),
 ('Check Lover',1060,'If there is a check, it gives it.','q',{},{},add(check=2.0),None),
 ('Bongcloud',1160,'Walks the king out on move two.','k',dict(own=['e2e4','e1e2'],k=3,width=700),{},add(king=.5),None),
 ('The London',1240,'Pawn d4, bishop f4. Always.','b',dict(own=['d2d4','c1f4'],k=3),dict(own=['d7d5'],k=2),None,None),
 ('Fried Liver',1330,'Wants that knight on f7.','n',dict(own=['e2e4','g1f3','f1c4','f3g5'],k=5,width=250),dict(own=['e7e5'],k=1,opp='e2e4'),add(knight=.2),None),
 ('The Trader',1420,'Takes everything it can take.','r',{},{},add(cap_even=1.5,cap_good=.5),None),
 ('French Wall',1500,'Pawn e6, and good luck getting in.','p',dict(own=['e2e3'],k=3),dict(own=['e7e6','d7d5'],k=3,opp='e2e4'),None,None),
 ('Slow Thinker',1560,'Finds good moves. Forgets the clock.','k',dict(fast=False),dict(fast=False),None,(-.35,.22,.04)),
 ('King’s Gambit',1640,'Gives a pawn on move two and attacks.','k',dict(own=['e2e4','f2f4'],k=2),dict(own=['e7e5'],k=1,opp='e2e4'),None,None),
 ('Speedy',1720,'Moves at once and thinks later.','r',dict(fast=True),dict(fast=True),None,(1.0,-.4,-.1)),
 ('Caro-Kann',1790,'Very hard to break down.','p',dict(own=['d2d4','c2c4'],k=3),dict(own=['c7c6','d7d5'],k=3,opp='e2e4'),None,None),
 ('Knight Fan',1850,'Knights first, everything else later.','n',dict(own=['g1f3','b1c3'],k=4),dict(own=['g8f6','b8c6'],k=4),add(knight=.6),None),
 ('Pawn Storm',1920,'Throws its pawns at your king.','p',{},{},add(storm=.8),None),
 ('The Dragon',1990,'Bishop on g7, fire on the long diagonal.','b',dict(own=['e2e4'],k=1),dict(own=['c7c5','g7g6','f8g7'],k=7,opp='e2e4'),None,None),
 ('Vienna',2060,'Knight c3, pawn f4, attack.','n',dict(own=['e2e4','b1c3','f2f4'],k=4,width=250),dict(own=['e7e5'],k=1,opp='e2e4'),None,None),
 ('Scandinavian',2130,'Hits back on move one.','q',dict(own=['e2e4'],k=1),dict(own=['d7d5'],k=1,opp='e2e4'),None,None),
 ('Smith-Morra',2200,'A pawn less, everything open.','b',dict(own=['e2e4','d2d4','c2c3'],k=4,width=250),dict(own=['c7c5'],k=1,opp='e2e4'),None,None),
 ('Alekhine',2260,'Lets you chase its knight all over the board.','n',dict(own=['g1f3'],k=1),dict(own=['g8f6'],k=1,opp='e2e4',width=250),None,None),
 ('Benko',2330,'Gives a pawn and never lets go.','r',dict(own=['d2d4'],k=1),dict(own=['g8f6','c7c5','b7b5'],k=4,width=350),None,None),
 ('King’s Indian',2400,'Waits, then goes for your king.','k',dict(own=['g1f3','g2g3'],k=3,width=200),dict(own=['g8f6','g7g6','f8g7','d7d6'],k=6),None,None),
 ('The Grob',2460,'Plays g4 on move one, on purpose.','p',dict(own=['g2g4'],k=1,width=700),dict(own=['g7g5'],k=2,width=700),None,None),
 ('Stonewall',2520,'Pawns on dark squares. Nothing moves.','r',dict(own=['d2d4','f2f4'],k=5,width=400),dict(own=['d7d5','f7f5'],k=5,width=400),None,None),
 ('Catalan',2610,'Quiet, patient, unpleasant.','b',dict(own=['d2d4','c2c4','g2g3'],k=5,width=250),dict(own=['g8f6','e7e6'],k=3,width=250),None,None),
 ('Najdorf',2700,'The sharpest Sicilian there is.','n',dict(own=['e2e4','g1f3','d2d4'],k=4,width=250),dict(own=['c7c5','d7d6','a7a6'],k=6,opp='e2e4',width=250),None,None)]
for (name,r,line,man,W,Bl,tw,pace) in H:
    F.person_new(); rr=min(max(r,500),2650); a=pick(0,rr,**W); b=pick(1,rr,**Bl); feed(a,0); ns=feed(b,1)
    if name=='Bongcloud': pass
    blob=finish(ns,260,tw,pace); k='house:'+''.join(c for c in name.lower().replace('’','') if c.isalnum()); OUT.append(({'k':k,'n':name,'t':'h','r':r,'x':line,'man':man},blob)); print(name,r,len(a),'+',len(b),'games',ns,'moves',len(blob),'bytes')
EV=json.load(open('even.json')) if os.path.exists('even.json') else {}
J=[]; at=0
for m,b in OUT: J.append({**m,**({'q':EV[m['k']]} if m['k'] in EV else {}),'at':at,'len':len(b)}); at+=len(b)
j=json.dumps(J,ensure_ascii=False,separators=(',',':')).encode(); open('league-people.bin','wb').write(struct.pack('<I',len(j))+j+b''.join(b for _,b in OUT)); print(len(OUT),'players',4+len(j)+at,'bytes')
