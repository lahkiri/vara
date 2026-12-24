import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { spawn } from 'node:child_process'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { PassThrough } from 'node:stream'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { DEFAULT_CONFIG, saveConfig } from '../src/config/config.js'
import { OwnerDesk } from '../src/core/owner-desk.js'
import { OwnerSide } from '../src/embed/session.js'
import type { AssistantTurn, Provider, ProviderEvent, ProviderRequest } from '../src/llm/provider.js'
import { LEGACY, MODERN, TOOLS, VaraMcpServer } from '../src/mcp/serve.js'

/** `vara mcp-serve` over real streams with a scripted model, in both eras of the protocol; and the real command. */
type Json = Record<string, any>
const root = mkdtempSync(join(tmpdir(), 'vara-mcps-'))
const servers: Client[] = []
beforeAll(async () => {
  await saveConfig({ ...DEFAULT_CONFIG, provider: { ...DEFAULT_CONFIG.provider, keyless: true } })
})
afterAll(async () => {
  for (const s of servers) s.input.end()
  await Promise.all(servers.map((s) => s.done))
  rmSync(root, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 })
})
const folder = (): string => mkdtempSync(join(root, 'work-'))

let n = 0
const call = (name: string, args: Json, content = ''): AssistantTurn => ({ content, toolCalls: [{ id: `c${++n}`, name, arguments: JSON.stringify(args) }] })
/** The end of a piece of work: VARA goes on until this, or until it asks. */
const done = (summary: string): AssistantTurn => call('complete', { summary, verificationPlan: 'looked', verifiedRequirements: ['1', '2'] })
const complete = (check?: string): AssistantTurn => call('complete', { summary: 'All done.', verificationPlan: check ?? 'looked', verifiedRequirements: ['1', '2'], ...(check ? { proof: [{ requirement: '1', files: ['a.txt'], check }] } : {}) })
class Scripted implements Provider {
  id = 'openai' as const
  requests: ProviderRequest[] = []
  constructor(private readonly script: Array<AssistantTurn | 'hang'>) {}
  async *chat(req: ProviderRequest): AsyncIterable<ProviderEvent> {
    this.requests.push(req)
    const next = this.script.shift() ?? { content: 'ok', toolCalls: [] }
    if (next === 'hang') {
      yield { type: 'text', delta: 'Still at it' }
      await new Promise((_, no) => req.signal?.addEventListener('abort', () => no(new Error('aborted'))))
    } else {
      if (next.content) yield { type: 'text', delta: next.content }
      yield { type: 'done', result: next }
    }
  }
}

const FORMS = { elicitation: {} }
class Client {
  readonly input = new PassThrough()
  readonly server: VaraMcpServer
  readonly done: Promise<void>
  readonly model: Scripted
  readonly out: Json[] = []
  readonly asked: Json[] = []
  elicit: (p: Json) => Json | null = () => null
  private id = 0
  private readonly waits = new Map<unknown, (m: Json) => void>()
  constructor(
    script: Array<AssistantTurn | 'hang'>,
    readonly era: 'legacy' | 'modern' = 'legacy',
    private readonly caps: Json = {},
  ) {
    this.model = new Scripted(script)
    this.server = new VaraMcpServer(this.input, (line) => this.line(line), { owner: new OwnerSide(async () => this.model), where: () => null })
    this.done = this.server.run()
    servers.push(this)
  }
  private line(line: string): void {
    const m = JSON.parse(line) as Json
    this.out.push(m)
    if (m['method'] === 'elicitation/create') {
      this.asked.push(m['params'])
      const a = this.elicit(m['params'])
      if (a) this.input.write(`${JSON.stringify({ jsonrpc: '2.0', id: m['id'], result: a })}\n`)
    } else if (!m['method']) this.waits.get(m['id'])?.(m)
  }
  meta(): Json {
    return this.era === 'modern' ? { 'io.modelcontextprotocol/protocolVersion': MODERN, 'io.modelcontextprotocol/clientCapabilities': this.caps, 'io.modelcontextprotocol/clientInfo': { name: 'other-agent', version: '1' } } : {}
  }
  send(method: string, params: Json = {}): { id: number; answer: Promise<Json> } {
    const id = ++this.id
    const answer = new Promise<Json>((r) => this.waits.set(id, r))
    this.input.write(`${JSON.stringify({ jsonrpc: '2.0', id, method, params: { ...params, ...(Object.keys(this.meta()).length || params['_meta'] ? { _meta: { ...this.meta(), ...(params['_meta'] ?? {}) } } : {}) } })}\n`)
    return { id, answer }
  }
  ask(method: string, params: Json = {}): Promise<Json> {
    return this.send(method, params).answer
  }
  async open(version = LEGACY[0]!): Promise<this> {
    if (this.era === 'legacy') {
      expect((await this.ask('initialize', { protocolVersion: version, capabilities: this.caps, clientInfo: { name: 'other-agent', version: '1' } }))['result']['protocolVersion']).toBe(version)
      this.input.write('{"jsonrpc":"2.0","method":"notifications/initialized"}\n')
    }
    return this
  }
  async tool(name: string, args: Json, more: Json = {}): Promise<Json> {
    const r = await this.ask('tools/call', { name, arguments: args, ...more })
    if (!r['result']) throw new Error(JSON.stringify(r))
    return r['result']
  }
}

