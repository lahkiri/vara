"""The score of the phone film: direction C, 98 BPM, twelve bars. It follows the pictures: quiet while the request is
written, whole while the agent works, almost gone while the phone is dark, back with the note."""
from samples import *
b = 60 / 98; bar_ = 4 * b; m = Mix(30.0 - .02)
F, G, E, A = (41, (57, 60, 64, 67)), (43, (59, 62, 65, 69)), (40, (55, 59, 62, 67)), (45, (55, 60, 64, 71))
#       1  2  3  4  5  6  7  8  9  10 11
prog = [F, G, E, A, F, G, A, F, G, E, (41, (57, 60, 64, 72))]
def ep(n, d, v): t = T(d); f = hz(n); mod = np.sin(2 * np.pi * f * t) * (1.1 * v) * np.exp(-t / .5) + np.sin(2 * np.pi * f * 14 * t) * .22 * v * np.exp(-t / .05); x = np.sin(2 * np.pi * f * t + mod) * np.exp(-t / 1.6) * adsr(len(t), .003, 1, 1, .15); tr = .22 * np.sin(2 * np.pi * 4.6 * t); return np.stack([x * (1 + tr), x * (1 - tr)], 1)
def voice(n, d): t = T(d); vib = n + .16 * np.sin(2 * np.pi * 5.3 * t) * np.clip((t - .15) / .3, 0, 1) - .8 * np.exp(-t / .03); x = tone(n, d, 1500, (-5, 5), glide=lambda _: vib, power=1.3); return band(x, 200, 3600, 1) * adsr(len(t), .045, .3, .8, .14)[:, None]
def bell(n, v): t = T(1.6); f = hz(n); x = np.sin(2 * np.pi * f * t + 1.6 * v * np.sin(2 * np.pi * f * 3.5 * t) * np.exp(-t / .18)) * np.exp(-t / .45); return x[:, None] * np.ones(2) * v
for i, (root, ch) in enumerate(prog):
    n = i + 1; o = i * bar_; dark = n == 6; note = n == 7; last = n == 11; full = 3 <= n <= 5 or 8 <= n <= 10
    d_ = 2 * bar_ - .1 if last else bar_
    for at, d, v in ([(0, 7.6, 1.)] if last else [(0, 3.6, .5)] if dark else [(0, 1.4, .85), (1.5, .9, .55), (2.75, 1.2, .7)]):
        for j, x in enumerate(ch): m.put('ep', ep(x, d * b, v), o + at * b + j * (.02 if last else .009), .2 * v, -.35 + .23 * j)
    if n == 2 or full or last:
        for at, d in ([(0, 6.5)] if last else [(0, 1.3), (1.75, .5), (2.5, .9), (3.5, .45)]):
            x = tone(root - 12 + (12 if at == 3.5 else 0), d * b, 260, power=1.4); m.put('bass', x * adsr(len(x), .006, .4 if not last else 1.6, .7 if not last else .35, .06 if not last else 1.2)[:, None], o + at * b, .5)
    for x in ch[1:]: m.put('pad', tone(x + 12, d_ + .2, 500 if dark else 800 + 90 * i, (-13, -5, 6, 14), power=1.1) * adsr(int((d_ + .2) * SR), .5, 1, .9, .7)[:, None], o, .042 if dark else .034)
    if n == 2 or full:
        for at in ((0, 1.75, 2.5) if i % 2 else (0, 2.25, 2.75)): m.put('drm', kick(.85, 50, .28, .25), o + at * b, .8); m.kicks.append(o + at * b)
    if full:
        for at in (1, 3): m.put('drm', snare(.45, 210), o + at * b, .8); m.put('drm', clap(.3), o + at * b, .6)
    if n == 2 or full or note:
        for k in range(8): m.put('hat', hat((.4 if k % 2 else .26) * (.35 + .65 * k / 7 if note else 1), .03), o + (k / 2 + (.07 if k % 2 else 0)) * b, .3, .2)
    if note:                                    # it buzzes: two bell notes, then the drums gather
        m.put('bell', bell(83, .9), o, .2); m.put('bell', bell(88, .9), o + b * .5, .2)
        for k, at in enumerate((2, 2.5, 3, 3.25, 3.5, 3.75)): m.put('drm', snare(.16 + .06 * k, 210), o + at * b, .7)
    if last: m.put('drm', kick(.9, 50), o, .85); m.put('drm', clap(.22), o, .6); m.put('bell', bell(84, .7), o, .13)
L = [(3, [(0, 76, .7), (.75, 79, .7), (1.5, 81, 1.4), (3, 79, .5), (3.5, 76, .5)]), (4, [(0, 74, 1.2), (1.5, 71, .5), (2, 74, 1.8)]), (5, [(0, 76, .7), (.75, 79, .7), (1.5, 83, 1.2), (3, 81, .5), (3.5, 79, .5)]),
     (6, [(0, 81, 2.6)]), (8, [(0, 76, .7), (.75, 79, .7), (1.5, 81, 1.4), (3, 83, .5), (3.5, 84, .5)]), (9, [(0, 83, 1.2), (1.5, 79, .5), (2, 81, 1.8)]), (10, [(0, 83, .7), (.75, 86, .7), (1.5, 88, 1.2), (3, 86, .5), (3.5, 83, .5)]), (11, [(0, 84, 5)])]
for n, notes in L:
    for at, x, d in notes: m.put('vox', voice(x, d * b), (n - 1) * bar_ + at * b, .1 if n == 6 else .2, .05)
m.echo('vox', .75 * b, .32); m.room({'ep': .3, 'vox': .6, 'pad': .4, 'drm': .08, 'bell': .5}, 2.4, 5500); m.b['room'] *= .5
m.duck('pad', .5, .12); m.duck('bass', .35, .07)
m.d = 28.4; m.save('phone-score.wav.mp3', 1.15)
