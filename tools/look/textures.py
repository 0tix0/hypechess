# grey sheets for a whole 8x8 board. 128 = leave the colour alone, lighter / darker = lift / shade it. Every square is a different cut
import numpy as np; from PIL import Image; from scipy.ndimage import gaussian_filter as gf, map_coordinates as mc, sobel, uniform_filter1d as uf; from scipy.spatial import cKDTree
S=160; N=8*S; R=np.random.default_rng(11); nrm=lambda a:(a-a.mean())/(a.std()+1e-9)
def noise(shape,s): return nrm(gf(R.normal(size=shape),s,mode='wrap'))
def fbm(shape,sc,ws): return nrm(sum(w*noise(shape,s) for s,w in zip(sc,ws)))
def light(h,k=1.0): return nrm(-(sobel(h,0,mode='wrap')*.8+sobel(h,1,mode='wrap')*.6))*k       # lit from the top left
def cuts(big,rot=lambda d:0,flip=True):   # 64 different pieces of one large sheet; d: is it a dark square
    o=np.zeros((N,N)); H,W=big.shape
    for y in range(8):
        for x in range(8):
            k=rot((x+y)%2); a,b=R.integers(0,H-S+1),R.integers(0,W-S+1); p=np.rot90(big[a:a+S,b:b+S],k)
            if flip and R.random()<.5: p=p[::-1] if k%2==0 else p[:,::-1]
            o[y*S:y*S+S,x*S:x*S+S]=p
    return o
def seam(o,d=9,w=1.0):    # a hairline where squares meet, so they look inlaid
    t=np.arange(N)%S; e=np.minimum(t,S-1-t); f=np.exp(-(e/w)**2); return o-d*np.maximum(f[:,None],f[None])