describe('the two eras of the protocol', () => {
  it('the older one opens with initialize, and gets the version it asked for', async () => {
    const c = new Client([])
    expect((await c.ask('tools/list'))['error']['code']).toBe(-32600)
    for (const v of LEGACY) expect((await c.ask('initialize', { protocolVersion: v, capabilities: {} }))['result']['protocolVersion']).toBe(v)
    expect((await c.ask('initialize', { protocolVersion: '1999-01-01', capabilities: {} }))['result']['protocolVersion']).toBe(LEGACY[0])
    expect((await c.ask('ping'))['result']).toEqual({})
    const r = (await c.ask('tools/list'))['result']
    expect(r['resultType']).toBeUndefined()
    expect(r['tools'].map((t: Json) => t['name'])).toEqual(['vara_start', 'vara_wait', 'vara_status', 'vara_reply', 'vara_stop', 'vara_proof'])
    expect((await c.ask('resources/list'))['error']['code']).toBe(-32601)
  })
  it('the newer one says everything with every request', async () => {
    const c = new Client([], 'modern')
    const d = (await c.ask('server/discover'))['result']
    expect(d).toMatchObject({ resultType: 'complete', supportedVersions: [MODERN], capabilities: { tools: {} }, cacheScope: 'public' })
    expect(d['_meta']['io.modelcontextprotocol/serverInfo']).toMatchObject({ name: 'vara' })
    expect((await c.ask('tools/list'))['result']).toMatchObject({ resultType: 'complete', ttlMs: expect.any(Number) })
    expect((await c.ask('server/discover', { _meta: { 'io.modelcontextprotocol/protocolVersion': '1900-01-01' } }))['error']).toMatchObject({ code: -32022, data: { supported: [MODERN, ...LEGACY], requested: '1900-01-01' } })
    expect((await c.ask('tools/list', { _meta: { 'io.modelcontextprotocol/clientCapabilities': undefined } }))['error']['code']).toBe(-32602)
    const sub = c.send('subscriptions/listen', { notifications: { toolsListChanged: true } })
    await expect.poll(() => c.out.find((m) => m['method'] === 'notifications/subscriptions/acknowledged')).toMatchObject({ params: { _meta: { 'io.modelcontextprotocol/subscriptionId': sub.id }, notifications: {} } })
  })
  it('a probe of a newer client that has not said its version is refused, not guessed at', async () => {
    const c = new Client([])
    expect((await c.ask('server/discover'))['error']['code']).toBe(-32602)
  })
  it('the annotations are honest: only what changes nothing calls itself read-only', () => {
    expect(TOOLS.filter((t) => t.annotations.readOnlyHint).map((t) => t.name)).toEqual(['vara_status', 'vara_proof'])
    for (const t of TOOLS.filter((x) => !x.annotations.readOnlyHint && x.name !== 'vara_stop')) expect(t.annotations.destructiveHint, t.name).toBe(true)
  })
})

