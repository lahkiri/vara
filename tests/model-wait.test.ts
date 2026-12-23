import { mkdtemp, rm } from 'node:fs/promises'
import { createServer, type Server, type ServerResponse } from 'node:http'
import type { AddressInfo } from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { DEFAULT_CONFIG, type VaraConfig } from '../src/config/config.js'
import { activate, addCustomProvider, addModel, ensureProviders, modelNow } from '../src/config/providers.js'
import { sessionProblem } from '../src/core/problem.js'
import { createProvider, type Provider, type ProviderEvent, type ProviderRequest } from '../src/llm/provider.js'
import { McpHub } from '../src/mcp/hub.js'
import { AccessStore, type Principal } from '../src/server/access.js'
import { VaraHost, type StampedEvent } from '../src/server/host.js'

const OWNER: Principal = { kind: 'owner' }
let server: Server
let base = ''
let answer: (res: ServerResponse, n: number) => void = () => undefined
let n = 0
beforeAll(async () => {
  server = createServer((req, res) => (req.resume(), req.on('end', () => answer(res, ++n))))
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r))
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`
})
afterAll(() => new Promise<void>((r) => (server.closeAllConnections(), void server.close(() => r()))))

const chunk = (text: string): string => `data: ${JSON.stringify({ choices: [{ delta: { content: text } }] })}\n\n`
const ask = async (id: 'openai' | 'anthropic', silenceMs: number): Promise<ProviderEvent[]> => {
  n = 0
  const out: ProviderEvent[] = []
  for await (const e of createProvider({ id, baseUrl: base, apiKey: 'k', model: 'm', silenceMs }).chat({ system: '', messages: [{ role: 'user', content: 'hi' }], tools: [], model: 'm' })) out.push(e)
  return out
}

describe('a provider that says nothing', () => {
  it('is given up on after the limit, once, and in words that say so', async () => {
    answer = () => undefined
    for (const id of ['openai', 'anthropic'] as const) {
      const out = await ask(id, 1_000)
      expect(out).toEqual([{ type: 'error', message: expect.stringMatching(/^No answer for 1 seconds/) }])
      expect(n).toBe(1)
    }
  })
  it('goes quiet in the middle of an answer: the same', async () => {
    answer = (res) => void res.writeHead(200, { 'content-type': 'text/event-stream' }).write(chunk('Half'))
    expect((await ask('openai', 300)).map((e) => e.type)).toEqual(['text', 'error'])
  })
  it('is not given up on while it only shows that it lives', async () => {
    answer = (res) => {
      res.writeHead(200, { 'content-type': 'text/event-stream' })
      let k = 0
      const t = setInterval(() => (++k < 8 ? res.write(': keep-alive\n\n') : (clearInterval(t), res.end(chunk('Done') + 'data: [DONE]\n\n'))), 100)
    }
    expect((await ask('openai', 400)).map((e) => e.type)).toEqual(['text', 'done'])
  })
  it('says why and when it asks again', async () => {
    answer = (res, i) => (i === 1 ? res.writeHead(503).end('busy') : res.writeHead(200, { 'content-type': 'text/event-stream' }).end(chunk('ok') + 'data: [DONE]\n\n'))
    const out = await ask('openai', 5_000)
    expect(out[0]).toMatchObject({ type: 'retry', attempt: 1, of: 3, reason: expect.stringContaining('503'), inMs: expect.any(Number) })
    expect(out.at(-1)!.type).toBe('done')
  })
  it('has a kind of its own, with words in every interface', () => {
    expect(sessionProblem('paused', 'Model error: No answer for 180 seconds: the provider took the request and stayed silent.')).toMatchObject({ code: 'provider_silent' })
  })
})

describe('the person sees what the work waits for, and a new provider takes over at once', () => {
  let dir = ''
  let work = ''
  beforeAll(async () => {
    dir = await mkdtemp(join(tmpdir(), 'vara-wait-'))
    work = await mkdtemp(join(tmpdir(), 'vara-wait-work-'))
  })
  afterAll(async () => {
    await rm(dir, { recursive: true, force: true })
    await rm(work, { recursive: true, force: true })
  })
  const two = (): VaraConfig => {
    let c = ensureProviders({ ...DEFAULT_CONFIG })
    for (const name of ['old', 'new']) c = addModel(addCustomProvider(c, { name, type: 'openai', baseUrl: `https://${name}.test/v1` }), name, `${name}-model`)
    return activate(c, 'old', 'old-model')
  }
  const until = async (ok: () => boolean): Promise<void> => {
    for (let i = 0; i < 300 && !ok(); i++) await new Promise((r) => setTimeout(r, 10))
    expect(ok()).toBe(true)
  }

  it('an open chat goes on with the model of the provider in use now', async () => {
    let config = two()
    let version = 0
    const asked: string[] = []
    let hold: (() => void) | null = null
    const provider: Provider = {
      id: 'openai',
      async *chat(req: ProviderRequest): AsyncIterable<ProviderEvent> {
        asked.push(req.model)
        yield { type: 'retry', reason: '429: slow down', attempt: 1, of: 3, inMs: 4_000 }
        if (hold === null) await new Promise<void>((r) => (hold = r))
        yield { type: 'text', delta: 'hello' }
        yield { type: 'done', result: { content: 'hello', toolCalls: [] } }
      },
    }
    const host = new VaraHost({ config: () => config, provider: () => provider, hub: new McpHub(), access: new AccessStore(join(dir, 'host')), cwd: work, providerVersion: () => version })
    const made = await host.create(OWNER, { message: 'hi', kind: 'auto' })
    if (!made.ok) throw new Error(made.error)
    const id = made.value.id
    const events: StampedEvent[] = []
    await until(() => hold !== null)
    const mid = await host.get(OWNER, id)
    expect(mid).toMatchObject({ ok: true, value: { waiting: { phase: 'again', model: 'old-model', code: 'provider_busy', attempt: 1, inMs: 4_000, since: expect.any(String) } } })
    const sub = await host.subscribe(OWNER, id, 0, { send: (e) => void events.push(e), close: () => undefined })
    if (!sub.ok) throw new Error(sub.error)
    sub.value.live()
    hold!()
    await until(() => events.some((e) => e.event.type === 'state' && e.event.state !== 'running'))
    const after = await host.get(OWNER, id)
    expect(after.ok && after.value.waiting).toBeUndefined()

    await new Promise((r) => setTimeout(r, 100)) // the runner puts itself away
    config = activate(config, 'new', 'new-model')
    version++
    // Shown before anything is sent, and used by the very next message: no restart in between.
    expect(await host.get(OWNER, id)).toMatchObject({ ok: true, value: { model: 'new-model' } })
    await host.send(OWNER, id, 'again')
    await until(() => asked.at(-1) === 'new-model')
    await until(() => events.some((e) => e.event.type === 'model_changed'))
    expect(events.find((e) => e.event.type === 'model_changed')!.event).toEqual({ type: 'model_changed', from: 'old-model', model: 'new-model', provider: 'new' })
    await host.closeAll()
  })

  it('keeps a model the person typed by hand, and one the provider in use has', () => {
    const c = activate(addModel(two(), 'new', 'shared'), 'new', 'new-model')
    expect(modelNow(c, 'typed-by-hand')).toBe('typed-by-hand')
    expect(modelNow(c, 'shared')).toBe('shared')
    expect(modelNow(c, 'old-model')).toBe('new-model')
  })
})
