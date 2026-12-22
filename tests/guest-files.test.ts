import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { mkdtemp, mkdir, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { spawnSync } from 'node:child_process'
import type { AssistantTurn, Provider, ProviderEvent } from '../src/llm/provider.js'
import type { ToolContext } from '../src/tools/types.js'
import { makeGlobTool, makeGrepTool } from '../src/tools/search.js'
import { listDirTool, readFileTool, writeFileTool } from '../src/tools/fs-tools.js'
import { DEFAULT_CONFIG } from '../src/config/config.js'
import { Engine } from '../src/core/engine.js'
import { createSession, CreateSessionInput } from '../src/core/session.js'

const HAS_RG = spawnSync('rg', ['--version']).status === 0
const engines = (HAS_RG ? ['ripgrep', 'node'] : ['node']) as Array<'ripgrep' | 'node'>

let work: string
let owner: ToolContext
let guest: ToolContext

beforeAll(async () => {
  work = await mkdtemp(join(tmpdir(), 'vara-guestfiles-'))
  await mkdir(join(work, 'src'), { recursive: true })
  await mkdir(join(work, 'config'), { recursive: true })
  await mkdir(join(work, '.github', 'workflows'), { recursive: true })
  await writeFile(join(work, '.env'), 'DB_PASSWORD=OWNER-SECRET-1\n')
  await writeFile(join(work, 'server.key'), '-----BEGIN PRIVATE KEY----- OWNER-SECRET-2\n')
  await writeFile(join(work, 'config', 'credentials.json'), '{"token":"OWNER-SECRET-3"}\n')
  await writeFile(join(work, 'src', 'app.ts'), 'export const label = "OWNER-SECRET is not here, only a word"\n')
  await writeFile(join(work, '.github', 'workflows', 'ci.yml'), 'name: ci # OWNER-SECRET mention in a project file\n')
  owner = { cwd: work, mode: 'build', sessionId: 'o', scope: 'session:o', env: {}, allowPublish: false }
  guest = { ...owner, sessionId: 'g', scope: 'session:g', guest: true }
})
afterAll(async () => {
  await rm(work, { recursive: true, force: true })
})

describe("a guest's agent cannot reach the owner's private files", () => {
  it('read_file refuses .env, keys and credentials for a guest; the owner reads them only after a yes', async () => {
    for (const p of ['.env', 'server.key', 'config/credentials.json', './config/../.env']) {
      const r = await readFileTool.execute({ path: p }, guest)
      expect(r.ok, p).toBe(false)
      expect(r.output).toMatch(/private files/)
      expect(r.output).not.toContain('OWNER-SECRET')
    }
    expect((await readFileTool.execute({ path: 'src/app.ts' }, guest)).ok).toBe(true)
    expect((await readFileTool.execute({ path: '.github/workflows/ci.yml' }, guest)).ok).toBe(true)
    // The owner's agent opens one only with the person's yes (security/private-access.ts).
    expect((await readFileTool.execute({ path: '.env' }, owner)).output).not.toContain('OWNER-SECRET-1')
    expect((await readFileTool.execute({ path: '.env' }, { ...owner, approvePrivate: async () => ({ approved: true }) })).output).toContain('OWNER-SECRET-1')
  })

  it('a guest cannot overwrite them either', async () => {
    const r = await writeFileTool.execute({ path: '.env', content: 'X=1' }, guest)
    expect(r.ok).toBe(false)
  })

  it('list_dir, glob and grep leave them out for a guest (both search engines)', async () => {
    // Windows prints src\app.ts: compare with forward slashes.
    const slash = (s: string) => s.replace(/\\/g, '/')
    const list = slash((await listDirTool.execute({ path: '.', depth: 3 }, guest)).output)
    expect(list).not.toMatch(/\.env|server\.key|credentials\.json/)
    expect(list).toContain('src/app.ts')
    expect(list).toContain('.github')
    for (const e of engines) {
      const g = slash((await makeGlobTool(e).execute({ pattern: '**/*', hidden: true }, guest)).output)
      expect(g, e).not.toMatch(/\.env|server\.key|credentials\.json/)
      expect(g, e).toContain('src/app.ts')
      const hits = slash((await makeGrepTool(e).execute({ pattern: 'OWNER-SECRET' }, guest)).output)
      expect(hits, e).not.toMatch(/OWNER-SECRET-\d/)
      expect(hits, e).toContain('src/app.ts')
      const direct = await makeGrepTool(e).execute({ pattern: 'OWNER', path: 'server.key' }, guest)
      expect(direct.ok, e).toBe(false)
    }
    // The owner's own search leaves them out too, unless the owner opened private files (agent.privacy: open).
    expect((await makeGrepTool('node').execute({ pattern: 'OWNER-SECRET-2' }, owner)).output).not.toContain('server.key')
    expect((await makeGrepTool('node').execute({ pattern: 'OWNER-SECRET-2' }, { ...owner, privacy: 'open' })).output).toContain('server.key')
  })

  it("the engine marks a guest's session, so its tools refuse (end to end)", async () => {
    class Scripted implements Provider {
      id = 'openai' as const
      constructor(private readonly script: AssistantTurn[]) {}
      async *chat(): AsyncIterable<ProviderEvent> {
        yield { type: 'done', result: this.script.shift() ?? { content: 'done', toolCalls: [] } }
      }
    }
    const s = createSession(CreateSessionInput.parse({ kind: 'task', mode: 'plan', objective: 'read the env', acceptance: ['x'], cwd: work, auto: false }), DEFAULT_CONFIG)
    s.participant = { id: 'g1', name: 'Noor' }
    await new Engine({ session: s, provider: new Scripted([{ content: '', toolCalls: [{ id: 'r', name: 'read_file', arguments: JSON.stringify({ path: '.env' }) }] }, { content: 'done', toolCalls: [] }]) }).run()
    const out = s.transcript.filter((m) => m.toolName === 'read_file').map((m) => m.content).join('\n')
    expect(out).toMatch(/private files/)
    expect(out).not.toContain('OWNER-SECRET-1')
  })
})
