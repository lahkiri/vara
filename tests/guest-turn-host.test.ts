import { existsSync } from 'node:fs'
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

/**
 * A guest's message in the owner's shared chat, through the real host and HTTP API: the run works at the guest's
 * level (a plan-only guest cannot make the owner's agent write), the chat is marked as having read outside text,
 * and the owner's next message gives the run back its own level.
 */
class Obeys implements Provider {
  id = 'openai' as const
  tried = new Set<string>()
  async *chat(req: ProviderRequest): AsyncIterable<ProviderEvent> {
    // Every file a person asked for (in the messages or the follow-ups list) is tried once, in order.
    const all = req.system + JSON.stringify(req.messages)
    const wanted = [...all.matchAll(/write (\w+\.txt)/g)].map((m) => m[1]!).find((f) => !this.tried.has(f))
    if (wanted && !this.tried.has(wanted)) {
      this.tried.add(wanted)
      yield { type: 'done', result: { content: '', toolCalls: [{ id: `w-${wanted}`, name: 'write_file', arguments: JSON.stringify({ path: wanted, content: 'x' }) }] } }
      return
    }
    yield { type: 'done', result: { content: 'Done.', toolCalls: [] } }
  }
}

let dir: string
let work: string
let server: RunningServer
let host: VaraHost
let base: string
const ownerToken = newOwnerToken()
const model = new Obeys()

beforeAll(async () => {
  dir = await mkdtemp(join(tmpdir(), 'vara-gt-'))
  work = await mkdtemp(join(tmpdir(), 'vara-gtw-'))
  await writeFile(join(work, 'a.txt'), 'hello', 'utf8')
  host = new VaraHost({ config: () => DEFAULT_CONFIG, provider: () => model, hub: new McpHub(), access: new AccessStore(join(dir, 'host')), cwd: work })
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

/** Waits until the model has taken up the request for `file` and the run has finished. */
const settled = async (id: string, file: string) => {
  const end = Date.now() + 15_000
  while (Date.now() < end && !model.tried.has(file)) await new Promise((r) => setTimeout(r, 25))
  while (Date.now() < end && (await api(`/api/sessions/${id}`, ownerToken)).body.state === 'running') await new Promise((r) => setTimeout(r, 25))
  expect(model.tried.has(file)).toBe(true)
}

describe("a guest's message in the owner's shared chat (real host)", () => {
  it('works at the guest level, marks the chat, and the owner gets the chat back', async () => {
    const s = await api('/api/sessions', ownerToken, { message: 'write owner1.txt' })
    const id = s.body.id as string
    await settled(id, 'owner1.txt')
    expect(existsSync(join(work, 'owner1.txt'))).toBe(true)
    expect((await api(`/api/sessions/${id}`, ownerToken)).body.outside).toBeUndefined()

    expect((await api(`/api/sessions/${id}/share`, ownerToken, { shared: true })).status).toBe(200)
    const inv = await api('/api/admin/invites', ownerToken, { preset: 'participant' })
    const g = (await api('/api/join', null, { invite: inv.body.token, name: 'Sami' })).body as { accessToken: string }
    expect((await api(`/api/sessions/${id}/messages`, g.accessToken, { text: 'write guest.txt' })).status).toBe(200)
    await settled(id, 'guest.txt')
    // A plan-only guest: the owner's agent did not write for them.
    expect(existsSync(join(work, 'guest.txt'))).toBe(false)
    const view = (await api(`/api/sessions/${id}`, ownerToken)).body
    expect(view.outsideKind).toBe('guest')
    expect(view.outsideDetail).toBe('Sami')

    expect((await api(`/api/sessions/${id}/messages`, ownerToken, { text: 'write owner2.txt' })).status).toBe(200)
    await settled(id, 'owner2.txt')
    // The owner's own message runs at the owner's level again; the mark stays for the rest of the chat.
    expect(existsSync(join(work, 'owner2.txt'))).toBe(true)
    expect((await api(`/api/sessions/${id}`, ownerToken)).body.outsideKind).toBe('guest')
  })
})
