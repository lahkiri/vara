import { createHash } from 'node:crypto'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { createServer, type Server, type ServerResponse } from 'node:http'
import type { AddressInfo } from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { DEFAULT_CONFIG } from '../src/config/config.js'
import { Engine } from '../src/core/engine.js'
import { createSession, CreateSessionInput } from '../src/core/session.js'
import type { ModelMessage, ProviderEvent, ProviderRequest } from '../src/llm/provider.js'
import { Bridge } from '../src/opencode/bridge.js'
import { OpenCodeControl } from '../src/opencode/control.js'
import { fetchOpenCode, findOpenCode, openCodePackage } from '../src/opencode/program.js'
import { openCodeModels, openCodeProvider, told } from '../src/opencode/provider.js'
import { OpenCode, openCodeEnv } from '../src/opencode/server.js'

/**
 * An OpenCode as VARA meets it: its HTTP interface, its events, and a model loop that calls the tools of the servers it
 * was given over MCP. What it says and in which order was taken from the real program (1.19.6).
 */
type Turn = { say?: string; think?: string; calls?: Array<[string, unknown]>; tokens?: Record<string, unknown> } | { retry: Record<string, unknown> } | { fail: string } | { hang: true }
class Fake {
  server!: Server
  url = ''
  turns: Turn[] = []
  prompts: Array<Record<string, unknown>> = []
  results: string[] = []
  toolLists: string[][] = []
  aborted = 0
  sessions = 0
  auth: Array<[string, string, unknown]> = []
  private streams = new Map<string, Set<ServerResponse>>()
  private mcp = new Map<string, string>()
  private n = 0
  private busy = new Map<string, boolean>()
  private stops = new Map<string, boolean>()

