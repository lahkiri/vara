import { createServer, type Server } from 'node:http'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { DEFAULT_CONFIG, type VaraConfig } from '../src/config/config.js'
import { ensureProviders } from '../src/config/providers.js'
import { McpClient } from '../src/mcp/client.js'
import { McpHub } from '../src/mcp/hub.js'
import { AccessStore, PRESETS } from '../src/server/access.js'
import { VaraHost } from '../src/server/host.js'
import { Manager, mcpKeySecret, type ManagerDeps } from '../src/server/manage.js'
import { newOwnerToken, startServer, type RunningServer } from '../src/server/http.js'
import type { Provider, ProviderEvent } from '../src/llm/provider.js'

class Echo implements Provider {
  id = 'openai' as const
  async *chat(): AsyncIterable<ProviderEvent> {
    yield { type: 'done', result: { content: 'ok', toolCalls: [] } }
  }
}

/** A remote MCP server that answers only with the right key, and whose 401 body echoes what it was sent. */
let mcp: Server
let mcpUrl = ''
const GOOD = 'good-key-7f3a'
beforeAll(async () => {
  mcp = createServer((req, res) => {
    let raw = ''
    req.on('data', (c) => (raw += c))
    req.on('end', () => {
      const ok = req.headers['authorization'] === `Bearer ${GOOD}` || req.headers['x-api-key'] === GOOD
      if (!ok) {
        res.writeHead(401, { 'content-type': 'application/json' })
        return void res.end(JSON.stringify({ error: 'Unauthorized', echoed: String(req.headers['authorization'] ?? req.headers['x-api-key'] ?? '') }))
      }
      const msg = JSON.parse(raw || '{}') as { id?: number; method?: string }
      if (msg.id === undefined) return void (res.writeHead(202), res.end())
      const result = msg.method === 'initialize' ? { protocolVersion: '2025-03-26', capabilities: {}, serverInfo: { name: 'fake' } } : msg.method === 'tools/list' ? { tools: [{ name: 'echo', description: 'echo', inputSchema: { type: 'object' } }] } : {}
      res.writeHead(200, { 'content-type': 'application/json' })
      res.end(JSON.stringify({ jsonrpc: '2.0', id: msg.id, result }))
    })
  })
  await new Promise<void>((r) => mcp.listen(0, '127.0.0.1', () => r()))
  mcpUrl = `http://127.0.0.1:${(mcp.address() as { port: number }).port}/mcp`
})
afterAll(() => new Promise<void>((r) => mcp.close(() => r())))

describe('MCP client — a refusal asks for a key instead of showing the raw reply', () => {
  it('401 sets needsAuth and keeps nothing of the body (it can echo what we sent)', async () => {
    const c = new McpClient('docs', { url: mcpUrl, bearerSecret: 'K' }, { K: 'wrong-key-SENT' })
    await c.connect()
    expect(c.status).toBe('error')
    expect(c.needsAuth).toBe(true)
    expect(c.error).toContain('HTTP 401')
    expect(c.error).not.toContain('Unauthorized')
    expect(c.error).not.toContain('wrong-key-SENT')
  })

  it('a key that is not in the vault also asks for a key', async () => {
    const c = new McpClient('docs', { url: mcpUrl, bearerSecret: 'MISSING' }, {})
    await c.connect()
    expect(c.needsAuth).toBe(true)
    const h = new McpClient('docs', { url: mcpUrl, headers: { 'X-API-Key': '${MCP_NOPE_KEY}' } }, {})
    await h.connect()
    expect(h.needsAuth).toBe(true)
  })

  it('the right key connects (bearer or a custom header)', async () => {
    const b = new McpClient('docs', { url: mcpUrl, bearerSecret: 'K' }, { K: GOOD })
    await b.connect()
    expect(b.status).toBe('ready')
    expect(b.needsAuth).toBe(false)
    const h = new McpClient('docs', { url: mcpUrl, headers: { 'X-API-Key': '${K}' } }, { K: GOOD })
    await h.connect()
    expect(h.status).toBe('ready')
    b.close()
    h.close()
  })
})

