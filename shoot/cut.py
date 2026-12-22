"""The recording of a real session, cut for people to watch: nothing is added but a small mark where time runs faster.
    cut.py <folder of live.py> out.mp4 [scale]"""
import json, os, subprocess, sys, glob
D, OUT = sys.argv[1:3]
marks = json.load(open(f'{D}/marks.json'))
seg = {m['segment']: m['t'] for m in marks if 'segment' in m}
at = {}
for m in marks:
    if 'what' in m: at.setdefault(m['what'].split(':')[0] if m['what'].startswith('state: W') else ('done' if m['what'].startswith('state: ') else m['what']), m['t'])
files = sorted(glob.glob(f'{D}/s*.mp4')); dur = lambda f: float(subprocess.run(['ffprobe', '-v', 'error', '-show_entries', 'format=duration', '-of', 'csv=p=0', f], capture_output=True, text=True).stdout or 0)
LAG = float(os.environ.get('LAG', '.6'))          # screenrecord starts a little after it is called
S = [(seg[i] + LAG, seg[i] + LAG + dur(f), f) for i, f in enumerate(files)]
def pieces(a, b):
    """The parts of the files that hold a..b of the clock; a hole between two files is simply not there."""
    return [(f, max(a, s) - s, min(b, e) - s) for s, e, f in S if min(b, e) - max(a, s) > .05]
plan = json.load(open(f'{D}/plan.json')) if os.path.exists(f'{D}/plan.json') else [
    [at['home'], at['typing'], 1.3], [at['typing'], at['typed'], 6], [at['typed'], at['sent'] + 1, 1.5], [at['sent'] + 1, at['done'] - 1, None],
    [at['done'] - 1, at['proof'] + 1.5, 2.2], [at['preview'] - 1, at.get('used', at['preview'] + 12), 2.0]]
work = f'{D}/cut'; os.makedirs(work, exist_ok=True); parts = []; total = 0
WAIT = float(os.environ.get('WAIT', '13'))         # how long the work itself may take in the film
for i, (a, b, speed) in enumerate(plan):
    speed = speed or max(1, (b - a) / WAIT)
    for j, (f, x, y) in enumerate(pieces(a, b)):
        out = f'{work}/{i:02d}{j}.mp4'; n = (y - x) / speed; total += n
        badge = f",drawtext=fontfile=/root/vara-film/fonts/mono.ttf:text='{round(speed)}x':fontsize=30:fontcolor=0xC9CCD0:x=(w-tw)/2:y=26:box=1:boxcolor=0x1C1D1F@0.92:boxborderw=10" if speed >= 3.5 else ''
        subprocess.run(['ffmpeg', '-loglevel', 'error', '-y', '-ss', f'{x:.3f}', '-t', f'{y - x:.3f}', '-i', f, '-vf', f'setpts=(PTS-STARTPTS)/{speed},fps=30,tpad=stop_mode=clone:stop_duration=3,trim=duration={n:.3f},scale=1080:2400{badge},format=yuv420p', '-an', '-c:v', 'libx264', '-crf', '14', '-preset', 'medium', out], check=True); parts.append(out)
open(f'{work}/list.txt', 'w').write(''.join(f"file '{os.path.abspath(p)}'\n" for p in parts))
subprocess.run(['ffmpeg', '-loglevel', 'error', '-y', '-f', 'concat', '-safe', '0', '-i', f'{work}/list.txt', '-c:v', 'libx264', '-crf', '17', '-preset', 'slow', '-pix_fmt', 'yuv420p', '-movflags', '+faststart', OUT], check=True)
print(OUT, round(total, 1), 's', [(round(b - a), s) for a, b, s in plan])
