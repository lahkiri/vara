import React from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import type { Provider, ProviderEvent } from '../src/llm/provider.js'
import { DEFAULT_CONFIG, type VaraConfig } from '../src/config/config.js'
import { ensureProviders } from '../src/config/providers.js'
import { McpHub } from '../src/mcp/hub.js'
import { AccessStore } from '../src/server/access.js'
import { VaraHost } from '../src/server/host.js'
import { Manager } from '../src/server/manage.js'
import { newOwnerToken, startServer, type RunningServer } from '../src/server/http.js'
import { AgentChips, MyAgentsPanel, withAgentTags } from '../ui/src/components/MyAgents'
import type { AgentChip } from '../ui/src/types'

class Echo implements Provider {
  readonly name = 'echo'
  readonly model = 'echo-1'
  async *chat(): AsyncIterable<ProviderEvent> {
    yield { type: 'done', result: { content: 'hi', toolCalls: [] } }
  }
}

describe('web: your agents (Settings, the session view)', () => {
  let dir: string
  let work: string
  let config: VaraConfig
  let host: VaraHost
  let server: RunningServer
  let base: string
  const ownerToken = newOwnerToken()

  beforeAll(async () => {
    dir = await mkdtemp(join(tmpdir(), 'vara-agweb-'))
    work = await mkdtemp(join(tmpdir(), 'vara-agweb-work-'))
    config = ensureProviders({ ...DEFAULT_CONFIG })
    const manager = new Manager({
      config: () => config,
      apply: async (next) => void (config = next),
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
    host = new VaraHost({ config: () => config, provider: () => new Echo(), hub: new McpHub(), access: new AccessStore(join(dir, 'host')), cwd: work })
    server = await startServer({ host, manager, ownerToken, port: 0, limits: { failures: 10_000, joins: 10_000 } })
    base = `http://127.0.0.1:${server.port}`
  })
  afterAll(async () => {
    await host.closeAll()
    await server.close()
    await rm(dir, { recursive: true, force: true })
    await rm(work, { recursive: true, force: true })
  })

  const call = async (path: string, token: string | null, method = 'GET', json?: unknown) => {
    const res = await fetch(base + path, {
      method,
      headers: { ...(token ? { authorization: `Bearer ${token}` } : {}), ...(json !== undefined ? { 'content-type': 'application/json' } : {}) },
      ...(json !== undefined ? { body: JSON.stringify(json) } : {}),
    })
    return { status: res.status, body: (await res.json().catch(() => ({}))) as any }
  }

  it('the owner creates, edits and deletes a kept agent; it is written to swarm.roles', async () => {
    const made = await call('/api/manage/agents/Audit', ownerToken, 'PUT', { color: 'blue', description: 'Logs every change', instructions: 'List every file changed and why.', kind: 'explore' })
    expect(made.status).toBe(200)
    expect(made.body).toEqual([{ name: 'Audit', kind: 'explore', instructions: 'List every file changed and why.', color: 'blue', description: 'Logs every change' }])
    expect(config.swarm.roles['Audit']).toMatchObject({ color: 'blue', kind: 'explore' })
    // Same name in another case replaces it (one agent per name, as @ matching ignores case).
    const edited = await call('/api/manage/agents/audit', ownerToken, 'PUT', { color: 'green', instructions: 'Log changes.', kind: 'work' })
    expect(edited.body).toHaveLength(1)
    expect(edited.body[0]).toMatchObject({ name: 'audit', color: 'green', kind: 'work' })
    expect((await call('/api/manage/agents', ownerToken)).body).toHaveLength(1)
    expect((await call('/api/manage/agents/audit', ownerToken, 'DELETE')).body).toEqual([])
    expect((await call('/api/manage/agents/audit', ownerToken, 'DELETE')).status).toBe(404)
  })

  it('refuses what the agent tool refuses: bad names, built-in roles, colours, empty roles, secrets', async () => {
    const put = (name: string, body: Record<string, unknown>) => call(`/api/manage/agents/${encodeURIComponent(name)}`, ownerToken, 'PUT', { instructions: 'do x', color: 'blue', ...body })
    expect((await put('9lives', {})).status).toBe(400)
    expect((await put('reviewer', {})).status).toBe(400)
    expect((await put('مدقق', {})).status).toBe(400)
    expect((await put('Ok', { color: 'chartreuse' })).status).toBe(400)
    expect((await put('Ok', { instructions: '   ' })).status).toBe(400)
    expect((await put('Ok', { instructions: 'x'.repeat(1001) })).status).toBe(400)
    const secret = await put('Ok', { instructions: 'use key sk-ant-api03-abcdefghijklmnopqrstuvwxyz0123456789ABCDEFGHIJ' })
    expect(secret.status).toBe(400)
    expect(secret.body.error).toMatch(/secret/)
    expect(Object.keys(config.swarm.roles).filter((n) => n === 'Ok')).toEqual([])
  })

  it('a guest cannot list or change agents', async () => {
    const inv = await call('/api/admin/invites', ownerToken, 'POST', { preset: 'collaborator' })
    const g = (await call('/api/join', null, 'POST', { invite: inv.body.token, name: 'Visitor' })).body as { accessToken: string }
    expect((await call('/api/manage/agents', g.accessToken)).status).toBe(403)
    expect((await call('/api/manage/agents/Spy', g.accessToken, 'PUT', { instructions: 'x', color: 'red' })).status).toBe(403)
    expect(config.swarm.roles['Spy']).toBeUndefined()
  })

  it("the session view lists the agents with names and colours, never their instructions", async () => {
    await call('/api/manage/agents/Audit', ownerToken, 'PUT', { color: 'blue', description: 'Logs every change', instructions: 'SECRET-ROLE-TEXT', kind: 'explore' })
    const s = await call('/api/sessions', ownerToken, 'POST', { message: 'hello' })
    const view = await call(`/api/sessions/${s.body.id}`, ownerToken)
    expect(view.body.agents).toContainEqual({ name: 'Audit', color: 'blue', description: 'Logs every change', kind: 'explore', scope: 'kept' })
    expect(JSON.stringify(view.body)).not.toContain('SECRET-ROLE-TEXT')
  })
})

const chips: AgentChip[] = [
  { name: 'Audit', color: 'blue', description: 'Logs every change', kind: 'explore', scope: 'kept' },
  { name: 'Scribe', color: 'pink', description: 'Notes', kind: 'work', scope: 'chat' },
]

describe('web: @Name tags in the agent colour', () => {
  it('tags known agents only, in their own spelling and colour; e-mails and unknown names stay text', () => {
    const html = renderToStaticMarkup(<p>{withAgentTags('@audit check this, ask a@b.com and @Nobody; then @Scribe.', chips)}</p>)
    expect(html).toContain('<span class="agent-tag" data-c="blue" dir="ltr">@Audit</span>')
    expect(html).toContain('<span class="agent-tag" data-c="pink" dir="ltr">@Scribe</span>.')
    expect(html).toContain('a@b.com')
    expect(html).toContain('@Nobody')
    expect(html.match(/agent-tag/g)).toHaveLength(2)
  })

  it('text with no agents is returned as is', () => {
    expect(withAgentTags('hello @Audit', [])).toBe('hello @Audit')
    expect(withAgentTags('no mention', chips)).toBe('no mention')
  })

  it('Settings lists kept agents with their tag and what they may do; the panel lists chat-only ones as such', () => {
    const html = renderToStaticMarkup(<MyAgentsPanel rows={[{ name: 'Audit', color: 'blue', description: 'Logs every change', instructions: 'x', kind: 'explore' }]} set={() => {}} />)
    expect(html).toContain('Your agents')
    expect(html).toContain('data-c="blue"')
    expect(html).toContain('reads only')
    expect(html).toContain('New agent')
    const panel = renderToStaticMarkup(<AgentChips agents={chips} />)
    expect(panel).toContain('Notes (this chat only)')
    expect(renderToStaticMarkup(<AgentChips agents={[]} />)).toBe('')
  })
})
