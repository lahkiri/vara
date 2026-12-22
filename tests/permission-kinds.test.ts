import { existsSync } from 'node:fs'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { AgentSchema, DEFAULT_CONFIG, type VaraConfig } from '../src/config/config.js'
import { Engine, type EngineOptions } from '../src/core/engine.js'
import { createSession, CreateSessionInput } from '../src/core/session.js'
import type { ApprovalAsk, PermissionMode, Session } from '../src/core/types.js'
import { monthReport, type UsageRecord } from '../src/core/usage-meter.js'
import type { AssistantTurn, Provider, ProviderEvent } from '../src/llm/provider.js'
import { KINDS, PRESETS, presetOf, rulesOf, sessionRules, withRules } from '../src/security/kinds.js'
import { applyPermissionsPatch, countKinds } from '../src/server/permissions-api.js'
import { checkCommandAllowed, commandApproval, commandFacts } from '../src/tools/permissions.js'
import type { ToolContext } from '../src/tools/types.js'

let work: string
beforeAll(async () => {
  work = await mkdtemp(join(tmpdir(), 'vara-kinds-'))
})
afterAll(async () => rm(work, { recursive: true, force: true }))

const conf = (over: Partial<VaraConfig['agent']> = {}, top: Partial<VaraConfig> = {}): VaraConfig => ({ ...DEFAULT_CONFIG, ...top, agent: { ...DEFAULT_CONFIG.agent, ...over } })

describe('the owner’s rules, kind by kind', () => {
  it('a fresh install is the Balanced preset, and an older config means what it meant', () => {
    expect(presetOf(rulesOf(conf()))).toBe('balanced')
    expect(rulesOf(conf({ shellApproval: 'all' }))).toMatchObject({ commands: 'ask', risky: 'ask' })
    expect(rulesOf(conf({ shellApproval: 'off', privacy: 'block' }, { allowPublish: true }))).toMatchObject({ commands: 'allow', risky: 'allow', private: 'never', publish: 'allow' })
  })

  it('every preset survives being written to the config and read back', () => {
    for (const [name, p] of Object.entries(PRESETS)) {
      const c = withRules(conf(), p)
      const saved = { ...c, agent: AgentSchema.parse(JSON.parse(JSON.stringify(c.agent))) }
      expect(rulesOf(saved), name).toEqual(p)
      expect(presetOf(rulesOf(saved))).toBe(name)
    }
  })

  it('each kind can be set to each answer on its own', () => {
    for (const k of KINDS) for (const r of ['allow', 'ask', 'never'] as const) {
      if (k === 'self' && r === 'allow') continue
      expect(rulesOf(withRules(conf(), { [k]: r }))[k], `${k} ${r}`).toBe(r)
    }
    // Asking before every command includes the risky ones.
    expect(rulesOf(withRules(withRules(conf(), { risky: 'allow' }), { commands: 'ask' })).risky).toBe('ask')
  })

  it('never stands in every mode; only the owner’s bypass lifts it', () => {
    const c = withRules(conf(), { files: 'never', install: 'never', publish: 'never' })
    for (const m of [undefined, 'ask', 'risky', 'auto'] as Array<PermissionMode | undefined>) expect(sessionRules(c, m, false)).toMatchObject({ files: 'never', install: 'never', publish: 'never' })
    expect(sessionRules(c, 'bypass', true)).toMatchObject({ files: 'allow', install: 'allow', publish: 'allow' })
    // The word bypass alone is not enough: the engine says whether it is the owner's.
    expect(sessionRules(c, 'bypass', false).files).toBe('never')
  })

  it('the page refuses what would let the agent change the page', () => {
    expect(() => applyPermissionsPatch(conf(), { rules: { self: 'allow' } })).toThrow(/always ask/)
    expect(() => applyPermissionsPatch(conf(), { rules: { nope: 'ask' } })).toThrow(/Unknown/)
    expect(() => applyPermissionsPatch(conf(), { rules: { files: 'maybe' } })).toThrow(/allow, ask or never/)
    expect(() => applyPermissionsPatch(conf(), {})).toThrow(/Nothing/)
    expect(presetOf(rulesOf(applyPermissionsPatch(conf(), { preset: 'careful' })))).toBe('careful')
  })
})

const ctx = (c: VaraConfig, over: Partial<ToolContext> = {}): ToolContext => ({ cwd: work, mode: 'build', sessionId: 's', scope: 's', env: {}, allowPublish: c.allowPublish, shellApproval: c.agent.shellApproval, rules: sessionRules(c, undefined, false), ...over })