  async start(): Promise<void> {
    this.server = createServer(async (req, res) => {
      let raw = ''
      for await (const c of req) raw += String(c)
      const u = new URL(req.url!, 'http://x')
      const dir = u.searchParams.get('directory') ?? ''
      const body = raw ? (JSON.parse(raw) as Record<string, unknown>) : {}
      const json = (v: unknown, status = 200): void => void res.writeHead(status, { 'content-type': 'application/json' }).end(JSON.stringify(v))
      if (req.headers.authorization !== `Basic ${Buffer.from('opencode:pw').toString('base64')}`) return void res.writeHead(401).end()
      const session = /^\/session\/([^/]+)/.exec(u.pathname)?.[1]
      if (u.pathname === '/config/providers') return json({ providers: [{ id: 'zen', name: 'Zen', source: 'custom', models: { a: { id: 'a', limit: { context: 1000, output: 100 }, cost: { input: 1, output: 2, cache: { read: 0.1 } }, capabilities: { toolcall: true, reasoning: true, input: { image: true } }, variants: { none: {}, high: {} } }, mute: { id: 'mute', capabilities: { toolcall: false } }, gone: { id: 'gone', status: 'deprecated', capabilities: { toolcall: true } } } }] })
      if (u.pathname === '/event') {
        res.writeHead(200, { 'content-type': 'text/event-stream' })
        res.write('data: {"type":"server.connected","properties":{}}\n\n')
        if (!this.streams.has(dir)) this.streams.set(dir, new Set())
        this.streams.get(dir)!.add(res)
        return
      }
      if (u.pathname === '/mcp') {
        this.mcp.set(dir, (body['config'] as { url: string }).url)
        await this.tools(dir)
        return json({ vara: { status: 'connected' } })
      }
      if (u.pathname === '/session') return json({ id: `ses_${++this.sessions}` })
      if (session && u.pathname.endsWith('/prompt_async')) {
        this.prompts.push(body)
        res.writeHead(204).end()
        if (!this.busy.get(session)) void this.loop(dir, session)
        return
      }
      if (session && u.pathname.endsWith('/abort')) return this.aborted++, this.stops.set(session, true), json(true)
      if (u.pathname === '/provider') return json({ all: [{ id: 'zen', name: 'Zen', models: { a: {} } }, { id: 'corp', name: 'Corp AI', env: ['CORP_KEY'], models: { x: {}, y: {} } }], connected: ['zen'] })
      if (u.pathname === '/provider/auth') return json({ corp: [{ type: 'oauth', label: 'Corp account', prompts: [{ type: 'select', key: 'kind', message: 'Which?', options: [{ label: 'Cloud', value: 'cloud' }] }] }] })
      if (u.pathname === '/provider/corp/oauth/authorize') return this.auth.push(['authorize', 'corp', body]), json({ url: 'https://corp.test/device', method: body['method'] === 0 ? 'auto' : 'code', instructions: 'Enter code: AB-12' })
      if (u.pathname === '/provider/corp/oauth/callback') return this.auth.push(['callback', 'corp', body]), body['code'] === 'wrong' ? json({ name: 'ProviderAuthOauthCallbackFailed', data: { message: 'that code is wrong' } }, 400) : json(true)
      if (u.pathname.startsWith('/auth/')) return this.auth.push([req.method!, u.pathname.slice(6), body]), json(true)
      json(true)
    })
    await new Promise<void>((r) => this.server.listen(0, '127.0.0.1', r))
    this.url = `http://127.0.0.1:${(this.server.address() as AddressInfo).port}`
  }
  emit(dir: string, type: string, properties: unknown): void {
    for (const s of this.streams.get(dir) ?? []) s.write(`data: ${JSON.stringify({ type, properties })}\n\n`)
  }
  private async rpc(dir: string, method: string, params: unknown): Promise<{ result: Record<string, unknown> }> {
    const res = await fetch(this.mcp.get(dir)!, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ jsonrpc: '2.0', id: ++this.n, method, params }) })
    const text = await res.text()
    return JSON.parse(/^data: (.*)$/m.exec(text)?.[1] ?? text) as { result: Record<string, unknown> }
  }
  private async tools(dir: string): Promise<void> {
    await this.rpc(dir, 'initialize', { protocolVersion: '2025-06-18' })
    this.toolLists.push(((await this.rpc(dir, 'tools/list', {})).result['tools'] as Array<{ name: string }>).map((t) => t.name))
    void fetch(this.mcp.get(dir)!, { headers: { accept: 'text/event-stream' } }).then(async (r) => {
      for await (const c of r.body as unknown as AsyncIterable<Uint8Array>) if (Buffer.from(c).toString().includes('list_changed')) this.toolLists.push(((await this.rpc(dir, 'tools/list', {})).result['tools'] as Array<{ name: string }>).map((t) => t.name))
    }, () => undefined).catch(() => undefined)
  }
  private async loop(dir: string, sessionID: string): Promise<void> {
    this.busy.set(sessionID, true)
    const status = (s: unknown): void => this.emit(dir, 'session.status', { sessionID, status: s })
    // Its own copy of what the person said comes by as well, and must not be taken for an answer.
    this.emit(dir, 'message.updated', { sessionID, info: { id: `msg_u${++this.n}`, role: 'user', sessionID } })
    this.emit(dir, 'message.part.updated', { sessionID, part: { id: `prt_${++this.n}`, messageID: `msg_u${this.n - 1}`, type: 'text', text: 'the words of the person' } })
    status({ type: 'busy' })
    for (;;) {
      const t = this.turns.shift() ?? { say: 'Done.' }
      const messageID = `msg_a${++this.n}`
      const part = (p: Record<string, unknown>): void => this.emit(dir, 'message.part.updated', { sessionID, part: { messageID, sessionID, ...p } })
      if ('retry' in t) {
        status({ type: 'retry', ...t.retry })
        continue
      }
      this.emit(dir, 'message.updated', { sessionID, info: { id: messageID, role: 'assistant', sessionID } })
      if ('hang' in t) return
      if ('fail' in t) {
        this.emit(dir, 'session.error', { sessionID, error: { name: 'APIError', data: { message: t.fail, statusCode: 401 } } })
        break
      }
      for (const [type, text] of [['reasoning', t.think], ['text', t.say]] as const) {
        if (!text) continue
        const id = `prt_${++this.n}`
        part({ id, type, text: '' })
        for (const c of text.match(/.{1,4}/gs)!) this.emit(dir, 'message.part.delta', { sessionID, messageID, partID: id, field: 'text', delta: c })
        part({ id, type, text })
      }
      await Promise.all(
        (t.calls ?? []).map(async ([name, args], i) => {
          const id = `prt_${++this.n}`
          part({ id, type: 'tool', tool: `vara_${name}`, state: { status: 'pending' } })
          await new Promise((r) => setTimeout(r, i * 60))
          part({ id, type: 'tool', tool: `vara_${name}`, state: { status: 'running' } })
          const r = (await this.rpc(dir, 'tools/call', { name, arguments: args })).result as { content: Array<{ text?: string }>; isError?: boolean }
          this.results.push(`${r.isError ? '!' : ''}${r.content.map((c) => c.text ?? '(image)').join('+')}`)
          part({ id, type: 'tool', tool: `vara_${name}`, state: { status: 'completed' } })
        }),
      )
      part({ id: `prt_${++this.n}`, type: 'step-finish', tokens: t.tokens ?? { input: 10, output: 5, reasoning: 2, cache: { read: 3, write: 0 } } })
      if (this.stops.get(sessionID) || !t.calls?.length) break
    }
    this.busy.set(sessionID, false)
    status({ type: 'idle' })
    // Said twice, as the real one does: the second must not end the next answer.
    this.emit(dir, 'session.idle', { sessionID })
  }
  stop(): void {
    this.server.closeAllConnections()
    this.server.close()
  }
}

