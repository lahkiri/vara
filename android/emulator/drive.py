#!/usr/bin/env python3
"""Uses the app on a running Android emulator the way a person does, and fails when something is not as promised.

It installs Alpine in the app, works in the terminal (vim and htop included), has a session with the full agent and a
scripted model, then does what broke before: the app killed, updated, and the phone restarted. No real model, no key.

    python3 android/emulator/drive.py app-debug.apk out-folder [vara.mjs of this branch]

RELEASED=1: the apk is a published one, as people install it. It cannot be entered with run-as, so the emulator's root
looks into its folder, and it keeps the agent that it fetched itself.
"""
import http.server, json, os, re, shutil, subprocess, sys, tempfile, threading, time, urllib.parse, urllib.request
import xml.etree.ElementTree as ET

APK, OUT = sys.argv[1], sys.argv[2]
CORE = sys.argv[3] if len(sys.argv) > 3 else None
RELEASED = os.environ.get('RELEASED') == '1'
PKG = 'io.github.lahkiri.vara.mobile'
ROOT = 'files/linux/alpine/rootfs'
MODEL_PORT, VARA_PORT, PAGE_PORT, PC_PORT = 7811, 7791, 7812, 7790
PAGE = f'http://localhost:{PAGE_PORT}/'
os.makedirs(OUT, exist_ok=True)
shots = 0


def adb(*a, data=None, check=False, timeout=180):
    r = subprocess.run(['adb', *a], input=data, capture_output=True, timeout=timeout)
    if check and r.returncode:
        raise RuntimeError(f"adb {' '.join(a)}: {r.stderr.decode()[:400]}")
    return r.stdout.decode(errors='replace')


def say(s): print(time.strftime('%H:%M:%S'), s, flush=True)


def shot(name):
    global shots
    shots += 1
    open(f'{OUT}/{shots:02d}-{name}.png', 'wb').write(subprocess.run(['adb', 'exec-out', 'screencap', '-p'], capture_output=True).stdout)


def inside(cmd):
    """A command as the app's own user, in its private folder."""
    return adb('shell', f"cd /data/data/{PKG} && sh -c '{cmd}'" if RELEASED else f"run-as {PKG} sh -c '{cmd}'")


def put(path, data):
    """A file in the app's private folder, owned by the app."""
    if not RELEASED: return adb('shell', f"run-as {PKG} sh -c 'mkdir -p $(dirname {path}) && cat > {path}'", data=data, check=True)
    adb('shell', f"cd /data/data/{PKG} && mkdir -p $(dirname {path}) && cat > {path} && chown -R $(stat -c %u:%g .) $(dirname {path}) && restorecon -R $(dirname {path})", data=data, check=True)


def screen():
    for _ in range(6):
        adb('shell', 'uiautomator', 'dump', '/sdcard/ui.xml')
        x = adb('exec-out', 'cat', '/sdcard/ui.xml')
        if x.startswith('<?xml'):
            try: nodes = list(ET.fromstring(x).iter('node'))
            except ET.ParseError: continue
            # A slow machine: Android itself says that a part of it hangs. Wait, as a person would.
            stuck = any("isn't responding" in n.get('text', '') and 'VARA' not in n.get('text', '') for n in nodes)
            later = next((n for n in nodes if stuck and n.get('text') == 'Wait'), None)
            if later is None: return nodes
            adb('shell', 'input', 'tap', *middle(later))
        time.sleep(1)
    return []


def find(text, nodes=None):
    want = re.compile(text)
    return next((n for n in (screen() if nodes is None else nodes) if want.search(n.get('text', '')) or want.search(n.get('content-desc', ''))), None)


