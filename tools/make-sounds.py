#!/usr/bin/env python3
# Hypechess - makes our own sounds (AGPL-3.0-or-later): python3 tools/make-sounds.py -> site/sound/{wood,felt,stone}/*.mp3
# The knocks are designed from real recordings of wood, glass and chips (tools/sounds/, by Kenney, kenney.nl, public domain CC0).
# What makes a move sound good: a real knock, no ringing. It has to be 20 dB down after about 10 ms, with its weight between 400 and 1000 Hz.
import numpy as np, subprocess, os
from scipy.signal import butter, sosfilt, resample_poly
SR = 44100; HERE = os.path.dirname(os.path.abspath(__file__)); OUT = os.path.join(HERE, '..', 'site', 'sound')
def load(n):
    x = np.frombuffer(subprocess.run(['ffmpeg', '-loglevel', 'error', '-i', f'{HERE}/sounds/{n}', '-f', 'f32le', '-ac', '1', '-ar', str(SR), '-'], capture_output=True, check=True).stdout, '<f4').astype(float)
    m = np.abs(x).max(); x = x[max(0, np.argmax(np.abs(x) > m * .04) - 12):]; return x / m
SRC = {'light': [load(f'impactWood_light_00{i}.ogg') for i in range(5)], 'mid': [load(f'impactWood_medium_00{i}.ogg') for i in range(5)], 'soft': [load(f'impactSoft_medium_00{i}.ogg') for i in range(2)],
       'glass': [load(f'impactGlass_light_00{i}.ogg') for i in range(3)], 'chip': [load(f'chipLay{i}.wav') for i in (1, 2, 3)]}
def flt(x, f, kind, o=2): return sosfilt(butter(o, min(f, 20000), kind, fs=SR, output='sos'), x)
def pitch(x, r): return np.interp(np.arange(0, len(x) - 1, r), np.arange(len(x)), x)   # faster = higher and shorter, like a smaller piece
def dry(x, ms):                                                                          # no ringing after the knock
    t = np.arange(len(x)) / SR * 1000; return x * np.where(t < ms, 1, np.exp(-(t - ms) / (ms * .8)))
def mix(parts, dur):
    o = np.zeros(int(SR * dur))
    for ms, g, x in parts: i = int(ms / 1000 * SR); k = min(len(x), len(o) - i); o[i:i + k] += g * x[:k]
    return o
# r body = how high the wood sounds · weight = low thump under it · snap = the click of the base touching, above 2 kHz · dry = ms before it is damped · top = brightest it gets
SET = {'wood':  dict(body=1.98, weight=(.24, 1.75), snap=(.22, 'chip', 1.0), dry=11, top=10500),
       'felt':  dict(body=1.18, weight=(.42, 1.20), snap=(.04, 'chip', .8), dry=14, top=2200),
       'stone': dict(body=2.35, weight=(.16, 1.9), snap=(.34, 'chip', 1.12), dry=11, top=15000)}
def place(s, i, up=1.0, w=1.0, snap=1.0):
    m = SET[s]; a = pitch(SRC['light'][i % 5], m['body'] * up * (.94, 1.05, 1.0, 1.16, .89)[i % 5])   # the five recordings, tuned to one pitch
    b = pitch(SRC['mid'][(i * 2 + 1) % 5], m['weight'][1] * up); g, n, r = m['snap']; c = flt(pitch(SRC[n][i % 3], r * up), 2000, 'high'); c /= np.abs(c).max()
    x = mix([(0, 1, dry(a, m['dry'])), (0, m['weight'][0] * w, dry(b, m['dry'])), (0, g * snap, dry(c, 9))], .22)
    if s == 'stone': d = pitch(SRC['glass'][i % 3], 1.5 * up); x += mix([(0, .10 * snap, dry(d, 7))], .22)
    return flt(x, m['top'], 'low', 1)
