"""Three directions for the music of the next film, about 13 seconds each. All of it is made here, by calculation:
no recordings, no loops, nothing to license."""
import numpy as np, subprocess, sys, os
SR = 48000; rng = np.random.default_rng(3)
hz = lambda m: 440 * 2 ** ((m - 69) / 12)
T = lambda d: np.arange(int(d * SR)) / SR


def adsr(n, a=.005, d=.1, s=.7, r=.1, hold=None):
    t = np.arange(n) / SR; h = n / SR - r if hold is None else hold
    e = np.where(t < a, t / a, s + (1 - s) * np.exp(-(t - a) / d))
    return e * np.where(t > h, np.exp(-(t - h) / (r / 4)), 1)


def tone(m, d, cut, det=(0,), odd=False, power=1., glide=None):
    """A bright wave through a filter that moves: every partial has its own level at every moment, so nothing aliases."""
    t = T(d); out = np.zeros((len(t), 2)); f0 = hz(m)
    fr = f0 * np.ones(len(t)) if glide is None else hz(glide(t))
    c = cut(t) if callable(cut) else np.full(len(t), float(cut)); top = min(18000, c.max() * 3.5)
    for v, dt in enumerate(det):
        k = 2 ** (dt / 1200); ph0 = 2 * np.pi * (np.cumsum(fr * k) / SR + rng.random() * (len(det) > 1)); pan = 0 if len(det) == 1 else -0.8 + 1.6 * v / (len(det) - 1)
        s = np.zeros(len(t))
        for h in range(1, int(top / f0) + 1, 2 if odd else 1):
            f = fr * h * k; s += np.sin(ph0 * h) / h ** power / (1 + (f / c) ** 4) * (f < 20000)
        out += s[:, None] * np.array([np.cos((pan + 1) * np.pi / 4), np.sin((pan + 1) * np.pi / 4)])
    return out / np.sqrt(len(det))


def band(x, lo=None, hi=None, order=4):
    X = np.fft.rfft(x, axis=0); f = np.fft.rfftfreq(len(x), 1 / SR); g = np.ones(len(f))
    if hi: g = g / np.sqrt(1 + (f / hi) ** (2 * order))
    if lo: g = g * np.sqrt((f / lo) ** (2 * order) / (1 + (f / lo) ** (2 * order)))
    return np.fft.irfft(X * (g[:, None] if x.ndim > 1 else g), len(x), axis=0)


def noise(d, lo, hi, w=1.):
    n = rng.normal(0, 1, (int(d * SR), 2)); n[:, 1] = n[:, 0] * (1 - w) + n[:, 1] * w; return band(n, lo, hi, 2) / 2


