import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { DEFAULT_CONFIG, type VaraConfig } from '../src/config/config.js'
import { activate, addCustomProvider, addModel, ensureProviders, setModelStatus } from '../src/config/providers.js'
import { makeAdminPort } from '../src/core/selfmanage.js'
import { createSession } from '../src/core/session.js'
import type { ApprovalAsk, Session } from '../src/core/types.js'
import type { Provider, ProviderEvent } from '../src/llm/provider.js'
import { McpHub } from '../src/mcp/hub.js'
import { AccessStore, type Principal } from '../src/server/access.js'
import { VaraHost } from '../src/server/host.js'
import { newOwnerToken, startServer } from '../src/server/http.js'
import { Manager, type ManagerDeps } from '../src/server/manage.js'
import { connectorManageTool, modelUseTool, undoChangeTool } from '../src/tools/system-tools.js'
import type { ToolContext } from '../src/tools/types.js'

let cfg: VaraConfig
let session: Session
let cards: ApprovalAsk[]
let yes = true
let broken = ''
const twoProviders = (): VaraConfig => {
  let c = ensureProviders({ ...DEFAULT_CONFIG })
  c = addModel(addCustomProvider(c, { name: 'alpha', type: 'openai', baseUrl: 'https://api.alpha.test/v1' }), 'alpha', 'alpha-small')
  c = addModel(c, 'alpha', 'alpha-large')
  c = addModel(addCustomProvider(c, { name: 'beta', type: 'openai', baseUrl: 'https://api.beta.test/v1' }), 'beta', 'beta-coder')
  c = addModel(c, 'beta', 'beta-embedding')
  c = addModel(addCustomProvider(c, { name: 'locked', type: 'openai', baseUrl: 'https://locked.test/v1' }), 'locked', 'locked-1')
  return activate(setModelStatus(c, 'beta', 'beta-coder', 'ok'), 'alpha', 'alpha-small')
}
beforeEach(() => {
  cfg = twoProviders()
  session = createSession({ objective: 'x', cwd: tmpdir(), kind: 'task', mode: 'build', acceptance: [] } as never, cfg)
  session.config.model = 'alpha-small'
  cards = []
  yes = true
  broken = ''
})
const ctx = (hub = new McpHub(), names: string[] = []): ToolContext => {
  const admin = makeAdminPort({
    session,
    config: () => cfg,
    apply: async (n) => void ((cfg = n), await hub.sync(n.mcp.servers as never)),
    system: {
      hub, version: 't', secretNames: async () => names, listSessions: async () => [], loadSession: async () => null,
      keyState: async (e) => (e.baseUrl.includes('locked') || e.baseUrl.includes('openai') ? 'none' : 'vault'),
      checkModel: async (_e, m) => (m === broken ? { status: 'fail', detail: '404 no such model', latencyMs: 1 } : { status: 'ok', detail: 'answered in 1ms', latencyMs: 1 }),
    },
  })
  return { cwd: tmpdir(), mode: 'build', sessionId: session.id, scope: 's', env: {}, admin, approve: async (a: ApprovalAsk) => (cards.push(a), { approved: yes }) } as unknown as ToolContext
}

describe('"use another model" is done in the chat, after a yes', () => {
  it('shows what it touches and where the conversation goes, then changes it for new chats and the next message', async () => {
    const r = await modelUseTool.execute({ model: 'beta' }, ctx())
    expect(r).toMatchObject({ ok: true, output: expect.stringContaining('answered in 1ms') })
    expect(cards).toHaveLength(1)
    expect(cards[0]).toMatchObject({ action: 'model_use', title: 'Use beta-coder from beta', facts: [{ label: 'touches' }, { label: 'network', text: expect.stringContaining('api.beta.test') }] })
    expect(cfg.provider).toMatchObject({ name: 'beta', model: 'beta-coder' })
    // The run at work still talks to alpha: it must not ask alpha for beta's model.
    expect(session.config.model).toBe('alpha-small')
    expect(session.nextModel).toBe('beta-coder')
  })
  it('a model of the provider in use takes over in the same run', async () => {
    await modelUseTool.execute({ model: 'alpha-large' }, ctx())
    expect(session.config.model).toBe('alpha-large')
    expect(session.nextModel).toBeUndefined()
  })
  it('changes nothing on a no, or when the model does not answer', async () => {
    yes = false
    expect(await modelUseTool.execute({ model: 'beta-coder' }, ctx())).toMatchObject({ ok: false, output: expect.stringContaining('declined') })
    yes = true
    broken = 'beta-coder'
    expect(await modelUseTool.execute({ model: 'beta-coder' }, ctx())).toMatchObject({ ok: false, output: expect.stringContaining('nothing was changed') })
    expect(cfg.provider.name).toBe('alpha')
  })
  it('never guesses: several, none, no key and not a chat model are said, without a card', async () => {
    for (const [model, words] of [['alpha', 'Several models fit'], ['nothing', 'No provider here has'], ['locked-1', 'has no key here'], ['beta-embedding', 'has no key here|No provider here has']] as const)
      expect((await modelUseTool.execute({ model }, ctx())).output, model).toMatch(new RegExp(words))
    expect(cards).toHaveLength(0)
  })
  it('is taken back with undo_change, and the chat goes back too', async () => {
    const c = ctx()
    await modelUseTool.execute({ model: 'beta-coder' }, c)
    const { listChanges } = await import('../src/core/self-changes.js')
    const last = listChanges().at(-1)!
    expect(last.sessionId).toBe(session.id)
    expect(await undoChangeTool.execute({ id: last.id }, c)).toMatchObject({ ok: true })
    expect(cfg.provider).toMatchObject({ name: 'alpha', model: 'alpha-small' })
    expect(session.nextModel).toBe('alpha-small')
  })
})