def out(x, peak, tail=.02, drive=1.0):
    x = np.atleast_2d(x); x = np.stack([flt(c, 60, 'high') for c in x]); x = np.tanh(x / np.abs(x).max() * drive) / np.tanh(drive) * peak; k = int(SR * tail); x[:, -k:] *= np.cos(np.linspace(0, np.pi / 2, k)) ** 2; return x
# ---------- the musical ones ----------
def env(n, a, d): t = np.arange(n) / SR; return (1 - np.exp(-t / a)) * np.exp(-t / d)
def bell(f, dur=.9, bright=1.0):      # soft key + glassy top: friendly, not shrill
    n = int(SR * dur); t = np.arange(n) / SR; m = np.sin(2 * np.pi * f * 3.5 * t) * np.exp(-t / .05) * 1.6 * bright
    return (np.sin(2 * np.pi * f * t + m * .55) * env(n, .0015, .20) + .30 * np.sin(2 * np.pi * f * 2 * t) * env(n, .001, .10) + .10 * bright * np.sin(2 * np.pi * f * 5.4 * t) * env(n, .0008, .035))
def saw(f, n): t = np.arange(n) / SR; return sum(((t * f * d) % 1) * 2 - 1 for d in (1, 1.006, .994)) / 3
N = lambda s: 440 * 2 ** ((s - 69) / 12)   # midi note -> Hz
def pan(x, p): a = (p + 1) * np.pi / 4; return np.stack([x * np.cos(a), x * np.sin(a)])
def space(x, r, wet=.22, t60=1.1):    # a bright room
    n = int(SR * t60); t = np.arange(n) / SR; o = x.copy()
    for c in range(2): ir = flt(r.normal(size=n), 700, 'high') * np.exp(-t / (t60 / 6)); ir[:int(.012 * SR)] = 0; ir /= np.sqrt((ir ** 2).sum()); y = np.fft.irfft(np.fft.rfft(x[c], 2 ** 18) * np.fft.rfft(ir, 2 ** 18))[:x.shape[1]]; o[c] += y * wet
    return o
def victory():
    # a climbing roll, a hit, a big warm chord, a hook you remember, then a shower of coins that thins out
    r = np.random.default_rng(7); D = 2.9; o = np.zeros((2, int(SR * D)))
    def put(ms, x, g=1.0, p=0.0): i = int(ms / 1000 * SR); s = pan(x * g, p); k = min(s.shape[1], o.shape[1] - i); o[:, i:i + k] += s[:, :k]
    for i, s in enumerate((60, 64, 67, 72, 74, 76, 79, 84)): put(i * 34, bell(N(s), .35), .30 + i * .045, (-1) ** i * .45)
    n = int(SR * .29); t = np.arange(n) / SR; w = r.normal(size=n); put(0, (flt(w, 1200, 'high') * (t / t[-1]) ** 3), .16)                       # breath in
    H = 285; n = int(SR * .42); t = np.arange(n) / SR; put(H, np.sin(2 * np.pi * (48 * t + 95 * .045 * (1 - np.exp(-t / .045)))) * np.exp(-t / .13), .95)      # boom
    n = int(SR * .2); t = np.arange(n) / SR; put(H, flt(r.normal(size=n), 1700, 'high') * np.exp(-t / .032), .17); put(H, dry(pitch(SRC['light'][0], 1.7), 15), .8)
    n = int(SR * 1.5); t = np.arange(n) / SR
    for s, p in ((48, 0), (55, -.4), (60, .4), (64, -.6), (67, .6), (72, 0), (74, .2)):                                                              # C with an added ninth
        x = saw(N(s), n); lo, hi = flt(x, 700, 'low'), flt(x, 3400, 'low'); k = np.exp(-t / .16); put(H, (lo * (1 - k) + hi * k) * env(n, .004, .42) * (1 - .55 * np.exp(-t / .05)), .105, p)
    for ms, s, g in ((0, 79, .5), (0, 76, .4), (130, 84, .55), (260, 88, .55), (390, 91, .75), (390, 84, .4), (390, 96, .28)): put(H + ms, bell(N(s), 1.2), g * .62, .15)     # the hook: G C E G
    P = (84, 86, 88, 91, 93, 96, 98, 100, 103); T = H + 470
    for i in range(30): s = P[min(8, int(r.integers(0, 6) + i * .12))]; put(T, bell(N(s), .4, 1.4), .17 * (1 - i / 38), r.uniform(-.9, .9)); T += 26 + i * 2.1 + r.uniform(0, 16)
    return space(o, r)
