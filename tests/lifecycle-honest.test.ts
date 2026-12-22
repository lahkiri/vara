import { mkdtemp, readFile, rm } from 'node:fs/promises'
import { existsSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import { DEFAULT_CONFIG } from '../src/config/config.js'
import { Engine } from '../src/core/engine.js'
import { createSession, CreateSessionInput } from '../src/core/session.js'
import { loadSession, saveSession } from '../src/core/store.js'
import type { EngineEvent } from '../src/core/types.js'
import type { AssistantTurn, Provider, ProviderEvent, ProviderRequest } from '../src/llm/provider.js'

class Scripted implements Provider {
  id = 'openai' as const
  requests: ProviderRequest[] = []
  constructor(private readonly script: AssistantTurn[], private readonly before?: (n: number) => void) {}
  async *chat(req: ProviderRequest): AsyncIterable<ProviderEvent> {
    this.requests.push(req)
    this.before?.(this.requests.length)
    yield { type: 'done', result: this.script.shift() ?? { content: 'ok', toolCalls: [] } }
  }
}

let work: string
beforeAll(async () => {
  work = await mkdtemp(join(tmpdir(), 'vara-life-'))
})
afterAll(async () => {
  await rm(work, { recursive: true, force: true })
})
const task = (objective: string) => createSession(CreateSessionInput.parse({ kind: 'task', mode: 'build', objective, cwd: work, auto: false }), DEFAULT_CONFIG)
const write = (id: string, path: string) => ({ id, name: 'write_file', arguments: JSON.stringify({ path, content: 'x' }) })

// Audit 2026-12-19 (spec §4.2, §8 item 8): pause did not stop the rest of the turn's tools; an ended session
// came back silently on a new message; a message queued during a run was lost if the process died.
describe('an honest lifecycle', () => {
  it('pause stops the remaining steps of the turn: later writes do not happen', async () => {
    const s = task('write three files')
    let engine: Engine
    const events: EngineEvent[] = []
    const provider = new Scripted([{ content: '', toolCalls: [write('a', 'one.txt'), write('b', 'two.txt'), write('c', 'three.txt')] }])
    engine = new Engine({
      session: s,
      provider,
      onEvent: (e) => {
        events.push(e)
        // The user presses pause as the first write finishes.
        if (e.type === 'tool_end' && e.id === 'a') engine.stop()
      },
    })
    await engine.run()
    expect(existsSync(join(work, 'one.txt'))).toBe(true)
    expect(existsSync(join(work, 'two.txt'))).toBe(false)
    expect(existsSync(join(work, 'three.txt'))).toBe(false)
    const skipped = events.filter((e) => e.type === 'tool_end' && !e.ok && e.output.includes('paused'))
    expect(skipped.map((e) => (e as { id: string }).id)).toEqual(['b', 'c'])
    expect(s.state).toBe('paused')
  })

  it('a message to a completed session reopens it visibly, with the limits of the new run', async () => {
    const s = task('say hi')
    s.state = 'completed'
    s.transcript.push({ role: 'user', content: 'say hi', at: new Date().toISOString() }, { role: 'assistant', content: 'hi', at: new Date().toISOString() })
    const events: EngineEvent[] = []
    const engine = new Engine({ session: s, provider: new Scripted([]), onEvent: (e) => events.push(e) })
    engine.queueFollowUp('now say bye')
    await engine.run()
    const reopened = events.find((e) => e.type === 'reopened') as { from: string; limits: string } | undefined
    expect(reopened?.from).toBe('completed')
    expect(reopened?.limits).toMatch(/turns/)
    const running = events.find((e) => e.type === 'state' && e.state === 'running') as { reason?: string }
    expect(running.reason).toMatch(/^Reopened after it was completed/)
  })

  it('a message queued during a run is saved at once, and delivered by the next run after a crash', async () => {
    const s = task('long job')
    await saveSession(s)
    const engine = new Engine({ session: s, provider: new Scripted([]) })
    engine.queueFollowUp('also update the README')
    // The process dies here: nothing else is saved. A new process loads the session from disk.
    // (The save itself starts at once; a busy disk may take a while to finish it.)
    await vi.waitFor(async () => expect(await readFile(join(process.env.VARA_HOME!, 'sessions', s.id, 'state.json'), 'utf8')).toContain('also update the README'), { timeout: 5000 })
    const back = (await loadSession(s.id))!
    const provider = new Scripted([])
    await new Engine({ session: back, provider }).run()
    expect(JSON.stringify(provider.requests[0]!.messages)).toContain('also update the README')
    expect(back.followUps.find((f) => f.text === 'also update the README')?.queued).toBeUndefined()
  })
})
