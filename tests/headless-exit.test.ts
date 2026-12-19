import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { DEFAULT_CONFIG } from '../src/config/config.js'
import { createSession, CreateSessionInput } from '../src/core/session.js'
import { loadSession, saveSession } from '../src/core/store.js'
import { driveHeadless, EXIT, exitCodeFor } from '../src/headless.js'
import type { AssistantTurn, Provider, ProviderEvent, ProviderRequest } from '../src/llm/provider.js'
import { McpHub } from '../src/mcp/hub.js'

class Scripted implements Provider {
  id = 'openai' as const
  requests: ProviderRequest[] = []
  constructor(private readonly script: AssistantTurn[]) {}
  async *chat(req: ProviderRequest): AsyncIterable<ProviderEvent> {
    this.requests.push(req)
    yield { type: 'done', result: this.script.shift() ?? { content: 'ok', toolCalls: [] } }
  }
}

let home: string
let work: string
const oldHome = process.env.VARA_HOME
beforeAll(async () => {
  home = await mkdtemp(join(tmpdir(), 'vara-hx-home-'))
  work = await mkdtemp(join(tmpdir(), 'vara-hx-work-'))
  process.env.VARA_HOME = home
})
afterAll(async () => {
  if (oldHome === undefined) delete process.env.VARA_HOME
  else process.env.VARA_HOME = oldHome
  await rm(home, { recursive: true, force: true })
  await rm(work, { recursive: true, force: true })
})

// Audit 2026-12-19 item 25: `vara run` always exited 0, and there was no way to continue a session without the TUI.
describe('headless exit codes', () => {
  it('say how a run ended', () => {
    expect(exitCodeFor('completed')).toBe(EXIT.done)
    expect(exitCodeFor('ready')).toBe(EXIT.done)
    expect(exitCodeFor('failed')).toBe(EXIT.failed)
    expect(exitCodeFor('waiting_user')).toBe(EXIT.needsYou)
    expect(exitCodeFor('paused')).toBe(EXIT.stopped)
    expect(exitCodeFor('interrupted')).toBe(EXIT.stopped)
    expect(exitCodeFor('running')).toBe(EXIT.failed)
    expect(new Set(Object.values(EXIT)).size).toBe(4)
  })

  it('a run that ends on a question exits "needs you", and a follow-up continues the same saved session', async () => {
    const s = createSession(CreateSessionInput.parse({ kind: 'task', mode: 'build', objective: 'Rename the helper in util.ts', cwd: work, auto: false }), DEFAULT_CONFIG)
    await saveSession(s)
    const ask: AssistantTurn = { content: '', toolCalls: [{ id: 'q1', name: 'ask_user', arguments: JSON.stringify({ question: 'Which helper?' }) }] }
    const provider = new Scripted([ask])
    let out = ''
    const first = await driveHeadless({ session: s, config: DEFAULT_CONFIG, provider, hub: new McpHub(), out: (t) => (out += t), err: () => {} })
    expect(first.state).toBe('waiting_user')
    expect(exitCodeFor(first.state)).toBe(EXIT.needsYou)

    // `vara send <id> "…"`: load from disk and continue headless.
    const saved = (await loadSession(s.id))!
    const provider2 = new Scripted([ask])
    await driveHeadless({ session: saved, config: DEFAULT_CONFIG, provider: provider2, hub: new McpHub(), message: 'the one called fmt', out: () => {}, err: () => {} })
    const sent = JSON.stringify(provider2.requests[0]!.messages)
    expect(sent).toContain('the one called fmt')
    expect(sent).toContain('Rename the helper')
  }, 30_000)
})
