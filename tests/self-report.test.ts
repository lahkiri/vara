import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { Browsers } from '../src/browser/chats.js'
import { DEFAULT_CONFIG, type VaraConfig } from '../src/config/config.js'
import { featureMap } from '../src/core/feature-map.js'
import type { Provider, ProviderEvent, ProviderRequest } from '../src/llm/provider.js'
import { McpHub } from '../src/mcp/hub.js'
import { AccessStore } from '../src/server/access.js'
import { FEATURES } from '../src/server/features.js'
import { VaraHost } from '../src/server/host.js'
import { newOwnerToken, startServer, type RunningServer } from '../src/server/http.js'
import { ALL_TOOLS } from '../src/tools/registry.js'

/** "What can you do?" is answered by the running program. What it says is compared here with what is really there. */
class Script implements Provider {
  id = 'openai' as const
  sent: ProviderRequest[] = []
  steps: Array<{ name: string; args: unknown } | string> = []
  async *chat(req: ProviderRequest): AsyncIterable<ProviderEvent> {
    this.sent.push(structuredClone({ ...req, signal: undefined }))
    const s = this.steps.shift() ?? 'ok'
    if (typeof s === 'string') yield { type: 'text', delta: s }
    yield { type: 'done', result: { content: typeof s === 'string' ? s : 'Looking.', toolCalls: typeof s === 'string' ? [] : [{ id: `c${this.sent.length}`, name: s.name, arguments: JSON.stringify(s.args) }] } }
  }
}
let end: (() => Promise<void>) | undefined
afterEach(() => end?.())

async function desk(patch: (c: VaraConfig) => VaraConfig = (c) => c) {
  const cwd = mkdtempSync(join(tmpdir(), 'vara-self-'))
  let cfg = patch(structuredClone(DEFAULT_CONFIG))
  const model = new Script()
  const host = new VaraHost({ config: () => cfg, provider: () => model, hub: new McpHub(), access: new AccessStore(join(cwd, '.a')), cwd, browsers: new Browsers(async () => { throw new Error('none here') }), applyConfig: async (c) => (cfg = c) })
  const token = newOwnerToken()
  const server: RunningServer = await startServer({ host, ownerToken: token, port: 0 })
  end = async () => (await server.close(), await host.closeAll())
  const call = async (method: string, path: string, body?: unknown) => (await fetch(`http://127.0.0.1:${server.port}${path}`, { method, headers: { authorization: `Bearer ${token}`, ...(body ? { 'content-type': 'application/json' } : {}) }, ...(body ? { body: JSON.stringify(body) } : {}) })).json() as Promise<any>
  const ask = async (message: string, extra: object = {}) => {
    const { id } = await call('POST', '/api/sessions', { message, ...extra })
    return id as string
  }
  const quiet = (id: string) => vi.waitFor(async () => { const v = await call('GET', `/api/sessions/${id}`); expect(['ready', 'completed', 'waiting_user']).toContain(v.state); expect(model.steps).toEqual([]); return v }, { timeout: 15_000, interval: 50 })
  return { call, ask, quiet, model, cfg: () => cfg }
}
const offered = (r: ProviderRequest): string[] => (r.tools ?? []).map((t) => (t as { function: { name: string } }).function.name)
const report = (r: ProviderRequest): any => JSON.parse(String(r.messages.filter((m) => m.role === 'tool').at(-1)!.content).replace(/^\[OK\] /, ''))

describe('the agent knows itself', () => {
  it('its tools are exactly those the model was sent, in a question and in work; the rest says why not', async () => {
    const d = await desk()
    for (const [text, extra] of [['what can you do?', {}], ['fix the login page', { kind: 'task', mode: 'build' }], ['plan the login page', { kind: 'task', mode: 'plan' }]] as const) {
      d.model.sent = []
      d.model.steps = [{ name: 'vara_system', args: { topic: 'self' } }, 'Said.']
      await d.quiet(await d.ask(text, extra))
      const seen = offered(d.model.sent[0]!)
      expect(seen, text).toContain('vara_system')
      expect(seen, text).toContain('browser')
      const me = report(d.model.sent[1]!)
      const now = me.tools.filter((t: any) => t.state === 'now').map((t: any) => t.name)
      expect(now.sort(), text).toEqual(seen.filter((n) => n !== 'find_tool' && n !== 'use_tool').sort())
      expect(me.tools.every((t: any) => t.state.length > 2)).toBe(true)
      expect(me.browser).toMatchObject({ have: true })
      expect(me.you.model).toMatchObject({ id: DEFAULT_CONFIG.provider.model })
      expect(me.attachments.limits.files).toBe('500 MB each, 20 a message')
    }
  })

  it('changes a setting only after a yes on a card that shows it, and sees the change at once', async () => {
    const d = await desk()
    d.model.steps = [{ name: 'find_tool', args: { query: 'setting' } }, { name: 'use_tool', args: { name: 'setting_change', arguments: { key: 'agent.browser', value: false } } }, { name: 'vara_system', args: { topic: 'self' } }, 'Off.']
    const id = await d.ask('turn your browser off', { kind: 'task', mode: 'build' })
    const card = await vi.waitFor(async () => { const c = (await d.call('GET', `/api/sessions/${id}`)).pendingApprovals?.[0]; expect(c).toBeTruthy(); return c }, { timeout: 15_000 })
    expect(`${card.title} ${card.detail}`).toMatch(/agent\.browser/)
    expect(d.cfg().agent.browserSet).toBeUndefined()
    await d.call('POST', `/api/sessions/${id}/approvals/${card.id}`, { approved: true })
    await d.quiet(id)
    expect(d.cfg().agent).toMatchObject({ browser: false, browserSet: true })
    const me = report(d.model.sent.at(-1)!)
    expect(me.browser.have).toBe(false)
    expect(me.tools.some((t: any) => t.name === 'browser')).toBe(false)
  })
})

describe('the map of features leaves nothing out', () => {
  const rows = featureMap({ ...DEFAULT_CONFIG, agent: { ...DEFAULT_CONFIG.agent, otherChats: 'all', desktop: true }, outside: { ...DEFAULT_CONFIG.outside, agents: { x: { command: 'x' } } } } as never, undefined)
  it('every tool belongs to a feature, or to the ordinary work every chat does', () => {
    const work = new Set(['tool_output', 'todo', 'ask_user', 'escalate', 'vara_system', 'undo_change', 'find_tool', 'use_tool', 'run_tests', 'package_check'])
    const known = new Set(rows.flatMap((r) => r.agentTools))
    expect(ALL_TOOLS.map((t) => t.name).filter((n) => !known.has(n) && !work.has(n))).toEqual([])
  })
  it('every switch an operator has is a feature the agent can name', () => {
    const text = rows.map((r) => `${r.feature} ${r.what}`).join(' ').toLowerCase()
    const said: Record<string, string> = { tunnel: 'link', folder: 'folder', subagents: 'helpers', outside: 'outside agents', goals: 'goal', expert: 'permissions', schedule: 'schedules', connectors: 'connectors' }
    for (const f of FEATURES) expect(text, f).toContain(said[f] ?? f.replace(/s$/, ''))
  })
})
