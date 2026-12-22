"""The session in the film. The app, the engine, the commands, the tests, the page and the proof are real; only what the
model says is written here."""
import http.server, json, os, time

ASK = 'Make a page that splits a bill between friends. Test it.'
TEST = '''import test from 'node:test'
import assert from 'node:assert/strict'
import { split } from './split.js'

const sum = (list) => list.reduce((a, b) => a + b, 0)

test('everyone pays the same when it divides', () => {
  assert.deepEqual(split(9000, 3), [3000, 3000, 3000])
})
test('$100 between 3 loses no cent', () => {
  assert.equal(sum(split(10000, 3)), 10000)
})
test('nobody pays more than one cent extra', () => {
  for (let n = 1; n <= 40; n++) {
    const s = split(12345, n)
    assert.ok(Math.max(...s) - Math.min(...s) <= 1)
    assert.equal(sum(s), 12345)
  }
})
test('a tip is added before the split', () => {
  assert.equal(sum(split(10000, 4, 15)), 11500)
})
test('one person pays it all', () => {
  assert.deepEqual(split(4210, 1), [4210])
})
'''
SPLIT = '''/** Shares in cents. The cents left over go to the first ones, one each. */
export function split(cents, people, tip = 0) {
  const total = Math.round(cents * (1 + tip / 100))
  const each = Math.floor(total / people)
  const left = total - each * people
  return Array.from({ length: people }, (_, i) => each + (i < left ? 1 : 0))
}
'''
PAGE = '''<!doctype html>
<html lang="en">
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Split the bill</title>
<style>
  * { box-sizing: border-box }
  body { margin: 0; font: 17px/1.45 system-ui, sans-serif; background: #FFF6E9; color: #2A1D12 }
  main { padding: 26px 22px 40px; max-width: 460px; margin: auto }
  h1 { font-size: 27px; line-height: 1.15; margin: 0 0 20px; letter-spacing: -.02em }
  .bill { display: flex; align-items: baseline; gap: 6px; border-bottom: 2px solid #2A1D12; padding-bottom: 6px }
  .bill span { font-size: 34px; font-weight: 600 }
  input { width: 100%; border: 0; background: none; font: 600 46px/1.1 system-ui; color: inherit; outline: 0; padding: 0 }
  .row { display: flex; justify-content: space-between; align-items: center; margin-top: 20px }
  .step { display: flex; align-items: center; gap: 16px; font-weight: 600; font-size: 21px }
  button { width: 44px; height: 44px; border-radius: 22px; border: 0; background: #2A1D12; color: #FFF6E9; font-size: 24px; line-height: 1 }
  .tips button { width: auto; padding: 0 16px; font-size: 16px; background: #F3E3CC; color: #2A1D12 }
  .tips button.on { background: #D9480F; color: #fff }
  .tips { display: flex; gap: 8px }
  ul { list-style: none; margin: 24px 0 0; padding: 0 }
  li { display: flex; justify-content: space-between; padding: 12px 0; border-top: 1px solid #E8D5BA; font-size: 19px }
  li b { font-variant-numeric: tabular-nums }
  .sum { margin-top: 8px; color: #7A6450; font-size: 15px }
</style>
<main>
  <h1>Split the bill</h1>
  <div class="bill"><span>$</span><input id="bill" inputmode="decimal" value="100.00" aria-label="Bill"></div>
  <div class="row"><span>Friends</span><div class="step"><button id="less" aria-label="One less">&minus;</button><span id="n">3</span><button id="more" aria-label="One more">+</button></div></div>
  <div class="row"><span>Tip</span><div class="tips" id="tips"></div></div>
  <ul id="list"></ul>
  <p class="sum" id="sum"></p>
</main>
<script type="module">
  import { split } from './split.js'
  const names = ['You', 'Maya', 'Leo', 'Ines', 'Sam', 'Noor', 'Kai', 'Ada'], $ = (id) => document.getElementById(id)
  const money = (c) => '$' + (c / 100).toFixed(2)
  let n = 3, tip = 0
  function draw() {
    const cents = Math.round((parseFloat($('bill').value) || 0) * 100), s = split(cents, n, tip)
    $('n').textContent = n
    $('tips').innerHTML = [0, 10, 15].map((t) => `<button class="${t === tip ? 'on' : ''}" data-t="${t}">${t}%</button>`).join('')
    $('list').innerHTML = s.map((c, i) => `<li><span>${names[i]}</span><b>${money(c)}</b></li>`).join('')
    $('sum').textContent = `Adds up to ${money(s.reduce((a, b) => a + b, 0))}`
  }
  $('less').onclick = () => { n = Math.max(1, n - 1); draw() }
  $('more').onclick = () => { n = Math.min(8, n + 1); draw() }
  $('tips').onclick = (e) => { if (e.target.dataset.t) { tip = +e.target.dataset.t; draw() } }
  $('bill').oninput = draw
  draw()
</script>
'''
SERVER = '''import { createServer } from 'node:http'
import { readFile } from 'node:fs/promises'

const types = { html: 'text/html; charset=utf-8', js: 'text/javascript' }
createServer(async (req, res) => {
  const name = req.url === '/' ? 'index.html' : 'split.js'
  res.setHeader('content-type', types[name.split('.').pop()])
  res.end(await readFile(new URL(name, import.meta.url)))
}).listen(process.env.PORT ?? 5173)
'''
PKG = json.dumps({'name': 'split', 'private': True, 'type': 'module', 'scripts': {'test': 'node --test', 'dev': 'node server.js'}}, indent=2) + '\n'
TRUE = ['The shares always add up to the bill', 'Nobody pays more than one cent extra', 'A tip is shared too']
w = lambda p, c: ('write_file', {'path': p, 'content': c})
sh = lambda c: ('shell', {'command': c})
# what it says, what it calls, how long it thinks
TURNS = [
    ('', [('todo', {'items': [{'text': 'Write the tests', 'status': 'in_progress'}, {'text': 'Make the page', 'status': 'pending'}, {'text': 'Run it', 'status': 'pending'}], 'mustBeTrue': TRUE})], 1.5),
    ('The cents are the hard part: $100 between 3 is not $33.33 each. I write that test first.', [w('package.json', PKG), w('split.test.js', TEST)], 1.5),
    ('', [sh('npm test')], 1.5),
    ('It fails, as it should. Now the page.', [w('split.js', SPLIT), w('index.html', PAGE), w('server.js', SERVER)], 2.5),
    ('', [sh('npm test')], 6.0),
    ('', [('preview', {'action': 'start', 'command': 'npm run dev'})], 1.5),
    ('', [('complete', {'summary': 'Your page is ready. It splits a bill between up to 8 friends, with a tip. The cents left over go to the first ones, one each, so it always adds up.', 'verificationPlan': 'npm test runs all 5 tests.',
        'verifiedRequirements': ['1', '2', '3'], 'changedFiles': ['split.js', 'split.test.js', 'index.html', 'server.js', 'package.json'],
        'proof': [{'requirement': str(i + 1), 'files': f, 'check': 'npm test'} for i, f in enumerate((['split.js:2-7'], ['split.js:6'], ['split.js:3']))]})], 1.5),
]


