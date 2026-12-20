import { mkdtempSync } from 'node:fs'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import type { Provider, ProviderEvent } from '../src/llm/provider.js'
import { DEFAULT_CONFIG, type VaraConfig } from '../src/config/config.js'
import { ensureProviders } from '../src/config/providers.js'
import { changesFile, describe as describeOps, diff, listChanges, reverted, setPath } from '../src/core/self-changes.js'
import { makeAdminPort } from '../src/core/selfmanage.js'
import { createSession, CreateSessionInput } from '../src/core/session.js'
import { McpHub } from '../src/mcp/hub.js'
import { AccessStore } from '../src/server/access.js'
import { VaraHost } from '../src/server/host.js'
import { Manager } from '../src/server/manage.js'
import { newOwnerToken, startServer, type RunningServer } from '../src/server/http.js'
import { agentManageTool, settingChangeTool, undoChangeTool, varaSystemTool } from '../src/tools/system-tools.js'
import type { ToolContext } from '../src/tools/types.js'
import { rmSync } from 'node:fs'

const work = mkdtempSync(join(tmpdir(), 'vara-sc-'))
const session = () => createSession(CreateSessionInput.parse({ kind: 'task', mode: 'build', objective: 'x', cwd: work, auto: false }), DEFAULT_CONFIG)

/** One owner chat with the real admin port (the one the runner gives the agent), over a config held in memory. */
function chat(shared: { cfg: VaraConfig }) {
  const s = session()
  const admin = makeAdminPort({
    session: s,
    config: () => shared.cfg,
    apply: async (n) => void (shared.cfg = n),
    system: { hub: new McpHub(), version: 't', secretNames: async () => [], keyState: async () => 'none', listSessions: async () => [], loadSession: async () => null },
  })
  const asked: string[] = []
  const ctx: ToolContext = { cwd: work, mode: 'build', sessionId: s.id, scope: `session:${s.id}`, env: {}, allowPublish: false, admin, approve: async (q) => (asked.push(q.title), { approved: true }) }
  return { s, ctx, asked }
}

beforeEach(() => rmSync(changesFile(), { force: true }))

describe('the change journal (pure)', () => {
  it('diffs only the keys that changed, and puts them back', () => {
    const a = { agent: { defaultMode: 'plan', autoIntent: true }, swarm: { roles: { Audit: { color: 'blue' } } } }
    const b = { agent: { defaultMode: 'build', autoIntent: true }, swarm: { roles: { audit: { color: 'green' } } } }
    const ops = diff(a, b)
    expect(ops.map((o) => o.path.join('.'))).toEqual(['agent.defaultMode', 'swarm.roles.Audit', 'swarm.roles.audit'])
    expect(describeOps(ops)).toBe('agent.defaultMode: "plan" → "build"; Agent @Audit removed; Agent @audit added')
    expect(reverted({ id: 'x', at: '', sessionId: 's', scope: 'config', title: '', ops }, b)).toEqual(a)
    expect(setPath({ x: { y: 1 } }, ['x', 'y'], false)).toEqual({ x: {} })
    expect(diff({ k: null }, { k: 5 })).toEqual([{ path: ['k'], wasSet: true, isSet: true, before: null, after: 5 }])
  })
})

describe('the agent undoes what it changed about itself', () => {
  it('records a setting change and undoes it with approval', async () => {
    const shared = { cfg: DEFAULT_CONFIG }
    const { ctx, asked } = chat(shared)
    const before = shared.cfg.agent.defaultMode
    const after = before === 'plan' ? 'build' : 'plan'
    expect((await settingChangeTool.execute({ key: 'agent.defaultMode', value: after }, ctx)).ok).toBe(true)
    const [entry] = listChanges()
    expect(entry!.title).toBe(`agent.defaultMode: "${before}" → "${after}"`)
    const seen = JSON.parse((await varaSystemTool.execute({ topic: 'changes' }, ctx)).output) as { changes: Array<{ id: string; canUndo?: boolean }> }
    expect(seen.changes[0]).toMatchObject({ id: entry!.id, canUndo: true })
    const r = await undoChangeTool.execute({ id: entry!.id }, ctx)
    expect(r.ok).toBe(true)
    expect(asked.at(-1)).toBe(`Undo: ${entry!.title}`)
    expect(shared.cfg.agent.defaultMode).toBe(before)
    // The undo is not a new change, and the old one cannot be undone twice.
    expect(listChanges()).toHaveLength(1)
    expect(listChanges()[0]!.undoneAt).toBeTruthy()
    expect((await undoChangeTool.execute({ id: entry!.id }, ctx)).ok).toBe(false)
  })

  it('refuses when the owner changed that key again since, and leaves it alone', async () => {
    const shared = { cfg: DEFAULT_CONFIG }
    const { ctx } = chat(shared)
    await settingChangeTool.execute({ key: 'swarm.maxTasks', value: '2' }, ctx)
    const id = listChanges()[0]!.id
    shared.cfg = { ...shared.cfg, swarm: { ...shared.cfg.swarm, maxTasks: 3 } } // by hand, in Settings
    const r = await undoChangeTool.execute({ id }, ctx)
    expect(r.ok).toBe(false)
    expect(r.output).toMatch(/changed again since/)
    expect(shared.cfg.swarm.maxTasks).toBe(3)
  })

  it("an agent made for one chat is undone in that chat only, touching nothing else", async () => {
    const shared = { cfg: DEFAULT_CONFIG }
    const a = chat(shared)
    const b = chat(shared)
    await agentManageTool.execute({ action: 'create', name: 'Scribe', role: 'Write notes.' }, b.ctx)
    await agentManageTool.execute({ action: 'create', name: 'Audit', role: 'Log changes.', color: 'blue' }, a.ctx)
    const entry = listChanges().at(-1)!
    expect(entry).toMatchObject({ scope: 'chat', sessionId: a.s.id, title: 'Agent @Audit (this chat only) added' })
    expect((await undoChangeTool.execute({ id: entry.id }, b.ctx)).output).toMatch(/another chat/)
    expect((await undoChangeTool.execute({ id: entry.id }, a.ctx)).ok).toBe(true)
    expect(a.s.config.agents).toEqual({})
    expect(Object.keys(b.s.config.agents ?? {})).toEqual(['Scribe'])
    expect(shared.cfg.swarm.roles).toEqual({})
  })
})