let fake: Fake
let oc: OpenCode
beforeEach(async () => {
  fake = new Fake()
  await fake.start()
  oc = new OpenCode({ attach: { url: fake.url, password: 'pw' } })
})
afterEach(() => (oc.stop(), fake.stop()))
const provider = (silenceMs?: number) => openCodeProvider(oc, { bridge: new Bridge(), ...(silenceMs ? { silenceMs } : {}) })
const tool = (name: string) => ({ type: 'function', function: { name, description: name, parameters: { type: 'object', properties: {} } } })
const req = (messages: ModelMessage[], over: Partial<ProviderRequest> = {}): ProviderRequest => ({ system: 'S', messages, tools: [tool('read_file')], model: 'zen/a', cacheKey: 'chat', ...over })
const run = async (p: ReturnType<typeof provider>, r: ProviderRequest) => {
  const all: ProviderEvent[] = []
  for await (const e of p.chat(r)) all.push(e)
  const last = all.at(-1)!
  return { all, text: all.filter((e) => e.type === 'text').map((e) => (e as { delta: string }).delta).join(''), last, done: last as ProviderEvent & { type: 'done' } }
}
const user = (content: string): ModelMessage => ({ role: 'user', content })

describe("the models of the person's OpenCode", () => {
  it('are listed with what is known about them, and only those that can work', async () => {
    expect(await openCodeModels(oc)).toEqual([{ id: 'zen/a', contextWindow: 1000, maxOutputTokens: 100, reasoning: true, vision: true, price: { input: 1, output: 2, cached: 0.1 } }])
  })
  it('call tools that wait for VARA, several at once, and go on with its answers', async () => {
    fake.turns = [{ think: 'let me see', say: 'Reading.', calls: [['read_file', { path: 'a' }], ['read_file', { path: 'b' }]] }, { say: 'Both read.' }]
    const p = provider()
    const m = [user('read both')]
    const one = await run(p, req(m))
    expect(one.text).toBe('Reading.')
    expect(one.all.some((e) => e.type === 'thinking')).toBe(true)
    expect(one.done.result.toolCalls.map((c) => [c.name, JSON.parse(c.arguments)])).toEqual([['read_file', { path: 'a' }], ['read_file', { path: 'b' }]])
    // Nothing went back yet: what a step used is known when it is over, and until then it is not called unknown.
    expect(fake.results).toEqual([])
    expect(one.done).toMatchObject({ late: true })
    expect(one.done.usage).toBeUndefined()
    const [a, b] = one.done.result.toolCalls
    const two = await run(p, req([...m, { role: 'assistant', content: 'Reading.', toolCalls: [a!, b!] }, { role: 'tool', content: 'text of a', toolCallId: a!.id }, { role: 'tool', content: 'text of b', toolCallId: b!.id }]))
    expect(fake.results.sort()).toEqual(['text of a', 'text of b'])
    expect(two.text).toBe('Both read.')
    expect(two.done.usage).toMatchObject({ inputTokens: 20, outputTokens: 14, cachedInputTokens: 6 })
    // One conversation there, asked once; and OpenCode has no tool but VARA's.
    expect([fake.sessions, fake.prompts.length]).toEqual([1, 1])
    expect(fake.prompts[0]).toMatchObject({ agent: 'vara', model: { providerID: 'zen', modelID: 'a' }, system: expect.stringContaining('vara_') })
  })
  it('hear what the person says in the middle as a message of theirs, never inside the result of a tool', async () => {
    fake.turns = [{ calls: [['read_file', {}]] }, { say: 'ok' }]
    const p = provider()
    const one = await run(p, req([user('go')]))
    const c = one.done.result.toolCalls[0]!
    await run(p, req([user('go'), { role: 'assistant', content: '', toolCalls: [c] }, { role: 'tool', content: 'result', toolCallId: c.id }, user('and use blue')], { tools: [tool('read_file'), tool('write_file')] }))
    expect(fake.results).toEqual(['result'])
    expect(JSON.stringify(fake.prompts[1])).toContain('and use blue')
    expect(fake.toolLists.at(-1)).toEqual(['read_file', 'write_file'])
  })
  it('go on in the same conversation with the next question, and are not cut off by an old "idle"', async () => {
    fake.turns = [{ say: 'First.' }, { say: 'Second.' }]
    const p = provider()
    expect((await run(p, req([user('1')]))).text).toBe('First.')
    await new Promise((r) => setTimeout(r, 30))
    expect((await run(p, req([user('1'), { role: 'assistant', content: 'First.' }, user('2')]))).text).toBe('Second.')
    expect(fake.sessions).toBe(1)
    expect((fake.prompts[1]!['parts'] as Array<{ text: string }>)[0]!.text).toBe('2')
  })
  it('get the whole story in a new conversation when VARA changed what was said, or another model takes over', async () => {
    const p = provider()
    await run(p, req([user('1')]))
    const later = [user('1 (shortened)'), { role: 'assistant' as const, content: 'Done.', toolCalls: [{ id: 'x', name: 'read_file', arguments: '{"path":"a"}' }] }, { role: 'tool' as const, content: 'the text', toolCallId: 'x' }, user('2')]
    await run(p, req(later))
    expect(fake.sessions).toBe(2)
    const text = (fake.prompts.at(-1)!['parts'] as Array<{ text: string }>)[0]!.text
    for (const w of ['already under way', '1 (shortened)', 'you called read_file', 'the text']) expect(text).toContain(w)
    expect(text.endsWith('2')).toBe(true)
    expect(told([user('only this')])).toBe('only this')
  })
  it('stop when VARA stops, and nothing is left waiting there', async () => {
    fake.turns = [{ calls: [['read_file', {}]] }]
    const p = provider()
    await run(p, req([user('go')]))
    const ac = new AbortController()
    fake.turns = [{ hang: true }]
    const going = run(p, req([user('something else')], { signal: ac.signal, cacheKey: 'two' }))
    setTimeout(() => ac.abort(), 60)
    expect((await going).last).toMatchObject({ type: 'error', message: 'stopped' })
    await expect.poll(() => fake.aborted).toBeGreaterThan(0)
  })
  it('do not bring OpenCode back when it was stopped while a chat was tidied up', async () => {
    const p = provider()
    fake.turns = [{ hang: true }]
    const ac = new AbortController()
    const going = run(p, req([user('go')], { signal: ac.signal }))
    await expect.poll(() => fake.prompts.length).toBe(1)
    const life = oc.life
    ac.abort()
    oc.stop()
    await going
    await new Promise((r) => setTimeout(r, 150))
    expect([oc.life, oc.running]).toEqual([life, false])
    oc.end()
    expect((await run(p, req([user('again')]))).last).toMatchObject({ type: 'error', message: 'VARA is closing' })
  })
  it('say why they do not answer: a limit that is used up, a refused key, silence', async () => {
    const p = provider(300)
    fake.turns = [{ retry: { attempt: 1, message: 'Free usage exceeded', next: Date.now() + 1e6, action: { reason: 'free_tier_limit', message: 'Subscribe to go on' } } }]
    expect((await run(p, req([user('a')]))).last).toMatchObject({ type: 'error', message: 'Free usage exceeded. Subscribe to go on' })
    fake.turns = [{ retry: { attempt: 1, message: 'overloaded', next: Date.now() + 5 } }, { say: 'here' }]
    const again = await run(p, req([user('b')], { cacheKey: 'b' }))
    expect(again.all[0]).toMatchObject({ type: 'retry', reason: 'overloaded', attempt: 1 })
    expect(again.text).toBe('here')
    fake.turns = [{ fail: 'invalid api key' }]
    expect((await run(p, req([user('c')], { cacheKey: 'c' }))).last).toMatchObject({ type: 'error', message: '401 invalid api key' })
    fake.turns = [{ hang: true }]
    expect((await run(p, req([user('d')], { cacheKey: 'd' }))).last).toMatchObject({ type: 'error', message: expect.stringMatching(/^No answer for/) })
  })
  it('think as hard as asked where they can', async () => {
    const p = provider()
    await run(p, req([user('a')], { thinking: 'high' }))
    await run(p, req([user('a')], { thinking: 'medium', cacheKey: 'm' }))
    await run(p, req([user('a')], { thinking: 'off', cacheKey: 'o' }))
    expect(fake.prompts.map((x) => x['variant'])).toEqual(['high', undefined, 'none'])
  })
  it("do VARA's work under VARA's rules: the engine runs the tool, not OpenCode", async () => {
    const dir = mkdtempSync(join(tmpdir(), 'vara-oc-'))
    writeFileSync(join(dir, 'a.txt'), 'the content of a')
    const s = createSession(CreateSessionInput.parse({ objective: 'Read a.txt', cwd: dir, kind: 'task' }), DEFAULT_CONFIG)
    s.config.model = 'zen/a'
    s.transcript.push({ role: 'user', content: 'Read a.txt', at: 't' })
    fake.turns = [{ calls: [['read_file', { path: 'a.txt' }]] }, { calls: [['read_file', { path: '../../etc/passwd' }]] }, { calls: [['ask_user', { question: 'next?' }]] }]
    await new Engine({ session: s, provider: provider() }).run()
    expect(fake.results[0]).toContain('the content of a')
    expect(fake.results[1]).toMatch(/outside|Denied|not allowed|FAIL/i)
    expect(s.state).toBe('waiting_user')
    // Counted when known, never as "unknown": the last step's use comes with the next one.
    expect(s.modelCalls!.every((c) => c.inputTokens !== null)).toBe(true)
    rmSync(dir, { recursive: true, force: true })
  }, 30_000)
})

