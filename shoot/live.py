"""A real session on the released app with a real model, recorded from the screen as it happens. Nothing the agent says or
does is written here: only what the person types and touches.
    live.py app.apk drive.py out <tip|snake> [ar]"""
import json, os, re, subprocess, sys, threading, time
APK, DRIVE, OUT, WHAT = sys.argv[1:5]; CORE_FILE = sys.argv[5] if len(sys.argv) > 5 else None
ASK = {'tip': 'Build a tip calculator that also splits the bill. Test the math, then open it so I can try it.',
       'snake': 'Make a snake game I can play on this phone. Test the rules, then open it for me.'}[WHAT]
src = open(DRIVE).read().split('class Model(')[0]
sys.argv = ['drive', APK, OUT]; exec(compile(src, DRIVE, 'exec'))
PORT = 18991; M = 'deepseek-v4.1-flash'; DATA = f'/data/data/{PKG}/files/linux/alpine/rootfs'
CONFIG = {'provider': {'id': 'openai', 'name': 'deepseek', 'baseUrl': f'http://127.0.0.1:{PORT}/v1', 'apiKeySecret': '', 'apiKeyEnv': '', 'keyless': True, 'model': M},
          'providers': {'deepseek': {'type': 'openai', 'baseUrl': f'http://127.0.0.1:{PORT}/v1', 'apiKeySecret': '', 'apiKeyEnv': '', 'keyless': True, 'models': {M: {'status': 'ok'}}}}}
marks, t0 = [], time.time()
def mark(what): marks.append({'t': round(time.time() - t0, 2), 'what': what}); say(what); json.dump(marks, open(f'{OUT}/marks.json', 'w'), indent=1)
on = False
def record():
    n = 0
    while on:
        marks.append({'t': round(time.time() - t0, 2), 'segment': n})
        subprocess.run(['adb', 'shell', 'screenrecord', '--bit-rate', '16000000', '--time-limit', '170', f'/sdcard/s{n:02d}.mp4']); n += 1
def shell(c): return adb('shell', c)

adb('root'); time.sleep(3); adb('wait-for-device'); adb('reverse', f'tcp:{PORT}', f'tcp:{PORT}')
shell('cmd uimode night yes; settings put global sysui_demo_allowed 1; settings put system show_touches 1; settings put system screen_off_timeout 1800000')
adb('install', '-r', '-g', APK, check=True); launch(); tap('Look around first')
tap('^Settings$'); scroll_to('^Linux on this phone$'); tap('^Linux on this phone$'); tap('^Install Alpine')
until('installed', lambda: find('VARA is running|VARA is stopped') is not None, 900)
shell(f'am force-stop {PKG}'); time.sleep(2)
if CORE_FILE: adb('shell', f'cat > {DATA}/opt/vara/vara.mjs', data=open(CORE_FILE, 'rb').read())
own = shell(f'stat -c %u:%g /data/data/{PKG}/files').strip()
shell(f'mkdir -p {DATA}/root/.vara'); adb('shell', f'cat > {DATA}/root/.vara/config.json', data=json.dumps(CONFIG).encode()); shell(f'chown -R {own} {DATA}/root/.vara; restorecon -R /data/data/{PKG}/files/linux/alpine/rootfs/root')
launch(); until('VARA is up', alive, 90)
for a in ('-e command enter', '-e command clock -e hhmm 1012', '-e command battery -e level 82 -e plugged false', '-e command network -e wifi show -e level 4 -e mobile hide', '-e command notifications -e visible false'): shell('am broadcast -a com.android.systemui.demo ' + a)
if find('^Start something$') is None: key('KEYCODE_BACK')
time.sleep(4)
# the camera
on = True; cam = threading.Thread(target=record); cam.start(); time.sleep(2.5); mark('home')
tap('^Start something$'); mark('typing')
for c in ASK: shell("cmd input text '" + ('%s' if c == ' ' else c) + "'")
mark('typed'); time.sleep(1.2); tap('^Send$'); mark('sent')
end = time.time() + 40 * 60; state = ''
DONE = r'^(Proven|Partly|Answered|Cut off|All|Finished|Done|Waiting for you|Not proven|Paused|Failed|Stopped|Stopped by an error|\d+ of \d+)'
while time.time() < end:
    time.sleep(5); nodes = screen()
    if find('^Allow once$', nodes) is not None: mark('asks'); time.sleep(2.5); tap('^Allow once$'); mark('allowed'); continue
    top = [n.get('text', '') for n in nodes if n.get('text') and int(re.findall(r'\d+', n.get('bounds'))[1]) < 330]
    now = next((x for x in top if re.search(DONE + '|^Working', x)), '')
    if now and now != state: state = now; mark('state: ' + now)
    if now and not now.startswith('Working'): break
