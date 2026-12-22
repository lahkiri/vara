import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import type { AssistantTurn, Provider, ProviderEvent, ProviderRequest } from '../src/llm/provider.js'
import { writeFile } from 'node:fs/promises'
import { DEFAULT_CONFIG, loadConfig, type VaraConfig } from '../src/config/config.js'
import { configFile } from '../src/config/paths.js'
import { agentsBlock, allAgents, mentioned, validAgentName, type AgentDef } from '../src/core/agents.js'
import { Engine } from '../src/core/engine.js'
import { createSession, CreateSessionInput } from '../src/core/session.js'
import { makeSystemPort } from '../src/core/systeminfo.js'
import { McpHub } from '../src/mcp/hub.js'
import { agentManageTool } from '../src/tools/system-tools.js'
import { toolsFor } from '../src/tools/registry.js'
import type { ToolContext } from '../src/tools/types.js'

const AUDIT: AgentDef = { kind: 'explore', instructions: 'You are AUDIT. List every changed file and what changed, with file:line. Change nothing.', color: 'blue', description: 'Logs all changes' }

class Scripted implements Provider {
  id = 'openai' as const
  requests: ProviderRequest[] = []
  constructor(private readonly script: AssistantTurn[]) {}
  async *chat(req: ProviderRequest): AsyncIterable<ProviderEvent> {
    this.requests.push(req)
    yield { type: 'done', result: this.script.shift() ?? { content: 'done', toolCalls: [] } }
  }
}

let work: string
beforeAll(async () => {
  work = await mkdtemp(join(tmpdir(), 'vara-agents-'))
})
afterAll(async () => {
  await rm(work, { recursive: true, force: true })
})

const session = (objective = 'x', auto = false) => createSession(CreateSessionInput.parse({ kind: 'task', mode: 'build', objective, cwd: work, auto }), DEFAULT_CONFIG)

describe('custom agents: names, @mentions and what the main agent is told', () => {
  it('a name is a letter then letters, digits, - or _, and never a built-in role', () => {
    for (const ok of ['Audit', 'qa-bot', 'Docs_2']) expect(validAgentName(ok), ok).toBe(true)
    for (const bad of ['', '2fast', 'a b', 'reviewer', 'Researcher', 'x'.repeat(25), '../x']) expect(validAgentName(bad), bad).toBe(false)
  })

  it('@Name finds known agents in any case; an e-mail or an unknown name is not a mention', () => {
    expect(mentioned('@audit what changed? also @Docs', ['Audit', 'Docs'])).toEqual(['Audit', 'Docs'])
    expect(mentioned('(@AUDIT) please', ['Audit'])).toEqual(['Audit'])
    expect(mentioned('mail me@audit.com or @nobody', ['Audit'])).toEqual([])
    expect(mentioned('@Auditor', ['Audit'])).toEqual([])
  })

  it('older configs keep working: a role without colour or description gets purple and none', async () => {
    await writeFile(configFile, JSON.stringify({ ...DEFAULT_CONFIG, swarm: { ...DEFAULT_CONFIG.swarm, roles: { Old: { kind: 'work', instructions: 'do it' } } } }), 'utf8')
    const c = await loadConfig()
    expect(c.swarm.roles['Old']).toEqual({ kind: 'work', instructions: 'do it', color: 'purple', description: '' })
  })

  it("lists kept and this chat's agents with colour and power, and says how @Name calls them", () => {
    const all = allAgents({ Audit: AUDIT }, { Scout: { ...AUDIT, color: 'green', description: 'Finds TODOs' }, Audit: { ...AUDIT, color: 'red' } })
    expect(all['Audit']!.color).toBe('blue')
    const block = agentsBlock(all)
    expect(block).toContain('- @Audit (blue, reads only): Logs all changes')
    expect(block).toContain('- @Scout (green, reads only, this chat only): Finds TODOs')
    expect(block).toMatch(/When the user writes @Name/)
    expect(agentsBlock({})).toBe('')
  })
})

