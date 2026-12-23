#!/usr/bin/env python3
# Hypechess - makes our own sounds (AGPL-3.0-or-later): python3 tools/make-sounds.py -> site/sound/<material>/*.mp3 and site/sound/tunes/*.mp3
# The knocks are designed from real recordings of wood, glass, metal, stone, cards and chips (tools/sounds/, by Kenney, kenney.nl, public domain CC0).
# What makes a move sound good: a real knock, no ringing. It has to be 20 dB down after about 10 ms, with its weight between 400 and 1000 Hz.
import numpy as np, subprocess, os
from scipy.signal import butter, sosfilt, resample_poly
SR = 44100; HERE = os.path.dirname(os.path.abspath(__file__)); OUT = os.path.join(HERE, '..', 'site', 'sound')
def load(n):
    x = np.frombuffer(subprocess.run(['ffmpeg', '-loglevel', 'error', '-i', f'{HERE}/sounds/{n}', '-f', 'f32le', '-ac', '1', '-ar', str(SR), '-'], capture_output=True, check=True).stdout, '<f4').astype(float)
    m = np.abs(x).max(); x = x[max(0, np.argmax(np.abs(x) > m * .04) - 12):]; return x / m
def many(n, ids, ext='ogg'): return [load(f'{n}{i}.{ext}') for i in ids]
SRC = {'light': many('impactWood_light_00', range(5)), 'mid': many('impactWood_medium_00', range(5)), 'soft': many('impactSoft_medium_00', range(4)), 'glass': many('impactGlass_light_00', range(4)), 'bowl': many('impactGlass_medium_00', range(4)),
       'metal': many('impactMetal_light_00', range(4)), 'rock': many('impactMining_00', range(4)), 'punch': many('impactPunch_medium_00', range(4)), 'hollow': many('impactGeneric_light_00', range(4)), 'card': many('cardPlace', (2, 3, 4), 'wav'), 'chip': many('chipLay', (1, 2, 3), 'wav')}
def flt(x, f, kind, o=2): return sosfilt(butter(o, min(f, 20000), kind, fs=SR, output='sos'), x)
def pitch(x, r): return np.interp(np.arange(0, len(x) - 1, r), np.arange(len(x)), x)   # faster = higher and shorter, like a smaller piece
def dry(x, ms):                                                                          # no ringing after the knock
    t = np.arange(len(x)) / SR * 1000; return x * np.where(t < ms, 1, np.exp(-(t - ms) / (ms * .8)))
def mix(parts, dur):
    o = np.zeros(int(SR * dur))
    for ms, g, x in parts: i = int(ms / 1000 * SR); k = min(len(x), len(o) - i); o[i:i + k] += g * x[:k]
    return o
# Every material is the same dry knock (body and weight, wood under everything, as on a real board) plus layers of its own: (recording, level, pitch, ms before it is damped, high-pass Hz)
SET = {
 'wood':    dict(body=1.98, weight=(.24, 1.75), dry=11, top=10500, add=[('chip', .22, 1.0, 9, 2000)]),
 'club':    dict(body=2.25, weight=(.14, 1.9), dry=10, top=13000, add=[('chip', .30, .82, 9, 1500), ('hollow', .55, 1.7, 9, 500)]),
 'felt':    dict(body=1.18, weight=(.42, 1.2), dry=14, top=2200, add=[('chip', .04, .8, 9, 2000)]),
 'leather': dict(body=1.42, weight=(.34, 1.45), dry=13, top=4200, add=[('punch', .50, 2.3, 13, 180), ('card', .10, .8, 14, 900)]),
 'paper':   dict(body=1.60, weight=(.20, 1.6), dry=9, top=12000, add=[('card', .55, 1.0, 22, 700)]),
 'stone':   dict(body=1.70, weight=(.30, 1.9), dry=9, top=12000, add=[('rock', .60, 2.6, 12, 700), ('chip', .26, .9, 8, 2000)]),
 'marble':  dict(body=2.45, weight=(.18, 2.0), dry=9, top=16000, add=[('chip', .36, 1.12, 9, 2000), ('glass', .24, 1.25, 16, 700)]),
 'glass':   dict(body=2.20, weight=(.12, 2.0), dry=8, top=17000, add=[('glass', .95, 1.18, 34, 500), ('chip', .16, 1.2, 8, 2500)]),
 'metal':   dict(body=1.90, weight=(.22, 1.8), dry=9, top=16000, add=[('metal', .46, .80, 40, 500), ('hollow', .30, 1.5, 12, 400)]),
 'ice':     dict(body=2.70, weight=(.10, 2.2), dry=7, top=18000, add=[('glass', .55, 1.75, 13, 900), ('chip', .42, 1.3, 9, 2500), ('crackle', .30, 1.0, 60, 2500)])}