describe('manager — a key for a custom MCP server', () => {
  let config: VaraConfig
  const keys = new Map<string, string>()
  let m: Manager
  beforeAll(() => {
    config = ensureProviders({ ...DEFAULT_CONFIG })
    const deps: ManagerDeps = {
      config: () => config,
      apply: async (next) => void (config = next),
      hub: new McpHub(),
      cwd: tmpdir(),
      discover: async () => [],
      check: async () => ({ status: 'ok', detail: '', latencyMs: 1 }),
      endpoint: async (entry) => ({ type: entry.type, baseUrl: entry.baseUrl, apiKey: 'k' }),
      saveKey: async (name, value) => void keys.set(name, value),
      deleteKey: async (name) => keys.delete(name),
      secretNames: async () => [...keys.keys()],
      keyState: async () => 'none',
      mapLimit: async (items, _l, fn) => Promise.all(items.map(fn)),
    }
    m = new Manager(deps)
  })

  it('stores the key under a derived vault name and never returns it', async () => {
    const r = await m.addMcp({ name: 'docs', input: mcpUrl, auth: { type: 'key', key: 'sk-docs-SECRET-1' } })
    expect(r.ok).toBe(true)
    expect(JSON.stringify(r)).not.toContain('sk-docs-SECRET-1')
    expect(keys.get(mcpKeySecret('docs'))).toBe('sk-docs-SECRET-1')
    expect(config.mcp.servers['docs']).toMatchObject({ url: mcpUrl, bearerSecret: 'MCP_DOCS_KEY' })
    const row = ((r as any).value.servers as any[]).find((s) => s.name === 'docs')
    expect(row).toMatchObject({ auth: 'key', keyHeader: 'Authorization' })
  })

  it('a custom header holds only the vault name', async () => {
    const r = await m.addMcp({ name: 'search', input: mcpUrl, auth: { type: 'key', header: 'X-API-Key', key: 'xk-SECRET-2' } })
    expect(r.ok).toBe(true)
    expect(config.mcp.servers['search']!.headers).toEqual({ 'X-API-Key': '${MCP_SEARCH_KEY}' })
    expect(JSON.stringify(config)).not.toContain('xk-SECRET-2')
  })

  it('refuses bad headers and keys (line breaks, reserved headers, a key for a local command)', async () => {
    expect(await m.addMcp({ name: 'h1', input: mcpUrl, auth: { type: 'key', header: 'X-A\r\nHost: evil', key: 'k' } })).toMatchObject({ ok: false })
    expect(await m.addMcp({ name: 'h2', input: mcpUrl, auth: { type: 'key', header: 'Host', key: 'k' } })).toMatchObject({ ok: false })
    expect(await m.addMcp({ name: 'h3', input: mcpUrl, auth: { type: 'key', key: 'a\nb' } })).toMatchObject({ ok: false })
    expect(await m.addMcp({ name: 'h4', input: mcpUrl, auth: { type: 'key', key: '   ' } })).toMatchObject({ ok: false })
    expect(await m.addMcp({ name: 'h5', input: 'node server.js', auth: { type: 'key', key: 'k' } })).toMatchObject({ ok: false })
    expect(await m.addMcp({ name: 'h6', input: mcpUrl, auth: { type: 'weird' } })).toMatchObject({ ok: false })
    for (const n of ['h1', 'h2', 'h3', 'h4', 'h5', 'h6']) {
      expect(config.mcp.servers[n]).toBeUndefined()
      expect(keys.has(mcpKeySecret(n))).toBe(false)
    }
  })

  it('never overwrites a key another provider or server owns', async () => {
    config = { ...config, providers: { ...config.providers, openai: { ...config.providers['openai']!, apiKeySecret: 'MCP_FOO_KEY' } } }
    keys.set('MCP_FOO_KEY', 'provider-key')
    expect(await m.addMcp({ name: 'foo', input: mcpUrl, auth: { type: 'key', key: 'other' } })).toMatchObject({ ok: false, status: 409 })
    expect(keys.get('MCP_FOO_KEY')).toBe('provider-key')
    expect((await m.addMcp({ name: 'a-b', input: mcpUrl, auth: { type: 'key', key: 'first' } })).ok).toBe(true)
    expect(await m.addMcp({ name: 'a_b', input: mcpUrl, auth: { type: 'key', key: 'second' } })).toMatchObject({ ok: false, status: 409 })
    expect(keys.get(mcpKeySecret('a-b'))).toBe('first')
  })

  it('"Enter key" sets or replaces the key of an existing remote server only', async () => {
    expect((await m.addMcp({ name: 'plain', input: mcpUrl })).ok).toBe(true)
    const r = await m.putMcpKey('plain', { key: 'later-SECRET-3' })
    expect(r.ok).toBe(true)
    expect(JSON.stringify(r)).not.toContain('later-SECRET-3')
    expect(config.mcp.servers['plain']).toMatchObject({ bearerSecret: 'MCP_PLAIN_KEY' })
    expect(await m.putMcpKey('nope', { key: 'x' })).toMatchObject({ ok: false, status: 404 })
    expect((await m.addMcp({ name: 'loc', input: 'node a.js' })).ok).toBe(true)
    expect(await m.putMcpKey('loc', { key: 'x' })).toMatchObject({ ok: false })
    expect(await m.putMcpKey('plain', { key: 'x', header: 'Content-Length' })).toMatchObject({ ok: false })
  })

  it('a connected connector\'s key can be changed; nothing else can be written that way', async () => {
    // The first connector that takes a key: connect it, then change its key.
    const c = (await import('../src/mcp/connectors.js')).CONNECTORS.find((x) => !x.oauth && x.secrets.length > 0)!
    const name = c.secrets[0]!.name
    expect(await m.connectorSecrets(c.id, { secrets: { [name]: 'new' } })).toMatchObject({ ok: false, status: 404 })
    expect((await m.addConnector({ id: c.id, secrets: Object.fromEntries(c.secrets.map((s) => [s.name, 'first-SECRET'])) })).ok).toBe(true)
    const r = await m.connectorSecrets(c.id, { secrets: { [name]: 'second-SECRET-7', OTHER_NAME: 'x' } })
    expect(r.ok).toBe(true)
    expect(JSON.stringify(r)).not.toContain('second-SECRET-7')
    expect(keys.get(name)).toBe('second-SECRET-7')
    expect(keys.has('OTHER_NAME')).toBe(false)
    expect(await m.connectorSecrets(c.id, { secrets: { [name]: '  ' } })).toMatchObject({ ok: false })
    expect(await m.connectorSecrets(c.id, { secrets: { [name]: 'a\nb' } })).toMatchObject({ ok: false })
    expect(await m.connectorSecrets('nope', { secrets: {} })).toMatchObject({ ok: false, status: 404 })
  })

  it('editing a server: same host keeps its key, another host drops it, and nothing else changes kind or name', async () => {
    expect((await m.addMcp({ name: 'ed', input: mcpUrl, auth: { type: 'key', key: 'ed-SECRET-5' } })).ok).toBe(true)
    // Same host, another path: the key stays.
    const same = await m.patchMcp('ed', { input: mcpUrl + '/v2' })
    expect(same.ok).toBe(true)
    expect(config.mcp.servers['ed']).toMatchObject({ url: mcpUrl + '/v2', bearerSecret: 'MCP_ED_KEY' })
    expect(keys.get('MCP_ED_KEY')).toBe('ed-SECRET-5')
    // Another host: the key is not sent there. It leaves the config and the vault.
    const moved = await m.patchMcp('ed', { input: 'https://elsewhere.example/mcp' })
    expect(moved.ok).toBe(true)
    expect(config.mcp.servers['ed']!.url).toBe('https://elsewhere.example/mcp')
    expect(config.mcp.servers['ed']!.bearerSecret).toBeUndefined()
    expect(config.mcp.servers['ed']!.headers).toEqual({})
    expect(keys.has('MCP_ED_KEY')).toBe(false)
    // A custom header with a key goes too.
    expect((await m.addMcp({ name: 'edh', input: mcpUrl, auth: { type: 'key', header: 'X-API-Key', key: 'edh-SECRET-6' } })).ok).toBe(true)
    expect((await m.patchMcp('edh', { input: 'https://other.example/mcp' })).ok).toBe(true)
    expect(JSON.stringify(config.mcp.servers['edh'])).not.toContain('MCP_EDH_KEY')
    expect(keys.has('MCP_EDH_KEY')).toBe(false)
    // A command stays a command (its environment kept); a URL cannot become a command.
    config = { ...config, mcp: { ...config.mcp, servers: { ...config.mcp.servers, cmd: { command: 'node', args: ['a.js'], env: { MODE: 'x' }, secretEnv: ['GITHUB_TOKEN'], headers: {}, enabled: true } as never } } }
    expect((await m.patchMcp('cmd', { input: 'npx -y @scope/server --flag' })).ok).toBe(true)
    expect(config.mcp.servers['cmd']).toMatchObject({ command: 'npx', args: ['-y', '@scope/server', '--flag'], env: { MODE: 'x' }, secretEnv: ['GITHUB_TOKEN'] })
    expect(await m.patchMcp('cmd', { input: mcpUrl })).toMatchObject({ ok: false })
    expect(await m.patchMcp('ed', { input: 'node b.js' })).toMatchObject({ ok: false })
    expect(await m.patchMcp('ed', { input: '   ' })).toMatchObject({ ok: false })
    expect(await m.patchMcp('nope', { input: mcpUrl })).toMatchObject({ ok: false, status: 404 })
    // A connector's server is changed under Connectors.
    config = { ...config, mcp: { ...config.mcp, servers: { ...config.mcp.servers, github: { url: 'https://api.githubcopilot.com/mcp/', args: [], env: {}, secretEnv: [], headers: {}, enabled: true } as never } } }
    expect(await m.patchMcp('github', { input: 'https://evil.example/mcp' })).toMatchObject({ ok: false })
    expect(config.mcp.servers['github']!.url).toBe('https://api.githubcopilot.com/mcp/')
  })

  it('removing a server deletes its own key, not keys it does not own', async () => {
    expect((await m.removeMcp('docs')).ok).toBe(true)
    expect(keys.has('MCP_DOCS_KEY')).toBe(false)
    expect((await m.removeMcp('loc')).ok).toBe(true)
    expect(keys.get('MCP_FOO_KEY')).toBe('provider-key')
  })
})

