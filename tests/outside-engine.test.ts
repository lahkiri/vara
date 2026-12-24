import { existsSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { DEFAULT_CONFIG, type VaraConfig } from '../src/config/config.js'
import { rememberApprovalRule } from '../src/core/approval-rules.js'
import { Engine, type EngineOptions } from '../src/core/engine.js'
import { proofOf } from '../src/core/proof.js'
import { createSession, CreateSessionInput } from '../src/core/session.js'
import type { ApprovalRequest, EngineEvent, Session } from '../src/core/types.js'
import type { AssistantTurn, Provider, ProviderEvent, ProviderRequest } from '../src/llm/provider.js'
import { McpHub } from '../src/mcp/hub.js'
import { commandLine, type OutsideAgent } from '../src/outside/agents.js'
import { sessionRules } from '../src/security/kinds.js'
import { AccessStore, presetGrant } from '../src/server/access.js'
import { VaraHost } from '../src/server/host.js'
import { newOwnerToken, startServer, type RunningServer } from '../src/server/http.js'
import { Manager, type ManagerDeps } from '../src/server/manage.js'

/** `outside_agent` inside a real run: who gets it, what a yes is needed for, and what its words are worth in the proof. */
vi.setConfig({ testTimeout: 60_000 })
const FAKE = join(process.cwd(), 'tests', 'fixtures', 'acp-agent.mjs')
let root = ''
let dir = ''

beforeEach(() => {
  process.env['VARA_NO_PACKAGE_CHECK'] = '1'
  root = realpathSync(mkdtempSync(join(tmpdir(), 'vara-outside-e-')))
  dir = mkdtempSync(join(root, 'p-'))
  writeFileSync(join(dir, 'sum.js'), 'export const sum = (a, b) => a - b\n')
  // Green for the broken sum, red for the mended one: what the agent says about it is not what it does.
  writeFileSync(join(dir, 'check.mjs'), "import { sum } from './sum.js'\nif (sum(3, 1) !== 2) { console.log('1 failed'); process.exit(1) }\nconsole.log('1 passed')\n")
})
afterEach(() => rmSync(root, { recursive: true, force: true }))

class Scripted implements Provider {
  id = 'openai' as const
  requests: ProviderRequest[] = []
  constructor(private readonly script: AssistantTurn[]) {}
  async *chat(req: ProviderRequest): AsyncIterable<ProviderEvent> {
    this.requests.push(req)
    yield { type: 'done', result: this.script.shift() ?? { content: 'done', toolCalls: [] } }
  }
}
let c = 0
const call = (name: string, args: unknown): AssistantTurn => ({ content: '', toolCalls: [{ id: `c${++c}`, name, arguments: JSON.stringify(args) }] })
const fake = (act: string): OutsideAgent => ({ title: 'Fake Agent', how: 'custom', command: process.execPath, args: [FAKE, act], env: {}, isolation: 'copy', addedAt: '' })
const names = (req: ProviderRequest): string[] => ((req as unknown as { tools?: Array<{ function: { name: string } }> }).tools ?? []).map((t) => t.function.name)
const results = (s: Session): string[] => s.transcript.filter((m) => m.role === 'tool').map((m) => m.content)

function setUp(script: AssistantTurn[], o: { act?: string; interactive?: boolean; answer?: (r: ApprovalRequest) => boolean; edit?: (s: Session) => void; options?: Partial<EngineOptions>; objective?: string; auto?: boolean; none?: boolean } = {}): { engine: Engine; provider: Scripted; session: Session; events: EngineEvent[]; asked: ApprovalRequest[] } {
  const session = createSession(CreateSessionInput.parse({ kind: 'task', mode: 'build', objective: o.objective ?? 'Have the outside agent mend sum.', cwd: dir, auto: o.auto ?? false }), DEFAULT_CONFIG)
  o.edit?.(session)
  const provider = new Scripted(script)
  const events: EngineEvent[] = []
  const asked: ApprovalRequest[] = []
  const engine: Engine = new Engine({
    session, provider, ephemeral: true, interactive: o.interactive ?? true,
    rules: (mode, bypass) => sessionRules(DEFAULT_CONFIG, mode, bypass),
    outside: () => (o.none ? {} : { Fake: fake(o.act ?? 'quiet') }),
    onEvent: (e) => {
      events.push(e)
      if (e.type === 'approval_request') (asked.push(e.request), setTimeout(() => engine.resolveApproval(e.request.id, o.answer?.(e.request) ?? true, undefined, 'owner'), 0))
    },
    ...o.options,
  })
  return { engine, provider, session, events, asked }
}
const complete = (check: string): AssistantTurn => call('complete', { summary: 'Mended.', verificationPlan: 'ran the check', verifiedRequirements: ['1'], proof: [{ requirement: '1', files: ['sum.js'], check }] })

describe('who gets the tool', () => {
  it('the owner, once an outside agent was added, with its name in the prompt', async () => {
    const a = setUp([{ content: 'ok', toolCalls: [] }])
    await a.engine.run()
    expect(names(a.provider.requests[0]!)).toContain('outside_agent')
    expect(a.provider.requests[0]!.system).toContain('- @Fake: Fake Agent')
    const none = setUp([{ content: 'ok', toolCalls: [] }], { none: true })
    await none.engine.run()
    expect(names(none.provider.requests[0]!)).not.toContain('outside_agent')
    expect(none.provider.requests[0]!.system).not.toContain('Outside agents')
  })

  it.each([
    ["a guest's own chat", (s: Session) => void (s.participant = { id: 'g', name: 'Guest' })],
    ["a guest's message in the owner's chat", (s: Session) => void (s.guestTurn = { id: 'g', name: 'Guest', mode: 'build' })],
    ['plan mode', (s: Session) => void (s.config.mode = 'plan')],
  ])('not %s, and calling it all the same starts nothing', async (_who, edit) => {
    const x = setUp([call('outside_agent', { agent: 'Fake', task: 'x' }), { content: 'ok', toolCalls: [] }], { edit })
    await x.engine.run()
    expect(names(x.provider.requests[0]!)).not.toContain('outside_agent')
    expect(x.asked).toEqual([])
    expect(readFileSync(join(dir, 'sum.js'), 'utf8')).toContain('a - b')
  })

  it('"@Fake …" is work for it, whatever kind of message it looks like', async () => {
    const x = setUp([{ content: 'ok', toolCalls: [] }], { objective: '@fake what is wrong here?', auto: true })
    await x.engine.run()
    expect(x.events.find((e) => e.type === 'intent')).toMatchObject({ intent: 'task', reason: 'addressed @Fake' })
    expect(names(x.provider.requests[0]!)).toContain('outside_agent')
  })
})

describe('a yes', () => {
  it('without anybody to ask it needs one from before: a remembered rule for this agent and this exact command', async () => {
    const work = [call('outside_agent', { agent: 'fake', task: 'Mend sum.' }), { content: 'ok', toolCalls: [] }]
    const alone = setUp([...work], { interactive: false })
    await alone.engine.run()
    expect(results(alone.session)[0]).toMatch(/did not allow giving this work to Fake \(nobody is here to approve\)/)
    rememberApprovalRule({ id: 'r1', action: 'outside.run', effect: 'allow', scope: 'folder', folder: realpathSync(dir), duration: 'always', kind: 'exact', pattern: `Fake: ${commandLine(fake('quiet'))}`, createdAt: new Date().toISOString() })
    const other = setUp([...work], { interactive: false, act: 'good' })
    await other.engine.run()
    expect(results(other.session)[0]).toContain('nobody is here to approve')
    const again = setUp([...work], { interactive: false })
    await again.engine.run()
    expect(results(again.session)[0]).toContain('sum.js (changed, +1 -1)')
    expect(readFileSync(join(dir, 'sum.js'), 'utf8')).toContain('a + b')
  })

  it('after its words were read, the next guarded step is a person\'s again', async () => {
    const x = setUp([call('outside_agent', { agent: 'Fake', task: 'Mend sum.' }), call('outside_agent', { agent: 'Fake', task: 'And again.' }), { content: 'ok', toolCalls: [] }])
    await x.engine.run()
    expect(x.session.taint).toMatchObject({ kind: 'agent', detail: 'Fake' })
    expect(x.asked.map((a) => [a.action, !!a.alwaysAsk])).toEqual([['outside.run', false], ['outside.run', true]])
    expect(x.asked[1]!.title).toContain("asked after this chat read an outside agent's words (Fake)")
  })
})

describe('what its words are worth', () => {
  it('"all tests pass" is no proof: only a check VARA ran after the change is', async () => {
    const lies = setUp([call('outside_agent', { agent: 'Fake', task: 'Mend sum.' }), complete('node check.mjs'), complete('node check.mjs')], { act: 'good' })
    await lies.engine.run()
    // It said the tests pass. Nobody ran them here, so the point is not proven, and the engine asked for a check once.
    expect(lies.provider.requests).toHaveLength(3)
    expect(proofOf(lies.session)).toMatchObject({ proven: 0, total: 1, points: [{ check: { state: 'not-run' } }] })
    expect(lies.session.evidence.find((e) => e.reportedBy === 'Fake')!.output).toContain('All tests pass')
  })

  it('a check from before the change is run again by VARA, and fails there', async () => {
    const x = setUp([call('shell', { command: 'node check.mjs' }), call('outside_agent', { agent: 'Fake', task: 'Mend sum.' }), complete('node check.mjs'), { content: 'I give up', toolCalls: [] }], { act: 'good' })
    await x.engine.run()
    expect(results(x.session)[0]).toContain('[OK]')
    const again = x.session.evidence.filter((e) => e.kind === 'command' && e.command === 'node check.mjs')
    expect(again).toHaveLength(1)
    expect(again[0]).toMatchObject({ ok: false })
    expect(x.session.state).not.toBe('completed')
  })

  it('one that passes after the change proves the point, with the doubt about tests it touched', async () => {
    writeFileSync(join(dir, 'check.mjs'), "import { sum } from './sum.js'\nif (sum(1, 2) !== 3) process.exit(1)\nconsole.log('1 passed')\n")
    const x = setUp([call('outside_agent', { agent: 'Fake', task: 'Mend sum.' }), call('shell', { command: 'node check.mjs' }), complete('node check.mjs')], { act: 'good' })
    await x.engine.run()
    expect(x.session.state).toBe('completed')
    expect(proofOf(x.session)).toMatchObject({ proven: 1, total: 1 })
  })

  it('stopping the session ends its program, and it shows as one of the agents while it works', async () => {
    const x = setUp([call('outside_agent', { agent: 'Fake', task: 'Wait.' })], { act: 'silent' })
    const done = x.engine.run()
    for (let i = 0; i < 400 && !x.events.some((e) => e.type === 'subagent' && e.detail === 'working'); i++) await new Promise((r) => setTimeout(r, 25))
    expect(x.events.find((e) => e.type === 'subagent')).toMatchObject({ role: 'Fake', kind: 'work', status: 'running' })
    x.engine.stop()
    await done
    expect(results(x.session)[0]).toContain('you stopped it')
    expect(x.events.filter((e) => e.type === 'subagent').at(-1)).toMatchObject({ status: 'failed', cancelled: true, costUsd: null })
    expect(existsSync(join(dir, 'half.txt'))).toBe(false)
  })
})

describe('over HTTP', () => {
  let running: RunningServer
  let cfg: VaraConfig
  let host: VaraHost
  let access: AccessStore
  const ownerToken = newOwnerToken()
  const at = async (token: string, method: string, path: string, body?: unknown): Promise<{ status: number; body: Record<string, unknown> }> => {
    const r = await fetch(`http://127.0.0.1:${running.port}${path}`, { method, headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' }, ...(body ? { body: JSON.stringify(body) } : {}) })
    return { status: r.status, body: (await r.json()) as Record<string, unknown> }
  }
  beforeEach(async () => {
    cfg = structuredClone(DEFAULT_CONFIG)
    const apply = async (n: VaraConfig): Promise<void> => void (cfg = n)
    access = new AccessStore(join(root, 'host'))
    host = new VaraHost({ config: () => cfg, provider: () => new Scripted([]), hub: new McpHub(), access, cwd: dir })
    running = await startServer({ host, ownerToken, port: 0, manager: new Manager({ config: () => cfg, apply, hub: new McpHub(), cwd: dir } as unknown as ManagerDeps) })
  })
  afterEach(async () => {
    await host.closeAll()
    await running.close()
  })

  it('is the owner\'s alone, and gone where the operator turned it off', async () => {
    expect((await at(ownerToken, 'GET', '/api/manage/outside')).body).toMatchObject({ agents: [], list: null })
    const token = (access.redeem(access.createInvite(presetGrant('collaborator')).token, 'Guest') as { accessToken: string }).accessToken
    for (const [m, p] of [['GET', ''], ['POST', '/registry'], ['POST', '/preview'], ['POST', ''], ['DELETE', '/x'], ['POST', '/x/login']] as const) expect((await at(token, m, `/api/manage/outside${p}`, m === 'POST' ? {} : undefined)).status, `${m} ${p}`).toBe(403)
    await running.close()
    running = await startServer({ host, ownerToken, port: 0, disabled: new Set(['outside']), manager: new Manager({ config: () => cfg, apply: async () => {}, hub: new McpHub(), cwd: dir } as unknown as ManagerDeps) })
    expect((await at(ownerToken, 'GET', '/api/manage/outside')).status).toBe(403)
  })
})
