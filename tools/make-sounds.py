#!/usr/bin/env python3
# Hypechess - makes our own move sounds (AGPL-3.0-or-later). No samples: every sound is built from how a struck piece rings.
#   python3 tools/make-sounds.py        -> site/sound/{wood,felt,stone}/*.mp3
import numpy as np, subprocess, os, sys
from scipy.signal import butter, sosfilt
SR = 44100; ROOT = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', 'site', 'sound')
# board = low modes of the board (Hz, ring in ms, level); body = modes of the piece; contact = how long piece and board touch (ms, longer = softer);
# click = level and lowest pitch of the contact noise; settle = the light second touch (ms later, level); room = level of the small room
M = {
  'wood':  dict(board=[(292, 19, .55), (468, 15, .60), (735, 11, .42)], body=[(1180, 10, .62), (1790, 8, .50), (2740, 5.5, .30), (4050, 3.5, .14)], contact=.42, click=(.15, 2600), settle=(26, .17), room=.030, tone=7000),
  'felt':  dict(board=[(205, 27, .75), (322, 21, .72), (505, 15, .42)], body=[(790, 12, .42), (1240, 8, .24), (1880, 5, .10)], contact=1.0, click=(.05, 1200), settle=(33, .11), room=.024, tone=2600),
  'stone': dict(board=[(520, 12, .34), (860, 10, .36)], body=[(1980, 13, .55), (3120, 10, .46), (4700, 7, .28), (6700, 4.5, .14)], contact=.20, click=(.14, 4200), settle=(21, .20), room=.036, tone=11000),
}
def lp(x, f, o=2): return sosfilt(butter(o, min(f, SR * .45), 'low', fs=SR, output='sos'), x)
def hp(x, f, o=2): return sosfilt(butter(o, f, 'high', fs=SR, output='sos'), x)
def hit(m, r, dur=.32, pitch=1.0, body=1.0, board=1.0, force=1.0):
    """one touch: r = random source, so every take differs a little, like a real hand"""
    n = int(SR * dur); t = np.arange(n) / SR; x = np.zeros(n)
    w = m['contact'] / 1000 / force ** .4                                   # a harder hit is a shorter, brighter touch
    for modes, g, sp in ((m['board'], board, .018), (m['body'], body, .03)):
        for f, ms, a in modes:
            f = f * pitch * (1 + r.normal() * sp); a = a * (1 + r.normal() * .10); soft = np.exp(-(np.pi * f * w * .38) ** 2 * .5)
            x += g * a * soft * np.sin(2 * np.pi * f * t + r.uniform(-.25, .25)) * np.exp(-t / (ms / 1000 * r.uniform(.92, 1.08))) * (1 - np.exp(-t / (w * .35)))
    lvl, f0 = m['click']; c = hp(r.normal(size=n), f0) * np.exp(-t / .0016) * (1 - np.exp(-t / .00012)); return x + c * lvl * force * body
def at(parts, dur):
    o = np.zeros(int(SR * dur))
    for ms, g, x in parts:
        i = int(ms / 1000 * SR); k = min(len(x), len(o) - i); o[i:i + k] += g * x[:k]
    return o
def room(m, x, r):    # a few early reflections and a very short tail, so it sits in a room and not inside your head
    n = int(SR * .11); t = np.arange(n) / SR; ir = lp(r.normal(size=n), 3600) * np.exp(-t / .024); ir[:int(.0035 * SR)] = 0; ir /= np.sqrt((ir ** 2).sum())
    return x + np.convolve(x, ir)[:len(x)] * m['room'] * 4
def loud(x):          # level as the ear takes it: weighted, over the loudest 50 ms
    y = hp(x, 180, 1); w = int(SR * .05); e = np.convolve(y ** 2, np.ones(w) / w)[:len(x)]; return np.sqrt(e.max())
def finish(m, x, r, level, tail=.03):
    x = room(m, x, r); x = lp(x, m['tone'], 1); x = hp(x, 110); x = x / loud(x) * level
    x = np.tanh(x * 1.15) / 1.15; k = int(SR * tail); x[-k:] *= np.cos(np.linspace(0, np.pi / 2, k)) ** 2; p = np.abs(x).max(); return x * min(1, .93 / p)
