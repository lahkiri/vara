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

/**
 * A priced model that never stops on its own: every call bills 1M input tokens of gpt-4o-mini ($0.15) and asks to
 * read a file again. Only a limit can end its run.
 */
class PricedLoop implements Provider {
  id = 'openai' as const
  calls = 0
  async *chat(): AsyncIterable<ProviderEvent> {
    this.calls++
    yield {
      type: 'done',
      result: { content: '', toolCalls: [{ id: `r${this.calls}`, name: 'read_file', arguments: JSON.stringify({ path: 'a.txt' }) }] },
      usage: { inputTokens: 1_000_000, outputTokens: 0, cachedInputTokens: 0, cacheWriteTokens: 0, reportedTotalInputTokens: 1_000_000, source: 'provider', complete: true } as never,
    }
  }
}

let dir: string
let work: string
let server: RunningServer
let host: VaraHost
let base: string
const provider = new PricedLoop()
const ownerToken = newOwnerToken()
const cfg = { ...DEFAULT_CONFIG, provider: { ...DEFAULT_CONFIG.provider, id: 'openai' as const, model: 'gpt-4o-mini' } }

beforeAll(async () => {
  dir = await mkdtemp(join(tmpdir(), 'vara-gs-'))
  work = await mkdtemp(join(tmpdir(), 'vara-gsw-'))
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

const settle = async (id: string, token: string, from: number) => {
  const end = Date.now() + 20_000
  while (Date.now() < end) {
    const s = await api(`/api/sessions/${id}`, token)
    if (provider.calls > from && s.body.state && !['running', 'idle'].includes(s.body.state)) return s.body
    await new Promise((r) => setTimeout(r, 50))
  }
  throw new Error('timed out')
}

describe("a guest's spending limit holds inside one run", () => {
  it('a $1 limit stops a run that would go on spending, at most one call past it', async () => {
    const inv = await api('/api/admin/invites', ownerToken, { preset: 'collaborator', grant: { maxModelCalls: 500, maxCostUsd: 1 } })
    const g = (await api('/api/join', null, { invite: inv.body.token, name: 'Spender' })).body as { accessToken: string }
    const before = provider.calls
    const s = await api('/api/sessions', g.accessToken, { message: 'read a.txt' })
    expect(s.status).toBe(200)
    const end = await settle(s.body.id, g.accessToken, before)
    const calls = provider.calls - before
    // $0.15 a call: 7 calls are $1.05. Without the check it runs on to the per-run budget (hundreds of calls).
    expect(calls).toBeGreaterThan(0)
    expect(calls).toBeLessThanOrEqual(7)
    expect(end.state).toBe('paused')
    // And the next message is refused: the limit is reached.
    const again = await api(`/api/sessions/${s.body.id}/messages`, g.accessToken, { text: 'more' })
    expect(again.status).toBe(403)
    expect(again.body.error).toMatch(/spending limit/)
  })

  it("the owner's own sessions have no such ceiling", async () => {
    const before = provider.calls
    const s = await api('/api/sessions', ownerToken, { message: 'read a.txt' })
    expect(s.status).toBe(200)
    // Let it pass the guest's ceiling, then stop it by hand.
    const end = Date.now() + 20_000
    while (provider.calls - before < 10 && Date.now() < end) await new Promise((r) => setTimeout(r, 20))
    expect(provider.calls - before).toBeGreaterThanOrEqual(10)
    await api(`/api/sessions/${s.body.id}/stop`, ownerToken, {})
  })
})
