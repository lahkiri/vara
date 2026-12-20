import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import type { Provider, ProviderEvent, ProviderRequest } from '../src/llm/provider.js'
import { DEFAULT_CONFIG } from '../src/config/config.js'
import { createSession, CreateSessionInput } from '../src/core/session.js'
import { makeSystemPort } from '../src/core/systeminfo.js'
import { settingChangeTool } from '../src/tools/system-tools.js'
import type { ToolContext } from '../src/tools/types.js'
import type { VaraConfig } from '../src/config/config.js'
import { McpHub } from '../src/mcp/hub.js'
import { AccessStore } from '../src/server/access.js'
import { VaraHost } from '../src/server/host.js'
import { newOwnerToken, startServer, type RunningServer } from '../src/server/http.js'

/** Remembers what each first request carried (prompt and tool names), then finishes at once. */
class Recorder implements Provider {
  id = 'openai' as const
  seen: Array<{ system: string; tools: string; messages: string }> = []
  async *chat(req: ProviderRequest): AsyncIterable<ProviderEvent> {
    this.seen.push({ system: req.system, tools: JSON.stringify(req.tools), messages: JSON.stringify(req.messages) })
    yield { type: 'done', result: { content: 'Done.', toolCalls: [] } }
  }
}

let dir: string
let work: string
let server: RunningServer
let host: VaraHost
let base: string
const provider = new Recorder()
const ownerToken = newOwnerToken()
const STANDING = 'Answer in Gulf Arabic and call yourself Najm (standing-marker-7)'
const cfg = { ...DEFAULT_CONFIG, agent: { ...DEFAULT_CONFIG.agent, instructions: STANDING } }

beforeAll(async () => {
  dir = await mkdtemp(join(tmpdir(), 'vara-si-'))
  work = await mkdtemp(join(tmpdir(), 'vara-siw-'))
  await writeFile(join(work, 'a.txt'), 'hello', 'utf8')
  host = new VaraHost({ config: () => cfg as never, provider: () => provider, hub: new McpHub(), access: new AccessStore(join(dir, 'host')), cwd: work })
  server = await startServer({ host, ownerToken, port: 0, limits: { failures: 10_000, joins: 10_000 } })
  base = `http://127.0.0.1:${server.port}`
})

afterAll(async () => {
  await host.closeAll()
  await server.close()
  await rm(dir, { recursive: true, force: true })
  await rm(work, { recursive: true, force: true })
})

const api = async (path: string, token: string | null, json?: unknown) => {
  const res = await fetch(base + path, {
    method: json !== undefined ? 'POST' : 'GET',
    headers: { ...(token ? { authorization: `Bearer ${token}` } : {}), ...(json !== undefined ? { 'content-type': 'application/json' } : {}) },
    ...(json !== undefined ? { body: JSON.stringify(json) } : {}),
  })
  return { status: res.status, body: (await res.json().catch(() => ({}))) as any }
}

/** Start a session as `token` and return the first request the model received for it (found by its own words). */
const firstRequest = async (token: string, tag: string) => {
  const s = await api('/api/sessions', token, { message: `Fix the typo in a.txt (${tag})` })
  expect(s.status).toBe(200)
  const end = Date.now() + 15_000
  const mine = () => provider.seen.find((r) => r.messages.includes(tag))
  while (!mine() && Date.now() < end) await new Promise((r) => setTimeout(r, 25))
  expect(mine()).toBeTruthy()
  return mine()!
}

describe('standing instructions about the agent (agent.instructions)', () => {
  it("reach the owner's own chat, with the rule that they never widen permissions", async () => {
    const r = await firstRequest(ownerToken, 'owner-run-1')
    expect(r.system).toContain('# Standing instructions from the owner (about you)')
    expect(r.system).toContain(STANDING)
    expect(r.system).toContain('never override safety, permissions, approvals or checks')
  })

  it("never reach a guest's session", async () => {
    const inv = await api('/api/admin/invites', ownerToken, { preset: 'collaborator' })
    const g = (await api('/api/join', null, { invite: inv.body.token, name: 'Visitor' })).body as { accessToken: string }
    const r = await firstRequest(g.accessToken, 'guest-run-1')
    expect(r.system).not.toContain(STANDING)
  })

  it('the agent changes them only with approval of the exact text, and never to hold a secret', async () => {
    let c: VaraConfig = { ...DEFAULT_CONFIG }
    const s = createSession(CreateSessionInput.parse({ kind: 'task', mode: 'build', objective: 'x', cwd: work, auto: false }), DEFAULT_CONFIG)
    const port = makeSystemPort({ session: s, config: () => c, apply: async (n) => void (c = n), hub: new McpHub(), version: 't', secretNames: async () => [], keyState: async () => 'none', listSessions: async () => [], loadSession: async () => null })
    const asked: string[] = []
    const ctx = (yes: boolean): ToolContext => ({ cwd: work, mode: 'build', sessionId: s.id, scope: `session:${s.id}`, env: {}, allowPublish: false, admin: { system: port } as never, approve: async (q) => (asked.push(q.title), { approved: yes }) })
    expect((await settingChangeTool.execute({ key: 'agent.instructions', value: 'Be brief.' }, ctx(false))).ok).toBe(false)
    expect(c.agent.instructions).toBe('')
    expect((await settingChangeTool.execute({ key: 'agent.instructions', value: 'Be brief.' }, ctx(true))).ok).toBe(true)
    expect(asked.at(-1)).toBe('Set agent.instructions = "Be brief."')
    expect(c.agent.instructions).toBe('Be brief.')
    const bad = await settingChangeTool.execute({ key: 'agent.instructions', value: 'use sk-ant-api03-abcdefghijklmnopqrstuvwxyz0123456789ABCDEFGHIJ' }, ctx(true))
    expect(bad.ok).toBe(false)
    expect(c.agent.instructions).toBe('Be brief.')
    expect((await settingChangeTool.execute({ key: 'agent.instructions', value: 'x'.repeat(2001) }, ctx(true))).ok).toBe(false)
  })
})