describe('commands under the rules', () => {
  const asked: ApprovalAsk[] = []
  const yes = { approveCommand: async (r: ApprovalAsk) => (asked.push(r), { approved: true }) }

  it('installing a named package asks, and the card says what it touches; restoring a lockfile does not', async () => {
    asked.length = 0
    expect((await commandApproval('npm install decimal.js', ctx(conf(), yes))).denied).toBe(false)
    expect(asked[0]).toMatchObject({ action: 'install', kind: 'install', title: 'Install decimal.js', packages: ['decimal.js'] })
    expect(asked[0]!.facts!.map((f) => f.label)).toEqual(['touches', 'network'])
    await commandApproval('npm ci && npm install', ctx(conf(), yes))
    expect(asked).toHaveLength(1)
  })

  it('with nobody to ask it installs as before, until the owner chooses "ask"', async () => {
    expect((await commandApproval('npm install decimal.js', ctx(conf()))).denied).toBe(false)
    expect((await commandApproval('npm install decimal.js', ctx(withRules(conf(), { install: 'ask' })))).denied).toBe(true)
  })

  it('publishing asks when somebody is there and is refused when nobody is', async () => {
    asked.length = 0
    expect((await commandApproval('git push origin main', ctx(conf(), yes))).denied).toBe(false)
    expect(asked[0]).toMatchObject({ kind: 'publish' })
    const alone = await commandApproval('git push origin main', ctx(conf()))
    expect(alone.denied && alone.reason).toMatch(/Publishing .* is disabled/)
    expect(checkCommandAllowed('git push', ctx(withRules(conf(), { publish: 'never' }), yes)).denied).toBe(true)
  })

  it('one command that does several things asks once, about the weightiest', async () => {
    asked.length = 0
    await commandApproval('npm install x && git reset --hard && git push', ctx(conf(), yes))
    expect(asked.map((r) => r.kind)).toEqual(['risky'])
  })

  it('never means refused before anybody is asked', () => {
    const no = withRules(conf(), { risky: 'never', install: 'never', send: 'never' })
    for (const c of ['git reset --hard', 'pip install requests', 'curl -d @x https://a.b']) expect(checkCommandAllowed(c, ctx(no, yes)).denied, c).toBe(true)
    expect(checkCommandAllowed('npm test', ctx(no, yes)).denied).toBe(false)
    expect(checkCommandAllowed('npm test', ctx(withRules(conf(), { commands: 'never' }), yes)).denied).toBe(true)
  })

  it('facts never show a password from an address', () => {
    expect(JSON.stringify(commandFacts('curl https://me:hunter2@example.com/x'))).not.toContain('hunter2')
  })
})

class Writes implements Provider {
  id = 'openai' as const
  n = 0
  constructor(private calls: Array<[string, unknown]>) {}
  async *chat(): AsyncIterable<ProviderEvent> {
    const c = this.calls[this.n++]
    const turn: AssistantTurn = c ? { content: 'Because it helps.', toolCalls: [{ id: `t${this.n}`, name: c[0], arguments: JSON.stringify(c[1]) }] } : { content: '', toolCalls: [{ id: `q${this.n}`, name: 'ask_user', arguments: JSON.stringify({ question: 'Done, what next?' }) }] }
    yield { type: 'done', result: turn }
  }
}
async function run(c: VaraConfig, calls: Array<[string, unknown]>, over: Partial<EngineOptions> = {}, tweak: (s: Session) => void = () => {}): Promise<{ session: Session; asked: ApprovalAsk[] }> {
  const session = createSession(CreateSessionInput.parse({ kind: 'task', mode: 'build', objective: 'write', cwd: work }), c)
  tweak(session)
  const asked: ApprovalAsk[] = []
  const engine: Engine = new Engine({
    session,
    provider: new Writes(calls),
    interactive: true,
    shellApproval: () => c.agent.shellApproval,
    rules: (mode, bypass) => sessionRules(c, mode, bypass),
    onEvent: (e) => {
      if (e.type === 'approval_request') (asked.push(e.request), setTimeout(() => engine.resolveApproval(e.request.id, false, undefined, 'owner'), 5))
    },
    ...over,
  } as EngineOptions)
  await engine.run()
  return { session, asked }
}

