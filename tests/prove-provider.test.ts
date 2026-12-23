import { createServer, type Server } from 'node:http'
import type { AddressInfo } from 'node:net'
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { DEFAULT_CONFIG, type VaraConfig } from '../src/config/config.js'
import { defaultModelFor, ensureProviders } from '../src/config/providers.js'
import { checkModel, discoverModels } from '../src/llm/discovery.js'
import { isChatModel, keyOwner, proveProvider } from '../src/llm/prove.js'
import { McpHub } from '../src/mcp/hub.js'
import { Manager } from '../src/server/manage.js'

/** A service like the ones people paste keys for: it knows one key, two models, and lives under /v1. */
let server: Server
let base = ''
const asked: Array<{ path: string; auth: string }> = []
let credit = true
beforeAll(async () => {
  server = createServer((req, res) => {
    asked.push({ path: req.url ?? '', auth: String(req.headers.authorization ?? '') })
    const say = (status: number, body: unknown): void => void res.writeHead(status, { 'content-type': typeof body === 'string' ? 'text/html' : 'application/json' }).end(typeof body === 'string' ? body : JSON.stringify(body))
    if (req.url === '/hello/models') return say(200, { message: 'hello, this is an API' })
    if (!req.url?.startsWith('/v1/') && !req.url?.startsWith('/bare/')) return say(200, '<html>welcome</html>')
    if (req.headers.authorization !== 'Bearer sk-good') return say(401, { error: { message: 'Authentication Fails, Your api key is invalid' } })
    if (req.url === '/v1/models') return say(200, { data: [{ id: 'text-embedding-3' }, { id: 'coder-1', context_length: 64_000 }, { id: 'coder-2' }] })
    if (req.method === 'GET') return say(404, { error: { message: 'no such route' } })
    let raw = ''
    req.on('data', (c) => (raw += c))
    req.on('end', () => {
      const { model } = JSON.parse(raw) as { model: string }
      if (!credit) return say(402, { error: { message: 'Insufficient Balance' } })
      if (!model.startsWith('coder-')) return say(404, { error: { message: `The model ${model} does not exist` } })
      return say(200, { choices: [{ message: { content: 'ok' } }] })
    })
  })
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r))
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`
})
afterAll(() => new Promise<void>((r) => void server.close(() => r())))

const live = { discover: (ep: Parameters<typeof discoverModels>[0]) => discoverModels(ep), check: (ep: Parameters<typeof checkModel>[0], m: string) => checkModel(ep, m) }
const at = (path: string, apiKey = 'sk-good') => ({ type: 'openai' as const, baseUrl: base + path, apiKey })

describe('a provider is proven before it is kept', () => {
  beforeEach(() => ((credit = true), (asked.length = 0)))

  it('finds the models and lets the first one that can talk answer, never an embedding', async () => {
    const p = await proveProvider(at('/v1'), {}, live)
    expect(p).toMatchObject({ ok: true, model: 'coder-1', check: { status: 'ok' } })
  })
  it('says the key was refused, the model is not there, or the address leads nowhere', async () => {
    expect(await proveProvider(at('/v1', 'sk-bad'), {}, live)).toMatchObject({ ok: false, code: 'key_refused' })
    expect(await proveProvider(at('/v1'), { model: 'gpt-9' }, live)).toMatchObject({ ok: false, code: 'model_gone' })
    expect(await proveProvider(at('/shop'), {}, live)).toMatchObject({ ok: false, code: 'wrong_address' })
    expect(await proveProvider(at('/hello'), {}, live), 'JSON, but no list of models').toMatchObject({ ok: false, code: 'wrong_address' })
    expect(await proveProvider({ ...at(''), baseUrl: 'http://127.0.0.1:1/v1' }, {}, live)).toMatchObject({ ok: false, code: 'provider_down' })
  })
  it('adds the /v1 a person left out', async () => {
    expect(await proveProvider(at(''), {}, live)).toMatchObject({ ok: true, model: 'coder-1', baseUrl: `${base}/v1` })
  })
  it('works with a service that lists no models, once the model is named', async () => {
    expect(await proveProvider(at('/bare'), {}, live)).toMatchObject({ ok: false, code: 'wrong_address' })
    expect(await proveProvider(at('/bare'), { model: 'coder-2' }, live)).toMatchObject({ ok: true, found: null, model: 'coder-2' })
  })
  it('an empty account is a good key: it is kept, and the reason is said', async () => {
    credit = false
    expect(await proveProvider(at('/v1'), {}, live)).toMatchObject({ ok: true, note: 'no_credit' })
  })
  it('chooses nothing out of hundreds: the first of a long list may be the dearest', async () => {
    const many = Array.from({ length: 300 }, (_, i) => ({ id: `m-${i}` }))
    const asks: string[] = []
    const d = { discover: async () => many, check: async (_e: unknown, m: string) => (asks.push(m), { status: 'ok' as const, detail: '', latencyMs: 1 }) }
    const p = await proveProvider(at('/v1'), {}, d)
    expect(p.ok && p.model).toBeUndefined()
    expect(asks).toEqual([])
    // OpenRouter shows its list to anybody: its free router proves the key.
    expect(await proveProvider(at('/v1'), { suggested: ['openrouter/free'] }, d)).toMatchObject({ ok: true, model: 'openrouter/free' })
  })
  it('reads whose key it is, and claims nothing when the key does not say', () => {
    expect(['sk-ant-api03-x', 'sk-or-v1-x', 'gsk_x', 'AIzaX', 'xai-x', 'sk-proj-x'].map(keyOwner)).toEqual(['anthropic', 'openrouter', 'groq', 'gemini', 'xai', 'openai'])
    expect(keyOwner('sk-0123456789abcdef')).toBeNull()
  })
  it('knows a model that cannot chat by its name', () => {
    for (const id of ['text-embedding-3-large', 'whisper-1', 'tts-1-hd', 'dall-e-3', 'gpt-image-1', 'google/imagen-4', 'BAAI/bge-m3', 'gpt-4o-realtime-preview']) expect(isChatModel(id), id).toBe(false)
    for (const id of ['gpt-4o', 'claude-sonnet-5-5', 'deepseek-chat', 'meta-llama/Llama-3.3-70B-Instruct', 'gemini-2.5-flash', 'qwen/qwen3-coder', 'mistral-large-latest', 'openrouter/free']) expect(isChatModel(id), id).toBe(true)
  })
})

describe('the host keeps nothing that does not work', () => {
  let config: VaraConfig
  const keys = new Map<string, string>()
  const manager = new Manager({
    config: () => config,
    apply: async (next) => void (config = next),
    hub: new McpHub(),
    cwd: process.cwd(),
    ...live,
    endpoint: async (e) => ({ type: e.type, baseUrl: e.baseUrl, apiKey: keys.get(e.apiKeySecret) ?? '' }),
    saveKey: async (n, v) => void keys.set(n, v),
    deleteKey: async (n) => keys.delete(n),
    secretNames: async () => [...keys.keys()],
    keyState: async (e) => (keys.has(e.apiKeySecret) ? 'vault' : 'none'),
    mapLimit: async (items, _n, fn) => Promise.all(items.map(fn)),
  })
  beforeEach(() => {
    config = ensureProviders({ ...DEFAULT_CONFIG })
    keys.clear()
    credit = true
    asked.length = 0
  })
  const add = (body: Record<string, unknown>) => manager.route('POST', ['providers'], { check: true, use: true, ...body })

  it("another company's key in a ready-made provider: nothing is saved, nothing is sent, and it says whose key it is", async () => {
    const r = await add({ preset: 'deepseek', apiKey: 'sk-or-v1-abc' })
    expect(r).toMatchObject({ ok: false, code: 'wrong_provider', provider: 'openrouter' })
    expect(config.providers['deepseek']).toBeUndefined()
    expect(keys.size).toBe(0)
  })
  it('a refused key is not saved, and the same data goes in as a provider of its own', async () => {
    const own = { name: 'mine', type: 'openai', baseUrl: `${base}/v1` }
    expect(await add({ custom: own, apiKey: 'sk-bad' })).toMatchObject({ ok: false, code: 'key_refused' })
    expect(config.providers['mine']).toBeUndefined()
    expect(keys.size).toBe(0)
    const r = await add({ custom: own, apiKey: 'sk-good' })
    expect(r).toMatchObject({ ok: true, value: { active: { name: 'mine', model: 'coder-1' }, proven: { name: 'mine', model: 'coder-1' } } })
    expect(config.provider).toMatchObject({ name: 'mine', baseUrl: `${base}/v1`, model: 'coder-1' })
    expect(config.providers['mine']!.models['coder-1']).toMatchObject({ status: 'ok', contextWindow: 64_000 })
  })
  it('keeps the corrected address', async () => {
    await add({ custom: { name: 'mine', type: 'openai', baseUrl: base }, apiKey: 'sk-good' })
    expect(config.providers['mine']!.baseUrl).toBe(`${base}/v1`)
  })
  it('a new key that is refused leaves the old one in place', async () => {
    await add({ custom: { name: 'mine', type: 'openai', baseUrl: `${base}/v1` }, apiKey: 'sk-good' })
    expect(await manager.route('PUT', ['providers', 'mine', 'key'], { check: true, apiKey: 'sk-bad' })).toMatchObject({ ok: false, code: 'key_refused' })
    expect([...keys.values()]).toEqual(['sk-good'])
  })
  it('marks models that cannot chat, and never picks one by itself', async () => {
    const r = await add({ custom: { name: 'mine', type: 'openai', baseUrl: `${base}/v1` }, apiKey: 'sk-good' })
    const models = (r as { value: { providers: Array<{ name: string; models: Array<{ id: string; chat?: boolean }> }> } }).value.providers.find((p) => p.name === 'mine')!.models
    expect(models.find((m) => m.id === 'text-embedding-3')).toMatchObject({ chat: false })
    expect(defaultModelFor({ ...config.providers['mine']!, models: { 'text-embedding-3': { status: 'ok' }, 'coder-2': { status: 'unknown' } } })).toBe('coder-2')
  })
  it('a client that does not ask for the check is answered as before', async () => {
    expect(await manager.route('POST', ['providers'], { custom: { name: 'mine', type: 'openai', baseUrl: `${base}/v1` }, apiKey: 'sk-bad' })).toMatchObject({ ok: true })
    expect(asked).toHaveLength(0)
  })
})
