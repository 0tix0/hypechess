import numpy as np, sys
from shapely.geometry import Polygon, Point, box, LineString, MultiPolygon
from shapely.ops import unary_union as U
from shapely.affinity import translate as T, scale
def bz(*segs):  # list: points or (c1,c2,p) curves
    out=[segs[0]]
    for s in segs[1:]:
        if len(s)==2 and not hasattr(s[0],'__len__'): out.append(s)
        else:
            a,b,c,d=map(np.array,(out[-1],*s)); out+= [tuple((1-t)**3*a+3*(1-t)**2*t*b+3*(1-t)*t*t*c+t**3*d) for t in np.linspace(0,1,28)[1:]]
    return Polygon(out).buffer(0)
def sym(*right):  # right half from top to bottom, mirrored
    p=bz(*right); return U([p,scale(p,-1,1,origin=(50,0))]).buffer(.01)
def soft(g,r=2.2,q=1.6): return g.buffer(-r,quad_segs=12).buffer(r+q,quad_segs=12).buffer(-q,quad_segs=12)   # same radius on every corner, inside and out
def foot(w,t=5): return Polygon([(50-w+t,82.5),(50+w-t,82.5),(50+w,94),(50-w,94)])      # a cut block, not a pill
def flare(y,a,b,k=.62): return sym((50,y),(50+a,y),((50+a,y+(83-y)*k),(50+a+(b-a)*.45,78),(50+b,83)),(50,83))
def disc(w,y,h): return Polygon([(50-w,y+h*.5),(50-w+2.5,y),(50+w-2.5,y),(50+w,y+h*.5),(50+w-2.5,y+h),(50-w+2.5,y+h)])
bar=lambda w,y,h:box(50-w,y,50+w,y+h)
line=lambda pts,w:LineString(pts).buffer(w/2,cap_style='flat',join_style='round')
def curve(a,b,c,d,w): t=np.linspace(0,1,30)[:,None]; a,b,c,d=map(np.array,(a,b,c,d)); return LineString((1-t)**3*a+3*(1-t)**2*t*b+3*(1-t)*t*t*c+t**3*d).buffer(w/2,cap_style='flat')
S={}
S['P']=(U([Point(50,34).buffer(17.5,quad_segs=40),sym((50,52),(63.5,52),((61,61),(64,74),(71.5,83)),(50,83)),foot(28)]),[bar(40,50.2,3.6)])
S['R']=(U([Polygon([(22,16),(78,16),(75,41),(25,41)]).difference(U([box(36.5,10,44,26.5),box(56,10,63.5,26.5)])),flare(38,19,26,.5),foot(34)]),[bar(40,41,3.4)])
S['B']=(U([sym((50,11),((55,15),(72,29),(72,43)),((72,51),(68,55),(65,58)),(50,58)),Point(50,11).buffer(6.3,quad_segs=24),sym((50,55),(65,55),((63,64),(67,76),(76,83)),(50,83)),foot(34)]),[line([(51.5,43),(75,20.5)],5.2),bar(40,56,3.4)])
S['Q']=(U([Polygon([(27.5,60),(15.5,26),(36,43.5),(50,17),(64,43.5),(84.5,26),(72.5,60)]),Point(16.5,24).buffer(7,quad_segs=24),Point(50,14.5).buffer(7,quad_segs=24),Point(83.5,24).buffer(7,quad_segs=24),flare(58,22,27,.3),foot(34)]),[bar(40,60,3.6)])
S['K']=(U([box(45.5,3.5,54.5,36),box(37.5,10.8,62.5,19.8),sym((50,29),((57,24.5),(82,23),(82,41)),((82,49),(76,54),(72.5,60)),(50,60)),flare(58,22,27,.3),foot(34)]),[bar(40,60,3.6)])
kn=bz((29,83),((29,69),(46,63),(49,51.5)),((44,56),(38,56),(32,60.5)),((27.5,64),(22,62.5),(19,58)),((15.5,53),(15.5,48),(19,44.5)),((26,38),(29,34),(31.5,27)),((33.5,21.5),(38,17.5),(43,15.5)),(45,4.5),(56.5,14),((80,20),(86,51),(76,83)))
S['N']=(U([kn,foot(34)]),[curve((54.5,11),(69,23),(74,50),(64.5,84),3.6),Point(40.5,32).buffer(2.7),line([(15,54.5),(26,51.5)],2.8)])
# where the light ends: the same profile, pulled in toward the middle
IN={'P':U([Point(50,34).buffer(17.5,quad_segs=40),sym((50,52),(63.5,52),((61,61),(64,74),(71.5,83)),(50,83))]),'R':U([Polygon([(22,10),(78,10),(75,42),(25,42)]),flare(40,19,26,.5)]),'B':U([sym((50,0),(55,10),((62,17),(72,30),(72,43)),((72,51),(68,55),(65,58)),(50,58)),sym((50,55),(65,55),((63,64),(67,76),(76,83)),(50,83))]),
'Q':Polygon([(27.5,61),(20,0),(80,0),(72.5,61),(77,83),(23,83)]),'K':Polygon([(20,0),(80,0),(76,40),(73,61),(77,83),(23,83),(27,61),(24,40)])}
gap=bar(60,81,3.4)       # the one cut every piece shares
def path(g,p=2):
    s=''
    for q in ([g] if g.geom_type=='Polygon' else list(getattr(g,'geoms',[]))):
        if q.geom_type!='Polygon' or q.area<.4: continue
        for r in (q.exterior,*q.interiors): c=list(r.simplify(.045).coords)[:-1]; s+='M'+'L'.join(f'{x:.{p}f} {y:.{p}f}' for x,y in c)+'Z'
    return s
C={'w':('#ffffff','#ccd2d7','#2b3036'),'b':('#565b61','#3a3e43','#16181b')}
def build(out,ow=2.7,sh=9):
    import os; os.makedirs(out,exist_ok=True)
    for n,(g,cuts) in S.items():
        g=soft(g); cut=U([*cuts,gap]).intersection(g); body=soft(g.difference(cut),.9,.5)
        if n=='N': shade=U([body.intersection(box(70,82,100,100)),*[q for q in body.geoms if q.centroid.x>62 and q.centroid.y<80]])
        else: shade=body.intersection(box(50,0,100,100)).difference(U([scale(IN[n],.42,1,origin=(50,0)),box(40,82,50+.42*(27 if n=='P' else 33),100)]))
        shade=shade.buffer(-.3).buffer(.3)
        for c,(a,b,o) in C.items(): open(f'{out}/{c}{n}.svg','w').write(f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100"><path d="{path(g.buffer(ow,quad_segs=12))}" fill="{o}"/><path d="{path(body)}" fill="{a}"/><path d="{path(shade)}" fill="{b}"/></svg>')
if __name__=='__main__': build('pro')