describe('the bridge', () => {
  it('answers only at its secret address, and no web page', async () => {
    const b = new Bridge()
    const { desk, url } = await b.desk(() => undefined)
    const ask = (u: string, h: Record<string, string> = {}) => fetch(u, { method: 'POST', headers: { 'content-type': 'application/json', ...h }, body: '{"jsonrpc":"2.0","id":1,"method":"tools/list"}' })
    expect((await ask(url)).status).toBe(200)
    expect((await ask(url.replace(/[^/]+$/, 'guess'))).status).toBe(404)
    expect((await ask(url, { origin: 'https://evil.test' })).status).toBe(404)
    b.remove(desk)
    await expect(ask(url)).rejects.toThrow()
  })
  it('gives OpenCode nothing of VARA from the environment', () => {
    const env = openCodeEnv({ PATH: '/bin', VARA_OWNER_TOKEN: 'x', VARA_HOME: '/v', TELEGRAM_BOT_TOKEN: 't', NODE_OPTIONS: '--x', ANTHROPIC_API_KEY: 'theirs' })
    expect(env).toEqual({ PATH: '/bin', ANTHROPIC_API_KEY: 'theirs' })
  })
})

describe('getting and looking after OpenCode', () => {
  let dir: string
  beforeEach(() => void (dir = mkdtempSync(join(tmpdir(), 'vara-ocget-'))))
  afterEach(() => rmSync(dir, { recursive: true, force: true }))
  const file = Buffer.from('an archive')
  const registry = (sum = createHash('sha512').update(file).digest('base64')): typeof fetch =>
    (async (u: string) => (String(u).endsWith('/latest') ? new Response(JSON.stringify({ version: '1.2.3', dist: { tarball: 'https://registry.npmjs.org/x/-/x.tgz', integrity: `sha512-${sum}` } })) : new Response(file))) as unknown as typeof fetch
  const exe = process.platform === 'win32' ? 'opencode.exe' : 'opencode'
  const unpack = async (_a: string, into: string): Promise<void> => (mkdirSync(join(into, 'package', 'bin'), { recursive: true }), writeFileSync(join(into, 'package', 'bin', exe), 'program'))
  it('is put in place only when its checksum is right', async () => {
    const target = join(dir, 'bin', exe)
    await expect(fetchOpenCode({ fetch: registry('AAAA'), target, pack: 'x', unpack })).rejects.toThrow(/does not match its checksum/)
    expect(existsSync(target)).toBe(false)
    expect(await fetchOpenCode({ fetch: registry(), target, pack: 'x', unpack })).toEqual({ version: '1.2.3', path: target })
    expect(readFileSync(target, 'utf8')).toBe('program')
  })
  it('knows the package of each machine, and finds the one that is there', () => {
    expect(openCodePackage('win32', 'x64')).toBe('opencode-windows-x64')
    expect(openCodePackage('darwin', 'arm64')).toBe('opencode-darwin-arm64')
    expect(openCodePackage('linux', 'x64', { musl: true, oldCpu: true })).toBe('opencode-linux-x64-baseline-musl')
    expect(openCodePackage('freebsd', 'x64')).toBeNull()
    const here = join(dir, '.opencode', 'bin', process.platform === 'win32' ? 'opencode.exe' : 'opencode')
    expect(findOpenCode({ HOME: dir, USERPROFILE: dir, PATH: '' }, (p) => p === here)).toBe(here)
    expect(findOpenCode({ HOME: dir, USERPROFILE: dir, PATH: '' }, () => false)).toBeNull()
  })
  it('connects a provider with a key, or with one of its sign-ins', async () => {
    const c = new OpenCodeControl(oc, { find: () => null, pack: null })
    expect(await c.state()).toEqual({ found: false, own: false })
    const list = await c.accounts()
    expect(list.map((a) => [a.id, a.connected])).toEqual([['zen', true], ['corp', false]])
    // A key is always a way, also where OpenCode names only a sign-in.
    expect(list[1]!.ways.map((w) => [w.type, w.index])).toEqual([['oauth', 0], ['api', -1]])
    await c.key('corp', 'k', { region: 'eu' })
    expect(fake.auth.at(-1)).toEqual(['PUT', 'corp', { type: 'api', key: 'k', metadata: { region: 'eu' } }])
    const auto = await c.signIn('corp', 0, { kind: 'cloud' })
    expect(auto).toMatchObject({ url: 'https://corp.test/device', note: 'Enter code: AB-12' })
    await auto.done
    const code = await c.signIn('corp', 1, {})
    expect(code.paste).toBe('code')
    code.done.catch(() => undefined)
    await expect(code.take!('wrong')).rejects.toThrow('that code is wrong')
    const right = await c.signIn('corp', 1, {})
    await right.take!(' 77 ')
    await right.done
    expect(fake.auth.at(-1)).toEqual(['callback', 'corp', { method: 1, code: '77' }])
    await c.forget('corp')
    expect(fake.auth.at(-1)!.slice(0, 2)).toEqual(['DELETE', 'corp'])
  })
})