def middle(n):
    a, b, c, d = map(int, re.findall(r'\d+', n.get('bounds')))
    return str((a + c) // 2), str((b + d) // 2)


def wait(text, seconds=30):
    end = time.time() + seconds
    while time.time() < end:
        n = find(text)
        if n is not None: return n
        time.sleep(1)
    shot('missing')
    raise AssertionError(f'"{text}" did not appear in {seconds} s. On screen: {[n.get("text") or n.get("content-desc") for n in screen() if n.get("text") or n.get("content-desc")][:40]}')


def tap(text, seconds=30):
    n = wait(text, seconds)
    adb('shell', 'input', 'tap', *middle(n))
    time.sleep(1.2)


def scroll_to(text):
    for _ in range(8):
        if find(text) is not None: return
        adb('shell', 'input', 'swipe', '500', '1500', '500', '700', '300')
        time.sleep(.8)


def write(s):
    adb('shell', 'input', 'text', "'" + s.replace(' ', '%s') + "'")
    time.sleep(.5)


def key(*codes):
    for c in codes: adb('shell', 'input', 'keyevent', *c.split())
    time.sleep(.5)


def line(s): write(s); key('KEYCODE_ENTER')


def until(what, test, seconds):
    end = time.time() + seconds
    while time.time() < end:
        if test(): return say(f'ok: {what} ({seconds - int(end - time.time())} s)')
        time.sleep(1)
    shot('failed')
    raise AssertionError(f'{what}: not within {seconds} s' + (f'; the note says {ongoing()}' if 'note' in what else ''))


def alive():
    adb('forward', f'tcp:1{VARA_PORT}', f'tcp:{VARA_PORT}')
    try: return urllib.request.urlopen(f'http://127.0.0.1:1{VARA_PORT}/api/health', timeout=4).status == 200
    except Exception: return False


def launch(): adb('shell', 'am', 'start', '-W', '-n', f'{PKG}/.MainActivity'); time.sleep(2)


# What the scripted model does when a message holds these words.
SCRIPTS = {
    'look at my page': [{'name': 'browser', 'arguments': {'action': 'open', 'url': PAGE}}],
    'write in it': [{'name': 'browser', 'arguments': {'action': 'read'}}, {'name': 'browser', 'arguments': {'action': 'type', 'id': 1, 'text': 'by the agent'}}],
}
offered = set()
#: The answer of the tool before, for a step that depends on it; and everything the model was told, for the checks.
heard, said_to_model = [], []


def by_title(title):
    """The id of a chat, out of the list the agent was given."""
    chats = json.loads(heard[-1][heard[-1].index('{'):])['chats']
    return next(c['id'] for c in chats if title in c['title'])


SCRIPTS.update({
    # The light agent of the app has these two at hand; the full one takes the second from its shelf.
    'light setup': [{'name': 'vara_system', 'arguments': {}}, {'name': 'setting_change', 'arguments': {'key': 'app.theme', 'value': 'dark'}}, {'name': 'setting_change', 'arguments': {'key': 'app.terminalText', 'value': '20'}}],
    'whole setup': [{'name': 'vara_system', 'arguments': {'topic': 'self'}}, {'name': 'setting_change', 'arguments': {'key': 'app.theme', 'value': 'light'}}, {'name': 'setting_change', 'arguments': {'key': 'agent.defaultMode', 'value': 'plan'}},
                    {'name': 'setting_change', 'arguments': {'key': 'limits.unit', 'value': 'usd', 'also': [{'key': 'limits.amount', 'value': '7'}, {'key': 'limits.window.kind', 'value': 'day'}]}}],
    'my other chat': [{'name': 'chat_read', 'arguments': {'action': 'list'}}, lambda: {'name': 'chat_read', 'arguments': {'action': 'files', 'id': by_title('make a proof file')}},
                      lambda: {'name': 'chat_read', 'arguments': {'action': 'file', 'id': OTHER['id'], 'path': 'proof.txt'}}],
    'in my picture': [],
})
OTHER = {}


class Model(http.server.BaseHTTPRequestHandler):
    """A model that runs one command, then says what it saw; or the calls of a script."""
    def log_message(self, *a): pass
    def do_GET(self):
        self.send_response(200); self.send_header('content-type', 'application/json'); self.end_headers()
        self.wfile.write(b'{"data":[{"id":"fake-1"}]}')
    def do_POST(self):
        body = json.loads(self.rfile.read(int(self.headers['content-length'])))
        said = [i for i, m in enumerate(body['messages']) if m.get('role') == 'user' and any(k in str(m.get('content')) for k in SCRIPTS)]
        script = next((v for k, v in SCRIPTS.items() if said and k in str(body['messages'][said[-1]]['content'])), None)
        did = sum(m.get('role') == 'tool' for m in body['messages'][said[-1]:]) if script else 0
        if script is not None and body.get('tools'): offered.clear(); offered.update(t['function']['name'] for t in body['tools'])
        if script is not None and body.get('tools'):
            said_to_model.append(str(body['messages'][said[-1]]['content']))
            if did: heard.append(str([m for m in body['messages'] if m.get('role') == 'tool'][-1]['content']))
        ran = any(m.get('role') == 'tool' for m in body['messages'])
        self.send_response(200); self.send_header('content-type', 'text/event-stream'); self.end_headers()
        def send(delta, end=None):
            self.wfile.write(('data: ' + json.dumps({'choices': [{'index': 0, 'delta': delta, 'finish_reason': end}], 'usage': {'prompt_tokens': 10, 'completion_tokens': 4}}) + '\n\n').encode()); self.wfile.flush()
        if script and body.get('tools') and did < len(script):
            c = script[did]
            if callable(c): c = c()
            if c['arguments'].get('action') == 'files': OTHER['id'] = c['arguments']['id']
            send({'tool_calls': [{'index': 0, 'id': f'b{time.time_ns()}', 'function': {'name': c['name'], 'arguments': json.dumps(c['arguments'])}}]}); send({}, 'tool_calls')
        elif script is not None:
            send({'content': 'All steps are done.'}); send({}, 'stop')
        elif body.get('tools') and not ran:
            send({'tool_calls': [{'index': 0, 'id': 'c1', 'function': {'name': 'shell', 'arguments': json.dumps({'command': 'echo made-on-the-phone > proof.txt && cat proof.txt'})}}]}); send({}, 'tool_calls')
        else:
            for w in ['The file ', 'is written: ', 'made-on-the-phone.']:
                send({'content': w}); time.sleep(.1)
            send({}, 'stop')
        self.wfile.write(b'data: [DONE]\n\n')


typed, sizes = [], []


class Page(http.server.BaseHTTPRequestHandler):
    """A page that is one big field. It tells what is written in it and how wide it is laid out."""
    def log_message(self, *a): pass
    def do_GET(self):
        u = urllib.parse.urlparse(self.path); q = urllib.parse.parse_qs(u.query)
        if u.path == '/typed': typed.append(q.get('v', [''])[0])
        if u.path == '/size': sizes.append(int(q['w'][0]))
        self.send_response(200); self.send_header('content-type', 'text/html'); self.end_headers()
        if u.path == '/': self.wfile.write(b'''<!doctype html><title>Test page</title><meta name=viewport content="width=device-width, initial-scale=1">
<textarea id=i aria-label="Note" style="position:absolute;left:4%;top:4%;width:92%;height:90%;font-size:32px"></textarea>
<script>i.oninput=()=>fetch('/typed?v='+encodeURIComponent(i.value));const size=()=>fetch('/size?w='+innerWidth);onresize=size;size()</script>''')


CONFIG = {'provider': {'id': 'openai', 'name': 'fake', 'baseUrl': f'http://127.0.0.1:{MODEL_PORT}/v1', 'apiKeySecret': '', 'apiKeyEnv': '', 'keyless': True, 'model': 'fake-1'},
          'providers': {'fake': {'type': 'openai', 'baseUrl': f'http://127.0.0.1:{MODEL_PORT}/v1', 'apiKeySecret': '', 'apiKeyEnv': '', 'keyless': True, 'models': {'fake-1': {'status': 'unknown'}}}}}


def linux_page():
    tap('^Settings$'); scroll_to('^Linux on this phone$'); tap('^Linux on this phone$')


def home():
    for _ in range(5):
        if find('^Start something$') is not None: return
        key('KEYCODE_BACK'); time.sleep(.6)


def install():
    adb('install', '-r', '-g', APK, check=True)
    adb('logcat', '-c')
    launch(); tap('Look around first'); shot('home')
    linux_page(); tap('^Install Alpine'); shot('installing')
    until('Alpine and VARA are installed', lambda: find('VARA is running|VARA is stopped|failed|Remove and start over') is not None, 900)
    if find('failed|Remove and start over') is not None:
        shot('install-failed'); raise AssertionError(f'the install failed: {[n.get("text") for n in screen() if n.get("text")][:12]}')
    wait('Space used: [1-9]', 20); shot('installed')
    # A test build of the app with an official, older agent knew nothing of its own browser.
    agent = re.search(r'Agent: \S+', '\n'.join(n.get('text', '') for n in screen())); agent = agent[0] if agent else 'no agent at all'
    assert '-beta.' in agent, f'a test build of the app set up: {agent}'
    say(f'ok: {agent}')
    if find('^Start VARA$') is not None: tap('^Start VARA$')
    until('VARA answers in the phone', alive, 120)


def terminal():
    tap('^Terminal$'); time.sleep(3); shot('terminal')
    line('tty > /root/work/tty.txt; stty size >> /root/work/tty.txt; uname -m')
    time.sleep(2)
    got = inside(f'cat {ROOT}/root/work/tty.txt').split()
    assert got and got[0].startswith('/dev/pts/') and int(got[1]) > 10 and int(got[2]) > 30, f'not a terminal: {got}'
    say(f'ok: a real terminal, {got}')
    line('apk add vim htop; echo done > /root/work/apk.txt')
    until('apk add vim htop', lambda: 'done' in inside(f'cat {ROOT}/root/work/apk.txt'), 180)
    shot('apk')
    line('vim /root/work/hello.txt'); time.sleep(3); write('i'); write('written in vim'); shot('vim')
    key('KEYCODE_ESCAPE'); line(':wq'); time.sleep(2)
    assert 'written in vim' in inside(f'cat {ROOT}/root/work/hello.txt'), 'vim did not write the file'
    say('ok: vim writes a file')
    line('htop'); time.sleep(4); shot('htop'); write('q'); time.sleep(1)
    line('sleep 500'); time.sleep(1); tap('^Ctrl$'); write('c'); time.sleep(1)
    line('echo free > /root/work/ctrl.txt'); time.sleep(2)
    assert 'free' in inside(f'cat {ROOT}/root/work/ctrl.txt'), 'Ctrl C did not stop the program'
    say('ok: Ctrl and C stop a program'); shot('terminal-after')


def session():
    # The model's address goes in as a file: the page that adds one is tested elsewhere.
    adb('shell', 'am', 'force-stop', PKG); time.sleep(2)
    put(f'{ROOT}/root/.vara/config.json', json.dumps(CONFIG).encode())
    if CORE and not RELEASED: put(f'{ROOT}/opt/vara/vara.mjs', open(CORE, 'rb').read())
    launch()
    until('Linux starts by itself when the app opens', alive, 90)
    home(); time.sleep(3); tap('^Start something$'); write('make a proof file'); shot('compose'); tap('^Send$')
    wait('made-on-the-phone', 90); time.sleep(2); shot('session')
    assert 'made-on-the-phone' in inside(f'cat {ROOT}/root/work/proof.txt; cat {ROOT}/root/work/*/proof.txt'), 'the agent wrote no file'
    say('ok: a session with the full agent')
    home(); wait('make a proof file'); shot('home-with-session')


def github():
    # The card is there because of the words, before any model was asked; connecting itself needs a person on GitHub.
    home(); tap('^Start something$'); write('connect my GitHub repo'); tap('^Send$')
    began = time.time(); wait('^Connect GitHub', 20); say(f'ok: the GitHub card is there ({time.time() - began:.1f} s)')
    wait('^Create a key on GitHub$|^Sign in with GitHub$', 20); shot('github-card')
    texts = ' '.join(n.get('text', '') for n in screen())
    for line in ('You asked', 'github.com', 'the model never sees it'): assert line in texts, f'the card does not say "{line}": {texts[:900]}'
    scroll_to('^Not now$'); tap('^Not now$'); wait('GitHub is not connected', 20); shot('github-not-now')
    home()


def gone(text, seconds):
    end = time.time() + seconds
    while time.time() < end:
        if find(text) is None: return
        time.sleep(.5)
    shot('still-there'); raise AssertionError(f'"{text}" is still there after {seconds} s')


def drive_browser(where):
    """In an open session whose agent has just been asked to look at the page."""
    wait('All steps are done', 90); assert 'browser' in offered, f'the agent was not offered its browser, only {sorted(offered)}'
    assert find('^In the browser:') is not None, 'the step does not say that it was the browser'
    shot(f'{where}-asked')
    tap('^Browser$'); wait('^Test page$', 30); assert find('No page is open') is None
    shot(f'{where}-watching'); say(f'ok: {where}: the agent opened the page in its browser, and the tab shows it')
    # Phone or computer: chosen here, and it stays.
    tap('^Computer page$'); until(f'{where}: the page is laid out for a computer', lambda: sizes and sizes[-1] >= 900, 20)
    shot(f'{where}-computer'); tap('^Session$'); tap('^Browser$'); wait('^Take control$', 20)
    tap('^Take control$'); wait('^Give it back$', 20); time.sleep(3)
    assert sizes[-1] >= 900, f'taking it changed the size to {sizes[-1]}'
    tap('^Phone page$'); until(f'{where}: the page is laid out for a phone', lambda: sizes[-1] < 700, 20)
    # A person's finger and keyboard.
    time.sleep(1.5); w, h = map(int, re.findall(r'\d+', adb('shell', 'wm', 'size'))[-2:]); adb('shell', 'input', 'tap', str(w // 2), str(h * 2 // 5)); time.sleep(3)
    write('by hand')
    try: until(f'{where}: what the person types arrives in the page', lambda: any('by hand' in t for t in typed), 20)
    except AssertionError as e:
        focus = '\n'.join(l.strip() for l in (adb('shell', 'dumpsys', 'window', 'displays') + adb('shell', 'dumpsys', 'input_method')).splitlines() if re.search('mCurrentFocus|mTopFocusedDisplay|mFocusedApp|mServedView|mInputShown|mCurFocusedWindow=', l))
        raise AssertionError(f'{e}; arrived: {typed[-3:]}; focus: {focus[:1500]}')
    assert sizes[-1] < 700, f'the keyboard changed the layout to {sizes[-1]}'
    shot(f'{where}-held')
    # One press, with the keyboard still open, and it stays given.
    tap('^Give it back$'); wait('^Take control$', 8); time.sleep(5)
    assert find('^Take control$') is not None and find('^Give it back$') is None, 'it came back into the hands of the person'
    shot(f'{where}-given'); say(f'ok: {where}: one press gives it back')
    typed.clear(); tap('^Session$'); tap('^Reply$'); write('now write in it'); tap('^Send$')
    until(f'{where}: the agent works in it again', lambda: any('by the agent' in t for t in typed), 60)
    assert sizes[-1] < 700, f'the choice did not stay: {sizes[-1]}'
    shot(f'{where}-agent-again')


def answer(button, what):
    """The card says what changes; then the person presses."""
    # The app calls it "Allow once", the host "Approve".
    if button == 'Approve': button = '(Approve|Allow once)'
    wait('^(Approve|Allow once)$', 60); texts = '\n'.join(n.get('text', '') for n in screen()); shot('card')
    for w in what: assert w in texts, f'the card does not say "{w}": {texts[:900]}'
    assert find('^Always in this project$') is None, 'a change of a setting can be remembered'
    tap(f'^{button}$'); time.sleep(1)


def prefs(): return inside('cat shared_prefs/vara.xml')


def light():
    """Before Linux is there: the small agent of the app itself, with a model of its own."""
    adb('install', '-r', '-g', APK, check=True)
    row = {'active': {'name': 'fake', 'model': 'fake-1'}, 'providers': [{'name': 'fake', 'label': 'fake', 'type': 'openai', 'baseUrl': f'http://127.0.0.1:{MODEL_PORT}/v1', 'keyless': True, 'models': [{'id': 'fake-1', 'status': 'ok'}]}]}
    esc = json.dumps(row).replace('&', '&amp;').replace('"', '&quot;')
    put('shared_prefs/vara.xml', f"<?xml version='1.0' encoding='utf-8' standalone='yes' ?><map><boolean name=\"onboarded\" value=\"true\" /><string name=\"phoneModels\">{esc}</string></map>".encode())
    launch(); tap('^Start something$'); write('tell me your light setup'); tap('^Send$')
    answer('Approve', ['Change a setting: Look', 'Now: Same as the phone', 'After your yes: Dark'])
    answer('Decline', ['Size of the letters in the terminal', 'After your yes: 20'])
    wait('All steps are done', 40); shot('light-knows-itself')
    me = json.loads(next(h for h in heard if '"toolsNow"' in h))
    assert set(me['session']['toolsNow']) == offered, f"it says {me['session']['toolsNow']}, the model was sent {sorted(offered)}"
    assert me['app']['fullAgentInLinux'].startswith('not installed') and me['session']['model'] == 'fake-1', me
    assert find('null') is None, 'a line on the screen says "null"'
    kept = prefs()
    assert '<string name="theme">dark</string>' in kept, f'the yes changed nothing: {kept[:600]}'
    assert 'terminalSp' not in kept, 'a declined change was made'
    say(f"ok: the light agent knows itself (version {me['app']['version']}, {len(me['settings'])} settings) and changes one only after a yes")
    adb('shell', 'pm', 'clear', PKG); heard.clear(); time.sleep(1)


def itself():
    """The full agent in the phone's Linux: itself, the app around it, a yes and two kinds of no."""
    heard.clear(); home(); tap('^Start something$'); write('tell me your whole setup'); tap('^Send$')
    answer('Approve', ['Change a setting: Look', 'After your yes: Light'])
    answer('Decline', ['How new chats start', 'Now: may change files', 'After your yes: reading only'])
    answer('Approve', ['Change 3 settings', 'After your yes: 7', 'After your yes: a day'])
    wait('All steps are done', 60); shot('knows-itself')
    me = next(h for h in heard if '"phoneApp"' in h)
    for w in ('"app.theme"', '"version"', '"browser"', '"byHand"', '"workspaces"', 'android'): assert w in me, f'its report has no {w}: {me[:1200]}'
    assert '<string name="theme">light</string>' in prefs(), 'the app did not follow'
    c = json.loads(inside(f'cat {ROOT}/root/.vara/config.json'))
    assert c['limits']['amount'] == 7 and c['limits']['window']['kind'] == 'day' and c.get('agent', {}).get('defaultMode', 'build') == 'build', f"limits {c['limits']}, mode {c.get('agent')}"
    say('ok: in the phone Linux it knows itself and the app, changes both after a yes, and nothing after a no'); home()


def other_chats():
    home(); tap('^make a proof file'); wait('^Reply$', 30); tap('^More$'); tap('^Other chats$'); shot('other-chats'); tap('^All chats and their files$')
    until('other chats may be read', lambda: '"otherChats": "all"' in inside(f'cat {ROOT}/root/.vara/config.json'), 20)
    heard.clear(); home(); tap('^Start something$'); write('look into my other chat'); tap('^Send$'); wait('All steps are done', 60); shot('other-chats-read')
    assert 'proof.txt' in ' '.join(heard) and 'made-on-the-phone' in heard[-1], f'it did not read the file: {heard}'
    say("ok: the agent lists another chat's files and reads one"); home()


def picture():
    import struct, zlib
    def part(t, d): return struct.pack('>I', len(d)) + t + d + struct.pack('>I', zlib.crc32(t + d))
    png = b'\x89PNG\r\n\x1a\n' + part(b'IHDR', struct.pack('>IIBBBBB', 64, 64, 8, 2, 0, 0, 0)) + part(b'IDAT', zlib.compress((b'\0' + b'\x30\x80\x50' * 64) * 64)) + part(b'IEND', b'')
    open(f'{OUT}/cat.png', 'wb').write(png); adb('push', f'{OUT}/cat.png', '/sdcard/Download/cat.png')
    adb('shell', 'am', 'broadcast', '-a', 'android.intent.action.MEDIA_SCANNER_SCAN_FILE', '-d', 'file:///sdcard/Download/cat.png'); time.sleep(3)
    said_to_model.clear(); home(); tap('^Start something$'); write('what is in my picture'); tap('^Attach a file'); time.sleep(3); shot('picker')
    if find('^cat.png') is None: tap('^Show roots$'); tap('^Downloads$')
    tap('^cat.png'); time.sleep(2)
    if find('^Select$|^SELECT$|^Open$|^OPEN$') is not None and find('^Send$') is None: tap('^Select$|^SELECT$|^Open$|^OPEN$')
    wait('cat.png', 20); shot('picture-attached'); assert find('cannot see pictures') is not None, 'nobody said that this model sees no pictures'
    tap('^Send$'); wait('All steps are done', 60); shot('picture-sent')
    kept = inside(f'ls {ROOT}/root/work/*/uploads/')
    assert 'cat.png' in kept, f'it is not in the folder of the session: {kept}'
    assert any('cat.png' in x and 'uploads/' in x for x in said_to_model), f'the model was not told where it is: {said_to_model[-1:]}'
    say("ok: a picture chosen in Android's own picker is in the session's folder, and the model is told where"); home()


def price():
    home(); tap('^Settings$'); scroll_to('^Settings on phone Linux$'); tap('^Settings on phone Linux$'); scroll_to('^Models$'); tap('^Models$'); tap('^fake$'); scroll_to('^fake-1$')
    wait('Price: unknown', 15); tap('^fake-1$'); tap('^Set the price$'); tap('^In: '); write('0.5'); tap('^Out: '); write('2'); shot('price'); tap('^Save$')
    wait('Price per million tokens: .*0.5.* in, .*2.* out', 20); shot('price-set')
    c = json.loads(inside(f'cat {ROOT}/root/.vara/config.json'))
    assert c['providers']['fake']['models']['fake-1']['price'] == {'input': 0.5, 'output': 2}, c['providers']
    say("ok: a model's price is set from the app"); home()


def browsing():
    home(); tap('^Start something$'); write('open the browser and look at my page'); tap('^Send$')
    drive_browser('phone'); home()
    folders = [f for f in inside(f'ls -d {ROOT}/root/work/*/').split() if f]
    assert len(folders) >= 2, f'sessions share a folder: {folders}'
    say(f'ok: each session has a folder of its own ({len(folders)})')


def pc(method, path, body=None):
    r = urllib.request.Request(f'http://127.0.0.1:{PC_PORT}{path}', method=method, data=json.dumps(body).encode() if body is not None else None, headers={'content-type': 'application/json', 'authorization': f'Bearer {PC_TOKEN}'})
    return json.load(urllib.request.urlopen(r, timeout=20))


def ongoing():
    """The titles of VARA's standing notes, as Android has them."""
    out = adb('shell', 'dumpsys', 'notification', '--noredact')
    return re.findall(r'android.title=String \((Connect(?:ed|ing) to [^)]*)\)', out)


PC_TOKEN = 'e' * 43


def computer():
    """A computer beside the phone: started in the home folder, so each of its sessions lives in a folder outside it."""
    if not CORE: return say('skipped: no agent of this branch')
    base = tempfile.mkdtemp(); person = f'{base}/person'; os.makedirs(f'{person}/.vara')
    json.dump(CONFIG, open(f'{person}/.vara/config.json', 'w'))
    env = {**os.environ, 'HOME': person, 'VARA_HOME': f'{person}/.vara', 'VARA_OWNER_TOKEN': PC_TOKEN, 'VARA_BROWSER': shutil.which('google-chrome') or shutil.which('chromium') or ''}
    log = open(f'{OUT}/computer.txt', 'w')
    host = subprocess.Popen(['node', CORE, 'serve', '--local', '--port', str(PC_PORT), '--cwd', person], env=env, stdout=log, stderr=log)
    try:
        for _ in range(60):
            try: pc('GET', '/api/health'); break
            except Exception: time.sleep(1)
        for port in (PC_PORT, MODEL_PORT, PAGE_PORT): adb('reverse', f'tcp:{port}', f'tcp:{port}')
        first = pc('POST', '/api/sessions', {'message': 'first from the computer'})
        start = pc('POST', '/api/pair/start')
        link = f"vara://pair?u={urllib.parse.quote(f'http://127.0.0.1:{PC_PORT}', safe='')}&c={start['code']}&f={start['fingerprint']}"
        adb('shell', f"am start -n {PKG}/.MainActivity -a android.intent.action.VIEW -d '{link}'"); scroll_to('^Pair$'); tap('^Pair$')
        for _ in range(40):
            asked = pc('GET', '/api/pair/pending')['requests']
            if asked: pc('POST', f"/api/pair/{asked[0]['id']}/accept"); break
            time.sleep(1)
        time.sleep(4); shot('paired'); home()
        until('the note says connected', lambda: any(t.startswith('Connected') for t in ongoing()), 30)
        # Android holds a service's note back for ten seconds and then shows the first one it was given: look again after that.
        time.sleep(14); assert any(t.startswith('Connected') for t in ongoing()) and not any(t.startswith('Connecting') for t in ongoing()), f'left alone, the note went back to {ongoing()}'
        say('ok: left alone it still says so')
        # The app opened again and again: the note must not go back to "Connecting".
        for _ in range(3): key('KEYCODE_HOME'); launch()
        time.sleep(3); assert not any(t.startswith('Connecting') for t in ongoing()), f'the note says {ongoing()}'
        say(f'ok: the note stays {ongoing()}')
        wait('first from the computer', 20)
        second = pc('POST', '/api/sessions', {'message': 'second from the computer'}); wait('second from the computer', 30)
        where = {s['id']: s['cwd'] for s in pc('GET', '/api/sessions?all=1')}
        assert not any(c == person for c in where.values()), f'not the case to test: {where}'
        shot('computer-sessions'); say('ok: sessions started on the computer are listed, also those outside its folder')
        # Opened from a notification, left again: still there.
        adb('shell', 'am', 'start', '-n', f'{PKG}/.MainActivity', '--es', 'open', f"h:{second['id']}"); wait('^Reply$', 30); time.sleep(3)
        home(); time.sleep(6); wait('second from the computer', 15); wait('first from the computer', 5); shot('computer-sessions-after')
        say('ok: a session opened from a notification stays in the list after leaving it')
        if not env['VARA_BROWSER']: return say('skipped: no Chrome on this machine')
        typed.clear(); sizes.clear()
        third = pc('POST', '/api/sessions', {'message': 'open the browser and look at my page'})
        adb('shell', 'am', 'start', '-n', f'{PKG}/.MainActivity', '--es', 'open', f"h:{third['id']}")
        drive_browser('computer'); home()
    finally:
        host.terminate()


def link_on_screen():
    n = wait(r'^https?://\S+/join/', 20)
    return n.get('text').strip()


def ask(url, body=None):
    r = urllib.request.Request(url, data=json.dumps(body).encode() if body is not None else None, headers={'content-type': 'application/json', 'user-agent': 'vara-test'})
    return json.load(urllib.request.urlopen(r, timeout=20))


def new_invite(where):
    tap('^Create invite$'); scroll_to(where); tap(where); shot('invite')
    for _ in range(4): adb('shell', 'input', 'swipe', '500', '1700', '500', '500', '200')
    time.sleep(1)
    # The title says the same words: the button is the lowest of them.
    adb('shell', 'input', 'tap', *max((middle(n) for n in screen() if n.get('text') == 'Create invite'), key=lambda at: int(at[1]))); time.sleep(1.2)


def invites():
    home(); tap('^Settings$'); scroll_to('^Settings on phone Linux$'); tap('^Settings on phone Linux$')
    scroll_to('^Team$'); tap('^Team$'); wait('^Nobody has joined yet')
    # The network: another program on it (here Android's own shell) gets VARA's answer at the address in the link.
    new_invite('^People on my network$')
    link = link_on_screen(); shot('invite-network')
    ip = re.match(r'http://([\d.]+):7791/join/', link).group(1)
    assert not ip.startswith('127.'), f'the link only works on the phone itself: {link}'
    got = adb('shell', f"printf 'GET /api/health HTTP/1.0\\r\\nHost: {ip}:7791\\r\\n\\r\\n' | nc -w 5 {ip} 7791")
    assert '"name":"vara"' in got, f'nothing answered at {ip}: {got[:300]}'
    say(f'ok: an invite for the network, at {ip}')
    tap('^Done$'); wait('^Your network$'); shot('ways')
    # From anywhere: this machine is outside the phone and comes in through the internet.
    new_invite('^Anyone, from anywhere$'); shot('invite-opening')
    until('the temporary link is open', lambda: find('^Invite ready$|did not open|not installed') is not None, 300)
    link = link_on_screen(); shot('invite-anywhere')
    assert link.startswith('https://') and 'trycloudflare.com' in link, f'not a fast public link: {link}'
    base, token = link.split('/join/')
    end = time.time() + 90
    while True:
        try: ask(f'{base}/api/health'); break
        except Exception as e:
            if time.time() > end: raise AssertionError(f'the link did not answer from outside: {e}')
            time.sleep(5)
    page = urllib.request.urlopen(urllib.request.Request(link, headers={'user-agent': 'vara-test'}), timeout=20).read().decode()
    assert '<title>' in page, 'the link did not open the page'
    guest = ask(f'{base}/api/join', {'invite': token, 'name': 'Outside guest'})
    assert guest.get('accessToken'), f'the guest was refused: {guest}'
    say('ok: a guest outside the phone joined through the temporary link')
    tap('^Done$'); wait('^Outside guest$', 40); shot('team-with-guest')
    home()


def killed():
    adb('shell', 'am', 'force-stop', PKG); time.sleep(2); launch()
    wait('make a proof file', 8); shot('after-kill'); say('ok: the session is listed at once after the app was killed')
    tap('make a proof file'); wait('made-on-the-phone', 60); shot('session-after-kill')
    until('Linux is back after the app was killed', alive, 90); home()


def updated():
    adb('install', '-r', APK, check=True)
    until('Linux is back after an update, with the app closed', alive, 120)
    launch(); wait('make a proof file', 10); shot('after-update')


def restarted():
    adb('reboot'); time.sleep(15); adb('wait-for-device')
    until('the phone is up again', lambda: adb('shell', 'getprop', 'sys.boot_completed').strip() == '1', 240)
    adb('reverse', f'tcp:{MODEL_PORT}', f'tcp:{MODEL_PORT}'); adb('shell', 'wm', 'dismiss-keyguard')
    until('Linux is back after the phone restarted, with the app closed', alive, 240)
    launch(); wait('make a proof file', 20); shot('after-restart')


def crashes():
    log = adb('logcat', '-d', '-b', 'crash')
    open(f'{OUT}/crash.txt', 'w').write(log)
    assert PKG not in log, 'the app crashed:\n' + log[-3000:]


threading.Thread(target=http.server.ThreadingHTTPServer(('127.0.0.1', MODEL_PORT), Model).serve_forever, daemon=True).start()
threading.Thread(target=http.server.ThreadingHTTPServer(('127.0.0.1', PAGE_PORT), Page).serve_forever, daemon=True).start()
for port in (MODEL_PORT, PAGE_PORT): adb('reverse', f'tcp:{port}', f'tcp:{port}')
failed = []
if RELEASED: adb('root'); time.sleep(4); adb('wait-for-device'); [adb('reverse', f'tcp:{port}', f'tcp:{port}') for port in (MODEL_PORT, PAGE_PORT)]
for part in (light, install, terminal, session, github, itself, browsing, other_chats, picture, price, invites, killed, updated, crashes, restarted, crashes, computer, crashes):
    say(f'-- {part.__name__}')
    try: part()
    except Exception as e:
        say(f'FAILED {part.__name__}: {e}'); failed.append(part.__name__)
        if part is install: break
        shot(f'{part.__name__}-end')
        if part is light: adb('shell', 'pm', 'clear', PKG); continue
        launch(); home()
open(f'{OUT}/logcat.txt', 'w').write(adb('logcat', '-d')[-3_000_000:])
sys.exit(f'failed: {", ".join(failed)}' if failed else 0)
