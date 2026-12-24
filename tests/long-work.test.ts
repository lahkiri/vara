import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { DEFAULT_CONFIG, withoutOldDefaults, type VaraConfig } from '../src/config/config.js'
import { Engine } from '../src/core/engine.js'
import { createSession, CreateSessionInput } from '../src/core/session.js'
import type { Session } from '../src/core/types.js'
import type { AssistantTurn, Provider, ProviderEvent, ProviderRequest } from '../src/llm/provider.js'
import { readFileTool } from '../src/tools/fs-tools.js'
import type { ToolContext } from '../src/tools/types.js'

/**
 * Long work, as real models do it. In a benchmark of real bugs VARA read the same lines up to eight times and stopped
 * without writing anything: it shortened what it had read on every turn, cut reads short without saying so, and gave up
 * at the first dropped connection. These tests hold what was changed.
 */
type Step = AssistantTurn | { throws: string; after?: string } | { error: string }
class Script implements Provider {
  id = 'openai' as const
  requests: ProviderRequest[] = []
  constructor(private steps: Step[]) {}
  async *chat(req: ProviderRequest): AsyncIterable<ProviderEvent> {
    this.requests.push(structuredClone({ ...req, signal: undefined }) as ProviderRequest)
    const s = this.steps.shift() ?? { content: '', toolCalls: [{ id: 'end', name: 'ask_user', arguments: '{"question":"next?"}' }] }
    if ('throws' in s) {
      if (s.after) yield { type: 'text', delta: s.after }
      throw new Error(s.throws)
    }
    if ('error' in s) {
      yield { type: 'error', message: s.error }
      return
    }
    yield { type: 'done', result: s }
  }
}
let dir: string
beforeAll(async () => void (dir = await mkdtemp(join(tmpdir(), 'vara-long-'))))
afterAll(async () => void (await rm(dir, { recursive: true, force: true })))
const session = (model = 'somebody/new-model-1'): Session => {
  const s = createSession(CreateSessionInput.parse({ objective: 'Fix the total', cwd: dir, kind: 'task' }), DEFAULT_CONFIG)
  s.config.model = model
  s.transcript.push({ role: 'user', content: 'Fix the total', at: 't' })
  return s
}
const call = (id: string, name: string, args: unknown): AssistantTurn => ({ content: '', toolCalls: [{ id, name, arguments: JSON.stringify(args) }] })
const seen = (r: ProviderRequest): string => JSON.stringify(r.messages)

describe('what was read stays read', () => {
  it('sends every earlier request again unchanged, over many long reads: nothing is shortened on the way', async () => {
    for (let i = 0; i < 14; i++) await writeFile(join(dir, `f${i}.ts`), Array.from({ length: 160 }, (_, n) => `const line_${i}_${n} = ${n} // ${'x'.repeat(30)}`).join('\n'))
    const p = new Script(Array.from({ length: 14 }, (_, i) => call(`r${i}`, 'read_file', { path: `f${i}.ts`, offset: 1, limit: 160 })))
    await new Engine({ session: session(), provider: p }).run()
    expect(p.requests.length).toBe(15)
    for (let i = 1; i < p.requests.length; i++) {
      const before = p.requests[i - 1]!.messages
      // The exact beginning of the next request: that is what a provider's cache needs.
      expect(JSON.stringify(p.requests[i]!.messages.slice(0, before.length)), `request ${i}`).toBe(JSON.stringify(before))
    }
    expect(seen(p.requests.at(-1)!)).toContain('line_0_159')
  })

  it('when it must shorten, does it once and far, not a little on every turn', async () => {
    const s = session()
    const p = new Script(Array.from({ length: 60 }, (_, i) => call(`r${i}`, 'read_file', { path: `f${i % 14}.ts`, offset: 1, limit: 160 })))
    s.config.budget = { maxTurns: 0, maxDurationMs: 0, maxModelCalls: 0 }
    await new Engine({ session: s, provider: p }).run()
    let broken = 0
    for (let i = 1; i < p.requests.length; i++) {
      const a = p.requests[i - 1]!.messages
      if (JSON.stringify(p.requests[i]!.messages.slice(0, a.length)) !== JSON.stringify(a)) broken++
    }
    expect(broken).toBeGreaterThan(0)
    expect(broken).toBeLessThanOrEqual(3)
  })
})