def layer(n, i, r):
    if n == 'crackle':   # tiny cracks after the touch
        q = np.random.default_rng(40 + i); x = np.zeros(int(SR * .09))
        for t in np.sort(q.uniform(.008, .07, 6)): c = pitch(SRC['chip'][int(q.integers(0, 2))], q.uniform(1.4, 2.4))[:220] * np.exp(-np.arange(220) / 40)[:220]; j = int(t * SR); x[j:j + len(c)] += c * q.uniform(.3, 1) * (1 - t / .09)
        return x
    return pitch(SRC[n][i % len(SRC[n])], r)
def place(s, i, up=1.0, w=1.0, snap=1.0):
    m = SET[s]; a = pitch(SRC['light'][i % 5], m['body'] * up * (.94, 1.05, 1.0, 1.16, .89)[i % 5])   # the five recordings, tuned to one pitch
    b = pitch(SRC['mid'][(i * 2 + 1) % 5], m['weight'][1] * up); L = [(0, 1, dry(a, m['dry'])), (0, m['weight'][0] * w, dry(b, m['dry']))]
    for n, g, r, ms, hz in m['add']: c = flt(layer(n, i, r * up), hz, 'high'); L.append((0, g * snap / np.abs(c).max(), dry(c, ms)))
    return flt(mix(L, .3), m['top'], 'low', 1)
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
def melody(notes, D, voice, wet=.2, t60=.9):   # notes: (ms, midi, level, pan)
    o = np.zeros((2, int(SR * D)))
    for ms, n, g, p in notes: x = voice(N(n)) * g; i = int(ms / 1000 * SR); k = min(len(x), o.shape[1] - i); o[:, i:i + k] += pan(x[:k], p)
    return space(o, np.random.default_rng(9), wet, t60)
def chiptune():     # square waves, coin sound at the end: an old arcade
    def sq(f, d, duty=.25): t = np.arange(int(SR * d)) / SR; return np.where((t * f) % 1 < duty, 1.0, -1.0) * np.exp(-t / (d * .8)) * np.minimum(1, (d - t) * 200)
    o = np.zeros((2, int(SR * 1.9))); L = []
    for i, n in enumerate((60, 64, 67, 72, 76, 79, 84)): L.append((i * 42, n, .30, .06, .25, (-1) ** i * .3))
    for ms, n, d in ((310, 79, .10), (420, 79, .10), (530, 79, .10), (640, 84, .32)): L += [(ms, n, .30, d, .5, -.25), (ms, n - 5 if n == 79 else n - 8, .20, d, .25, .25), (ms, 48 if n == 79 else 36 + 12, .34, d, .5, 0)]
    for i, n in enumerate((91, 96, 91, 96, 98, 103)): L.append((960 + i * 78, n, .20, .16, .5, (-1) ** i * .6))
    for ms, n, g, d, du, p in L: x = flt(sq(N(n), d, du), 9000, 'low', 1) * g; i = int(ms / 1000 * SR); k = min(len(x), o.shape[1] - i); o[:, i:i + k] += pan(x[:k], p)
    return space(o, np.random.default_rng(2), .08, .4)
