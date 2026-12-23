# 30-second games from chess.com's public API, spread evenly over ratings. One request at a time, as they ask.
import json, re, time, random, gzip, urllib.request, collections, sys
random.seed(3); UA={'User-Agent':'hypechess.pro research (contact@hypechess.pro)','Accept-Encoding':'gzip'}
def get(u):
    for k in range(4):
        try:
            r=urllib.request.urlopen(urllib.request.Request(u,headers=UA),timeout=40); b=r.read()
            return json.loads(gzip.decompress(b) if r.headers.get('Content-Encoding')=='gzip' else b)
        except urllib.error.HTTPError as e:
            if e.code==429: time.sleep(20); continue
            return None
        except Exception: time.sleep(2)
    return None
band=lambda r:max(3,min(13,r//200))   # 600..2600+
Q=collections.defaultdict(list); known=set(); have=collections.Counter(); seen=set(); out=open('games.ndjson','a')
for g in json.load(open('/home/claude/hypechess/site/data/cc/bus/games.json')):
    if g['tc']=='30' and g.get('or') and g['opp'].lower() not in known: known.add(g['opp'].lower()); Q[band(g['or'])].append(g['opp'].lower())
CLK=re.compile(r'%clk (\d+):(\d+):([\d.]+)'); T0=time.time(); n=0; users=0; LIM=float(sys.argv[1])*60
def take(u,full):
    global n,users
    k=0
    for ym in ('2026/12','2026/11')[:2 if full else 1]:
        d=get(f'https://api.chess.com/pub/player/{u}/games/{ym}')
        for g in (d or {}).get('games',[]):
            if g.get('time_control')!='30' or g.get('rules')!='chess' or not g.get('rated') or g['uuid'] in seen: continue
            w,b=g['white'],g['black']; c=[round(int(x)*3600+int(y)*60+float(z),1) for x,y,z in CLK.findall(g.get('pgn',''))]
            if len(c)<12 or 'SetUp' in g['pgn']: continue
            seen.add(g['uuid']); k+=1; n+=1
            out.write(json.dumps([g['uuid'],w['username'].lower(),b['username'].lower(),w['rating'],b['rating'],w['result'],b['result'],g['end_time'],g['tcn'],c],separators=(',',':'))+'\n')
            for p in (w,b):
                x=p['username'].lower()
                if x not in known: known.add(x); Q[band(p['rating'])].append(x)
                have[band(p['rating'])]+=1
        if k>400: break
    users+=1; out.flush()
take('bus',True)
while time.time()-T0<LIM:
    bs=[b for b in Q if Q[b]]
    if not bs: break
    b=min(bs,key=lambda b:have[b]); take(Q[b].pop(random.randrange(len(Q[b]))),False)
    if users%25==0: print(round(time.time()-T0),users,n,dict(sorted(have.items())),flush=True)
print('done',users,n,dict(sorted(have.items())))
