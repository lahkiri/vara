import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { DEFAULT_CONFIG } from '../src/config/config.js'
import { Engine } from '../src/core/engine.js'
import { createSession, CreateSessionInput } from '../src/core/session.js'
import { DEFAULT_SWARM, MAX_SWARM_PARALLEL, MAX_SWARM_TASKS } from '../src/core/swarm.js'
import type { AssistantTurn, Provider, ProviderEvent, ProviderRequest } from '../src/llm/provider.js'

/**
 * The largest team the owner may set, at work: every agent reads a file, runs a real command and reports. It is what
 * the ceilings in core/swarm.ts stand on; raise them only with a run of this at the new size.
 */
let work: string
beforeAll(async () => {
  work = await mkdtemp(join(tmpdir(), 'vara-load-'))
  for (let i = 0; i < MAX_SWARM_TASKS; i++) await writeFile(join(work, `part${i}.txt`), `part ${i}\n`.repeat(400))
})
afterAll(async () => {
  await rm(work, { recursive: true, force: true })
})

class Team implements Provider {
  id = 'openai' as const
  now = 0
  most = 0
  /** The merged report as the main agent received it. */
  heard = ''
  constructor(private readonly tasks: unknown[]) {}
  async *chat(req: ProviderRequest): AsyncIterable<ProviderEvent> {
    const me = /you are (t\d+)\)/.exec(req.messages.map((m) => m.content).join('\n'))?.[1]
    let turn: AssistantTurn
    if (!me) {
      this.heard ||= req.messages.find((m) => m.role === 'tool' && m.content.includes('Swarm result:'))?.content ?? ''
      const reported = req.messages.some((m) => m.role === 'tool' && m.content.includes('Swarm result:'))
      turn = reported ? { content: 'ok', toolCalls: [{ id: 'z', name: 'ask_user', arguments: JSON.stringify({ question: 'what next, please?' }) }] } : { content: '', toolCalls: [{ id: 'd', name: 'delegate', arguments: JSON.stringify({ tasks: this.tasks }) }] }
    } else {
      this.now++
      this.most = Math.max(this.most, this.now)
      await new Promise((r) => setTimeout(r, 25)) // the provider thinks
      this.now--
      const step = req.messages.filter((m) => m.role === 'tool').length
      const n = Number(me.slice(1)) - 1
      turn =
        step === 0
          ? { content: '', toolCalls: [{ id: `r${n}`, name: 'read_file', arguments: JSON.stringify({ path: `part${n}.txt` }) }] }
          : step === 1
            ? { content: '', toolCalls: [{ id: `s${n}`, name: 'grep', arguments: JSON.stringify({ pattern: `part ${n}`, path: '.' }) }] }
            : { content: `FOUND in part ${n}. ${'detail '.repeat(2_000)}`, toolCalls: [] }
    }
    if (turn.content) yield { type: 'text', delta: turn.content }
    yield { type: 'done', result: turn }
  }
}

describe('a team of the largest size', () => {
  it('finishes, never exceeds the owner\'s number at once, and its report still fits the conversation', async () => {
    const tasks = Array.from({ length: MAX_SWARM_TASKS }, (_, i) => ({ title: `look at part ${i}`, prompt: `read part${i}.txt and say what is in it` }))
    const provider = new Team(tasks)
    const session = createSession(CreateSessionInput.parse({ kind: 'task', mode: 'plan', objective: 'look at every part', cwd: work, auto: false }), DEFAULT_CONFIG)
    const before = process.memoryUsage().rss
    const from = Date.now()
    await new Engine({ session, provider, swarm: () => ({ ...DEFAULT_SWARM, maxTasks: MAX_SWARM_TASKS, maxParallel: MAX_SWARM_PARALLEL, maxModelCalls: 1_000 }) }).run()
    const merged = provider.heard
    expect(merged).toMatch(new RegExp(`Swarm result: ${MAX_SWARM_TASKS} done, 0 failed, 0 skipped`))
    expect(provider.most).toBeLessThanOrEqual(MAX_SWARM_PARALLEL)
    expect(provider.most).toBeGreaterThan(MAX_SWARM_PARALLEL / 2)
    expect(merged.length).toBeLessThan(50_000)
    for (let i = 0; i < MAX_SWARM_TASKS; i++) expect(merged).toContain(`FOUND in part ${i}.`)
    const grown = (process.memoryUsage().rss - before) / 1_048_576
    if (process.env['VARA_BENCH']) console.log(`${MAX_SWARM_TASKS} agents, ${MAX_SWARM_PARALLEL} at once: ${Date.now() - from} ms, ${grown.toFixed(0)} MB more`)
    expect(grown).toBeLessThan(600)
  }, 60_000)
})
