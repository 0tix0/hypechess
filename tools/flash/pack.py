# games → flat files the trainer maps into memory
import numpy as np
mv,ck,off,facts=[],[],[0],[]
for f,site in [('data/cc1.npz',0),('data/li17.npz',1)]:
    z=np.load(f,allow_pickle=True); o=z['off']; mv.append(z['mv']); c=z['ck'].astype(np.float32)/100; ck.append(c); off.extend((o[1:]+off[-1]).tolist() if site==0 else (o[1:]+base).tolist()); base=off[-1]
    facts.append(np.stack([z['wr'],z['br'],z['res'],z['base'],z['inc'],np.full(len(o)-1,site),z['how'].astype(np.float32),z['base']*0],1).astype(np.float32))
np.concatenate(mv).tofile('mv.u16'); np.concatenate(ck).astype(np.float32).tofile('ck.f32'); np.array(off,np.int64).tofile('off.i64'); F=np.concatenate(facts); F.tofile('facts.f32'); print(len(F),'games',off[-1],'plies'); print(F[:2],F[-2:])