describe('"connect my GitHub" asks for the token on the card, read-only by default', () => {
  it('the card carries the name of the key, never a value, and says what the connection may do', async () => {
    yes = false
    await connectorManageTool.execute({ action: 'add', id: 'github' }, ctx())
    expect(cards[0]).toMatchObject({ action: 'connector_add', title: 'Connect "GitHub" to read only', secret: { name: 'GITHUB_PERSONAL_ACCESS_TOKEN' }, facts: [{ label: 'touches', key: 'connectRead' }, { label: 'network', text: 'api.githubcopilot.com' }] })
    await connectorManageTool.execute({ action: 'add', id: 'github', write: true }, ctx(new McpHub(), ['GITHUB_PERSONAL_ACCESS_TOKEN']))
    expect(cards[1]).toMatchObject({ title: 'Connect "GitHub" to read and write', facts: [{ key: 'connectWrite' }, {}] })
    expect(cards[1]!.secret).toBeUndefined()
  })
  it('says connected only when the server answered; a refusal is put back', async () => {
    const hub = (status: string, extra = {}) => ({ sync: async () => undefined, view: () => [{ name: 'github', status, tools: status === 'ready' ? 21 : 0, error: '', needsAuth: false, ...extra }] }) as unknown as McpHub
    const c = ctx(hub('error', { error: '401 bad credentials', needsAuth: true }), ['GITHUB_PERSONAL_ACCESS_TOKEN'])
    expect(await connectorManageTool.execute({ action: 'add', id: 'github' }, c)).toMatchObject({ ok: false, output: expect.stringContaining('put back') })
    expect(cfg.mcp.servers['github']).toBeUndefined()
    const good = ctx(hub('ready'), ['GITHUB_PERSONAL_ACCESS_TOKEN'])
    expect(await connectorManageTool.execute({ action: 'add', id: 'github' }, good)).toMatchObject({ ok: true, output: expect.stringMatching(/read only.*21 tools/) })
    expect((cfg.mcp.servers['github'] as { url?: string }).url).toBe('https://api.githubcopilot.com/mcp/readonly')
  })
})

describe('the key typed on the card', () => {
  let dir = ''
  beforeAll(async () => {
    dir = await mkdtemp(join(tmpdir(), 'vara-card-'))
  })
  afterAll(async () => {
    await rm(dir, { recursive: true, force: true })
  })
  it('goes to the vault under the name the card asked for, and is nowhere in the session', async () => {
    const owner: Principal = { kind: 'owner' }
    const saved = new Map<string, string>()
    let turn = 0
    const provider: Provider = {
      id: 'openai',
      async *chat(): AsyncIterable<ProviderEvent> {
        turn++
        if (turn === 1) yield { type: 'done', result: { content: 'You asked for GitHub.', toolCalls: [{ id: 'c1', name: 'connector_manage', arguments: '{"action":"add","id":"github"}' }] } }
        else yield { type: 'done', result: { content: 'Done.', toolCalls: [] } }
      },
    }
    const config = (): VaraConfig => cfg
    const host = new VaraHost({ config, provider: () => provider, hub: new McpHub(), access: new AccessStore(join(dir, 'host')), cwd: dir, applyConfig: async (n) => void (cfg = n) })
    const manager = new Manager({ config, apply: async (n: VaraConfig) => void (cfg = n), hub: new McpHub(), cwd: dir, saveKey: async (n: string, v: string) => void saved.set(n, v) } as unknown as ManagerDeps)
    const token = newOwnerToken()
    const server = await startServer({ host, manager, ownerToken: token, port: 0 })
    const post = (path: string, body: unknown) => fetch(`http://127.0.0.1:${server.port}${path}`, { method: 'POST', headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' }, body: JSON.stringify(body) })
    const { id } = (await (await post('/api/sessions', { message: 'connect my github', kind: 'task', mode: 'build' })).json()) as { id: string }
    let card: { id: string; secret?: { name: string }; alwaysAsk?: boolean } | undefined
    for (let i = 0; i < 300 && !card; i++) {
      await new Promise((r) => setTimeout(r, 20))
      const p = host.pending(owner)
      const e = p.ok ? p.value.find((x) => x.sessionId === id)?.event : undefined
      if (e?.type === 'approval_request') card = e.request
    }
    expect(card).toMatchObject({ secret: { name: 'GITHUB_PERSONAL_ACCESS_TOKEN' }, alwaysAsk: true })
    const typed = 'my-very-own-token-4711'
    expect((await post(`/api/sessions/${id}/approvals/nope`, { approved: true, secret: typed })).status).toBe(403)
    expect(saved.size).toBe(0)
    expect((await post(`/api/sessions/${id}/approvals/${card!.id}`, { approved: true, secret: typed })).status).toBe(200)
    expect([...saved]).toEqual([['GITHUB_PERSONAL_ACCESS_TOKEN', typed]])
    await new Promise((r) => setTimeout(r, 300))
    const view = await host.get(owner, id)
    expect(JSON.stringify(view)).not.toContain('4711')
    expect(await manager.keepSecret('OPENAI_API_KEY', 'x')).toMatchObject({ ok: false, status: 404 })
    await host.closeAll()
    await server.close()
  })
})