def tune(notes, D, g=.8):
    o = np.zeros((2, int(SR * D)))
    for ms, s, a in notes: x = flt(bell(N(s), 1.1, .5), 3200, 'low', 1); i = int(ms / 1000 * SR); k = min(len(x), o.shape[1] - i); o[:, i:i + k] += pan(x[:k] * a * g, 0)
    return space(o, np.random.default_rng(3), .12, .7)
def make(s):
    F = {}
    for i, u in enumerate((1, 1.03, .97, 1.012)): F[f'Move{i + 1}'] = out(place(s, i, u), .80, drive=1.2)
    for i in range(3):   # the taken piece is knocked, then yours lands with more weight
        F[f'Capture{i + 1}'] = out(mix([(0, .80, place(s, i + 1, 1.42, .4, 2.2)), ((52, 47, 56)[i], 1, place(s, i, .90, 1.7, 1.2))], .3), .95, drive=1.5)
    F['Castle'] = out(mix([(0, .85, place(s, 1, 1.06)), (92, 1, place(s, 3, .93, 1.4))], .34), .85, drive=1.2)
    F['Check'] = out(mix([(0, 1, place(s, 2, 1.0, 1.3, 1.3)), (74, .85, place(s, 4, 1.5, .6, 1.8))], .3), .92, drive=1.4)      # knock, knock: up
    F['LowTime'] = out(mix([(0, 1, place(s, 0, 1.9, .2, 1.5)), (105, 1, place(s, 0, 1.9, .2, 1.5)), (210, 1, place(s, 0, 2.15, .2, 1.5))], .4), .75)
    F['Error'] = out(mix([(0, 1, flt(place(s, 1, .62, 2, 0), 700, 'low')), (78, .9, flt(place(s, 2, .56, 2, 0), 650, 'low'))], .3), .7)
    p = np.zeros((2, int(SR * 1.0))); k = place(s, 0); p[:, :len(k)] += k * .9
    for i, n in enumerate((72, 76, 79, 84)): x = bell(N(n), .7) * (.26 + .05 * i); j = int((.06 + i * .058) * SR); p[:, j:j + len(x)] += pan(x, (-1) ** i * .3)[:, :p.shape[1] - j]
    F['Promote'] = out(space(p, np.random.default_rng(5), .12, .6), .80, .2)
    F['GenericNotify'] = out(tune([(0, 67, .8), (95, 72, 1)], .8), .55, .2); F['Victory'] = out(victory(), .95, .5, 1.5)
    F['Defeat'] = out(tune([(0, 64, .9), (150, 60, .9), (330, 57, 1), (330, 45, .5)], 1.3), .5, .4); F['Draw'] = out(tune([(0, 64, .8), (0, 60, .6), (160, 64, .8), (160, 60, .6)], 1.0), .5, .3)
    d = f'{OUT}/{s}'; os.makedirs(d, exist_ok=True)
    for k, x in F.items(): subprocess.run(['ffmpeg', '-y', '-loglevel', 'error', '-f', 'f32le', '-ar', str(SR), '-ac', str(x.shape[0]), '-i', '-', '-c:a', 'libmp3lame', '-b:a', '160k' if x.shape[0] > 1 else '112k', f'{d}/{k}.mp3'], input=x.T.astype('<f4').tobytes(), check=True)
if __name__ == '__main__':
    for s in SET: make(s); print(s)
