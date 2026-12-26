"""The score of "Done". 120 BPM, a beat is half a second, 29.5 seconds. Everything is calculated here: no recordings, no
loops, nothing to license. Three sounds carry the idea: a dry wooden tick for a claim, a key for the typing, and one bell
note for a proof. The bell is heard only where the picture turns green."""
from samples import *
b = .5; m = Mix(27.9)
def pl(n, v=1., d=.5, br=2600): t = T(d); return tone(n, d, lambda t: 320 + br * v * np.exp(-t / .06), (-5, 6), power=1.05) * adsr(len(t), .002, .13, .0, .1)[:, None]
def bell(v=1., n=88, d=2.2):
    t = T(d); f = hz(n); x = np.sin(2 * np.pi * f * t + 1.1 * v * np.sin(2 * np.pi * f * 2.76 * t) * np.exp(-t / .12)) * np.exp(-t / .5) + .35 * np.sin(np.pi * f * t) * np.exp(-t / .7); return x[:, None] * np.ones(2) * v
def key(v=1.): t = T(.06); return v * (noise(.06, 1500, 6500, .3) * np.exp(-t / .006)[:, None] * 1.5 + (np.sin(2 * np.pi * 310 * t) * np.exp(-t / .012))[:, None] * .35)
def rise(d, lo=500, hi=9000, p=2.4): t = T(d); return noise(d, lo, hi, 1.) * ((t / d) ** p)[:, None]
def sweep(d=.6): t = T(d); return noise(d, 700, 7000, 1.) * (np.sin(np.pi * t / d) ** 2)[:, None]
def boom(v=1.): t = T(1.6); return v * (np.sin(2 * np.pi * np.cumsum(41 + 70 * np.exp(-t / .05)) / SR) * np.exp(-t / .42))[:, None] * np.ones(2)
def bass(n, d, v=1.): x = tone(n, d, lambda t: 170 + 620 * np.exp(-t / .07), power=1.15); return v * x * adsr(len(x), .004, .2, .6, .05)[:, None]
AM, F, C_, G = (45, (57, 60, 64, 71)), (41, (57, 60, 65, 69)), (48, (55, 60, 64, 71)), (43, (55, 59, 62, 69))
bar_ = [AM, F, AM, F, AM, F, C_, G, F, AM, F, AM, F, G]      # two seconds each
def kik(t, v=1.): m.put('drm', kick(v, 47, .32, .35), t, .78); m.kicks.append(t)
def groove(a, e, hats=1., melody=False):
    n = int(round((e - a) / .125))
    for i in range(n):
        t = a + i * .125; root, ch = bar_[int((t + .001) // 2)]; s = i % 16
        if s % 4 == 0: kik(t, 1.)
        if s in (4, 12): m.put('drm', clap(.42), t, .8); m.put('drm', snare(.2, 200), t)
        if s % 4 == 2: m.put('hat', hat(.5, .045), t, .3 * hats, .2)
        elif s % 2: m.put('hat', hat(.22, .018), t, .3 * hats, -.2)
        if s in (2, 3, 6, 10, 11, 14): m.put('bass', bass(root - 12 + (12 if s in (11,) else 0), .15), t, .54)
        q = [0, 2, 3, 1, 2, 3, 1, 3][i % 8]; m.put('arp', pl(ch[q] + 12 + (12 if i % 8 == 5 else 0), .8 if s % 4 == 0 else .5), t, .17, .45 * np.sin(i * 1.7))
def pad(a, e, cut=700, g=.05):
    t = a
    while t < e - .01:
        d = min(2 - t % 2, e - t); root, ch = bar_[int((t + .001) // 2)]
        for x in ch: m.put('pad', tone(x, d + .4, cut, (-11, -4, 5, 12), power=1.1) * adsr(int((d + .4) * SR), .12, 1, .85, .45)[:, None], t, g)
        t += d
# 0-4  a line a beat: a claim is a wooden tick, and the filter opens as the wall grows
kik(0, .9); pad(0, 4, 420, .05)
for i in range(4): m.put('fx', tek(.8, 520), i * b + .1, .55, (-.2, .2)[i % 2]); m.put('fx', key(.8), i * b + .13, .5)
for i in range(32):
    t = i * .125; root, ch = bar_[int(t // 2)]; o = t / 4; m.put('arp', pl(ch[[0, 2, 3, 1][i % 4]] + (12 if i % 4 == 2 else 0), .25 + .5 * o, .4, 700 + 2600 * o), t, .15 + .07 * o, .5 * np.sin(i * 1.9))
    if t >= 2: m.put('fx', tek(.25 + .3 * o, 560 + 40 * (i % 5)), t, .4, np.sin(i * 2.3) * .7); m.put('hat', hat(.2 + .2 * (i % 2), .02), t, .22, .3)
    if t >= 1 and i % 4 == 0: kik(t, .55 + .3 * o)
# 4-6  the question, almost alone
m.put('fx', boom(.8), 4., .6); m.put('pad', tone(33, 2.6, 260, (-6, 6)) * adsr(int(2.6 * SR), .05, 1.2, .7, .6)[:, None], 4., .16)
for i in range(29): m.put('fx', key(.55 + .35 * rng.random()), 4.12 + i * .9 / 29, .62, -.1 + .2 * rng.random())
for i in range(12): m.put('fx', tek(.5 - .03 * i, 420 - 14 * i), 5.05 + i * .045, .34, (-1) ** i * .5)      # the words go hollow
# 6-8  into one of them
m.put('air', rise(2., 400, 8000), 6., .3)
for i in range(16): t = 6 + i * .125; m.put('arp', pl(bar_[3][1][[0, 2, 3, 1][i % 4]] + 12, .3 + .03 * i, .3, 500 + 160 * i), t, .16, .5 * np.sin(i)); i >= 8 and m.put('drm', snare(.08 + .035 * (i - 8), 210), t, .7)
m.put('fx', sweep(.4), 7.02, .22); m.put('fx', key(1.), 7.4, .7)
# 8-14  proof, one idea at a time
m.put('fx', boom(1.), 8., .75); groove(8, 14); pad(8, 14, 900, .036)
for t, n in ((8, 69), (9.5, 65), (11, 72), (12.5, 76)):
    for x in (n - 12, n - 5, n): m.put('stab', tone(x, .5, lambda t: 500 + 3400 * np.exp(-t / .09), (-7, 0, 7)) * adsr(int(.5 * SR), .003, .16, .15, .15)[:, None], t, .13)
m.put('fx', snare(.7, 150), 10., .5); m.put('fx', band(noise(.25, 300, 3500, .2), None, 3000) * np.exp(-T(.25) / .06)[:, None], 10., .5)      # it fails
for i, t in enumerate((11.72, 11.78, 11.83, 11.89, 11.94)): m.put('fx', tek(.7, 600 + 60 * i), t, .4, -.4 + .2 * i)      # the digits settle
for i in range(45): t = 12.72 + (i / 44) ** .82 * .72; m.put('dots', pl([57, 60, 62, 64, 67, 69, 72, 74, 76, 79, 81][int(i / 44 * 10)] + 12, .8, .16, 2600), t + .02, .13, -.6 + 1.2 * (i % 9) / 8)
m.put('bell', bell(.9), 13.46, .16); m.put('air', rise(.5, 800, 9000), 13.5, .35)
# 14-18  three places
m.put('fx', boom(1.), 14., .8); m.put('bell', bell(1.), 14., .2); groove(14, 18, 1.1); pad(14, 18, 1300, .036)
hook = [(14, 76, .6), (14.75, 79, .4), (15.25, 83, .6), (16, 81, .6), (16.75, 79, .4), (17.25, 76, .6)]
for t, n, d in hook: m.put('lead', tone(n, d, lambda t: 800 + 2600 * np.exp(-t / .12), (-7, 0, 7)) * adsr(int(d * SR), .006, .2, .4, .14)[:, None], t, .15, .08)
for t in (15.36, 16.46): m.put('fx', sweep(.55), t, .3); m.put('bell', bell(.6), t + .3, .12)
# 18-22  your rules: the drums step back, each verdict has its own weight
pad(18, 22, 520, .05); m.put('fx', boom(.7), 18., .55)
for i in range(8): kik(18 + i * .5, .6 if i < 5 else .001)
for i in range(3):
    a = 18.25 + i * .5; w = ('npm test', 'npm install decimal.js', 'git push --force')[i]
    for j in range(min(12, len(w))): m.put('fx', key(.5 + .3 * rng.random()), a + j * .3 / min(12, len(w)), .5, .05)
for t, n in ((18.62, 76), (19.12, 72), (19.62, 57)): m.put('stab', pl(n, 1., .5, 3000), t, .4); m.put('fx', tek(.8, 700 if n > 60 else 260), t, .5)
m.put('fx', sweep(.7), 20.2, .22)
for i in range(4): m.put('arp', pl((69, 72, 76, 72)[i] + 0, .5, .5, 1400), 20.5 + i * .25, .16)      # it waits for you
m.put('fx', key(1.2), 21.45, .9); m.put('fx', tek(.7, 880), 21.46, .4); m.put('air', rise(.55, 600, 8000), 21.45, .3)
# 22-25  everyone says it again, and it holds
m.put('fx', boom(.9), 22., .7); groove(22, 24.5, 1.1); pad(22, 24.6, 1500, .04)
for i in range(16): m.put('bell', bell(.35 + .02 * i, 88 if i % 2 else 83, .9), 22.27 + i * .075, .07, (-1) ** i * .6)
m.put('air', rise(1.05, 300, 11000, 3), 23.95, .55)
# 25-29  home
m.put('fx', boom(1.1), 25., .95); kik(25., 1.); m.put('drm', clap(.4), 25., .6); m.put('bell', bell(1.1), 25., .26)
for j, x in enumerate((45, 57, 60, 64, 71, 76)): m.put('pad', tone(x, 4.4, lambda t: 1500 * np.exp(-t / 1.6) + 420, (-9, 0, 9), power=1.15) * adsr(int(4.4 * SR), .01, 1.8, .4, 1.4)[:, None], 25., .075)
for i, n in enumerate((57, 64, 71, 76, 72, 71, 64, 60)): m.put('arp', pl(n + 12, .55 - .04 * i, .6, 1700), 25.5 + i * .25, .13, .4 * np.sin(i * 2))
for i in range(18): m.put('fx', key(.45 + .3 * rng.random()), 26.6 + i * .65 / 18, .5)
m.put('bell', bell(1.), 27.5, .24); m.put('pad', tone(41, 1.8, 300, (-6, 6)) * adsr(int(1.8 * SR), .05, 1, .7, .9)[:, None], 27., .1)
m.echo('arp', .375, .3); m.echo('lead', .375, .34); m.echo('stab', .375, .25, 3)
m.room({'arp': .35, 'lead': .5, 'pad': .3, 'bell': .8, 'stab': .4, 'fx': .12, 'dots': .4, 'drm': .04}, 1.9, 6500); m.b['room'] *= .5
for q, d in (('pad', .6), ('bass', .75), ('arp', .35), ('room', .45), ('lead', .25)): m.duck(q, d, .1)
m.save('done-score.wav', 1.2)
