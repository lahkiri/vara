"""Takes the film's pictures from the app at work on an emulator. shoot.py app.apk vara.mjs drive.py out"""
import http.server, json, os, sys, threading, time
APK, CORE, DRIVE, OUT = sys.argv[1:5]
import story; core = CORE
src = open(DRIVE).read().split('class Model(')[0].replace('import http.server', 'import http.server', 1)
sys.argv = ['drive', APK, OUT]; exec(compile(src, DRIVE, 'exec'))
MODEL_PORT, CORE = 7811, core
CONFIG = {'provider': {'id': 'openai', 'name': 'fake', 'baseUrl': f'http://127.0.0.1:{MODEL_PORT}/v1', 'apiKeySecret': '', 'apiKeyEnv': '', 'keyless': True, 'model': 'your-model'},
          'providers': {'fake': {'type': 'openai', 'baseUrl': f'http://127.0.0.1:{MODEL_PORT}/v1', 'apiKeySecret': '', 'apiKeyEnv': '', 'keyless': True, 'models': {'your-model': {'status': 'ok'}}}}}
threading.Thread(target=http.server.ThreadingHTTPServer(('127.0.0.1', MODEL_PORT), story.Model).serve_forever, daemon=True).start()
adb('reverse', f'tcp:{MODEL_PORT}', f'tcp:{MODEL_PORT}')
adb('shell', 'wm size 1440x3200; wm density 560; cmd uimode night yes; settings put global sysui_demo_allowed 1; settings put global window_animation_scale 0; settings put global transition_animation_scale 0; settings put global animator_duration_scale 0')
def demo(*a): adb('shell', 'am broadcast -a com.android.systemui.demo -e command ' + ' '.join(a))
def clean(clock='2140'):
    demo('enter'); demo('clock', '-e hhmm', clock); demo('battery', '-e level 100 -e plugged false'); demo('network', '-e wifi show -e level 4 -e mobile hide'); demo('notifications', '-e visible false')
inp = lambda s: adb('shell', 'input', 'text', "'" + s.replace(' ', '%s') + "'")
rolling = False
def roll(name, every=.25):
    """Pictures one after another until told to stop: the work as it appears."""
    global rolling; rolling = True
    def go():
        i = 0
        while rolling: shot(f'{name}-{i:03d}'); i += 1; time.sleep(every)
    t = threading.Thread(target=go); t.start(); return t
def cut(t):
    global rolling; rolling = False; t.join()

adb('install', '-r', '-g', APK, check=True); launch(); tap('Look around first')
tap('^Settings$'); scroll_to('^Linux on this phone$'); tap('^Linux on this phone$'); tap('^Install Alpine')
until('installed', lambda: find('VARA is running|VARA is stopped') is not None, 900)
adb('shell', 'am', 'force-stop', PKG); time.sleep(2)
adb('shell', f"run-as {PKG} sh -c 'mkdir -p {ROOT}/root/.vara && cat > {ROOT}/root/.vara/config.json'", data=json.dumps(CONFIG).encode())
adb('shell', f"run-as {PKG} sh -c 'cat > {ROOT}/opt/vara/vara.mjs'", data=open(CORE, 'rb').read(), check=True)
launch(); until('VARA is up', alive, 90)
clean(); key('KEYCODE_BACK') if find('^Start something$') is None else None
time.sleep(3); shot('home')

# 1. the request, word by word
tap('^Start something$'); time.sleep(1.5); shot('type-00')
for i, word in enumerate(story.ASK.split(' ')): inp((' ' if i else '') + word); time.sleep(.5); shot(f'type-{i + 1:02d}')
# 2. the work, then the phone goes dark in the middle of it
t = roll('work'); tap('^Send$')
end = time.time() + 60
while time.time() < end and not any(n >= 4 for n, _ in story.Model.seen): time.sleep(.3)
time.sleep(1); cut(t)
key('KEYCODE_SLEEP'); time.sleep(1); shot('dark')
demo('notifications', '-e visible true'); end = time.time() + 90
while time.time() < end and not any(n >= 6 for n, _ in story.Model.seen): time.sleep(.5)
say(f'model turns with the screen off: {story.Model.seen}'); time.sleep(6)
# 3. woken: the note on the lock screen
key('KEYCODE_WAKEUP'); time.sleep(2); shot('lock'); clean('2146'); demo('notifications', '-e visible true'); time.sleep(1.5); shot('lock-note')
key('KEYCODE_MENU'); adb('shell', 'wm', 'dismiss-keyguard'); time.sleep(2); clean('2146'); launch(); time.sleep(3); shot('back')
wait('proven', 40); time.sleep(1); shot('proof')
for i in range(5): adb('shell', 'input', 'swipe', '700', '2100', '700', '1500', '900'); time.sleep(1); shot(f'proof-down-{i}')
for tab in ('Changes', 'Commands', 'Preview'):
    for _ in range(8): adb('shell', 'input', 'swipe', '700', '1200', '700', '2300', '200') if find(f'^{tab}') is None else None
    tap(f'^{tab}'); time.sleep(5); shot(tab.lower())
# 4. the page it made, used
for lab in ('One more', '10%', '15%', 'One less'):
    try: tap(f'^{lab}$', 8); time.sleep(1); shot('page-' + lab.replace(' ', '-').replace('%', ''))
    except AssertionError as e: say(str(e)[:300])
# 5. the terminal
for _ in range(4):
    if find('^Start something$') is not None: break
    key('KEYCODE_BACK'); time.sleep(1)
shot('home-after')
tap('^Settings$'); scroll_to('^Linux on this phone$'); tap('^Linux on this phone$'); tap('^Terminal$'); time.sleep(3)
line('apk add -q htop vim'); time.sleep(12); line('clear'); time.sleep(1)
line('npm test'); time.sleep(5); shot('term-test'); line('clear'); line('htop'); time.sleep(4); shot('term-htop'); key('KEYCODE_BACK'); time.sleep(2); shot('term-htop-tall')
write('q'); time.sleep(1); line('vim split.js'); time.sleep(3); shot('term-vim')
crash = adb('logcat', '-d', '-b', 'crash'); open(f'{OUT}/crash.txt', 'w').write(crash); say('crash' if PKG in crash else 'no crash')
