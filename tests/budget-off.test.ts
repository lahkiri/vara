import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import type { AssistantTurn, Provider, ProviderEvent, ProviderRequest } from '../src/llm/provider.js'
import { DEFAULT_CONFIG } from '../src/config/config.js'
import { AGENT_SETTINGS } from '../src/core/systeminfo.js'
import { buildStateNote } from '../src/core/prompt.js'

/**
 * Work budgets the person controls: a number, or 0 for no limit. They bound one run of work
 * (not the whole life of a session) and use the limits set now (not the ones a session was
 * created with).
 */

let workdir: string
let Engine: typeof import('../src/core/engine.js').Engine
let createSession: typeof import('../src/core/session.js').createSession
let CreateSessionInput: typeof import('../src/core/session.js').CreateSessionInput

class Script implements Provider {
  id = 'openai' as const
  requests: ProviderRequest[] = []
  constructor(private readonly turns: AssistantTurn[]) {}
  async *chat(req: ProviderRequest): AsyncIterable<ProviderEvent> {
    this.requests.push(req)
    const turn = this.turns.shift() ?? { content: 'done', toolCalls: [] }
    if (turn.content) yield { type: 'text', delta: turn.content }
    yield { type: 'done', result: turn }
  }
}

/** `n` harmless tool turns, then a verified completion. */
const work = (n: number): AssistantTurn[] => [
  ...Array.from({ length: n }, (_, i) => ({ content: `step ${i}`, toolCalls: [{ id: `r${i}`, name: 'write_file', arguments: JSON.stringify({ path: `f${i}.txt`, content: String(i) }) }] })),
  { content: 'done', toolCalls: [{ id: 'c', name: 'complete', arguments: JSON.stringify({ summary: 'done', verificationPlan: 'node exit 0', verifiedRequirements: ['1'] }) }] },
]

beforeAll(async () => {
  workdir = await mkdtemp(join(tmpdir(), 'vara-budget-'))
  const m = await import('../src/core/session.js')
  createSession = m.createSession
  CreateSessionInput = m.CreateSessionInput
  Engine = (await import('../src/core/engine.js')).Engine
})
afterAll(async () => {
  await rm(workdir, { recursive: true, force: true })
})

const session = () =>
  createSession(CreateSessionInput.parse({ kind: 'task', mode: 'build', objective: 'Do a small thing', acceptance: ['it runs'], cwd: workdir, verifyCommand: 'node -e "process.exit(0)"' }), DEFAULT_CONFIG)

describe('work budgets', () => {
  it('0 means no limit: a run with every limit off is not paused', async () => {
    const s = session()
    s.config.budget = { maxTurns: 0, maxDurationMs: 0, maxModelCalls: 0 }
    const p = new Script(work(6))
    await new Engine({ session: s, provider: p }).run()
    expect(s.stateReason ?? '').not.toMatch(/Budget exhausted/)
    expect(p.requests.length).toBeGreaterThan(3)
    expect(s.state).not.toBe('paused')
  })

  it('one limit off, another still on: the one that is on still stops the run', async () => {
    const s = session()
    s.config.budget = { maxTurns: 0, maxDurationMs: 0, maxModelCalls: 3 }
    await new Engine({ session: s, provider: new Script(work(10)) }).run()
    expect(s.state).toBe('paused')
    expect(s.stateReason).toMatch(/Budget exhausted: reached 3 model calls/)
  })

  it('a budget bounds one run: turns spent in earlier runs do not pause a new request at once', async () => {
    const s = session()
    s.usage.turns = 120
    s.usage.modelCalls = 400
    s.config.budget = { maxTurns: 6, maxDurationMs: 60 * 60_000, maxModelCalls: 300 }
    await new Engine({ session: s, provider: new Script(work(2)) }).run()
    expect(s.stateReason ?? '').not.toMatch(/Budget exhausted/)
    expect(s.state).toBe('completed')
    expect(s.usage.runStartTurns).toBe(120)
  })

  it('a run uses the limits set now, not the ones the session was created with', async () => {
    const s = session()
    s.config.budget = { maxTurns: 1, maxDurationMs: 60 * 60_000, maxModelCalls: 300 }
    const now = { maxTurns: 50, maxDurationMs: 60 * 60_000, maxModelCalls: 300 }
    await new Engine({ session: s, provider: new Script(work(3)), budgetFor: () => now }).run()
    expect(s.stateReason ?? '').not.toMatch(/Budget exhausted/)
    expect(s.config.budget).toEqual(now)
  })

  it('the state note counts this run and shows no fake ceiling when the limit is off', () => {
    const s = session()
    s.usage.turns = 30
    s.usage.runStartTurns = 28
    s.config.budget = { maxTurns: 60, maxDurationMs: 1, maxModelCalls: 1 }
    expect(buildStateNote(s)).toContain('turn 3/60 ·')
    s.config.budget.maxTurns = 0
    expect(buildStateNote(s)).toContain('turn 3 ·')
    expect(buildStateNote(s)).not.toContain('/0')
  })

  it('the agent cannot switch its own limits off', () => {
    const def = AGENT_SETTINGS['budgets.task.maxTurns']!
    expect(() => def.parse(0)).toThrow()
    expect(def.parse(30)).toBe(30)
  })
})