def place(m, r, f=1.0, pitch=1.0, dur=.32):   # a piece put down: the touch, then it settles on its base
    s, g = m['settle']; return at([(0, 1, hit(m, r, dur, pitch, force=f)), (s * r.uniform(.85, 1.15), g * r.uniform(.7, 1.25), hit(m, r, .2, pitch * 1.06, body=1.5, board=.5, force=.7))], dur)
def bar(f, dur, m, a=1.0):   # one note of a wooden bar (marimba tuning: 1, 4, 10), softened by the material
    n = int(SR * dur); t = np.arange(n) / SR; k = m['tone'] / 5200
    x = np.sin(2 * np.pi * f * t) * np.exp(-t / .30) + .20 * min(1.6, k) * np.sin(2 * np.pi * f * 3.98 * t) * np.exp(-t / .075) + .07 * k * np.sin(2 * np.pi * f * 9.9 * t) * np.exp(-t / .022)
    return a * x * (1 - np.exp(-t / .0011))
def make(name):
    m = M[name]; out = {}; R = lambda s: np.random.default_rng(sum((i + 1) * ord(c) for i, c in enumerate(name + s)))
    for i in range(4):
        r = R(f'move{i}'); out[f'Move{i + 1}'] = finish(m, place(m, r, pitch=[1, 1.035, .97, 1.015][i]), r, .20)
    for i in range(3):       # a capture: the taken piece is knocked first, then the new one lands with more weight
        r = R(f'cap{i}'); knock = hit(m, r, .16, 1.42 * r.uniform(.97, 1.03), body=1.7, board=.16, force=1.5); land = place(m, r, 1.25, .90)
        out[f'Capture{i + 1}'] = finish(m, at([(0, .62, knock), (41 + r.uniform(-3, 3), 1.0, land)], .38), r, .25)
    r = R('castle'); out['Castle'] = finish(m, at([(0, .8, place(m, r, 1, 1.05)), (96, 1, place(m, r, 1.1, .92))], .44), r, .21)
    r = R('check'); out['Check'] = finish(m, at([(0, 1, place(m, r, 1.15)), (6, .30, bar(659.3, .5, m)), (6, .16, bar(987.8, .5, m))], .52), r, .22, .12)
    r = R('promote'); out['Promote'] = finish(m, at([(0, .9, place(m, r)), (55, .34, bar(523.3, .7, m)), (120, .34, bar(659.3, .7, m)), (185, .40, bar(784, .7, m))], .85), r, .21, .2)
    r = R('low'); out['LowTime'] = finish(m, at([(0, 1, hit(m, r, .12, 2.1, board=.7, force=1.4)), (120, 1, hit(m, r, .12, 2.1, board=.7, force=1.4))], .26), r, .20)
    r = R('error'); out['Error'] = finish(m, at([(0, 1, hit(m, r, .2, .72, body=.35)), (85, .85, hit(m, r, .2, .66, body=.35))], .32), r, .18)
    tune = lambda k, notes, d, lv: out.__setitem__(k, finish(m, at([(ms, a, bar(f, .95, m)) for ms, f, a in notes] + [(ms, .10, hit(m, R(k + str(ms)), .12, 1.6)) for ms, f, a in notes], d), R(k), lv, .35))
    C, D, E, F, G, A, B = 261.6, 293.7, 329.6, 349.2, 392.0, 440.0, 493.9
    tune('GenericNotify', [(0, G, .8), (105, C * 2, 1)], .9, .16)
    tune('Victory', [(0, C, .8), (95, E, .8), (190, G, .85), (285, C * 2, 1), (285, E * 2, .45)], 1.35, .18)
    tune('Defeat', [(0, G, .9), (170, E, .8), (340, C, .9), (340, G / 2, .5)], 1.4, .16)
    tune('Draw', [(0, E, .8), (0, G, .5), (170, E, .8), (170, G, .5)], 1.15, .16)
    d = os.path.join(ROOT, name); os.makedirs(d, exist_ok=True)
    for k, x in out.items():
        subprocess.run(['ffmpeg', '-y', '-loglevel', 'error', '-f', 'f32le', '-ar', str(SR), '-ac', '1', '-i', '-', '-c:a', 'libmp3lame', '-b:a', '96k', f'{d}/{k}.mp3'], input=x.astype('<f4').tobytes(), check=True)
    return out
if __name__ == '__main__':
    for s in M: print(s, len(make(s)), 'sounds')
