# the pieces of "A Beautiful Game" (ASWF, CC BY 4.0): one mesh each, fewer triangles, packed small
import json, numpy as np, struct, sys
from scipy.sparse import coo_matrix
D='gsa/Models/ABeautifulGame/glTF/'; g=json.load(open(D+'ABeautifulGame.gltf')); B=open(D+'ABeautifulGame.bin','rb').read()
def acc(i):
    a=g['accessors'][i]; v=g['bufferViews'][a['bufferView']]; o=v.get('byteOffset',0)+a.get('byteOffset',0); t={5126:'<f4',5123:'<u2',5125:'<u4'}[a['componentType']]; n={'SCALAR':1,'VEC2':2,'VEC3':3,'VEC4':4}[a['type']]; st=v.get('byteStride',0); sz=np.dtype(t).itemsize*n
    if st and st!=sz: return np.stack([np.frombuffer(B,t,n,o+k*st) for k in range(a['count'])])
    return np.frombuffer(B,t,a['count']*n,o).reshape(a['count'],n)
def mesh(i): p=g['meshes'][i]['primitives'][0]; return acc(p['attributes']['POSITION']).astype(np.float64), acc(p['indices']).reshape(-1,3).astype(np.int64)
for k,(n,i) in enumerate([('K',0),('Q',2),('P',6),('Ptop',5),('R',9),('N',11),('B',13)]):
    v,f=mesh(i); print(n, len(v), len(f), v.min(0).round(4), v.max(0).round(4))

import fast_simplification as fs
def weld(v,f,eps=1e-6):
    q=np.round(v/eps).astype(np.int64); u,ix,inv=np.unique(q,axis=0,return_index=True,return_inverse=True); f=inv.reshape(-1)[f]; ok=(f[:,0]!=f[:,1])&(f[:,1]!=f[:,2])&(f[:,0]!=f[:,2]); return v[ix],f[ok]
def crease(v,f,deg=42):
    # corner normals: neighbours count only when they lie nearly in the same plane; corners that agree share a vertex
    a,b,c=v[f[:,0]],v[f[:,1]],v[f[:,2]]; n=np.cross(b-a,c-a); A=np.linalg.norm(n,axis=1,keepdims=True); fn=n/np.maximum(A,1e-20); cos=np.cos(np.radians(deg)); at=[[] for _ in range(len(v))]
    for i,t in enumerate(f):
        for k in t: at[k].append(i)
    V=[];N=[];F=np.zeros_like(f); seen={}
    for i,t in enumerate(f):
        for j,k in enumerate(t):
            L=np.array(at[k]); m=fn[L]@fn[i]>cos; s=(n[L[m]]).sum(0); s/=np.linalg.norm(s)+1e-20; key=(k,*np.round(s*24).astype(int)); 
            if key not in seen: seen[key]=len(V); V.append(v[k]); N.append(s)
            F[i,j]=seen[key]
    return np.array(V),np.array(N),F
def octa(n):
    n=np.where(np.abs(n).sum(1,keepdims=True)>1e-9,n,[0.,1.,0.]); p=n/np.abs(n).sum(1,keepdims=True); o=p[:,:2].copy(); neg=p[:,2]<0; o[neg]=(1-np.abs(p[neg][:,[1,0]]))*np.where(p[neg][:,:2]>=0,1,-1); return np.clip(np.round(o*127),-127,127).astype(np.int8)
