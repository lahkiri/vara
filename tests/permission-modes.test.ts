import { existsSync } from 'node:fs'
import { mkdir, mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import type { AssistantTurn, Provider, ProviderEvent, ProviderRequest } from '../src/llm/provider.js'
import { DEFAULT_CONFIG, type VaraConfig } from '../src/config/config.js'
import { Engine } from '../src/core/engine.js'
import { createSession, CreateSessionInput } from '../src/core/session.js'
import type { EngineEvent, PermissionMode } from '../src/core/types.js'
import { McpHub } from '../src/mcp/hub.js'
import { AccessStore, PRESETS, type Principal } from '../src/server/access.js'
import { VaraHost } from '../src/server/host.js'
import { checkCommandAllowed, shellApprovalFor } from '../src/tools/permissions.js'

/** Plays a fixed list of turns: no network, no key. */
class Scripted implements Provider {
  id = 'openai' as const
  constructor(private turns: AssistantTurn[]) {}
  async *chat(_req: ProviderRequest): AsyncIterable<ProviderEvent> {
    const t = this.turns.shift() ?? { content: 'done', toolCalls: [] }
    if (t.content) yield { type: 'text', delta: t.content }
    yield { type: 'done', result: t }
  }
}
const call = (id: string, name: string, args: Record<string, unknown>) => ({ id, name, arguments: JSON.stringify(args) })

let work: string
let dir: string
let config: VaraConfig
beforeAll(async () => {
  work = await mkdtemp(join(tmpdir(), 'vara-perm-'))
  dir = await mkdtemp(join(tmpdir(), 'vara-perm-acc-'))
  config = { ...DEFAULT_CONFIG, mcp: { servers: {} } }
})
afterAll(async () => {
  await rm(work, { recursive: true, force: true })
  await rm(dir, { recursive: true, force: true })
})

describe('a permission mode is the shell policy it names', () => {
  it.each([
    ['ask', 'all'],
    ['risky', 'risky'],
    ['auto', 'off'],
    ['bypass', 'off'],
  ] as const)('%s → %s', (mode, policy) => {
    expect(shellApprovalFor(mode, 'risky')).toBe(policy)
  })
  it("no mode: the owner's setting stands", () => {
    expect(shellApprovalFor(undefined, 'all')).toBe('all')
  })
})

describe('the engine enforces the mode', () => {
  const rm = (d: string) => (process.platform === 'win32' ? `rmdir /s /q ${d}` : `rm -rf ${d}`)

  async function drive(dirName: string, permissions: PermissionMode | undefined, command?: string) {
    await mkdir(join(work, dirName), { recursive: true })
    const s = createSession(CreateSessionInput.parse({ kind: 'task', mode: 'build', objective: 'clean up', acceptance: ['x'], cwd: work, auto: false }), DEFAULT_CONFIG)
    if (permissions) s.config.permissions = permissions
    const events: EngineEvent[] = []
    const engine = new Engine({
      session: s,
      provider: new Scripted([{ content: '', toolCalls: [call('a', 'shell', { command: command ?? rm(dirName) })] }, { content: 'done', toolCalls: [] }]),
      interactive: true,
      onEvent: (e) => {
        events.push(e)
        // Nobody answers: any approval that is asked for waits, so the test sees whether one was asked.
        if (e.type === 'approval_request') setImmediate(() => engine.resolveApproval(e.request.id, false))
      },
    })
    await engine.run()
    return { events, s }
  }

  it('risky (default): a risky command asks first', async () => {
    const { events } = await drive('m-risky', undefined)
    expect(events.some((e) => e.type === 'approval_request')).toBe(true)
    expect(existsSync(join(work, 'm-risky'))).toBe(true)
  })

  it('bypass: the same command runs without asking', async () => {
    const { events } = await drive('m-bypass', 'bypass')
    expect(events.some((e) => e.type === 'approval_request')).toBe(false)
    expect(existsSync(join(work, 'm-bypass'))).toBe(false)
  })

  it('ask: even an ordinary command asks', async () => {
    const { events } = await drive('m-ask', 'ask', 'echo hello')
    expect(events.some((e) => e.type === 'approval_request')).toBe(true)
  })

  it('bypass allows publishing; auto does not', () => {
    const base = { cwd: work, mode: 'build' as const, sessionId: 's', scope: 'session:s', env: {} as Record<string, string> }
    expect(checkCommandAllowed('git push origin main', { ...base, allowPublish: true }).denied).toBe(false)
    expect(checkCommandAllowed('git push origin main', { ...base, allowPublish: false }).denied).toBe(true)
  })

  it('bypass still refuses commands aimed at the whole machine', () => {
    const base = { cwd: work, mode: 'build' as const, sessionId: 's', scope: 'session:s', env: {} as Record<string, string>, allowPublish: true, shellApproval: 'off' as const }
    expect(checkCommandAllowed('rm -rf ~', base).denied).toBe(true)
  })
})

describe('only the owner changes a session’s permissions (negative tests)', () => {
  const owner: Principal = { kind: 'owner' }
  const guest: Principal = { kind: 'guest', id: 'g1', name: 'Sam', grant: PRESETS.collaborator }
  const mkHost = (name: string): VaraHost =>
    new VaraHost({ config: () => config, provider: () => new Scripted([]), hub: new McpHub(), access: new AccessStore(join(dir, name)), cwd: work, applyConfig: async (n) => void (config = n) })

  it('the owner sets bypass; the view shows it and the session keeps it', async () => {
    const host = mkHost('o')
    try {
      const c = await host.create(owner, { message: 'hello', permissions: 'bypass' })
      if (!c.ok) throw new Error(c.error)
      expect(c.value.permissions).toBe('bypass')
      expect(c.value.can.setPermissions).toBe(true)
      const r = await host.setPermissions(owner, c.value.id, 'ask')
      expect(r.ok).toBe(true)
      const g = await host.get(owner, c.value.id)
      if (!g.ok) throw new Error(g.error)
      expect(g.value.permissions).toBe('ask')
    } finally {
      await host.closeAll()
    }
  })

  it('a guest cannot start a session in bypass', async () => {
    const host = mkHost('g1')
    try {
      const c = await host.create(guest, { message: 'hello', permissions: 'bypass' })
      expect(c.ok).toBe(false)
      if (!c.ok) expect(c.status).toBe(403)
    } finally {
      await host.closeAll()
    }
  })

  it("a guest cannot change an owner's session, nor their own", async () => {
    const host = mkHost('g2')
    try {
      const mine = await host.create(owner, { message: 'hello' })
      if (!mine.ok) throw new Error(mine.error)
      const r1 = await host.setPermissions(guest, mine.value.id, 'bypass')
      expect(r1.ok).toBe(false)
      if (!r1.ok) expect(r1.status).toBe(403)
      const theirs = await host.create(guest, { message: 'hi' })
      if (!theirs.ok) throw new Error(theirs.error)
      expect(theirs.value.can.setPermissions).toBe(false)
      const r2 = await host.setPermissions(guest, theirs.value.id, 'bypass')
      expect(r2.ok).toBe(false)
    } finally {
      await host.closeAll()
    }
  })

  it('an unknown mode is refused, not stored', async () => {
    const host = mkHost('bad')
    try {
      const c = await host.create(owner, { message: 'hello' })
      if (!c.ok) throw new Error(c.error)
      for (const bad of ['yolo', '', 42, null]) {
        const r = await host.setPermissions(owner, c.value.id, bad)
        expect(r.ok).toBe(false)
        if (!r.ok) expect(r.status).toBe(400)
      }
      const bad = await host.create(owner, { message: 'x', permissions: 'root' })
      expect(bad.ok).toBe(false)
    } finally {
      await host.closeAll()
    }
  })
})
