import { mkdtemp, rm } from 'node:fs/promises'
import { createServer, type Server } from 'node:http'
import type { AddressInfo } from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { DEFAULT_CONFIG, type VaraConfig } from '../src/config/config.js'
import { activate, addCustomProvider, addModel, chatConfig, chatModel, ensureProviders, removeProvider } from '../src/config/providers.js'
import { buildProvider } from '../src/runtime.js'
import { McpHub } from '../src/mcp/hub.js'
import { AccessStore, presetGrant, type Principal } from '../src/server/access.js'
import { VaraHost } from '../src/server/host.js'
import { modelChoices, modelOf, modelValue } from '../ui/src/picker-model'

/** Every provider with a key is in the chat's list; the default one is only the first, and only what new chats start with. */
const OWNER: Principal = { kind: 'owner' } as Principal
let dir: string
const servers: Server[] = []
const asked: Array<{ at: string; model: string; key: string }> = []
const provider = async (at: string): Promise<string> => {
  const server = createServer((req, res) => {
    let raw = ''
    req.on('data', (d) => (raw += d))
    req.on('end', () => {
      asked.push({ at, model: (JSON.parse(raw) as { model: string }).model, key: String(req.headers.authorization) })
      res.writeHead(200, { 'content-type': 'text/event-stream' })
      res.end(`data: {"choices":[{"delta":{"content":"hello from ${at}"}}]}\n\ndata: {"choices":[{"delta":{},"finish_reason":"stop"}],"usage":{"prompt_tokens":1000000,"completion_tokens":0}}\n\ndata: [DONE]\n\n`)
    })
  })
  servers.push(server)
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r))
  return `http://127.0.0.1:${(server.address() as AddressInfo).port}/v1`
}

let config: VaraConfig
let base: VaraConfig
beforeAll(async () => {
  dir = await mkdtemp(join(tmpdir(), 'vara-chatprov-'))
  let c = ensureProviders({ ...DEFAULT_CONFIG })
  for (const [name, price] of [['alpha', 1], ['beta', 3]] as const) {
    process.env[`${name.toUpperCase()}_API_KEY`] = `key-of-${name}`
    c = addCustomProvider(c, { name, type: 'openai', baseUrl: await provider(name) })
    for (const m of ['shared', `${name}-1`]) c = addModel(c, name, m)
    c = { ...c, providers: { ...c.providers, [name]: { ...c.providers[name]!, models: { ...c.providers[name]!.models, shared: { status: 'ok', price: { input: price, output: price } } } } } }
  }
  c = addModel(addCustomProvider(c, { name: 'locked', type: 'openai', baseUrl: 'https://locked.test/v1' }), 'locked', 'locked-1')
  base = activate(c, 'alpha', 'alpha-1')
})
beforeEach(() => void ((config = base), (asked.length = 0)))
afterAll(async () => {
  for (const s of servers) s.close()
  delete process.env['ALPHA_API_KEY']
  delete process.env['BETA_API_KEY']
  await rm(dir, { recursive: true, force: true })
})

let host: VaraHost
let version = 0
const open = async (): Promise<VaraHost> => {
  let p = (await buildProvider(config)).provider
  let built = config.provider
  return (host = new VaraHost({
    config: () => config,
    provider: () => p,
    hub: new McpHub(),
    access: new AccessStore(join(dir, 'host')),
    cwd: dir,
    providerVersion: () => version,
    applyConfig: async (next) => {
      config = next
      if (built !== next.provider) ((p = (await buildProvider(next)).provider), (built = next.provider))
      version++
    },
  }))
}
afterEach(() => host?.closeAll())
const ok = <T>(r: { ok: true; value: T } | { ok: false; error: string }): T => {
  if (!r.ok) throw new Error(r.error)
  return r.value
}
const answered = async (n: number, id: string): Promise<void> => {
  for (let i = 0; i < 400 && (asked.length < n || ok(await host.get(OWNER, id)).state === 'running'); i++) await new Promise((r) => setTimeout(r, 10))
  await new Promise((r) => setTimeout(r, 60))
  expect(asked.length).toBeGreaterThanOrEqual(n)
}
const guest = (grant = presetGrant('participant')): Principal => ({ kind: 'guest', id: 'g1', name: 'Sam', grant }) as Principal