describe('read_file says what it really shows', () => {
  const read = (args: { path: string; offset?: number; limit?: number }) => readFileTool.execute(args, { cwd: dir, mode: 'build', sessionId: 's', scope: 's', env: {} } as unknown as ToolContext)
  it('gives a long range whole', async () => {
    await writeFile(join(dir, 'engine.ts'), Array.from({ length: 1600 }, (_, n) => `  line ${n + 1} ${'y'.repeat(40)}`).join('\n'))
    const r = await read({ path: 'engine.ts', offset: 500, limit: 360 })
    expect(r.output).toContain('showing lines 500-859')
    expect(r.output).toContain('line 859 ')
    expect(r.output).not.toContain('truncated')
  })
  it('stops at a whole line when there is too much, and says where to go on', async () => {
    const r = await read({ path: 'engine.ts', offset: 1, limit: 1600 })
    const [, last] = /showing lines 1-(\d+)\]/.exec(r.output)!
    expect(Number(last)).toBeGreaterThan(700)
    expect(r.output).toContain(`line ${last} `)
    expect(r.output).toContain(`read on with offset=${Number(last) + 1}`)
  })
})

describe('a dropped connection is not the end of the work', () => {
  const run = async (steps: Step[]) => {
    const s = session()
    const p = new Script(steps)
    await new Engine({ session: s, provider: p, reconnectMs: 1 }).run()
    return { s, p }
  }
  it('sends the same request again', async () => {
    for (const lost of ['terminated', 'fetch failed', 'read ECONNRESET', 'Model error 504: unexpected error. error code: 504']) {
      const { s, p } = await run([{ throws: lost }, call('a', 'list_dir', { path: '.' })])
      expect(p.requests.length, lost).toBe(3)
      expect(seen(p.requests[1]!)).toBe(seen(p.requests[0]!))
      expect(s.state).toBe('waiting_user')
    }
  })
  it('keeps what the person has already read, and asks the model to go on from there', async () => {
    const { p } = await run([{ throws: 'terminated', after: 'The cause is in tax.ts' }, call('a', 'list_dir', { path: '.' })])
    expect(seen(p.requests[1]!)).toContain('The cause is in tax.ts')
    expect(seen(p.requests[1]!)).toContain('Go on from there')
  })
  it('gives up after three tries, and at once when the provider refuses', async () => {
    const { s, p } = await run(Array.from({ length: 9 }, () => ({ throws: 'terminated' })))
    expect(p.requests.length).toBe(4)
    expect(s.state).toBe('paused')
    const no = await run([{ error: 'HTTP 401 — invalid key' }])
    expect(no.p.requests.length).toBe(1)
    expect(no.s.state).toBe('paused')
  })
  it('learns a smaller window from a refusal and stays under it', async () => {
    const s = session()
    for (let i = 0; i < 40; i++) {
      s.transcript.push({ role: 'assistant', content: '', toolCalls: [{ id: `t${i}`, name: 'read_file', arguments: '{}' }], at: 't' })
      s.transcript.push({ role: 'tool', content: `[OK] ${'z'.repeat(8_000)}`, toolCallId: `t${i}`, toolName: 'read_file', at: 't' })
    }
    const p = new Script([{ error: "This model's maximum context length is 32768 tokens. However, you requested 81234 tokens" }, call('a', 'list_dir', { path: '.' })])
    await new Engine({ session: s, provider: p, reconnectMs: 1 }).run()
    expect(s.state).toBe('waiting_user')
    for (const r of p.requests.slice(1)) expect(r.messages.reduce((n, m) => n + m.content.length, 0) / 4).toBeLessThan(32_768)
  })
})

