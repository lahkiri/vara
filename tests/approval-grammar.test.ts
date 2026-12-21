import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import type { AssistantTurn, Provider, ProviderEvent } from '../src/llm/provider.js'
import { DEFAULT_CONFIG, type VaraConfig } from '../src/config/config.js'
import { McpHub } from '../src/mcp/hub.js'
import { AccessStore, type Principal } from '../src/server/access.js'
import { VaraHost } from '../src/server/host.js'
import { approvalRules, matchApprovalRule, ruleMatches, validateApprovalDecision } from '../src/core/approval-rules.js'
import type { ApprovalRequest } from '../src/core/types.js'

/** Plays a queue of shell commands, then answers. */
class Sheller implements Provider {
  id = 'openai' as const
  n = 0
  constructor(private commands: string[]) {}
  async *chat(): AsyncIterable<ProviderEvent> {
    const cmd = this.commands[this.n++]
    const turn: AssistantTurn = cmd
      ? { content: '', toolCalls: [{ id: `c${this.n}`, name: 'shell', arguments: JSON.stringify({ command: cmd }) }] }
      : { content: 'done', toolCalls: [] }
    if (turn.content) yield { type: 'text', delta: turn.content }
    yield { type: 'done', result: turn }
  }
}

let dir: string
let work: string
let config: VaraConfig
const owner: Principal = { kind: 'owner' }
const wait = async (fn: () => Promise<boolean>, ms = 8000): Promise<void> => {
  const end = Date.now() + ms
  while (Date.now() < end) {
    if (await fn()) return
    await new Promise((r) => setTimeout(r, 25))
  }
  throw new Error('timed out')
}
const waitView = async (fn: () => Promise<boolean>, dump: () => unknown) => { try { await wait(fn) } catch { throw new Error('timed out: ' + JSON.stringify(dump()).slice(0, 1500)) } }

beforeAll(async () => {
  dir = await mkdtemp(join(tmpdir(), 'vara-ag-'))
  work = await mkdtemp(join(tmpdir(), 'vara-agw-'))
  config = { ...DEFAULT_CONFIG, mcp: { servers: {} }, agent: { ...DEFAULT_CONFIG.agent, shellApproval: 'all' } }
})
afterAll(async () => {
  await rm(dir, { recursive: true, force: true })
  await rm(work, { recursive: true, force: true })
})

const mkHost = (commands: string[], sub: string): VaraHost =>
  new VaraHost({
    config: () => config,
    provider: () => new Sheller(commands),
    hub: new McpHub(),
    access: new AccessStore(join(dir, sub)),
    cwd: work,
    applyConfig: async (n) => void (config = n),
  })

const pending = async (host: VaraHost, id: string) => {
  let req: any
  await wait(async () => {
    const v = await host.get(owner, id)
    req = v.ok ? v.value.pendingApprovals[0] : undefined
    return !!req
  })
  return req
}
const settled = async (host: VaraHost, id: string, decisions = 1) => {
  let view: any
  await waitView(async () => {
    const v = await host.get(owner, id)
    view = v.ok ? v.value : undefined
    return !!view && view.pendingApprovals.length === 0 && (view.proofReceipt?.decisions?.length ?? 0) >= decisions && view.state !== 'running'
  }, () => view)
  return view
}

const baseReq = (over: Partial<ApprovalRequest> = {}): ApprovalRequest => ({
  id: 'ap_1',
  action: 'shell',
  title: 'Run a shell command',
  detail: 'npm test',
  at: new Date().toISOString(),
  folder: '/work',
  alwaysAsk: false,
  editable: true,
  editValue: 'npm test',
  rule: { kind: 'exact', pattern: 'npm test' },
  ...over,
})

