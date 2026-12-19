import { mkdtemp, rm } from 'node:fs/promises'
import { existsSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { DEFAULT_CONFIG } from '../src/config/config.js'
import { Engine } from '../src/core/engine.js'
import { createSession, CreateSessionInput } from '../src/core/session.js'
import type { EngineEvent } from '../src/core/types.js'
import type { AssistantTurn, Provider, ProviderEvent, ProviderRequest } from '../src/llm/provider.js'
import { McpHub } from '../src/mcp/hub.js'
import { AccessStore } from '../src/server/access.js'
import { VaraHost } from '../src/server/host.js'

class Scripted implements Provider {
  id = 'openai' as const
  requests: ProviderRequest[] = []
  constructor(private readonly script: AssistantTurn[]) {}
  async *chat(req: ProviderRequest): AsyncIterable<ProviderEvent> {
    this.requests.push(req)
    yield { type: 'done', result: this.script.shift() ?? { content: 'ok', toolCalls: [] } }
  }
}

let work: string
beforeAll(async () => {
  work = await mkdtemp(join(tmpdir(), 'vara-appr-'))
})
afterAll(async () => {
  await rm(work, { recursive: true, force: true })
})
const shell = (command: string): AssistantTurn => ({ content: '', toolCalls: [{ id: 'c1', name: 'shell', arguments: JSON.stringify({ command }) }] })

// Audit 2026-12-19 (spec §3.7, §7.4, §8 item 4): an unanswered approval waited forever; ask_user reached no
// gateway; a second answer was not told the first had won.
describe('approvals and questions that always arrive', () => {
  it('nobody answers: the approval is declined on its own after the timeout, recorded as such, and the command does not run', async () => {
    const s = createSession(CreateSessionInput.parse({ kind: 'task', mode: 'build', objective: 'make a marker file', cwd: work, auto: false }), DEFAULT_CONFIG)
    const events: EngineEvent[] = []
    const marker = join(work, 'ran.txt')
    const engine = new Engine({ session: s, provider: new Scripted([shell(`echo hi > ${JSON.stringify(marker)}`)]), interactive: true, shellApproval: () => 'all', approvalTimeoutMs: () => 80, onEvent: (e) => events.push(e) })
    const t0 = Date.now()
    await engine.run()
    const asked = events.find((e) => e.type === 'approval_request') as { request: { expiresAt?: string } }
    expect(asked.request.expiresAt).toBeTruthy()
    const resolved = events.find((e) => e.type === 'approval_resolved') as { approved: boolean; by?: string; expired?: boolean }
    expect(resolved).toMatchObject({ approved: false, by: 'timeout', expired: true })
    expect(Date.now() - t0).toBeLessThan(10_000)
    expect(existsSync(marker)).toBe(false)
    expect(s.pendingApprovals ?? []).toEqual([])
  })

  it('ask_user is an event of its own, kept on the session until the next message answers it', async () => {
    const s = createSession(CreateSessionInput.parse({ kind: 'task', mode: 'build', objective: 'set up the database', cwd: work, auto: false }), DEFAULT_CONFIG)
    const events: EngineEvent[] = []
    const ask: AssistantTurn = { content: '', toolCalls: [{ id: 'q', name: 'ask_user', arguments: JSON.stringify({ question: 'Postgres or SQLite?', options: ['Postgres', 'SQLite'] }) }] }
    await new Engine({ session: s, provider: new Scripted([ask]), onEvent: (e) => events.push(e) }).run()
    const q = events.find((e) => e.type === 'question') as { question: { id: string; text: string } }
    expect(q.question.text).toContain('Postgres or SQLite?')
    expect(s.pendingQuestion?.id).toBe(q.question.id)
    const engine = new Engine({ session: s, provider: new Scripted([]), onEvent: (e) => events.push(e) })
    engine.queueFollowUp('SQLite')
    await engine.run()
    expect(events.some((e) => e.type === 'question_answered' && e.id === q.question.id)).toBe(true)
    expect(s.pendingQuestion).toBeUndefined()
  })

  it('the first answer wins; a second one is told who decided', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'vara-appr-host-'))
    const provider = new Scripted([shell('echo two-devices')])
    const host = new VaraHost({
      config: () => ({ ...DEFAULT_CONFIG, agent: { ...DEFAULT_CONFIG.agent, shellApproval: 'all' } }),
      provider: () => provider,
      hub: new McpHub(),
      access: new AccessStore(join(dir, 'host')),
      cwd: dir,
      applyConfig: async (c) => c,
    })
    try {
      const created = await host.create({ kind: 'owner' }, { message: 'run echo two-devices', kind: 'task' } as never)
      if (!created.ok) throw new Error(created.error)
      const id = created.value.id
      let pending: Array<{ id: string }> = []
      await expect.poll(async () => {
        const v = await host.get({ kind: 'owner' }, id)
        pending = v.ok ? ((v.value as { pendingApprovals: Array<{ id: string }> }).pendingApprovals ?? []) : []
        return pending.length
      }, { timeout: 5000 }).toBe(1)
      const first = await host.resolveApproval({ kind: 'owner' }, id, pending[0]!.id, true, 'Redmi A5')
      expect(first.ok).toBe(true)
      const second = await host.resolveApproval({ kind: 'owner' }, id, pending[0]!.id, false, 'laptop')
      expect(second).toMatchObject({ ok: false, status: 409 })
      expect((second as { error: string }).error).toBe('already approved by Redmi A5')
      // let the approved command finish: on Windows a running child keeps its cwd locked
      await expect.poll(async () => {
        const v = await host.get({ kind: 'owner' }, id)
        return v.ok ? (v.value as { state: string }).state : 'gone'
      }, { timeout: 10_000 }).not.toBe('running')
    } finally {
      await host.closeAll()
      await rm(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 })
    }
  })
})