def save(n,o,q=82):
    im=np.clip(128+o,0,255).astype(np.uint8); Image.fromarray(im).save(f'tex/{n}.webp',quality=q,method=6); print(n,round(float(o.std()),1),__import__('os').path.getsize(f'tex/{n}.webp')//1024,'KB')
B=(1000,1000)
# stone: soft clouds, a breath of grain, a few pale scratches
c=fbm(B,(90,34,13,5),(1,.75,.45,.25)); v=np.exp(-np.abs(fbm(B,(60,22,8),(1,.6,.25)))*16)*np.clip(noise(B,70),0,1.6); save('stone',seam(cuts(c*6.5+v*3+noise(B,.7)*1.6,lambda d:R.integers(0,4)),5))
# marble: veins from bent noise, thick ones fading into thin ones
yy,xx=np.mgrid[0:1000,0:1000].astype(float); wx,wy=fbm(B,(110,45,16,5),(1,.42,.16,.06)),fbm(B,(110,45,16,5),(1,.42,.16,.06)); w=np.sin((xx*.55+yy*.83)/58+wx*1.15); big=np.exp(-(np.abs(w)*9)**.75)*np.clip(.75+noise(B,60)*.6,0,1.7)
w2=np.sin((xx*.86+yy*.35)/37+wy*1.3); thin=np.exp(-(np.abs(w2)*22)**.8)*np.clip(noise(B,45),0,1.6); save('marble',seam(cuts(c*3.2-20*gf(big,.8)-13*gf(thin,.6)-gf(big,14)*9+4,lambda d:R.integers(0,2)*2,flip=False),6))
# wood: long bent rings, pores along the grain, light squares lie across, dark squares stand up
G=(1400,1400); yy,xx=np.mgrid[0:1400,0:1400].astype(float); bend=nrm(gf(R.normal(size=G),(34,190),mode='wrap')); bend2=nrm(gf(R.normal(size=G),(9,120),mode='wrap')); u=yy/15+bend*2.6+bend2*.42; ring=u-np.floor(u); rings=ring**2.2-.31; tone=nrm(gf(R.normal(size=G),(26,400),mode='wrap')); pore=nrm(gf(R.normal(size=G),(.55,16),mode='wrap')); fine=nrm(gf(R.normal(size=G),(.9,60),mode='wrap')); pores=-np.clip(pore-1.35,0,2)*(.5+ring)
save('wood',seam(cuts(-rings*25+tone*7+fine*4.2+pores*15,lambda d:d),16,.9))
# linen: two sets of uneven threads going over and under each other
def linen(n=1000,p=5.0):
    y,x=np.mgrid[0:n,0:n].astype(float); jx=nrm(gf(R.normal(size=(n,n)),(120,2.2),mode='wrap'))*.55; jy=nrm(gf(R.normal(size=(n,n)),(2.2,120),mode='wrap'))*.55; a=(x+jx)/p; b=(y+jy)/p; warp=np.cos((a%1-.5)*np.pi); weft=np.cos((b%1-.5)*np.pi); over=(np.floor(a)+np.floor(b))%2; fa=nrm(gf(R.normal(size=(n,n)),(60,1.6),mode='wrap')); fb=nrm(gf(R.normal(size=(n,n)),(1.6,60),mode='wrap')); wa=np.cos((b%1-.5)*np.pi)**.6; wb=np.cos((a%1-.5)*np.pi)**.6
    return np.where(over>0,warp*wa*26+fa*5,weft*wb*26+fb*5-3)
l=linen(); l=l-l.mean(); save('linen',seam(cuts(gf(l,.45)*1.15+noise(B,60)*2.5,lambda d:d),8),78)
# brushed metal: long hairlines plus the broad sheen metal has, turned on every other square
m=nrm(gf(R.normal(size=B),(.45,70),mode='wrap'))*4+nrm(gf(R.normal(size=B),(2.2,220),mode='wrap'))*2.2; o=cuts(m,lambda d:d); t=np.linspace(-1,1,S); sh=(np.exp(-((t+.25)/.42)**2)*20-9)[:,None]*np.ones(S)
for y in range(8):
    for x in range(8): q=sh if (x+y)%2==0 else sh.T; o[y*S:y*S+S,x*S:x*S+S]+=q
save('metal',seam(o,20,1.1),80)
# leather: pebbles from scattered points, lit from one side
P=R.random((26000,2))*1000; T=cKDTree(np.vstack([P+[dx,dy] for dx in(-1000,0,1000) for dy in(-1000,0,1000)])); yy,xx=np.mgrid[0:1000,0:1000]; wj=noise(B,4)*1.1; d,_=T.query(np.c_[(yy+wj).ravel(),(xx+wj.T).ravel()],k=2); e=(d[:,1]-d[:,0]).reshape(B); h=gf(np.minimum(e,2.6)**.8,.75); save('leather',seam(cuts(light(h,7)+nrm(h)*4+noise(B,60)*3,lambda d:R.integers(0,1)),16,1.6),80)
# paper: pressed fibres
f=sum(nrm(np.maximum(0,nrm(gf(R.normal(size=B),s,mode='wrap'))-.9)) for s in((.7,7),(7,.7),(1.1,4),(4,1.1))); save('paper',cuts(light(gf(fbm(B,(14,3,1.1),(.5,.5,1)),.4),3.4)+nrm(f)*1.8+noise(B,60)*2.5,lambda d:R.integers(0,4)),80)
t=np.arange(S)+.5; e=lambda k:np.exp(-(k/5.5)); yy,xx=np.meshgrid(t,t,indexing='ij')
# glass: one diagonal reflection per square
d=(xx+yy)/S; gl=np.where(d<.92,1,0); gl=gf(gl.astype(float),1.2)*(16-10*d)+e(yy)*34+e(xx)*18-e(S-yy)*20-e(S-xx)*14-4; save('glass',np.tile(gl,(8,8)),90)

# ice: a frozen lake. Straight fracture lines that branch, white frost along them, small trapped bubbles, one soft shine across
def ice(n=1000):
    from PIL import ImageDraw
    im=Image.new('L',(n*2,n*2),0); d=ImageDraw.Draw(im); q=np.random.default_rng(23)
    def crack(x,y,a,L,w):
        for _ in range(int(L/46)):
            nx,ny=x+np.cos(a)*46,y+np.sin(a)*46; d.line((x,y,nx,ny),fill=int(150+60*w/3),width=max(1,int(w))); x,y=nx,ny; a+=q.normal()*.13
            if q.random()<.13 and w>1: crack(x,y,a+q.choice([-1,1])*q.uniform(.5,1.1),L*q.uniform(.25,.5),w*.6)
    for _ in range(26): crack(q.uniform(0,2*n),q.uniform(0,2*n),q.uniform(0,6.3),q.uniform(500,1500),q.uniform(2,4))
    c=np.asarray(im.resize((n,n),Image.LANCZOS),float)/255; frost=gf(c,5)*np.clip(1+noise((n,n),6)*.7,0,3); b=np.zeros((n,n))
    yy,xx=np.mgrid[-9:10,-9:10]
    for _ in range(150): x,y,r=q.integers(12,n-12),q.integers(12,n-12),q.uniform(1.5,6); e=np.hypot(xx,yy); b[y-9:y+10,x-9:x+10]+=np.exp(-((e-r)/1.0)**2)*q.uniform(.4,1)
    return c*46+frost*60+b*9+fbm((n,n),(80,26),(1,.4))*3.2
o=cuts(ice(),lambda d:R.integers(0,4)); yy,xx=np.meshgrid(t,t,indexing='ij'); sh=np.exp(-(((xx+yy)/S-.55)/.16)**2)*9; save('ice',seam(o-5+np.tile(sh,(8,8)),9),82)
