import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { DEFAULT_CONFIG } from '../src/config/config.js'
import { Engine } from '../src/core/engine.js'
import { createSession, CreateSessionInput } from '../src/core/session.js'
import type { AssistantTurn, Provider, ProviderEvent, ProviderRequest } from '../src/llm/provider.js'
import { offerTools, toolsFor } from '../src/tools/registry.js'
import { openShelf, searchShelf } from '../src/tools/shelf.js'
import type { Tool } from '../src/tools/types.js'

type Def = { function: { name: string; description: string } }
const names = (d: Array<Record<string, unknown>>): string[] => (d as unknown as Def[]).map((x) => x.function.name)

let work: string
beforeAll(async () => {
  work = await mkdtemp(join(tmpdir(), 'vara-shelf-'))
})
afterAll(async () => {
  await rm(work, { recursive: true, force: true })
})

const mcpTool = (name: string, run: (a: unknown) => string = () => 'ok', size = 20): Tool<never> =>
  ({ name, description: `Does ${name.replaceAll('_', ' ')}. ${'x'.repeat(size)}`, schema: undefined, jsonSchema: { type: 'object', properties: { id: { type: 'string' } } }, readonly: true, mcp: true, execute: async (a: unknown) => ({ ok: true, output: run(a) }) }) as unknown as Tool<never>

describe('what is sent to the model', () => {
  it('is every tool with its whole description: the guidance written for a tool reaches the model', () => {
    const { definitions } = offerTools('build', 'task', { hasSkills: true, canManage: true })
    const all = new Map(toolsFor('task', 'build', { hasSkills: true, canManage: true }).map((t) => [t.name, t.description]))
    for (const d of definitions as unknown as Def[]) if (all.has(d.function.name)) expect(d.function.description, d.function.name).toBe(all.get(d.function.name))
  })

  it('leaves the tools that change VARA itself on the shelf, and nothing else', () => {
    const set = { hasSkills: true, canManage: true }
    const { definitions, shelf } = offerTools('build', 'task', set)
    const sent = names(definitions)
    expect(shelf.map((t) => t.name).sort()).toEqual(['agent_manage', 'connector_manage', 'mcp_manage', 'mode_manage', 'model_use', 'skill_delete', 'skill_toggle', 'skill_write'])
    // A real model asked to set a limit did not look on the shelf: it went through VARA's own program with the shell.
    expect(sent).toEqual(expect.arrayContaining(['setting_change', 'undo_change']))
    expect(sent).toContain('find_tool')
    expect(sent).toContain('use_tool')
    expect([...sent.filter((n) => n !== 'find_tool' && n !== 'use_tool'), ...shelf.map((t) => t.name)].sort()).toEqual(toolsFor('task', 'build', set).map((t) => t.name).sort())
    // A run with nothing on the shelf gets neither.
    expect(names(offerTools('build', 'task', {}).definitions)).not.toContain('use_tool')
  })

  it('keeps a few MCP tools in the request and moves many of them to the shelf', () => {
    const few = Array.from({ length: 4 }, (_, i) => mcpTool(`mcp__git__t${i}`))
    expect(names(offerTools('build', 'task', { extra: few }).definitions)).toContain('mcp__git__t3')
    const many = Array.from({ length: 60 }, (_, i) => mcpTool(`mcp__git__t${i}`, undefined, 200))
    const { definitions, shelf } = offerTools('build', 'task', { extra: many })
    expect(names(definitions)).not.toContain('mcp__git__t3')
    expect(shelf).toHaveLength(60)
  })
})

it('a few words find the tool', () => {
  const shelf = [{ name: 'mcp__github__create_issue', description: 'Open a new issue in a repository' }, { name: 'mcp__github__list_pull_requests', description: 'List pull requests' }, { name: 'mode_manage', description: 'Create, edit or delete a custom mode' }]
  expect(searchShelf(shelf, 'open an issue on github')[0]).toBe('mcp__github__create_issue')
  expect(searchShelf(shelf, 'custom mode')[0]).toBe('mode_manage')
  expect(searchShelf(shelf, 'mode_manage')).toEqual(['mode_manage'])
  expect(searchShelf(shelf, 'weather')).toEqual([])
})

it('opens a call whichever way the model wrote the arguments', () => {
  const c = (args: unknown) => ({ id: '1', name: 'use_tool', arguments: JSON.stringify(args) })
  expect(openShelf(c({ name: 'mode_manage', arguments: { action: 'delete' } }))).toEqual({ id: '1', name: 'mode_manage', arguments: '{"action":"delete"}' })
  expect(openShelf(c({ name: 'mode_manage', arguments: '{"action":"delete"}' })).arguments).toBe('{"action":"delete"}')
  expect(openShelf(c({ arguments: {} })).name).toBe('use_tool')
  expect(openShelf({ id: '1', name: 'use_tool', arguments: '{"na' }).name).toBe('use_tool')
  expect(openShelf(c({ name: 'use_tool', arguments: {} })).name).toBe('use_tool')
})

describe('a tool from the shelf, in a session', () => {
  class Scripted implements Provider {
    id = 'openai' as const
    requests: ProviderRequest[] = []
    constructor(private readonly script: AssistantTurn[]) {}
    async *chat(req: ProviderRequest): AsyncIterable<ProviderEvent> {
      this.requests.push({ ...req, messages: [...req.messages] })
      yield { type: 'done', result: this.script.shift() ?? { content: '', toolCalls: [{ id: 'z', name: 'ask_user', arguments: '{"question":"what next, please?"}' }] } }
    }
  }

  it('is found, runs as itself, and never changes what is sent before the conversation', async () => {
    const ran: unknown[] = []
    const many = Array.from({ length: 60 }, (_, i) => mcpTool(`mcp__shop__order_${i}`, (a) => (ran.push(a), `order ${i}`), 200))
    const session = createSession(CreateSessionInput.parse({ kind: 'task', mode: 'build', objective: 'look at order 7', cwd: work, auto: false }), DEFAULT_CONFIG)
    const provider = new Scripted([
      { content: '', toolCalls: [{ id: 'a', name: 'find_tool', arguments: '{"query":"mcp__shop__order_7"}' }] },
      { content: '', toolCalls: [{ id: 'b', name: 'use_tool', arguments: '{"name":"mcp__shop__order_7","arguments":{"id":"7"}}' }] },
    ])
    const events: string[] = []
    await new Engine({ session, provider, extraTools: () => many, onEvent: (e) => e.type === 'tool_start' && events.push(e.name) }).run()
    expect(ran).toEqual([{ id: '7' }])
    expect(events.slice(0, 2)).toEqual(['find_tool', 'mcp__shop__order_7'])
    const results = session.transcript.filter((m) => m.role === 'tool')
    expect(results[0]!.content).toContain('"name":"mcp__shop__order_7"')
    expect(results[1]!.content).toContain('order 7')
    // Text from an MCP server is outside text, however the tool was reached.
    expect(session.taint?.kind).toBe('mcp')
    expect(JSON.stringify(provider.requests[1]!.tools)).toBe(JSON.stringify(provider.requests[0]!.tools))
    expect(provider.requests[1]!.system).toBe(provider.requests[0]!.system)
  })
})
