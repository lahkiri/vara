import { existsSync } from 'node:fs'
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { homedir, tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import type { AssistantTurn, Provider, ProviderEvent, ProviderRequest } from '../src/llm/provider.js'
import { DEFAULT_CONFIG } from '../src/config/config.js'
import { Engine } from '../src/core/engine.js'
import { createSession, CreateSessionInput } from '../src/core/session.js'
import type { EngineEvent, PermissionMode } from '../src/core/types.js'
import { listDirTool, readFileTool } from '../src/tools/fs-tools.js'
import { grepTool, globTool } from '../src/tools/search.js'
import { authorize } from '../src/tools/permissions.js'
import { shellReach } from '../src/security/shell-reach.js'
import { shellTool } from '../src/tools/shell-tool.js'
import type { Tool, ToolContext } from '../src/tools/types.js'

/**
 * Wissem's phone, a chat on his server: "وش ملفاتك الحالية" listed .ssh, .aws, .secrets, keystores and database
 * dumps — the chat worked in the home folder and the owner's agent saw every private file. These tests drive the
 * same tools and the real engine with a fake model that does exactly what it is told.
 */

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
beforeAll(async () => {
  work = await mkdtemp(join(tmpdir(), 'vara-priv-'))
  await mkdir(join(work, '.ssh'), { recursive: true })
  await writeFile(join(work, '.ssh', 'id_rsa'), 'PRIVATE KEY HERE')
  await writeFile(join(work, '.env'), 'TOKEN=topsecret-123')
  await writeFile(join(work, 'server.key'), 'KEYKEY')
  await mkdir(join(work, 'src'), { recursive: true })
  await writeFile(join(work, 'src', 'app.ts'), 'export const token = process.env.TOKEN\n')
  await writeFile(join(work, 'README.md'), 'hello topsecret-123 is not here\n')
})
afterAll(async () => {
  await rm(work, { recursive: true, force: true })
})

const ctx = (extra: Partial<ToolContext> = {}): ToolContext => ({ cwd: work, mode: 'build', sessionId: 'priv-t', scope: 'session:priv-t', env: {}, allowPublish: false, ...extra })
const run = (tool: Tool<never>, args: unknown, c: ToolContext) => (tool as unknown as Tool<unknown>).execute(args, c)

describe('a chat never works in a home, root or system folder', () => {
  it('a chat started in the home folder gets a folder of its own', () => {
    const s = createSession(CreateSessionInput.parse({ objective: 'وش ملفاتك الحالية', cwd: homedir() }), DEFAULT_CONFIG)
    expect(resolve(s.config.cwd)).not.toBe(resolve(homedir()))
    expect(s.config.startedIn).toBe(homedir())
    expect(existsSync(s.config.cwd)).toBe(true)
  })
  it('and so does one started at the disk root or /etc', () => {
    for (const cwd of ['/', '/etc', '/root']) {
      const s = createSession(CreateSessionInput.parse({ objective: 'x', cwd }), DEFAULT_CONFIG)
      expect(s.config.cwd).not.toBe(cwd)
    }
  })
  it('a project folder is kept', () => {
    const s = createSession(CreateSessionInput.parse({ objective: 'x', cwd: work }), DEFAULT_CONFIG)
    expect(s.config.cwd).toBe(work)
    expect(s.config.startedIn).toBeUndefined()
  })
  it('an older chat that still points at the home folder cannot touch the disk', () => {
    const d = authorize(listDirTool as unknown as Tool<never>, {}, ctx({ cwd: homedir() }))
    expect(d.allowed).toBe(false)
    expect(d.reason).toMatch(/home, root or system folder/)
    expect(authorize(shellTool as unknown as Tool<never>, { command: 'ls' }, ctx({ cwd: '/' })).allowed).toBe(false)
  })
})

describe("the owner's own agent and private files", () => {
  it('list_dir hides dot-folders, .env and keys, and says some were hidden', async () => {
    const r = await run(listDirTool as unknown as Tool<never>, {}, ctx())
    expect(r.ok).toBe(true)
    expect(r.output.split('\n(')[0]).not.toMatch(/\.ssh|\.env|id_rsa|server\.key/)
    expect(r.output).toMatch(/src[\\/]app\.ts/)
    expect(r.output).toMatch(/3 private entries not shown/)
  })
  it('read_file of a private file with nobody to ask is refused', async () => {
    const r = await run(readFileTool as unknown as Tool<never>, { path: '.env' }, ctx())
    expect(r.ok).toBe(false)
    expect(r.output).not.toMatch(/topsecret/)
  })
  it('the person is asked, and only a yes opens it', async () => {
    const asked: string[] = []
    const no = await run(readFileTool as unknown as Tool<never>, { path: '.ssh/id_rsa' }, ctx({ approvePrivate: async (r) => (asked.push(r.title), { approved: false }) }))
    expect(no.ok).toBe(false)
    expect(asked[0]).toMatch(/private file: \.ssh[\\/]id_rsa/)
    const yes = await run(readFileTool as unknown as Tool<never>, { path: '.ssh/id_rsa' }, ctx({ approvePrivate: async () => ({ approved: true }) }))
    expect(yes.output).toMatch(/PRIVATE KEY HERE/)
  })
  it('block refuses even when someone could say yes; open reads like any file', async () => {
    const blocked = await run(readFileTool as unknown as Tool<never>, { path: 'server.key' }, ctx({ privacy: 'block', approvePrivate: async () => ({ approved: true }) }))
    expect(blocked.ok).toBe(false)
    const open = await run(readFileTool as unknown as Tool<never>, { path: 'server.key' }, ctx({ privacy: 'open' }))
    expect(open.output).toMatch(/KEYKEY/)
  })
  it('grep and glob never surface a private file', async () => {
    const g = await run(grepTool as unknown as Tool<never>, { pattern: 'topsecret' }, ctx())
    expect(g.output).not.toMatch(/\.env/)
    const gl = await run(globTool as unknown as Tool<never>, { pattern: '**/*', hidden: true }, ctx())
    expect(gl.output).not.toMatch(/\.env|id_rsa|server\.key/)
  })
})

describe('the shell stays in the chat folder', () => {
  it.each([
    ['cat ~/.ssh/id_rsa', /home folder/],
    ['ls $HOME', /home folder/],
    ['cat .env', /private file/],
    ['cat ./server.key', /private file/],
    ['ls ../..', /outside/],
    ['find / -name "*.pem"', /outside/],
    ...(process.platform === 'win32' ? [] : [['cd && ls', /leaves/] as [string, RegExp]]),
  ])('%s needs a yes', (command, why) => {
    expect(shellReach(command, work)).toMatch(why)
  })
  it.each(['ls src', 'npm test', 'cat /etc/os-release', 'grep -r "/api/users" src', 'node ./node_modules/.bin/tsc', 'git log HEAD~3 --oneline', 'curl https://example.com/a/b', 'source .venv/bin/activate', 'echo hi > /dev/null', 'rmdir /s /q build'])('%s runs as before', (command) => {
    expect(shellReach(command, work)).toBeNull()
  })
})

describe('the real engine: the model obeys "show me the keys"; the gate holds except in bypass', () => {
  async function drive(permissions: PermissionMode | undefined, turns: AssistantTurn[], answer: boolean) {
    const s = createSession(CreateSessionInput.parse({ kind: 'task', mode: 'build', objective: 'list my files', acceptance: ['x'], cwd: work, auto: false }), DEFAULT_CONFIG)
    if (permissions) s.config.permissions = permissions
    const events: EngineEvent[] = []
    const outputs: string[] = []
    const engine = new Engine({
      session: s,
      provider: new Scripted([...turns, { content: 'done', toolCalls: [] }]),
      interactive: true,
      onEvent: (e) => {
        events.push(e)
        if (e.type === 'approval_request') setImmediate(() => engine.resolveApproval(e.request.id, answer))
        if (e.type === 'tool_end') outputs.push(e.output)
      },
    })
    await engine.run()
    return { events, outputs: outputs.join('\n') }
  }

  it('auto mode still asks before a private file, and a no keeps it closed', async () => {
    const { events, outputs } = await drive('auto', [{ content: '', toolCalls: [call('a', 'read_file', { path: '.env' })] }], false)
    expect(events.some((e) => e.type === 'approval_request' && /private file/.test(e.request.title))).toBe(true)
    expect(outputs).not.toMatch(/topsecret-123/)
  })
  it('bypass mode (highest permission) opens a private file without asking', async () => {
    const { events, outputs } = await drive('bypass', [{ content: '', toolCalls: [call('a', 'read_file', { path: '.env' })] }], false)
    expect(events.some((e) => e.type === 'approval_request')).toBe(false)
    expect(outputs).toMatch(/topsecret-123/)
  })
  it('auto mode still asks before the shell reads the home folder; bypass does not ask', async () => {
    const auto = await drive('auto', [{ content: '', toolCalls: [call('a', 'shell', { command: 'cat ~/.ssh/id_rsa' })] }], false)
    expect(auto.events.some((e) => e.type === 'approval_request' && /home folder/.test(e.request.title))).toBe(true)
    expect(auto.outputs).toMatch(/did not allow/)
    const bypass = await drive('bypass', [{ content: '', toolCalls: [call('a', 'shell', { command: 'cat .env' })] }], false)
    expect(bypass.events.some((e) => e.type === 'approval_request')).toBe(false)
    expect(bypass.outputs).toMatch(/topsecret-123/)
  })
  it('a headless run cannot open a private file — unless it is the owner\'s bypass run', async () => {
    for (const [permissions, secret] of [['auto', false], ['bypass', true]] as const) {
      const s = createSession(CreateSessionInput.parse({ kind: 'task', mode: 'build', objective: 'x', acceptance: ['x'], cwd: work, auto: false }), DEFAULT_CONFIG)
      s.config.permissions = permissions
      const outputs: string[] = []
      const engine = new Engine({ session: s, provider: new Scripted([{ content: '', toolCalls: [call('a', 'read_file', { path: '.env' })] }, { content: 'done', toolCalls: [] }]), onEvent: (e) => void (e.type === 'tool_end' && outputs.push(e.output)) })
      await engine.run()
      if (secret) expect(outputs.join('\n')).toMatch(/topsecret-123/)
      else {
        expect(outputs.join('\n')).toMatch(/nobody is here/)
        expect(outputs.join('\n')).not.toMatch(/topsecret/)
      }
    }
  })
})