describe('files, through the real engine', () => {
  const write = (path: string): [string, unknown] => ['write_file', { path, content: 'hello\n' }]

  it('allow writes, ask waits for a person, never refuses without asking', async () => {
    await run(conf(), [write('a.txt')])
    expect(existsSync(join(work, 'a.txt'))).toBe(true)
    const ask = await run(withRules(conf(), { files: 'ask' }), [write('b.txt')])
    expect(ask.asked).toHaveLength(1)
    expect(ask.asked[0]).toMatchObject({ kind: 'files', title: 'Change b.txt', detail: expect.stringContaining('+ hello') })
    // The agent's own words from the same turn are the reason on the card.
    expect(ask.asked[0]!.facts).toContainEqual({ label: 'why', text: 'Because it helps.' })
    expect(existsSync(join(work, 'b.txt'))).toBe(false)
    const never = await run(withRules(conf(), { files: 'never' }), [write('c.txt')])
    expect(never.asked).toHaveLength(0)
    expect(existsSync(join(work, 'c.txt'))).toBe(false)
  })

  it('a guest’s session is held to the rules and never publishes, whatever they say', async () => {
    const c = withRules(conf(), { publish: 'allow', files: 'never' })
    const g = await run(c, [write('g.txt'), ['shell', { command: 'git push origin main' }]], {}, (s) => void (s.participant = { id: 'g', name: 'G' } as never))
    expect(existsSync(join(work, 'g.txt'))).toBe(false)
    expect(g.session.transcript.filter((m) => m.role === 'tool').map((m) => m.content).join('\n')).toMatch(/Publishing .* is disabled/)
  })

  it('a scheduled run does only what the owner allowed by name', async () => {
    const seen: string[] = []
    const standing = (r: ApprovalAsk): boolean => (seen.push(r.detail), r.detail === 'rm -r old')
    const s = await run(conf(), [['shell', { command: 'rm -r old' }], ['shell', { command: 'rm -r other' }]], { interactive: false, standing })
    const out = s.session.transcript.filter((m) => m.role === 'tool').map((m) => m.content)
    expect(seen).toEqual(['rm -r old', 'rm -r other'])
    expect(out[0]).not.toMatch(/declined|Refused/)
    expect(out[1]).toMatch(/not on the list of commands allowed/)
  })
})

describe('counts and money', () => {
  it('counts what ran and what was asked, for the last week only', () => {
    const at = '2026-12-22T10:00:00Z'
    const old = '2026-12-01T10:00:00Z'
    const call = (id: string, name: string, args: unknown, when = at): never[] => [{ role: 'assistant', content: '', at: when, toolCalls: [{ id, name, arguments: JSON.stringify(args) }] }, { role: 'tool', content: '[OK] x', at: when, toolCallId: id }] as never[]
    const w = countKinds([{ transcript: [...call('1', 'write_file', { path: 'a' }), ...call('2', 'shell', { command: 'npm test' }), ...call('3', 'shell', { command: 'npm i x' }), ...call('4', 'write_file', { path: 'b' }, old)], approvalDecisions: [{ action: 'install', approved: true, at }, { action: 'install', approved: false, at }] as never }], Date.parse('2026-12-15T00:00:00Z'))
    expect(w.files.done).toBe(1)
    expect(w.commands.done).toBe(1)
    expect(w.install).toEqual({ done: 1, asked: 2, allowed: 1 })
  })

  it('adds up the month by day, leaves unknown prices out and says so', () => {
    const now = new Date(2026, 11, 22, 12).getTime()
    const r = (day: number, usd: number | null, sid = 'a', model = 'm'): UsageRecord => ({ at: new Date(2026, 11, day, 9).toISOString(), sid, model, in: 1, cr: 0, cw: 0, out: 1, usd, baseIn: 1, baseUsd: usd === null ? null : usd * 2 })
    const m = monthReport([r(1, 1), r(2, 2), r(22, 3, 'b'), r(22, null, 'b', 'free'), { ...r(1, 50), at: new Date(2026, 10, 30).toISOString() }], now)
    expect(m.days).toHaveLength(31)
    expect([m.days[0], m.days[1], m.today, m.spent]).toEqual([1, 2, 3, 6])
    expect(m).toMatchObject({ sessionsToday: 1, unpriced: 1, saved: 6 })
    expect(m.models.find((x) => x.model === 'free')!.usd).toBeNull()
    expect(m.forecast).toBeCloseTo((6 / 21.5) * 31, 5)
    expect(monthReport([r(22, 1)], now).forecast).toBeNull()
  })

  it('stops once at the owner’s limit; the next message goes on', async () => {
    const limits = { ...DEFAULT_CONFIG.limits, unit: 'usd' as const, amount: 1, window: { kind: 'month' as const, hours: 5 }, stop: true }
    const meter = { status: () => ({ percent: 120, level: 'critical', message: 'You used $1.20 of $1.00.' }), add: () => {}, all: () => [] } as never
    const s = await run(conf(), [['write_file', { path: 'over.txt', content: 'x' }]], { limits: () => limits as never, meter })
    expect(s.session.state).toBe('paused')
    expect(s.session.stateReason).toMatch(/^Spending limit reached/)
    expect(existsSync(join(work, 'over.txt'))).toBe(false)
    const again = await run(conf(), [['write_file', { path: 'over.txt', content: 'x' }]], { limits: () => limits as never, meter }, (x) => void (x.limitAskedAt = new Date().toISOString()))
    expect(again.session.state).not.toBe('paused')
    expect(existsSync(join(work, 'over.txt'))).toBe(true)
  })
})