describe('a chat that grew too long for the model goes on', () => {
  /** A provider with a real window that counts two characters a token (Arabic, Chinese), and says it in its own words. */
  class Small extends Script {
    refused = 0
    constructor(steps: Step[], private window: number, private usage = false) { super(steps) }
    async *chat(req: ProviderRequest): AsyncIterable<ProviderEvent> {
      const weight = Math.ceil((JSON.stringify(req.messages).length + req.system.length + JSON.stringify(req.tools).length) / 2)
      if (weight > this.window) {
        this.refused++
        yield { type: 'error', message: 'Model error 400 (upstream_error): Prompt exceeds max length' }
        return
      }
      for await (const e of super.chat(req)) yield e.type === 'done' && this.usage ? { ...e, usage: { inputTokens: weight, outputTokens: 5, cachedInputTokens: null, cacheWriteTokens: null, reasoningTokens: null, source: 'provider' } as never } : e
    }
  }
  /** What building a site leaves behind: whole files inside the calls that wrote them. */
  const written = (files: number): Session => {
    const s = session()
    for (let i = 0; i < files; i++) {
      s.transcript.push({ role: 'assistant', content: '', toolCalls: [{ id: `w${i}`, name: 'write_file', arguments: JSON.stringify({ path: `page${i}.html`, content: 'سطر '.repeat(2_000) }) }], at: 't' })
      s.transcript.push({ role: 'tool', content: '[OK] written', toolCallId: `w${i}`, toolName: 'write_file', at: 't' })
    }
    return s
  }
  it('after "Prompt exceeds max length", also when the weight is in files it wrote', async () => {
    const s = written(40)
    const p = new Small([call('a', 'list_dir', { path: '.' })], 100_000)
    await new Engine({ session: s, provider: p, reconnectMs: 1 }).run()
    expect(p.refused).toBeGreaterThan(0)
    expect(s.state).toBe('waiting_user')
    // Nothing was lost from the chat itself, and every call still is an object with its path.
    const calls = p.requests.at(-1)!.messages.flatMap((m) => m.toolCalls ?? [])
    expect(calls.length).toBeGreaterThan(30)
    for (const c of calls) expect(typeof JSON.parse(c.arguments)).toBe('object')
    expect(s.transcript.filter((m) => m.toolCalls?.[0]?.arguments.length! > 5_000).length).toBe(40)
  })
  it('and once it knows what a request really weighs, it is not refused at all', async () => {
    const s = written(3)
    const steps = Array.from({ length: 40 }, (_, i) => call(`n${i}`, 'write_file', { path: `n${i}.md`, content: 'كلمة '.repeat(1_500) }))
    const p = new Small(steps, 126_000, true)
    s.config.budget = { maxTurns: 0, maxDurationMs: 0, maxModelCalls: 0 }
    s.config.permissions = 'bypass'
    await new Engine({ session: s, provider: p, reconnectMs: 1 }).run()
    expect(p.requests.length).toBeGreaterThan(40)
    expect(s.tokenScale).toBeGreaterThan(1.5)
    expect(p.refused).toBe(0)
  })
})

describe('better defaults reach people who have VARA already', () => {
  it('moves values that are exactly the old defaults, and nothing a person chose', () => {
    const old: VaraConfig = { ...DEFAULT_CONFIG, context: { ...DEFAULT_CONFIG.context, toolOutputChars: 6000 }, budgets: { ...DEFAULT_CONFIG.budgets, task: { maxTurns: 60, maxDurationMs: 3_600_000, maxModelCalls: 300 } } }
    const now = withoutOldDefaults(old)
    expect(now.context.toolOutputChars).toBe(16_000)
    expect(now.budgets.task).toEqual(DEFAULT_CONFIG.budgets.task)
    const mine: VaraConfig = { ...old, context: { ...old.context, toolOutputChars: 4000 }, budgets: { ...old.budgets, task: { maxTurns: 60, maxDurationMs: 600_000, maxModelCalls: 300 } } }
    expect(withoutOldDefaults(mine)).toEqual(mine)
  })
})