def make(s):
    F = {}
    for i, u in enumerate((1, 1.03, .97, 1.012)): F[f'Move{i + 1}'] = out(place(s, i, u), .80, drive=1.2)
    for i in range(3):   # the taken piece is knocked, then yours lands with more weight
        F[f'Capture{i + 1}'] = out(mix([(0, .80, place(s, i + 1, 1.42, .4, 1.5)), ((52, 47, 56)[i], 1, place(s, i, .90, 1.7, 1.1))], .38), .95, drive=1.5)
    F['Castle'] = out(mix([(0, .85, place(s, 1, 1.06)), (92, 1, place(s, 3, .93, 1.4))], .42), .85, drive=1.2)
    F['Check'] = out(mix([(0, 1, place(s, 2, 1.0, 1.3, 1.15)), (74, .85, place(s, 4, 1.5, .6, 1.3))], .38), .92, drive=1.4)      # knock, knock: up
    F['LowTime'] = out(mix([(0, 1, place(s, 0, 1.9, .2, 1.2)), (105, 1, place(s, 0, 1.9, .2, 1.2)), (210, 1, place(s, 0, 2.15, .2, 1.2))], .5), .75)
    F['Error'] = out(mix([(0, 1, flt(place(s, 1, .62, 2, 0), 700, 'low')), (78, .9, flt(place(s, 2, .56, 2, 0), 650, 'low'))], .3), .7)
    # a premove is a promise, not a move: the same material, only touched. Light, very short, no weight, so ten in a row stay pleasant
    F['Premove'] = out(dry(flt(place(s, 0, 1.5, 0, 1.0), 450, 'high'), 7)[:int(SR * .09)], .42); F['Cancel'] = out(mix([(0, 1, dry(place(s, 1, 1.25, 0, .6), 6)), (42, .7, dry(place(s, 1, .95, 0, .4), 7))], .14), .38)
    save(s, F)
def save(s, F):
    d = f'{OUT}/{s}'; os.makedirs(d, exist_ok=True)
    for k, x in F.items(): subprocess.run(['ffmpeg', '-y', '-loglevel', 'error', '-f', 'f32le', '-ar', str(SR), '-ac', str(x.shape[0]), '-i', '-', '-c:a', 'libmp3lame', '-b:a', '160k' if x.shape[0] > 1 else '112k', f'{d}/{k}.mp3'], input=x.T.astype('<f4').tobytes(), check=True)
def tunes():
    b = lambda br, d=.9: (lambda f: bell(f, d, br)); soft = lambda f: flt(bell(f, 1.1, .5), 3200, 'low', 1)
    save('tunes', {
        'WinBig': out(victory(), .95, .5, 1.5), 'WinArcade': out(chiptune(), .62, .2),
        'WinBells': out(melody([(0, 72, .5, -.4), (90, 76, .5, 0), (180, 79, .55, .4), (270, 84, .7, 0), (270, 76, .35, -.5), (430, 88, .5, .3), (590, 91, .55, -.2), (750, 96, .4, .2)], 2.4, b(1.2, 1.4), .34, 1.8), .8, .5), 'WinShort': out(melody([(0, 72, .6, 0), (85, 79, .7, 0), (170, 84, .85, 0), (170, 76, .4, 0)], .95, b(.9), .14, .6), .75, .3),
        'Loss': out(melody([(0, 64, .9, 0), (150, 60, .9, 0), (330, 57, 1, 0), (330, 45, .5, 0)], 1.3, soft, .12, .7), .5, .4), 'Draw': out(melody([(0, 64, .8, 0), (0, 60, .6, 0), (160, 64, .8, 0), (160, 60, .6, 0)], 1.0, soft, .12, .7), .5, .3),
        'Start': out(melody([(0, 67, .8, 0), (95, 72, 1, 0)], .8, soft, .12, .7), .55, .2), 'Promote': out(melody([(20 + i * 58, n, .55 + .1 * i, (-1) ** i * .3) for i, n in enumerate((72, 76, 79, 84))], 1.0, b(1.0, .7), .12, .6), .60, .2),
        'Notify': out(melody([(0, 76, .8, 0), (80, 81, .9, 0)], .7, soft, .1, .5), .5, .2), 'Challenge': out(melody([(0, 72, .8, 0), (110, 72, .7, 0), (220, 79, 1, 0)], 1.0, b(.6), .14, .7), .65, .3), 'Chat': out(melody([(0, 84, .8, 0)], .4, soft, .08, .4), .42, .1), 'Confirm': out(melody([(0, 79, .8, 0)], .4, soft, .08, .4), .4, .1)})
if __name__ == '__main__':
    for s in SET: make(s); print(s)
    tunes()