describe.each(['legacy', 'modern'] as const)('a task, %s', (era) => {
  it('reads only unless asked for more, and its proof is the record’s', async () => {
    const cwd = folder()
    const c = await new Client([call('write_file', { path: 'a.txt', content: 'x' }), { content: 'Here is the plan.', toolCalls: [] }, call('write_file', { path: 'a.txt', content: 'x' }), complete()], era).open()
    const r = await c.tool('vara_start', { objective: 'Create the file a.txt', cwd })
    expect(r['structuredContent']).toMatchObject({ state: 'waiting_user', mode: 'plan', said: 'Here is the plan.' })
    expect(r['content'][0]['text']).toContain('The plan is ready')
    // One request for the look and one for the plan: nobody asks it to go on.
    expect(c.model.requests).toHaveLength(2)
    expect(existsSync(join(cwd, 'a.txt'))).toBe(false)
    const task_id = r['structuredContent']['task_id'] as string
    expect((await c.tool('vara_reply', { task_id, message: 'Do it: create the file', mode: 'build' }))['structuredContent']).toMatchObject({ state: 'completed', said: 'All done.' })
    expect(existsSync(join(cwd, 'a.txt'))).toBe(true)
    const p = await c.tool('vara_proof', { task_id })
    expect(p['structuredContent']).toMatchObject({ proven: 0 })
    expect(p['content'][0]['text']).toMatch(/Finished, but nothing was proven|0 of/)
    // Another process, later: the id still works, and only for a task that came in through this door.
    const later = await new Client([], era).open()
    expect((await later.tool('vara_status', { task_id }))['structuredContent']).toMatchObject({ state: 'completed', said: 'All done.' })
    const file = join(process.env['VARA_HOME']!, 'sessions', task_id, 'state.json')
    const s = JSON.parse(readFileSync(file, 'utf8')) as Json
    writeFileSync(file, JSON.stringify({ ...s, config: { ...s['config'], client: { surface: 'tui' } } }))
    expect(await later.tool('vara_status', { task_id })).toMatchObject({ isError: true })
    expect(await later.tool('vara_reply', { task_id, message: 'go on' })).toMatchObject({ isError: true })
  })

  it('long work never holds a call: it is followed by its id, with progress when asked, and stopped', async () => {
    const c = await new Client([call('list_dir', { path: '.' }), 'hang'], era).open()
    const r = await c.tool('vara_start', { objective: 'Create something large', cwd: folder(), wait_seconds: 1 }, { _meta: { progressToken: 'p1' } })
    expect(r['structuredContent']).toMatchObject({ state: 'running' })
    const task_id = r['structuredContent']['task_id'] as string
    const steps = c.out.filter((m) => m['method'] === 'notifications/progress')
    expect(steps.length).toBeGreaterThan(0)
    expect(steps[0]!['params']).toMatchObject({ progressToken: 'p1', progress: 1 })
    expect((await c.tool('vara_status', { task_id }))['structuredContent']).toMatchObject({ state: 'running', said: 'Still at it' })
    // A cancelled wait is not answered, and the task goes on.
    const wait = c.send('tools/call', { name: 'vara_wait', arguments: { task_id, wait_seconds: 40 } })
    await new Promise((r2) => setTimeout(r2, 50))
    c.input.write(`${JSON.stringify({ jsonrpc: '2.0', method: 'notifications/cancelled', params: { requestId: wait.id } })}\n`)
    expect((await c.tool('vara_status', { task_id }))['structuredContent']['state']).toBe('running')
    expect((await c.tool('vara_stop', { task_id }))['structuredContent']['state']).toBe('paused')
    expect(c.out.some((m) => m['id'] === wait.id)).toBe(false)
    expect((await c.tool('vara_proof', { task_id }))['content'][0]['text']).toContain('Not finished')
  })

  it('an ordinary approval is asked of the person through the client, and only "allow" is a yes', async () => {
    const say = async (response: Json): Promise<{ gone: boolean; asked: Json }> => {
      const cwd = folder()
      mkdirSync(join(cwd, 'old'))
      const c = await new Client([call('shell', { command: 'rm -rf old' }, 'It is stale.'), done('Finished.')], era, FORMS).open()
      c.elicit = () => response
      let r = await c.tool('vara_start', { objective: 'Delete the folder old', cwd, mode: 'build' })
      let asked = c.asked[0]
      if (era === 'modern') {
        const task_id = r['structuredContent']['task_id'] as string
        expect(r['structuredContent']).toMatchObject({ state: 'waiting_for_approval', waiting_for: { answered_in: 'client' } })
        r = await c.tool('vara_wait', { task_id })
        expect(r['resultType']).toBe('input_required')
        const [key, req] = Object.entries(r['inputRequests'] as Json)[0]!
        expect(req['method']).toBe('elicitation/create')
        asked = req['params']
        // An answer to a question nobody asked opens nothing.
        await c.tool('vara_wait', { task_id, wait_seconds: 0 }, { inputResponses: { 'made-up': { action: 'accept', content: { decision: 'allow' } } } })
        expect(existsSync(join(cwd, 'old'))).toBe(true)
        r = await c.tool('vara_wait', { task_id }, { inputResponses: { [key]: response } })
      }
      expect(r['structuredContent']['state']).toBe('completed')
      return { gone: !existsSync(join(cwd, 'old')), asked: asked! }
    }
    const yes = await say({ action: 'accept', content: { decision: 'allow' } })
    expect(yes.gone).toBe(true)
    for (const t of ['rm -rf old', 'Why: It is stale.', 'Undo: No']) expect(yes.asked['message']).toContain(t)
    expect(yes.asked['requestedSchema']['properties']['decision']['default']).toBeUndefined()
    expect((await say({ action: 'accept', content: { decision: 'decline' } })).gone).toBe(false)
    expect((await say({ action: 'accept', content: {} })).gone).toBe(false)
    expect((await say({ action: 'decline' })).gone).toBe(false)
  })

  it('a push waits for the owner in VARA itself; neither a form nor a message answers it', async () => {
    const c = await new Client([call('shell', { command: 'git push origin main' }), done('Asked for it.')], era, FORMS).open()
    c.elicit = () => ({ action: 'accept', content: { decision: 'allow' } })
    const r = await c.tool('vara_start', { objective: 'Push the main branch', cwd: folder(), mode: 'build' })
    const task_id = r['structuredContent']['task_id'] as string
    expect(r['structuredContent']).toMatchObject({ state: 'waiting_for_approval', waiting_for: { answered_in: 'vara', detail: 'git push origin main' } })
    expect(r['content'][0]['text']).toContain('vara ui')
    expect(c.asked).toEqual([])
    const id = (await c.tool('vara_reply', { task_id, message: 'yes, I approve', wait_seconds: 0 }))['structuredContent']
    expect(id).toMatchObject({ state: 'waiting_for_approval' })
    await c.tool('vara_wait', { task_id, wait_seconds: 0 }, { inputResponses: { x: { action: 'accept', content: { decision: 'allow' } } } })
    // It lies on the owner's desk, and the owner says no there.
    const desk = new OwnerDesk()
    await desk.look()
    const card = desk.waiting(task_id)[0]!
    expect(card).toMatchObject({ program: 'other-agent', request: { kind: 'publish' } })
    // These words came from a program, and the card does not put them in the owner's mouth.
    expect(card.request.facts![0]).toEqual({ label: 'why', text: 'other-agent asked: Push the main branch' })
    const waiting = c.tool('vara_wait', { task_id, wait_seconds: 20 })
    expect(await desk.answer(card, { approved: false, by: 'owner' })).toBe(true)
    expect((await waiting)['structuredContent']).toMatchObject({ state: 'completed' })
    expect(await desk.answer(card, { approved: true, by: 'owner' })).toBe(false)
  })

  it('without a way to show a form, an ordinary approval waits in VARA too', async () => {
    const cwd = folder()
    mkdirSync(join(cwd, 'old'))
    const c = await new Client([call('shell', { command: 'rm -rf old' }), done('Left it.')], era).open()
    const r = await c.tool('vara_start', { objective: 'Delete the folder old', cwd, mode: 'build' })
    let w = r['structuredContent']
    if (w['waiting_for']?.['answered_in'] === 'client') w = (await c.tool('vara_wait', { task_id: w['task_id'], wait_seconds: 5 }))['structuredContent']
    expect(w).toMatchObject({ state: 'waiting_for_approval', waiting_for: { answered_in: 'vara' } })
    const desk = new OwnerDesk()
    await desk.look()
    const back = c.tool('vara_wait', { task_id: w['task_id'], wait_seconds: 20 })
    await desk.answer(desk.waiting(w['task_id'])[0]!, { approved: true, by: 'owner' })
    expect((await back)['structuredContent']['state']).toBe('completed')
    expect(existsSync(join(cwd, 'old'))).toBe(false)
  })
})

