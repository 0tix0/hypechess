# the trained network → a file small enough for a phone: every row in 8 bits with its own scale
import numpy as np, sys, struct
H1,H2,TB=384,128,32; IN,MR=3447,832
src,dst=sys.argv[1],sys.argv[2]; a=np.fromfile(src,np.float32); shapes=[('w0',(1,H1)),('w',(IN,H1)),('d',(H1,H2)),('db',(1,H2)),('m',(MR,H2)),('mb',(1,MR)),('t',(H2,TB)),('tb',(1,TB)),('tm',(MR,TB)),('v',(H2,3)),('vb',(1,3))]
# C puts the arrays one after another; all sizes are multiples of 4 bytes, so there is no padding
tot=sum(int(np.prod(s)) for _,s in shapes); assert tot==len(a) or tot<=len(a)<tot+32,(tot,len(a)); o=0; q=[]; sc=[]; back=[]
for n,s in shapes:
    k=int(np.prod(s)); x=a[o:o+k].reshape(s); o+=k; m=np.abs(x).max(1,keepdims=True)/127; m[m==0]=1e-9; r=np.round(x/m).astype(np.int8); q.append(r.tobytes()); sc.append(m.astype(np.float32).ravel()); back.append((r*m).astype(np.float32).ravel())
S=np.concatenate(sc); open(dst,'wb').write(struct.pack('<II',len(S),tot)+S.tobytes()+b''.join(q)); b=np.concatenate(back+[a[tot:]]); b.astype(np.float32).tofile(src+'.q8'); print(dst,8+S.nbytes+tot,'bytes, rows',len(S))