def string(m, d, bright=.55, damp=.996, pick=.13):
    """A plucked string, one period at a time. Two strings a hair apart, as on an oud."""
    out = np.zeros(int(d * SR))
    for cents in (-3, 4):
        N = int(round(SR / (hz(m) * 2 ** (cents / 1200)))); x = rng.uniform(-1, 1, N); x -= x.mean()
        for _ in range(int(3 + (1 - bright) * 10)): x = (x + np.roll(x, 1)) / 2
        x -= np.roll(x, int(N * pick)); y = [x]; a = damp ** (220 / hz(m))
        for _ in range(len(out) // N + 1): p = y[-1]; y.append(a * (.5 * p + .5 * np.roll(p, 1)))
        out += np.concatenate(y)[:len(out)]
    out = band(out, 70, 7500, 2); return (out / abs(out).max())[:, None] * np.ones(2)


def kick(v=1., f=48, d=.34, click=.5):
    t = T(d); p = 2 * np.pi * np.cumsum(f + 190 * np.exp(-t / .022) + 60 * np.exp(-t / .07)) / SR
    x = np.sin(p) * np.exp(-t / (d / 3.2)); x = np.tanh(x * 1.7); x[:240] += click * rng.normal(0, .5, 240) * np.linspace(1, 0, 240); return v * x[:, None] * np.ones(2)


def snare(v=1., body=190):
    t = T(.28); n = noise(.28, 1400, 11000, .6) * np.exp(-t / .055)[:, None] * 1.6; return v * (n + (np.sin(2 * np.pi * body * t + 2 * np.exp(-t / .01)) * np.exp(-t / .045))[:, None] * .5)


def clap(v=1.):
    t = T(.3); e = sum(np.where(t >= o, np.exp(-(t - o) / .009), 0) for o in (0, .011, .022)) + np.where(t >= .03, np.exp(-(t - .03) / .07), 0) * .75; return v * noise(.3, 900, 7000, .8) * e[:, None] * 1.5


def hat(v=1., d=.035): t = T(max(.05, d * 4)); return v * noise(len(t) / SR, 7500, 16500, .4) * np.exp(-t / d)[:, None] * 1.2
def dum(v=1.): t = T(.42); return v * (np.sin(2 * np.pi * np.cumsum(82 + 45 * np.exp(-t / .02)) / SR) * np.exp(-t / .13) + .25 * np.sin(2 * np.pi * 176 * t) * np.exp(-t / .05))[:, None] * np.ones(2)
def tek(v=1., f=640): t = T(.16); return v * ((sum(np.sin(2 * np.pi * f * r * t) / (i + 1) for i, r in enumerate((1, 1.6, 2.35, 3.1))) * np.exp(-t / .022))[:, None] * .5 + noise(.16, 2200, 9000, .3) * np.exp(-t / .016)[:, None] * 1.2)


class Mix:
    def __init__(s, d): s.n = int((d + 2.5) * SR); s.d = d; s.b = {}; s.kicks = []
    def put(s, bus, x, t, g=1., pan=0.):
        b = s.b.setdefault(bus, np.zeros((s.n, 2))); i = int(max(0, t) * SR); n = min(len(x), s.n - i)
        if n > 0: b[i:i + n] += x[:n] * g * np.array([np.cos((pan + 1) * np.pi / 4), np.sin((pan + 1) * np.pi / 4)]) * 1.414
    def duck(s, bus, depth, back):
        g = np.ones(s.n); t = np.arange(s.n) / SR
        for k in s.kicks: m = (t >= k) & (t < k + back * 4); g[m] = np.minimum(g[m], 1 - depth * np.exp(-(t[m] - k) / back))
        s.b[bus] *= g[:, None]
    def room(s, sends, d=1.6, bright=6000):
        t = T(d); ir = noise(d, 250, bright, 1.) * np.exp(-t / (d / 5))[:, None]; ir[:int(.012 * SR)] = 0; ir /= np.sqrt((ir ** 2).sum(0)); N = 2 ** int(np.ceil(np.log2(s.n + len(ir))))
        x = sum(s.b[k] * g for k, g in sends.items()); w = np.fft.irfft(np.fft.rfft(x, N, axis=0) * np.fft.rfft(ir, N, axis=0), N, axis=0)[:s.n]; s.b['room'] = band(w, 220, None, 2)
    def echo(s, bus, beat, g=.35, n=4):
        x = s.b[bus].copy()
        for i in range(1, n): k = int(beat * i * SR); s.b[bus][k:] += (x[:-k] if i % 2 else x[:-k, ::-1]) * g ** i
    def save(s, name, drive=1.25):
        x = sum(s.b.values()); x = band(x, 28, None, 2); x /= np.percentile(abs(x), 99.7); x = np.tanh(x * .8 * drive) / np.tanh(drive)
        e = int(s.d * SR); f = int(1.6 * SR); x = x[:e + f]; x[e - int(.2 * SR):] *= np.linspace(1, 0, len(x) - e + int(.2 * SR))[:, None] ** 1.5; x *= .89 / abs(x).max()
        s.out = x; subprocess.run(['ffmpeg', '-loglevel', 'error', '-y', '-f', 'f32le', '-ar', str(SR), '-ac', '2', '-i', '-', '-af', 'loudnorm=I=-14:TP=-1.2:LRA=9', '-ar', str(SR), '-b:a', '192k', name], input=x.astype('<f4').tobytes(), check=True)


def drive():
    """A: electronic, 122. A pulse that opens slowly, then the drop."""
    b = 60 / 122; m = Mix(28 * b); prog = [(45, (57, 60, 64, 71)), (41, (57, 60, 65, 69)), (48, (55, 60, 64, 67)), (43, (55, 59, 62, 67))]
    for bar in range(7):
        root, ch = prog[bar % 4]; o = bar * 4 * b; drop = bar >= 3; last = bar == 6
        for n in ch: m.put('pad', tone(n, 4 * b + .3, lambda t, bar=bar: 500 + 420 * bar + 500 * t, (-11, -4, 5, 12)) * adsr(int((4 * b + .3) * SR), .08, 1, .8, .5)[:, None], o, .085)
        if last:
            m.put('drm', kick(1.), o); m.kicks.append(o); m.put('bass', tone(root - 12, 3 * b, 300) * adsr(int(3 * b * SR), .004, .5, .5, .6)[:, None], o, .5); break
        for i in range(16):
            t = o + i * b / 4; n = [ch[0], ch[2], ch[3], ch[1] + 12, ch[2], ch[3] + 12, ch[1], ch[2] + 12][i * 3 % 8] + (12 if drop and i % 4 == 2 else 0)
            op = 700 + 550 * (bar + i / 16) if not drop else 4200; m.put('arp', tone(n, .34, lambda t, op=op: 250 + op * np.exp(-t / .07), (-6, 6)) * adsr(int(.34 * SR), .002, .11, .12, .08)[:, None], t, .2 * (1. if i % 4 == 0 else .72), .5 * np.sin(i * 1.9))
            if drop and i % 4: m.put('bass', tone(root - 12 + (12 if i in (7, 14) else 0), .13, lambda t: 200 + 1500 * np.exp(-t / .05), power=.9) * adsr(int(.13 * SR), .003, .09, .5, .03)[:, None], t, .46)
            if drop or bar == 2: m.put('hat', hat(.5 if i % 4 == 2 else .2, .06 if i % 4 == 2 else .02), t, .34 if drop else .2, .15)
        if drop:
            for i in range(4): m.put('drm', kick(1.), o + i * b, 1.); m.kicks.append(o + i * b)
            for i in (1, 3): m.put('drm', clap(.55), o + i * b)
            hook = [(0, 76), (.75, 76), (1.5, 74), (2, 72), (2.75, 74), (3.5, 71)] if bar % 2 else [(0, 69), (.75, 72), (1.5, 76), (2.25, 74), (3, 79)]
            for at, n in hook: m.put('lead', tone(n, .42, lambda t: 900 + 3200 * np.exp(-t / .12), (-8, 0, 8)) * adsr(int(.42 * SR), .004, .16, .35, .12)[:, None], o + at * b, .2)
    up = T(4 * b); m.put('air', noise(4 * b, 900, 9000) * (up / up[-1])[:, None] ** 2.5, 8 * b, .32)
    m.echo('arp', .75 * b); m.echo('lead', .75 * b, .4); m.room({'arp': .35, 'lead': .45, 'pad': .3, 'drm': .05, 'air': .5}, 1.9); m.b['room'] *= .5
    for k, d in (('pad', .75), ('bass', .85), ('arp', .4), ('room', .5)): m.duck(k, d, .11)
    m.save('music-samples/a-night-drive.mp3', 1.35)


def oud():
    """B: 808 and hip-hop drums under an oud in Hijaz, with a darbuka. 88."""
    b = 60 / 88; m = Mix(18 * b); s16 = b / 4
    A = [(0, 62), (1, 63), (2, 66), (3, 67), (4, 69), (7, 70), (8, 69), (10, 67), (11, 66), (12, 67), (14, 66), (15, 63)]; B = [(0, 62), (3, 69), (4, 70), (5, 69), (6, 67), (8, 66), (10, 67), (11, 66), (12, 63), (14, 62), (15, 60)]; C = [(0, 74), (2, 73), (3, 70), (4, 69), (6, 70), (7, 69), (8, 67), (10, 66), (12, 63), (13, 66), (14, 63), (15, 62)]
    def pluck(n, t, v): m.put('oud', string(n, 1.1, .5 + .3 * v), t + rng.normal(0, .004), .5 * v, -.12)
    for bar, ph in enumerate((A, A, B, C)):
        o = bar * 4 * b; beat = bar >= 1
        for i, n in ph:
            pluck(n, o + i * s16, .95 if i % 4 == 0 else .68)
            if bar >= 2 and i % 4 == 0: pluck(n - 12, o + i * s16, .6)
        for i, k in enumerate('D.t.t.D.t...D.tt' if bar % 2 else 'D.t...tD..t.D.t.'):
            if k == 'D': m.put('drb', dum(.8), o + i * s16, .55 if beat else .8)
            if k == 't': m.put('drb', tek(.8 if i % 4 == 0 else .5, 640 + 40 * (i % 3)), o + i * s16, .42, .3)
        if not beat: continue
        def b808(at, n, ln, to=None):
            d = ln * s16 + .1; g = (lambda t: n + ((to - n) * np.clip((t - d * .45) / .09, 0, 1) if to else 0)); x = tone(n, d, 420, power=1.6, glide=g); x = np.tanh(x * 2.2) * adsr(len(x), .003, .9, .55, .08)[:, None]; m.put('sub', x, o + at * s16, .62); m.put('drm', kick(.9, 46, .2, .7), o + at * s16, .75)
        for a in ([(0, 38, 6), (7, 38, 3), (10, 36, 5, 38)] if bar % 2 else [(0, 38, 5), (6, 39, 4, 38), (10, 38, 3), (13, 36, 3)]): b808(*a)
        for i in (4, 12): m.put('drm', snare(.75), o + i * s16, .8); m.put('drm', clap(.7), o + i * s16, .75)
        for i in range(16):
            m.put('hat', hat(.55 if i % 2 == 0 else .3, .018), o + i * s16, .4, .25)
            if i in (7, 15) or bar == 3 and i in (10, 11): [m.put('hat', hat(.3 + .1 * k, .014), o + i * s16 + k * s16 / 3, .36, -.2) for k in range(1, 3)]
        for n in (50, 57, 62): m.put('pad', tone(n, 4 * b, 700, (-9, 9)) * adsr(int(4 * b * SR), .5, 1, .9, .5)[:, None], o, .05)
    o = 16 * b
    for k, n in enumerate((50, 57, 62, 66)): pluck(n, o + k * .03, .95)
    m.put('sub', np.tanh(tone(38, 1.6, 420, power=1.6) * 2) * adsr(int(1.6 * SR), .003, .7, .4, .5)[:, None], o, .6); m.put('drm', kick(1.), o, .9); m.put('drb', dum(1.), o, .6)
    m.room({'oud': .5, 'drb': .35, 'drm': .1, 'pad': .3}, 1.5, 5000); m.b['room'] *= .42; m.save('music-samples/b-oud-808.mp3', 1.45)


def warm():
    """C: warm and modern, 98. Electric piano, a voice-like lead, soft drums, room to breathe."""
    b = 60 / 98; m = Mix(20 * b); prog = [(41, (57, 60, 64, 67)), (43, (59, 62, 65, 69)), (40, (55, 59, 62, 67)), (45, (55, 60, 64, 71)), (41, (57, 60, 64, 72))]
    def ep(n, d, v): t = T(d); f = hz(n); mod = np.sin(2 * np.pi * f * t) * (1.1 * v) * np.exp(-t / .5) + np.sin(2 * np.pi * f * 14 * t) * .22 * v * np.exp(-t / .05); x = np.sin(2 * np.pi * f * t + mod) * np.exp(-t / 1.6) * adsr(len(t), .003, 1, 1, .15); tr = .22 * np.sin(2 * np.pi * 4.6 * t); return np.stack([x * (1 + tr), x * (1 - tr)], 1)
    def voice(n, d): t = T(d); vib = n + .16 * np.sin(2 * np.pi * 5.3 * t) * np.clip((t - .15) / .3, 0, 1) - .8 * np.exp(-t / .03); x = tone(n, d, 1500, (-5, 5), glide=lambda _: vib, power=1.3); return band(x, 200, 3600, 1) * adsr(len(t), .045, .3, .8, .14)[:, None]
    for bar, (root, ch) in enumerate(prog):
        o = bar * 4 * b; last = bar == 4
        for at, d, v in ([(0, 4, .9)] if last else [(0, 1.4, .85), (1.5, .9, .55), (2.75, 1.2, .7)]):
            for i, n in enumerate(ch): m.put('ep', ep(n, d * b, v), o + at * b + i * .009, .2 * v, -.35 + .23 * i)
        bl = [(0, 3.5)] if last else [(0, 1.3), (1.75, .5), (2.5, .9), (3.5, .45)]
        if bar >= 1 or last:
            for at, d in bl: x = tone(root - 12 + (12 if at == 3.5 else 0), d * b, 260, power=1.4); m.put('bass', x * adsr(len(x), .006, .4, .7, .06)[:, None], o + at * b, .5)
        for n in ch[1:]: m.put('pad', tone(n + 12, 4 * b + .2, 900 + 250 * bar, (-13, -5, 6, 14), power=1.1) * adsr(int((4 * b + .2) * SR), .6, 1, .9, .6)[:, None], o, .035)
        if last: m.put('drm', kick(.9, 50), o, .8); break
        if bar >= 1:
            for at in ((0, 1.75, 2.5) if bar % 2 else (0, 2.25, 2.75)): m.put('drm', kick(.85, 50, .28, .25), o + at * b, .8); m.kicks.append(o + at * b)
            for at in (1, 3): m.put('drm', snare(.45, 210), o + at * b, .8); m.put('drm', clap(.3), o + at * b, .6)
        for i in range(8 if bar else 0): m.put('hat', hat(.4 if i % 2 else .26, .03), o + (i / 2 + (.07 if i % 2 else 0)) * b, .3, .2)
    for at, n, d in [(4, 76, .7), (4.75, 79, .7), (5.5, 81, 1.4), (7, 79, .5), (7.5, 76, .5), (8, 74, 1.2), (9.5, 71, .5), (10, 74, 1.8), (12, 76, .7), (12.75, 79, .7), (13.5, 83, 1.2), (15, 81, .5), (15.5, 79, .5), (16, 84, 3)]: m.put('vox', voice(n, d * b), at * b, .2, .05)
    m.echo('vox', .75 * b, .32); m.room({'ep': .3, 'vox': .6, 'pad': .4, 'drm': .08}, 2.2, 5500); m.b['room'] *= .5
    m.duck('pad', .5, .12); m.duck('bass', .35, .07); m.save('music-samples/c-warm.mp3', 1.15)


if __name__ != '__main__': sys.argv = ['', '-']
os.chdir(os.path.dirname(os.path.abspath(__file__)))
for f in (drive, oud, warm):
    if len(sys.argv) < 2 or f.__name__ in sys.argv[1:]: f(); print(f.__name__, 'ok', flush=True)