describe('the engine: "@Audit …" goes to the Audit agent', () => {
  it('a short @mention is not small talk, the prompt lists the agent, and its role reaches the sub-agent', async () => {
    const s = session('@Audit what changed?', true)
    const provider = new Scripted([
      { content: '', toolCalls: [{ id: 'd', name: 'delegate', arguments: JSON.stringify({ tasks: [{ title: 'audit', prompt: 'List the changes in this folder and report them.', role: 'Audit' }] }) }] },
      { content: 'No changes found.', toolCalls: [] },
      { content: 'Audit reports: no changes.', toolCalls: [] },
    ])
    const cfg = { ...DEFAULT_CONFIG, swarm: { ...DEFAULT_CONFIG.swarm, roles: { Audit: AUDIT } } }
    await new Engine({ session: s, provider, swarm: () => cfg.swarm }).run()
    expect(s.intent).toBe('question')
    expect(provider.requests[0]!.system).toContain('# Your agents')
    expect(provider.requests[0]!.system).toContain('@Audit (blue')
    const child = provider.requests[1]!
    expect(JSON.stringify(child.messages)).toContain('You are AUDIT.')
  })

  it("a chat's own agent runs like a kept one", async () => {
    const s = session('x')
    s.config.agents = { Scout: { ...AUDIT, instructions: 'You are SCOUT. Find TODO comments.', color: 'green', description: 'Finds TODOs' } }
    const provider = new Scripted([
      { content: '', toolCalls: [{ id: 'd', name: 'delegate', arguments: JSON.stringify({ tasks: [{ title: 'scout', prompt: 'Find the TODO comments in this folder.', role: 'Scout' }] }) }] },
      { content: 'none', toolCalls: [] },
      { content: 'done', toolCalls: [] },
    ])
    await new Engine({ session: s, provider, forceIntent: 'question' }).run()
    expect(provider.requests[0]!.system).toContain('@Scout (green, reads only, this chat only)')
    expect(JSON.stringify(provider.requests[1]!.messages)).toContain('You are SCOUT.')
  })
})

describe('agent_manage: the agent makes agents, with approval', () => {
  const setup = () => {
    const s = session()
    let cfg: VaraConfig = { ...DEFAULT_CONFIG }
    const port = makeSystemPort({ session: s, config: () => cfg, apply: async (n) => void (cfg = n), hub: new McpHub(), version: 't', secretNames: async () => [], keyState: async () => 'none', listSessions: async () => [], loadSession: async () => null })
    const asked: Array<{ title: string; detail: string }> = []
    const ctx = (yes: boolean): ToolContext => ({ cwd: work, mode: 'build', sessionId: s.id, scope: `session:${s.id}`, env: {}, allowPublish: false, admin: { system: port } as never, approve: async (q) => (asked.push({ title: q.title, detail: q.detail ?? '' }), { approved: yes }) })
    return { s, cfg: () => cfg, ctx, asked }
  }

  it('creates an agent for this chat only, showing exactly what it will be', async () => {
    const { s, cfg, ctx, asked } = setup()
    const r = await agentManageTool.execute({ action: 'create', name: '@Audit', role: AUDIT.instructions, color: 'blue', description: 'Logs all changes' }, ctx(true))
    expect(r.ok).toBe(true)
    expect(asked[0]!.title).toBe('Create agent @Audit (for this chat only)')
    expect(asked[0]!.detail).toContain('blue · reads only')
    expect(s.config.agents?.['Audit']).toEqual(AUDIT)
    expect(cfg().swarm.roles).toEqual({})
  })

  it('a kept agent goes into the config; a declined one is not made', async () => {
    const { cfg, ctx } = setup()
    expect((await agentManageTool.execute({ action: 'create', name: 'Docs', scope: 'kept', role: 'Write docs.' }, ctx(false))).ok).toBe(false)
    expect(cfg().swarm.roles['Docs']).toBeUndefined()
    expect((await agentManageTool.execute({ action: 'create', name: 'Docs', scope: 'kept', role: 'Write docs.', canChangeFiles: true }, ctx(true))).ok).toBe(true)
    expect(cfg().swarm.roles['Docs']).toEqual({ kind: 'work', instructions: 'Write docs.', color: 'purple', description: '' })
    expect((await agentManageTool.execute({ action: 'delete', name: 'docs', scope: 'kept' }, ctx(true))).ok).toBe(true)
    expect(cfg().swarm.roles['Docs']).toBeUndefined()
  })

  it('refuses built-in names, empty roles, secrets, and a chat agent that would shadow a kept one', async () => {
    const { cfg, ctx } = setup()
    expect((await agentManageTool.execute({ action: 'create', name: 'reviewer', role: 'x' }, ctx(true))).ok).toBe(false)
    expect((await agentManageTool.execute({ action: 'create', name: 'Empty', role: ' ' }, ctx(true))).ok).toBe(false)
    const secret = await agentManageTool.execute({ action: 'create', name: 'Leak', role: 'use the key sk-live-ABCDEFGHIJKLMNOPQRSTUV123456' }, ctx(true))
    expect(secret.ok).toBe(false)
    expect(secret.output).toMatch(/secret/)
    await agentManageTool.execute({ action: 'create', name: 'Audit', scope: 'kept', role: 'x' }, ctx(true))
    expect(cfg().swarm.roles['Audit']).toBeTruthy()
    expect((await agentManageTool.execute({ action: 'create', name: 'audit', role: 'y' }, ctx(true))).ok).toBe(false)
  })

  it('is offered only where the agent may manage VARA, in work turns', () => {
    const names = (t: ReturnType<typeof toolsFor>) => t.map((x) => x.name)
    expect(names(toolsFor('task', 'build', { canManage: true }))).toContain('agent_manage')
    expect(names(toolsFor('task', 'build', { canManage: false }))).not.toContain('agent_manage')
    expect(names(toolsFor('question', 'build', { canManage: true }))).not.toContain('agent_manage')
  })
})
