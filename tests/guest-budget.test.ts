import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import type { Provider, ProviderEvent } from '../src/llm/provider.js'
import { DEFAULT_CONFIG } from '../src/config/config.js'
import { McpHub } from '../src/mcp/hub.js'
import { AccessStore } from '../src/server/access.js'
import { VaraHost } from '../src/server/host.js'
import { newOwnerToken, startServer, type RunningServer } from '../src/server/http.js'

/** A model that never stops on its own: every answer asks to read a file again. It gives no prices. */
class Looping implements Provider {
  id = 'openai' as const
  calls = 0
  /** When set, the model answers in plain text (and stops) on its next call. */
  answer = false
  async *chat(): AsyncIterable<ProviderEvent> {
    this.calls++
    if (this.answer) return void (yield { type: 'done', result: { content: 'done', toolCalls: [] } })
    yield { type: 'done', result: { content: '', toolCalls: [{ id: `r${this.calls}`, name: 'read_file', arguments: JSON.stringify({ path: 'a.txt' }) }] } }
  }
}

let dir: string
let work: string
let server: RunningServer
let host: VaraHost
let base: string
const provider = new Looping()
const ownerToken = newOwnerToken()
const cfg = { ...DEFAULT_CONFIG, provider: { ...DEFAULT_CONFIG.provider, model: 'owner-model' } }

beforeAll(async () => {
  dir = await mkdtemp(join(tmpdir(), 'vara-gb-'))
  work = await mkdtemp(join(tmpdir(), 'vara-gbw-'))
  await writeFile(join(work, 'a.txt'), 'hello', 'utf8')
  host = new VaraHost({ config: () => cfg, provider: () => provider, hub: new McpHub(), access: new AccessStore(join(dir, 'host')), cwd: work })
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

const guest = async (grant: Record<string, unknown>, name: string) => {
  const inv = await api('/api/admin/invites', ownerToken, { preset: 'collaborator', grant })
  const j = await api('/api/join', null, { invite: inv.body.token, name })
  return j.body as { accessToken: string }
}

const settle = async (id: string, token: string, from: number) => {
  const end = Date.now() + 20_000
  while (Date.now() < end) {
    const s = await api(`/api/sessions/${id}`, token)
    if (provider.calls > from && s.body.state && !["running", "idle"].includes(s.body.state)) return s.body
    await new Promise((r) => setTimeout(r, 50))
  }
  throw new Error('timed out')
}

describe('guest caps hold inside one run, and a spending limit is never skipped', () => {
  it('a guest with 3 model calls cannot spend more in one message, however long the model keeps going', async () => {
    const g = await guest({ maxModelCalls: 3 }, 'Loop')
    const before = provider.calls
    const s = await api('/api/sessions', g.accessToken, { message: 'read a.txt' })
    expect(s.status).toBe(200)
    await settle(s.body.id, g.accessToken, before)
    expect(provider.calls - before).toBeLessThanOrEqual(3)
    expect(provider.calls - before).toBeGreaterThan(0)
    // And the next message is refused: the cap is used up.
    const again = await api(`/api/sessions/${s.body.id}/messages`, g.accessToken, { text: 'more' })
    expect(again.status).toBe(403)
  })

  it('a spending limit with a model that gives no prices stops the guest after the first run instead of never', async () => {
    const g = await guest({ maxModelCalls: 50, maxCostUsd: 0.5 }, 'Price')
    provider.answer = true
    const before = provider.calls
    const s = await api('/api/sessions', g.accessToken, { message: 'hello' })
    expect(s.status).toBe(200)
    await settle(s.body.id, g.accessToken, before)
    expect(provider.calls - before).toBe(1)
    // One call ran with no price: the $0.50 limit cannot be checked any more, so it refuses (it used to allow forever).
    const second = await api('/api/sessions', g.accessToken, { message: 'another' })
    expect(second.status).toBe(403)
    expect(second.body.error).toMatch(/cannot be checked/)
    const reply = await api(`/api/sessions/${s.body.id}/messages`, g.accessToken, { text: 'more' })
    expect(reply.status).toBe(403)
    provider.answer = false
  })
})