SQ=0.0625; out=bytearray(); index={}
def knight(size=1024):
    from PIL import Image; from scipy.ndimage import distance_transform_edt
    p=g['meshes'][11]['primitives'][0]['attributes']; v,f=mesh(11); uv=acc(p['TEXCOORD_0']).astype(np.float64); n=acc(p['NORMAL']).astype(np.float64); T=acc(p['TANGENT']).astype(np.float64) if 'TANGENT' in p else None
    a,b,c=v[f[:,0]],v[f[:,1]],v[f[:,2]]; ua,ub,uc=uv[f[:,0]],uv[f[:,1]],uv[f[:,2]]
    if T is None:
        e1,e2=b-a,c-a; d1,d2=ub-ua,uc-ua; r=1/(d1[:,0]*d2[:,1]-d2[:,0]*d1[:,1]+1e-20); t=(e1*d2[:,1:2]-e2*d1[:,1:2])*r[:,None]; bt=(e2*d1[:,0:1]-e1*d2[:,0:1])*r[:,None]; tt=np.zeros_like(v); bb=np.zeros_like(v)
        for j in range(3): np.add.at(tt,f[:,j],t); np.add.at(bb,f[:,j],bt)
        t=tt-n*(tt*n).sum(1,keepdims=True); t/=np.linalg.norm(t,axis=1,keepdims=True)+1e-20; w=np.sign((np.cross(n,t)*bb).sum(1)); T=np.hstack([t,w[:,None]])
    nm=np.asarray(Image.open(D+'Knight_normal.jpg').convert('RGB').resize((size,size),Image.LANCZOS)).astype(np.float64)/127.5-1; ao=np.asarray(Image.open(D+'Knight_ORM.jpg').convert('RGB').resize((size,size),Image.LANCZOS))[:,:,0].astype(np.float64)
    N=np.zeros((size,size,3)); hit=np.zeros((size,size),bool); U=uv%1.0
    for i,t in enumerate(f):
        q=uv[t]*size-.5; lo=np.floor(q.min(0)).astype(int); hi=np.ceil(q.max(0)).astype(int); X,Y=np.meshgrid(np.arange(lo[0],hi[0]+1),np.arange(lo[1],hi[1]+1)); d=(q[1,1]-q[2,1])*(q[0,0]-q[2,0])+(q[2,0]-q[1,0])*(q[0,1]-q[2,1])
        if abs(d)<1e-12: continue
        l0=((q[1,1]-q[2,1])*(X-q[2,0])+(q[2,0]-q[1,0])*(Y-q[2,1]))/d; l1=((q[2,1]-q[0,1])*(X-q[2,0])+(q[0,0]-q[2,0])*(Y-q[2,1]))/d; l2=1-l0-l1; m=(l0>-.02)&(l1>-.02)&(l2>-.02)
        if not m.any(): continue
        L=np.stack([l0[m],l1[m],l2[m]],1); x,y=X[m]%size,Y[m]%size; nn=L@n[t]; tt=L@T[t,:3]; bb=np.cross(nn,tt)*T[t[0],3]; s_=nm[y,x]; o=tt*s_[:,0:1]*1.25+bb*s_[:,1:2]*1.25+nn*s_[:,2:3]; N[y,x]=o/np.linalg.norm(o,axis=1,keepdims=True); hit[y,x]=True
    ix=distance_transform_edt(~hit,return_distances=False,return_indices=True); N=N[ix[0],ix[1]]; ao=ao[ix[0],ix[1]]; o=octa(N.reshape(-1,3)).reshape(size,size,2).astype(int)+128
    Image.fromarray(np.dstack([o[:,:,0],o[:,:,1],ao]).clip(0,255).astype(np.uint8)).save('knight.jpg',quality=88,subsampling=0); return v/SQ,f,n,uv

def get(n):
    if n=='P':
        v,f=mesh(6); w,h=mesh(5); w=w+np.array([-0.03125,-0.014927,0.03125]); return np.vstack([v,w]),np.vstack([f,h+len(v)])
    return mesh({'K':0,'Q':2,'R':9,'N':11,'B':13}[n])
kv,kf,kn,ku=knight(); lo,hi=kv.min(0),kv.max(0); s_=(hi-lo).max(); rec=np.zeros(len(kv),dtype=[('p','<u2',3),('n','i1',2),('t','<u2',2)]); rec['p']=np.round((kv-lo)/s_*65535); rec['n']=octa(kn); u0=np.floor(ku.min(0)); rec['t']=np.round((ku-u0)/2*65535).clip(0,65535); vo=len(out); out+=rec.tobytes(); out+=b'\0'*((-len(out))%4); io=len(out); out+=kf.astype('<u2').tobytes(); index['N']=dict(vo=vo,vn=len(kv),io=io,n=int(kf.size),lo=[round(float(x),5) for x in lo],s=round(float(s_),5),uv=1); print('N full',len(kv),len(kf),'uv',ku.min(0),ku.max(0))
for n in 'PNBRQK':
    v,f=get(n); v=v/SQ; v,f=weld(v,f,1e-4)
    for lod,T in ([x for x in (('hi',{'P':4200,'N':7000,'B':6500,'R':6500,'Q':8000,'K':8000}[n]),('lo',{'P':700,'N':1300,'B':1000,'R':1000,'Q':1300,'K':1300}[n])) if not (n=='N' and x[0]=='hi')]):
        p,t=fs.simplify(v.astype(np.float32),f.astype(np.int32),target_reduction=max(0,1-T/len(f)),agg=5) if len(f)>T else (v,f); p,t=weld(p.astype(np.float64),t.astype(np.int64),1e-5); V,N,F=crease(p,t); lo,hi=V.min(0),V.max(0); s=(hi-lo).max()
        q=np.round((V-lo)/s*65535).astype(np.uint16); o=octa(N); rec=np.zeros(len(V),dtype=[('p','<u2',3),('n','i1',2)]); rec['p']=q; rec['n']=o; while_=(-len(out))%4; out+=b'\0'*while_; vo=len(out); out+=rec.tobytes(); out+=b'\0'*((-len(out))%4); io=len(out); out+=F.astype('<u2').tobytes()
        index[n+('' if lod=='hi' else '_')]=dict(vo=vo,vn=len(V),io=io,n=int(F.size),lo=[round(float(x),5) for x in lo],s=round(float(s),5)); print(n,lod,len(V),len(F),lo.round(3),hi.round(3))
head=json.dumps(index,separators=(',',':')).encode(); head+=b' '*((-len(head)-4)%4); open('men.bin','wb').write(struct.pack('<I',len(head))+head+bytes(out)); import gzip; print(len(head)+4+len(out), 'bytes, gz', len(gzip.compress(bytes(out),9)))
