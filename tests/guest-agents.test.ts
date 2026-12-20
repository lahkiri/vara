import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import type { Provider, ProviderEvent, ProviderRequest } from '../src/llm/provider.js'
import { DEFAULT_CONFIG } from '../src/config/config.js'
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
const ROLE = 'ROLE-TEXT-only-the-owner-wrote: check invoices against the Example Bank export'
const cfg = { ...DEFAULT_CONFIG, swarm: { ...DEFAULT_CONFIG.swarm, roles: { Ledger: { kind: 'explore' as const, instructions: ROLE, color: 'teal' as const, description: '' } } } }

beforeAll(async () => {
  dir = await mkdtemp(join(tmpdir(), 'vara-ga-'))
  work = await mkdtemp(join(tmpdir(), 'vara-gaw-'))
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

describe("a guest's session never gets the owner's kept agents", () => {
  it("the owner's prompt lists them (control)", async () => {
    const r = await firstRequest(ownerToken, 'owner-run-1')
    expect(r.system).toContain('@Ledger')
    expect(r.system).toContain(ROLE)
  })

  it("a guest's prompt and session view carry neither the agents nor their role text", async () => {
    const inv = await api('/api/admin/invites', ownerToken, { preset: 'collaborator' })
    expect(inv.status).toBe(200)
    const g = (await api('/api/join', null, { invite: inv.body.token, name: 'Visitor' })).body as { accessToken: string }
    const r = await firstRequest(g.accessToken, 'guest-run-1')
    expect(r.system).not.toContain(ROLE)
    expect(r.system).not.toContain('@Ledger')
    const list = await api('/api/sessions', g.accessToken)
    const id = (list.body as Array<{ id: string }>)[0]!.id
    const view = await api(`/api/sessions/${id}`, g.accessToken)
    expect(view.status).toBe(200)
    expect(view.body.agents).toEqual([])
    expect(JSON.stringify(view.body)).not.toContain(ROLE)
  })
})