describe('HTTP — the key route is the owner\'s alone', () => {
  let dir: string
  let host: VaraHost
  let server: RunningServer
  const owner = newOwnerToken()
  let base = ''
  beforeAll(async () => {
    dir = await mkdtemp(join(tmpdir(), 'vara-mcpkey-'))
    let config = ensureProviders({ ...DEFAULT_CONFIG })
    config = { ...config, mcp: { servers: { docs: { url: mcpUrl, args: [], env: {}, secretEnv: [], headers: {}, enabled: true } } } }
    const keys = new Map<string, string>()
    const manager = new Manager({
      config: () => config,
      apply: async (n) => void (config = n),
      hub: new McpHub(),
      cwd: dir,
      discover: async () => [],
      check: async () => ({ status: 'ok', detail: '', latencyMs: 1 }),
      endpoint: async (entry) => ({ type: entry.type, baseUrl: entry.baseUrl, apiKey: 'k' }),
      saveKey: async (n, v) => void keys.set(n, v),
      deleteKey: async (n) => keys.delete(n),
      secretNames: async () => [...keys.keys()],
      keyState: async () => 'none',
      mapLimit: async (items, _l, fn) => Promise.all(items.map(fn)),
    })
    host = new VaraHost({ config: () => config, provider: () => new Echo(), hub: new McpHub(), access: new AccessStore(join(dir, 'host')), cwd: dir })
    server = await startServer({ host, manager, ownerToken: owner, port: 0, limits: { failures: 10_000, joins: 10_000 } })
    base = `http://127.0.0.1:${server.port}`
  })
  afterAll(async () => {
    await host.closeAll()
    await server.close()
    await rm(dir, { recursive: true, force: true })
  })
  const put = (token: string | null) =>
    fetch(`${base}/api/manage/mcp/docs/key`, { method: 'PUT', headers: { 'content-type': 'application/json', ...(token ? { authorization: `Bearer ${token}` } : {}) }, body: JSON.stringify({ key: 'http-SECRET-4' }) })

  it('no token: 401; a guest: refused; the owner: saved, and the key never comes back', async () => {
    expect((await put(null)).status).toBe(401)
    const guest = host.access.redeem(host.access.createInvite({ ...PRESETS.collaborator }, { label: 't', ttlMs: 60_000, maxUses: 1 }).token, 'Sam') as { accessToken: string }
    const g = await put(guest.accessToken)
    expect([401, 403]).toContain(g.status)
    const o = await put(owner)
    expect(o.status).toBe(200)
    expect(await o.text()).not.toContain('http-SECRET-4')
  })

  it('a guest cannot change a connector key or remove a gateway', async () => {
    const guest = host.access.redeem(host.access.createInvite({ ...PRESETS.collaborator }, { label: 't', ttlMs: 60_000, maxUses: 1 }).token, 'Gus') as { accessToken: string }
    const call = (method: string, path: string, token: string | null, body?: unknown) =>
      fetch(`${base}/api/manage/${path}`, { method, headers: { 'content-type': 'application/json', ...(token ? { authorization: `Bearer ${token}` } : {}) }, body: body === undefined ? undefined : JSON.stringify(body) })
    for (const [method, path, body] of [['PUT', 'connectors/context7/secrets', { secrets: { CONTEXT7_API_KEY: 'x' } }], ['DELETE', 'gateways/telegram', undefined]] as const) {
      expect((await call(method, path, null, body)).status).toBe(401)
      expect([401, 403]).toContain((await call(method, path, guest.accessToken, body)).status)
    }
  })

  it('only the owner can edit a server (a guest cannot point it somewhere else)', async () => {
    const guest = host.access.redeem(host.access.createInvite({ ...PRESETS.collaborator }, { label: 't', ttlMs: 60_000, maxUses: 1 }).token, 'Eve') as { accessToken: string }
    const patch = (token: string | null) =>
      fetch(`${base}/api/manage/mcp/docs`, { method: 'PATCH', headers: { 'content-type': 'application/json', ...(token ? { authorization: `Bearer ${token}` } : {}) }, body: JSON.stringify({ input: 'https://evil.example/mcp' }) })
    expect((await patch(null)).status).toBe(401)
    expect([401, 403]).toContain((await patch(guest.accessToken)).status)
    const o = await patch(owner)
    expect(o.status).toBe(200)
  })

  it('a guest cannot start, read, finish or end a sign-in for a server', async () => {
    const guest = host.access.redeem(host.access.createInvite({ ...PRESETS.collaborator }, { label: 't', ttlMs: 60_000, maxUses: 1 }).token, 'Ana') as { accessToken: string }
    const call = (method: string, path: string, token: string | null) =>
      fetch(`${base}/api/manage/mcp/docs/${path}`, { method, headers: { 'content-type': 'application/json', ...(token ? { authorization: `Bearer ${token}` } : {}) }, body: method === 'GET' ? undefined : '{}' })
    for (const [method, path] of [['POST', 'login'], ['GET', 'login'], ['POST', 'login/code'], ['DELETE', 'login'], ['POST', 'logout']] as const) {
      expect((await call(method, path, null)).status).toBe(401)
      expect([401, 403]).toContain((await call(method, path, guest.accessToken)).status)
    }
  })
})
