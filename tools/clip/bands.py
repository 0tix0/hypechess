import sys,numpy as np; from scipy.io import wavfile; from scipy.signal import butter,sosfiltfilt
r,x=wavfile.read(sys.argv[1]); x=x.astype(float).mean(1)/32768; B=60/140; print('beats      '+' '.join(f'{n:>8}' for n in ('<90','90-250','250-1k','1-4k','4k+','all')))
for a,b in ((0,4),(4,5),(5,9),(9,11.5),(11.5,12),(12,14),(14,20),(20,28)):
    y=x[int(a*B*r):int(b*B*r)]; o=[]
    for lo,hi in ((20,90),(90,250),(250,1000),(1000,4000),(4000,18000)): o.append(20*np.log10(np.sqrt((sosfiltfilt(butter(3,(lo,hi),'band',fs=r,output='sos'),y)**2).mean())+1e-9))
    print(f'{a:>4}-{b:<5} '+' '.join(f'{v:8.1f}' for v in o+[20*np.log10(np.sqrt((y**2).mean()))]))