json.dump([{'text': n.get('text'), 'at': n.get('bounds')} for n in screen() if n.get('text')], open(f'{OUT}/end.json', 'w'), indent=1)
time.sleep(2); shot('end')
for i in range(4): shell('input swipe 540 1500 540 950 700'); time.sleep(1.4)
mark('proof'); shot('proof'); time.sleep(2)
def tab(name):
    for _ in range(4):
        if find(f'^{name}', screen()) is not None: break
        shell('input swipe 900 330 300 330 300'); time.sleep(.8)
    tap(f'^{name}', 6)
try:
    tab('Preview'); mark('preview'); time.sleep(7); shot('preview'); nodes = screen()
    json.dump([{k: n.get(k) for k in ('text', 'content-desc', 'class', 'bounds', 'clickable')} for n in nodes], open(f'{OUT}/preview.json', 'w'), indent=1)
    if WHAT == 'tip':
        boxes = [n for n in nodes if n.get('class', '').endswith('EditText')]
        if boxes:
            shell('input tap ' + ' '.join(middle(boxes[0]))); time.sleep(1); shell('input keyevent KEYCODE_MOVE_END; ' + 'input keyevent KEYCODE_DEL; ' * 8)
            for c in '86.50': shell(f"cmd input text '{c}'")
            time.sleep(1); shell('input keyevent 111'); time.sleep(1.2)
        for want in (r'^20 ?%$', r'^(\+|.*(one more|increase|more people|add person).*)$', r'^(\+|.*(one more|increase|more people|add person).*)$'):
            n = find('(?i)' + want, screen())
            if n is not None: shell('input tap ' + ' '.join(middle(n))); time.sleep(1.3)
    else:
        go = find(r'(?i)(start|play|tap to)', nodes)
        if go is not None: shell('input tap ' + ' '.join(middle(go)))
        mark('play')
        for i in range(9):
            for a in ('540 1300 860 1300 120', '540 1300 540 1650 120', '540 1300 220 1300 120', '540 1300 540 950 120'): shell('input swipe ' + a); time.sleep(.55)
    time.sleep(2.5); mark('used'); shot('used')
    for name in ('Changes', 'Commands'): tab(name); time.sleep(3.5); shot(name.lower()); mark(name.lower())
except AssertionError as e: say(str(e)[:400])
time.sleep(2); mark('end'); on = False; subprocess.run(['adb', 'shell', 'pkill', '-INT', 'screenrecord']); cam.join(); time.sleep(2)
json.dump(marks, open(f'{OUT}/marks.json', 'w'), indent=1)
for f in shell('ls /sdcard/s*.mp4').split(): adb('pull', f, OUT)
shell(f'cd {DATA}/root && tar -czf /sdcard/work.tgz work'); adb('pull', '/sdcard/work.tgz', OUT)
shell(f'cp -r {DATA}/root/.vara/sessions /sdcard/sess; cd /sdcard && tar -czf sess.tgz sess'); adb('pull', '/sdcard/sess.tgz', OUT)
say('crash' if PKG in adb('logcat', '-d', '-b', 'crash') else 'no crash')
