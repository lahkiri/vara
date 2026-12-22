import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import type { Provider, ProviderEvent, ProviderRequest } from '../src/llm/provider.js'
import { DEFAULT_CONFIG } from '../src/config/config.js'
import { writeNotes } from '../src/core/memory.js'
import { trustProject } from '../src/security/project-trust.js'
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
const cfg = { ...DEFAULT_CONFIG, memory: { ...DEFAULT_CONFIG.memory, enabled: true, agentWrites: 'auto' as const } }
const OWNER_NOTE = 'Owner banks with Example Bank and lives in Oran'
const PROJECT_NOTE = 'Release branch is called ship-it'

beforeAll(async () => {
  dir = await mkdtemp(join(tmpdir(), 'vara-gm-'))
  work = await mkdtemp(join(tmpdir(), 'vara-gmw-'))
  await writeFile(join(work, 'a.txt'), 'hello', 'utf8')
  writeNotes('user', work, [OWNER_NOTE])
  writeNotes('project', work, [PROJECT_NOTE])
  // The owner trusted this folder (its .vara/memory.md is the repository's file: security/project-trust.ts).
  trustProject(work)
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

describe("a guest's session never sees the owner's memory", () => {
  it("the owner's own session gets the notes and the memory tool (the feature works)", async () => {
    const r = await firstRequest(ownerToken, 'owner-run-1')
    expect(r.system).toContain(OWNER_NOTE)
    expect(r.system).toContain(PROJECT_NOTE)
    expect(r.tools).toContain('"memory"')
  })

  it('a shared session gets no memory either, from the turn after it is shared (guests write and watch there)', async () => {
    const s = await api('/api/sessions', ownerToken, { message: 'Fix the typo in a.txt (owner-before-share)' })
    const id = s.body.id as string
    const end = Date.now() + 15_000
    const seen = (tag: string) => provider.seen.find((r) => r.messages.includes(tag))
    while (!seen('owner-before-share') && Date.now() < end) await new Promise((r) => setTimeout(r, 25))
    expect(seen('owner-before-share')!.system).toContain(OWNER_NOTE)
    while (Date.now() < end && (await api(`/api/sessions/${id}`, ownerToken)).body.state === 'running') await new Promise((r) => setTimeout(r, 25))
    expect((await api(`/api/sessions/${id}/share`, ownerToken, { shared: true })).status).toBe(200)
    expect((await api(`/api/sessions/${id}/messages`, ownerToken, { text: 'And the next one (owner-after-share)' })).status).toBe(200)
    while (!seen('owner-after-share') && Date.now() < end) await new Promise((r) => setTimeout(r, 25))
    const after = seen('owner-after-share')!
    expect(after.system).not.toContain(OWNER_NOTE)
    expect(after.system).not.toContain(PROJECT_NOTE)
    expect(after.tools).not.toContain('"memory"')
  })

  it("a guest's prompt carries no memory notes and the guest gets no memory tool", async () => {
    const inv = await api('/api/admin/invites', ownerToken, { preset: 'collaborator' })
    expect(inv.status).toBe(200)
    const g = (await api('/api/join', null, { invite: inv.body.token, name: 'Visitor' })).body as { accessToken: string }
    const r = await firstRequest(g.accessToken, 'guest-run-1')
    expect(r.system).not.toContain(OWNER_NOTE)
    expect(r.system).not.toContain(PROJECT_NOTE)
    expect(r.system).not.toContain('# Memory')
    expect(r.tools).not.toContain('"memory"')
  })
})