describe('the edges', () => {
  it('two tasks at once stay apart, and a question is answered with a message', async () => {
    const c = await new Client([call('ask_user', { question: 'Postgres or SQLite?' }), done('SQLite it is.')]).open()
    const other = await new Client(['hang']).open()
    const [q, h] = await Promise.all([c.tool('vara_start', { objective: 'Create the database', cwd: folder(), mode: 'build' }), other.tool('vara_start', { objective: 'Create a file', cwd: folder(), wait_seconds: 1 })])
    expect(q['structuredContent']).toMatchObject({ state: 'waiting_for_answer' })
    expect(q['structuredContent']['question']).toContain('Postgres or SQLite?')
    expect(h['structuredContent']['state']).toBe('running')
    expect((await c.tool('vara_reply', { task_id: q['structuredContent']['task_id'], message: 'SQLite' }))['structuredContent']['said']).toBe('SQLite it is.')
  })
  it('wrong arguments, unknown tasks and keys come back in words, not as a crash', async () => {
    const c = await new Client([]).open()
    expect((await c.ask('tools/call', { name: 'vara_everything', arguments: {} }))['error']['code']).toBe(-32602)
    const bad = async (name: string, a: Json): Promise<string> => {
      const r = await c.tool(name, a)
      expect(r['isError'], JSON.stringify(a)).toBe(true)
      return r['content'][0]['text'] as string
    }
    expect(await bad('vara_start', { cwd: root })).toContain('objective')
    expect(await bad('vara_start', { objective: 'x', cwd: 'here' })).toContain('absolute')
    expect(await bad('vara_start', { objective: 'x', cwd: root, mode: 'bypass' })).toContain('plan, build')
    expect(await bad('vara_start', { objective: 'x', cwd: root, permissions: 'bypass' })).toContain('no argument permissions')
    expect(await bad('vara_status', { task_id: '../../etc' })).toContain('no such task')
    expect(await bad('vara_start', { objective: `use sk-ant-api03-${'a1B2'.repeat(12)}`, cwd: root })).toContain('vara secret set')
    expect(c.model.requests).toEqual([])
  })

  it('the real command: nothing but protocol on its output, and it ends when the client does', async () => {
    const child = spawn(process.execPath, ['--import', 'tsx', 'src/cli.tsx', 'mcp-serve'], { env: { ...process.env, VARA_HOME: process.env['VARA_HOME']! }, stdio: ['pipe', 'pipe', 'pipe'] })
    let out = ''
    child.stdout.on('data', (d) => (out += d))
    child.stdin.write('garbage\n{"jsonrpc":"2.0","id":1,"method":"initialize","params":{"protocolVersion":"2025-11-25","capabilities":{},"clientInfo":{"name":"x","version":"1"}}}\n{"jsonrpc":"2.0","id":2,"method":"tools/list"}\n')
    await expect.poll(() => out.split('\n').length, { timeout: 30_000 }).toBe(4)
    const lines = out.trim().split('\n').map((l) => JSON.parse(l) as Json)
    expect(lines[0]).toMatchObject({ jsonrpc: '2.0', id: null, error: { code: -32700 } })
    expect(lines.map((l) => l['id'])).toEqual([null, 1, 2])
    child.stdin.end()
    expect(await new Promise((r) => child.on('exit', r))).toBe(0)
  }, 60_000)
})
