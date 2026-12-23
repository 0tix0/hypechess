import json,glob,os,sys
for f in glob.glob('/home/claude/hypechess/site/data/clones/*-*.json'):
    P=json.load(open(f)); T=P['book']['tree']; n0=len(T); s0=os.path.getsize(f)
    P['book']['tree']={k:v for k,v in T.items() if sum(x[1] for x in v.values())>=2}
    P['book']['seen']=[k for k in P['book'].get('seen',[]) if sum(c.isalpha() for c in k.split(' ')[0])>=29][:6000]
    json.dump(P,open(f,'w'),separators=(',',':')); print(os.path.basename(f),n0,len(P['book']['tree']),s0,os.path.getsize(f))