describe('the list of models', () => {
  it('has every provider that can answer, the default one first, and no provider without a key', async () => {
    const m = await (await open()).models(OWNER)
    expect(m.providers!.map((p) => p.name).slice(0, 2)).toEqual(['alpha', 'beta'])
    expect(m.providers!.find((p) => p.name === 'beta')!.models.sort()).toEqual(['beta-1', 'shared'])
    expect(m.providers!.some((p) => p.name === 'locked')).toBe(false)
    const list = modelChoices(m, 'default')
    expect(list[0]!.group).toBe('alpha (default)')
    expect(list.filter((o) => o.label === 'shared').map((o) => modelOf(o.value).provider)).toEqual(['alpha', 'beta'])
  })
  it('tells a guest nothing about the other providers', async () => {
    const m = await (await open()).models(guest())
    expect(m.providers).toBeUndefined()
    expect(JSON.stringify(m)).not.toContain('beta')
  })
  it('with one provider stays as it was: models under the name before the slash', () => {
    const list = modelChoices({ provider: 'or', allowed: ['z/b', 'a/c'], providers: [{ name: 'or', label: 'OR', models: ['z/b', 'a/c'] }] }, 'default')
    expect(list).toEqual([{ value: modelValue('or', 'a/c'), label: 'c', group: 'a' }, { value: modelValue('or', 'z/b'), label: 'b', group: 'z' }])
  })
})

describe('a chat with a model of another provider', () => {
  it('asks that provider with its own key, leaves the default alone, and stays with it when the default changes', async () => {
    await open()
    const id = ok(await host.create(OWNER, { message: 'hi', model: 'beta-1', provider: 'beta' })).id
    await answered(1, id)
    expect(asked.every((a) => a.at === 'beta' && a.model === 'beta-1' && a.key === 'Bearer key-of-beta')).toBe(true)
    expect(ok(await host.get(OWNER, id))).toMatchObject({ provider: 'beta', model: 'beta-1' })
    expect(config.provider).toMatchObject({ name: 'alpha', model: 'alpha-1' })
    // Something else in the settings changes: still beta.
    config = activate(config, 'alpha', 'shared')
    version++
    await host.send(OWNER, id, 'again')
    await answered(asked.length + 1, id)
    expect(asked.at(-1)).toMatchObject({ at: 'beta', model: 'beta-1' })
  })
  it('switches in an open chat, there and back, also for a name both have', async () => {
    await open()
    const id = ok(await host.create(OWNER, { message: 'hi' })).id
    await answered(1, id)
    expect(asked.at(-1)!.at).toBe('alpha')
    ok(await host.setModel(OWNER, id, 'shared', 'beta'))
    await host.send(OWNER, id, 'and now')
    await answered(asked.length + 1, id)
    expect(asked.at(-1)).toMatchObject({ at: 'beta', model: 'shared' })
    // Beta's own price ($3 for the million tokens it counted), not alpha's for the same name.
    const spent = ok(await host.get(OWNER, id)).usage.costUsd!
    ok(await host.setModel(OWNER, id, 'shared', 'alpha'))
    expect(ok(await host.get(OWNER, id))).toMatchObject({ provider: 'alpha', model: 'shared' })
    const n = asked.length
    await host.send(OWNER, id, 'back')
    await answered(n + 1, id)
    expect(asked.at(-1)).toMatchObject({ at: 'alpha', model: 'shared' })
    expect(spent).toBeGreaterThanOrEqual(3)
    expect(ok(await host.get(OWNER, id)).usage.costUsd! - spent).toBeCloseTo(asked.length - n, 5)
  })
  it('falls back to the default when that provider is removed', () => {
    const chat = { provider: 'beta', model: 'beta-1' }
    expect(chatModel(config, chat)).toEqual({ provider: 'beta', model: 'beta-1' })
    expect(chatModel(removeProvider(config, 'beta'), chat)).toMatchObject({ provider: 'alpha' })
  })
  it('refuses a provider or model that is not there, and any choice of provider by a guest', async () => {
    await open()
    expect(await host.create(OWNER, { message: 'x', model: 'nope', provider: 'beta' })).toMatchObject({ ok: false, status: 400 })
    expect(await host.create(guest(presetGrant('collaborator', { modelPolicy: 'any' })), { message: 'x', model: 'beta-1', provider: 'beta' })).toMatchObject({ ok: false, status: 403 })
    expect(asked).toHaveLength(0)
  })
  it('is not offered where whoever runs the host chose the model', async () => {
    await open()
    process.env['VARA_DISABLE'] = 'expert'
    try {
      expect((await host.models(OWNER)).providers).toBeUndefined()
      expect(await host.create(OWNER, { message: 'x', model: 'beta-1', provider: 'beta' })).toMatchObject({ ok: false, status: 403 })
    } finally {
      delete process.env['VARA_DISABLE']
    }
  })
  it('reads the settings with its own provider in place; a model named without one still means the default', () => {
    const c: VaraConfig = { ...config, agent: { ...config.agent, cheapModel: 'alpha-1' }, routing: { ...config.routing, tiers: { cheap: 'alpha-1' } } }
    const own = chatConfig(c, { provider: 'beta', model: 'beta-1' })
    expect(own.provider).toMatchObject({ name: 'beta', model: 'beta-1' })
    expect(own.agent.cheapModel).toBe('')
    expect(own.routing.tiers.cheap).toEqual({ model: 'alpha-1', provider: 'alpha' })
    expect(chatConfig(c, { model: 'alpha-1' })).toBe(c)
  })
})