class Echo implements Provider {
  readonly name = 'echo'
  readonly model = 'echo-1'
  async *chat(): AsyncIterable<ProviderEvent> {
    yield { type: 'done', result: { content: 'hi', toolCalls: [] } }
  }
}

describe('web: the owner sees and undoes the changes', () => {
  let dir: string
  const holder: { cfg: VaraConfig } = { cfg: ensureProviders({ ...DEFAULT_CONFIG }) }
  let host: VaraHost
  let server: RunningServer
  let base: string
  const ownerToken = newOwnerToken()

  beforeAll(async () => {
    dir = await mkdtemp(join(tmpdir(), 'vara-schost-'))
    const manager = new Manager({
      config: () => holder.cfg,
      apply: async (next) => void (holder.cfg = next),
      hub: new McpHub(),
      cwd: work,
      discover: async () => [],
      check: async () => ({ status: 'ok', detail: '', latencyMs: 1 }),
      endpoint: async (e) => ({ type: e.type, baseUrl: e.baseUrl, apiKey: 'k' }),
      saveKey: async () => {},
      deleteKey: async () => true,
      secretNames: async () => [],
      keyState: async () => 'none',
      mapLimit: async (items, _l, fn) => Promise.all(items.map(fn)),
    })
    host = new VaraHost({ config: () => holder.cfg, provider: () => new Echo(), hub: new McpHub(), access: new AccessStore(join(dir, 'host')), cwd: work })
    server = await startServer({ host, manager, ownerToken, port: 0, limits: { failures: 10_000, joins: 10_000 } })
    base = `http://127.0.0.1:${server.port}`
  })
  afterAll(async () => {
    await host.closeAll()
    await server.close()
    await rm(dir, { recursive: true, force: true })
  })
  const call = async (path: string, token: string | null, method = 'GET', json?: unknown) => {
    const res = await fetch(base + path, {
      method,
      headers: { ...(token ? { authorization: `Bearer ${token}` } : {}), ...(json !== undefined ? { 'content-type': 'application/json' } : {}) },
      ...(json !== undefined ? { body: JSON.stringify(json) } : {}),
    })
    return { status: res.status, body: (await res.json().catch(() => ({}))) as any }
  }

  it('lists them newest first and undoes a config change; a chat-only change says where to undo it', async () => {
    const { ctx } = chat(holder)
    await agentManageTool.execute({ action: 'create', name: 'Docs', scope: 'kept', role: 'Write docs.' }, ctx)
    await agentManageTool.execute({ action: 'create', name: 'Temp', role: 'Short-lived.' }, ctx)
    expect(holder.cfg.swarm.roles['Docs']).toBeTruthy()
    const list = await call('/api/manage/changes', ownerToken)
    expect(list.status).toBe(200)
    expect(list.body.map((c: { title: string }) => c.title)).toEqual(['Agent @Temp (this chat only) added', 'Agent @Docs added'])
    expect(list.body[0]).toMatchObject({ canUndo: false, scope: 'chat' })
    expect((await call(`/api/manage/changes/${list.body[0].id}/undo`, ownerToken, 'POST', {})).status).toBe(409)
    const done = await call(`/api/manage/changes/${list.body[1].id}/undo`, ownerToken, 'POST', {})
    expect(done.status).toBe(200)
    expect(holder.cfg.swarm.roles['Docs']).toBeUndefined()
    expect(done.body[1]).toMatchObject({ canUndo: false })
    expect(done.body[1].undoneAt).toBeTruthy()
  })

  it('refuses after a change by hand, and a guest can neither list nor undo', async () => {
    const { ctx } = chat(holder)
    await settingChangeTool.execute({ key: 'swarm.maxParallel', value: '1' }, ctx)
    const id = listChanges().at(-1)!.id
    holder.cfg = { ...holder.cfg, swarm: { ...holder.cfg.swarm, maxParallel: 2 } }
    const r = await call(`/api/manage/changes/${id}/undo`, ownerToken, 'POST', {})
    expect(r.status).toBe(409)
    expect(holder.cfg.swarm.maxParallel).toBe(2)
    const inv = await call('/api/admin/invites', ownerToken, 'POST', { preset: 'collaborator' })
    const g = (await call('/api/join', null, 'POST', { invite: inv.body.token, name: 'Visitor' })).body as { accessToken: string }
    expect((await call('/api/manage/changes', g.accessToken)).status).toBe(403)
    expect((await call(`/api/manage/changes/${id}/undo`, g.accessToken, 'POST', {})).status).toBe(403)
  })
})
