# Hypechess sounds: synthesised from scratch (wood knocks, clock clicks, marimba notes). Public domain-free of third-party rights.
import numpy as np, subprocess
SR = 44100
rng = np.random.default_rng(7)
def t(sec): return np.arange(int(SR*sec))/SR
def modes(spec, dur, attack=0.0008):
    x = t(dur); y = np.zeros_like(x)
    for f, a, d in spec: y += a*np.sin(2*np.pi*f*x + rng.random()*6.28)*np.exp(-x/d)
    y *= np.minimum(1, x/attack); return y
def click(dur=0.004, cut=3000, amp=0.5):
    n = rng.standard_normal(int(SR*dur)); x = t(dur); n *= np.exp(-x/0.0012)
    # one-pole lowpass
    a = np.exp(-2*np.pi*cut/SR); out = np.zeros_like(n); s = 0
    for i, v in enumerate(n): s = (1-a)*v + a*s; out[i] = s
    return amp*out/np.abs(out).max()
def add(a, b):
    n = max(len(a), len(b)); y = np.zeros(n); y[:len(a)] += a; y[:len(b)] += b; return y
def mix(parts, total):
    y = np.zeros(int(SR*total))
    for off, s in parts: i = int(SR*off); y[i:i+len(s)] += s[:len(y)-i]
    return y
def knock(body=(105, 720, 1180), dec=(0.014, 0.010, 0.007), amp=(0.8, 0.9, 0.6)):
    return add(modes([(f, a, d) for f, a, d in zip(body, amp, dec)], 0.12), click(amp=0.7))
def marimba(f, dur=0.9, a=1.0):
    return a*modes([(f, 1.0, 0.30), (f*3.93, 0.28, 0.05), (f*9.2, 0.08, 0.015), (f*0.5, 0.0, 0.1)], dur, attack=0.002)
def save(name, y, peak=0.85):
    y = y / np.abs(y).max() * peak
    fade = int(SR*0.01); y[-fade:] *= np.linspace(1, 0, fade)
    raw = (y.astype(np.float32)).tobytes()
    subprocess.run(['ffmpeg','-v','error','-y','-f','f32le','-ar',str(SR),'-ac','1','-i','-','-b:a','96k',f'{name}.mp3'], input=raw, check=True)
save('Move', mix([(0, add(modes([(170, .9, .004), (900, 1.0, .004), (1500, .4, .003)], 0.05), click(0.002, 3800, 0.7)))], 0.07), 0.9)
save('Capture', mix([(0, add(modes([(620, .7, .012), (1150, 1.0, .013), (1450, .8, .011), (2100, .45, .008)], 0.08), click(0.003, 5000, 0.8)))], 0.13), 0.95)
# game start: a chess-clock button pressed down (two-stage mechanical click)
save('GenericNotify', mix([(0, add(click(0.006, 2500, 0.6), modes([(240, .5, .02), (1900, .4, .006)], 0.08))), (0.045, add(0.6*modes([(180, .6, .03), (1400, .3, .008)], 0.1), click(0.004, 1800, 0.3)))], 0.2), 0.8)
save('Victory', mix([(0, marimba(523.25)), (0.13, marimba(659.25)), (0.26, marimba(783.99, 1.1))], 1.4), 0.75)
save('Defeat', mix([(0, marimba(392.0)), (0.16, marimba(311.13, 1.1))], 1.3), 0.7)
save('Draw', mix([(0, marimba(440.0)), (0.16, marimba(440.0, 1.0, 0.8))], 1.2), 0.7)
# low time: clock tick-tock
save('LowTime', mix([(0, add(modes([(2600, .6, .008), (900, .4, .012)], 0.05), click(0.003, 4000, .3))), (0.22, 0.8*modes([(2100, .6, .008), (760, .4, .012)], 0.05))], 0.3), 0.6)
save('Error', mix([(0, modes([(220, 1, .04), (233, .8, .04)], 0.12))], 0.13), 0.5)
print('ok')