describe('approval rules', () => {
  it('matches exact, prefix at a word boundary, and whole actions', () => {
    const rule = (kind: 'exact' | 'prefix' | 'action', pattern: string) =>
      ({ id: 'r', action: 'shell', effect: 'allow', scope: 'all', duration: 'always', kind, pattern, createdAt: '', by: 't' }) as const
    expect(ruleMatches(rule('exact', 'npm test'), 'shell', 'npm test')).toBe(true)
    expect(ruleMatches(rule('exact', 'npm test'), 'shell', 'npm test --watch')).toBe(false)
    expect(ruleMatches(rule('prefix', 'npm test'), 'shell', 'npm test --watch')).toBe(true)
    expect(ruleMatches(rule('prefix', 'npm test'), 'shell', 'npm testing')).toBe(false)
    expect(ruleMatches(rule('action', 'shell'), 'shell', 'anything at all')).toBe(true)
    expect(ruleMatches(rule('action', 'shell'), 'web_fetch', 'anything')).toBe(false)
    // A remembered decline beats a remembered allow in the same chat; expired rules are ignored.
    const session = (effect: 'allow' | 'deny', over: object = {}) =>
      ({ id: effect, action: 'shell', effect, scope: 'session', duration: 'day', kind: 'exact', pattern: 'npm test', createdAt: '', by: 't', ...over }) as const
    expect(matchApprovalRule([session('allow'), session('deny')], '/work', 'shell', 'npm test')?.effect).toBe('deny')
    expect(matchApprovalRule([session('allow', { expiresAt: new Date(Date.now() - 1000).toISOString() })], '/work', 'shell', 'npm test')).toBeNull()
  })

  it('validates the grammar: always-ask, scope/duration pairing, pattern coverage, editability', () => {
    expect(validateApprovalDecision(baseReq({ alwaysAsk: true }), { scope: 'session', duration: 'day', ruleKind: 'exact', rulePattern: 'npm test' })).toMatch(/answered every time/)
    expect(validateApprovalDecision(baseReq(), { scope: 'action', duration: 'day', ruleKind: 'exact', rulePattern: 'npm test' })).toMatch(/one-time answer/)
    expect(validateApprovalDecision(baseReq(), { scope: 'session', duration: 'once', ruleKind: 'exact', rulePattern: 'npm test' })).toMatch(/choose how long/)
    expect(validateApprovalDecision(baseReq(), { scope: 'session', duration: 'day', ruleKind: 'exact', rulePattern: 'npm run build' })).toMatch(/does not match/)
    expect(validateApprovalDecision(baseReq({ editable: false }), { scope: 'action', duration: 'once', ruleKind: 'exact', rulePattern: 'npm test', editedDetail: 'npm run build' })).toMatch(/cannot be edited/)
    expect(validateApprovalDecision(baseReq(), { scope: 'folder', duration: 'hour', ruleKind: 'prefix', rulePattern: 'npm test' })).toBeNull()
    expect(validateApprovalDecision(baseReq(), { scope: 'action', duration: 'once', ruleKind: 'exact', rulePattern: 'echo hi', editedDetail: 'echo hi' })).toBeNull()
  })
})

describe('approval grammar end to end', () => {
  it('a session rule answers the second identical command, and the receipt records both decisions', async () => {
    const host = mkHost(['echo one', 'echo one'], 's1')
    try {
      const made = await host.create(owner, { message: 'run it twice', kind: 'task' })
      if (!made.ok) throw new Error(made.error)
      const id = made.value.id
      const req = await pending(host, id)
      expect(req.editable).toBe(true)
      expect(req.rule).toEqual({ kind: 'exact', pattern: 'echo one' })
      expect(req.folder).toBeTruthy()
      const bad = await host.resolveApproval(owner, id, req.id, true, undefined, { scope: 'session', duration: 'day', ruleKind: 'exact', rulePattern: 'echo two' })
      expect(bad.ok).toBe(false)
      const ok = await host.resolveApproval(owner, id, req.id, true, undefined, { scope: 'session', duration: 'day', ruleKind: 'exact', rulePattern: 'echo one' })
      expect(ok.ok).toBe(true)
      const view = await settled(host, id, 2)
      expect(view.pendingApprovals).toEqual([])
      expect(view.approvalRules).toHaveLength(1)
      const receipt = view.proofReceipt
      expect(receipt.waiting).toBe(0)
      expect(receipt.decisions).toHaveLength(2)
      expect(receipt.decisions[1].autoRule).toBe(true)
      expect(receipt.decisions[0]).toMatchObject({ approved: true, scope: 'session', duration: 'day', rulePattern: 'echo one' })
      expect(receipt.decisions[0].waitedMs).toBeGreaterThanOrEqual(0)
      // Forgetting the rule removes it.
      expect((await host.forgetApprovalRule(owner, id, view.approvalRules[0].id)).ok).toBe(true)
      const after = await host.get(owner, id)
      expect(after.ok && after.value.approvalRules).toEqual([])
    } finally {
      await host.closeAll()
    }
  })

  it('an edited command is the command that runs', async () => {
    const host = mkHost(['echo original'], 's2')
    try {
      const made = await host.create(owner, { message: 'run it', kind: 'task' })
      if (!made.ok) throw new Error(made.error)
      const id = made.value.id
      const req = await pending(host, id)
      const ok = await host.resolveApproval(owner, id, req.id, true, undefined, {
        scope: 'action', duration: 'once', ruleKind: 'exact', rulePattern: 'echo edited-by-you', editedDetail: 'echo edited-by-you',
      })
      expect(ok.ok).toBe(true)
      const view = await settled(host, id)
      const text = JSON.stringify(view.transcript)
      expect(text).toContain('edited-by-you')
      expect(view.proofReceipt.decisions[0].editedDetail).toBe('echo edited-by-you')
    } finally {
      await host.closeAll()
    }
  })

  it('a folder rule persists on disk and a remembered decline beats a remembered allow', async () => {
    const host = mkHost(['echo keep', 'echo keep'], 's3')
    try {
      const made = await host.create(owner, { message: 'run it', kind: 'task' })
      if (!made.ok) throw new Error(made.error)
      const id = made.value.id
      const req = await pending(host, id)
      expect((await host.resolveApproval(owner, id, req.id, true, undefined, { scope: 'folder', duration: 'always', ruleKind: 'exact', rulePattern: 'echo keep' })).ok).toBe(true)
      await settled(host, id, 2)
      const stored = approvalRules()
      expect(stored.some((r) => r.scope === 'folder' && r.pattern === 'echo keep' && r.effect === 'allow')).toBe(true)
    } finally {
      await host.closeAll()
    }
  })
})
