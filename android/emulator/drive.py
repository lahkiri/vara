#!/usr/bin/env python3
"""Uses the app on a running Android emulator the way a person does, and fails when something is not as promised.

It installs Alpine in the app, works in the terminal (vim and htop included), has a session with the full agent and a
scripted model, then does what broke before: the app killed, updated, and the phone restarted. No real model, no key.

    python3 android/emulator/drive.py app-debug.apk out-folder [vara.mjs of this branch]
"""
import http.server, json, os, re, subprocess, sys, threading, time, urllib.request
import xml.etree.ElementTree as ET

APK, OUT = sys.argv[1], sys.argv[2]
CORE = sys.argv[3] if len(sys.argv) > 3 else None
PKG = 'io.github.lahkiri.vara.mobile'
ROOT = 'files/linux/alpine/rootfs'
MODEL_PORT, VARA_PORT = 7811, 7791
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
    return adb('shell', f"run-as {PKG} sh -c '{cmd}'")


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
    raise AssertionError(f'{what}: not within {seconds} s')


def alive():
    adb('forward', f'tcp:1{VARA_PORT}', f'tcp:{VARA_PORT}')
    try: return urllib.request.urlopen(f'http://127.0.0.1:1{VARA_PORT}/api/health', timeout=4).status == 200
    except Exception: return False


def launch(): adb('shell', 'am', 'start', '-W', '-n', f'{PKG}/.MainActivity'); time.sleep(2)


class Model(http.server.BaseHTTPRequestHandler):
    """A model that runs one command, then says what it saw."""
    def log_message(self, *a): pass
    def do_GET(self):
        self.send_response(200); self.send_header('content-type', 'application/json'); self.end_headers()
        self.wfile.write(b'{"data":[{"id":"fake-1"}]}')
    def do_POST(self):
        body = json.loads(self.rfile.read(int(self.headers['content-length'])))
        ran = any(m.get('role') == 'tool' for m in body['messages'])
        self.send_response(200); self.send_header('content-type', 'text/event-stream'); self.end_headers()
        def send(delta, end=None):
            self.wfile.write(('data: ' + json.dumps({'choices': [{'index': 0, 'delta': delta, 'finish_reason': end}], 'usage': {'prompt_tokens': 10, 'completion_tokens': 4}}) + '\n\n').encode()); self.wfile.flush()
        if body.get('tools') and not ran:
            send({'tool_calls': [{'index': 0, 'id': 'c1', 'function': {'name': 'shell', 'arguments': json.dumps({'command': 'echo made-on-the-phone > proof.txt && cat proof.txt'})}}]}); send({}, 'tool_calls')
        else:
            for w in ['The file ', 'is written: ', 'made-on-the-phone.']:
                send({'content': w}); time.sleep(.1)
            send({}, 'stop')
        self.wfile.write(b'data: [DONE]\n\n')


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
    assert find('failed|Remove and start over') is None, 'the install failed'
    wait('Space used: [1-9]', 20); shot('installed')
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
    adb('shell', f"run-as {PKG} sh -c 'mkdir -p {ROOT}/root/.vara && cat > {ROOT}/root/.vara/config.json'", data=json.dumps(CONFIG).encode())
    if CORE:
        adb('shell', f"run-as {PKG} sh -c 'cat > {ROOT}/opt/vara/vara.mjs'", data=open(CORE, 'rb').read(), check=True)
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
adb('reverse', f'tcp:{MODEL_PORT}', f'tcp:{MODEL_PORT}')
failed = []
for part in (install, terminal, session, github, invites, killed, updated, crashes, restarted, crashes):
    say(f'-- {part.__name__}')
    try: part()
    except Exception as e:
        say(f'FAILED {part.__name__}: {e}'); failed.append(part.__name__)
        if part is install: break
        launch(); home()
open(f'{OUT}/logcat.txt', 'w').write(adb('logcat', '-d')[-3_000_000:])
sys.exit(f'failed: {", ".join(failed)}' if failed else 0)