class Model(http.server.BaseHTTPRequestHandler):
    seen = []
    def log_message(self, *a): pass
    def do_GET(self):
        self.send_response(200); self.send_header('content-type', 'application/json'); self.end_headers(); self.wfile.write(b'{"data":[{"id":"your-model"}]}')
    def do_POST(self):
        body = json.loads(self.rfile.read(int(self.headers['content-length']))); n = sum(m['role'] == 'assistant' for m in body['messages'])
        Model.seen.append((n, bool(body.get('tools'))))
        text, calls, think = TURNS[n] if body.get('tools') and n < len(TURNS) else ('Tell me what to change next.', [], .5)
        self.send_response(200); self.send_header('content-type', 'text/event-stream'); self.end_headers()
        def send(delta, end=None):
            self.wfile.write(('data: ' + json.dumps({'choices': [{'index': 0, 'delta': delta, 'finish_reason': end}], 'usage': {'prompt_tokens': 7000 + n * 900, 'completion_tokens': 240}}) + '\n\n').encode()); self.wfile.flush()
        time.sleep(think)
        for word in text.split(' ') if text else []: send({'content': word + ' '}); time.sleep(.05)
        for i, (name, args) in enumerate(calls): send({'tool_calls': [{'index': i, 'id': f'c{n}_{i}', 'function': {'name': name, 'arguments': json.dumps(args)}}]})
        send({}, 'tool_calls' if calls else 'stop'); self.wfile.write(b'data: [DONE]\n\n')
