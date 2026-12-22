import { existsSync, mkdirSync, mkdtempSync, readFileSync } from 'node:fs'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import type { Provider, ProviderEvent } from '../src/llm/provider.js'
import { DEFAULT_CONFIG, type VaraConfig } from '../src/config/config.js'
import { ensureProviders } from '../src/config/providers.js'
import { sessionDir } from '../src/config/paths.js'
import { addNote, memoryBlock, memoryFile, readNotes, writeNotes } from '../src/core/memory.js'
import { makeMemoryTool } from '../src/tools/memory-tool.js'
import type { ToolContext } from '../src/tools/types.js'
import { McpHub } from '../src/mcp/hub.js'
import { AccessStore } from '../src/server/access.js'
import { VaraHost } from '../src/server/host.js'
import { Manager } from '../src/server/manage.js'
import { newOwnerToken, startServer, type RunningServer } from '../src/server/http.js'

const tmp = () => mkdtempSync(join(tmpdir(), 'vara-smem-'))
/** A chat that was saved (its folder exists), as every real session is before it runs. */
const savedChat = (id: string) => (mkdirSync(sessionDir(id), { recursive: true }), id)
const ctx = (cwd: string, sessionId: string): ToolContext => ({ cwd, mode: 'build', sessionId, scope: `session:${sessionId}`, env: {}, allowPublish: false })

describe('memory for one chat (session scope)', () => {
  it("lives in the chat's own folder, apart from the project and the person", () => {
    const cwd = tmp()
    const id = savedChat('c0ffee01')
    addNote('session', cwd, 'call the feature Lantern in this chat', id)
    expect(memoryFile('session', cwd, id)).toBe(join(sessionDir(id), 'memory.md'))
    expect(readFileSync(join(sessionDir(id), 'memory.md'), 'utf8')).toContain('this chat only')
    expect(readNotes('session', cwd, id)).toEqual(['call the feature Lantern in this chat'])
    expect(readNotes('project', cwd)).toEqual([])
    expect(readNotes('session', cwd, savedChat('c0ffee02'))).toEqual([])
  })

  it('refuses a bad chat id and a chat that was never saved (no stray folder)', () => {
    const cwd = tmp()
    expect(() => memoryFile('session', cwd, '../../config')).toThrow()
    expect(() => memoryFile('session', cwd)).toThrow()
    expect(readNotes('session', cwd, '../x')).toEqual([])
    expect(() => addNote('session', cwd, 'x', 'notsaved1')).toThrow(/not saved/)
    expect(existsSync(sessionDir('notsaved1'))).toBe(false)
  })

  it("reaches that chat's prompt first, and no other chat's", () => {
    const cwd = tmp()
    const a = savedChat('aaaa0001')
    const b = savedChat('bbbb0001')
    writeNotes('project', cwd, ['tests live in spec/'])
    writeNotes('session', cwd, ['the user wants Arabic replies here'], a)
    const blockA = memoryBlock(cwd, 400, a)
    expect(blockA).toContain('## This chat only\n- the user wants Arabic replies here')
    expect(blockA.indexOf('This chat only')).toBeLessThan(blockA.indexOf('This project'))
    expect(memoryBlock(cwd, 400, b)).not.toContain('Arabic replies')
    expect(memoryBlock(cwd, 400)).not.toContain('Arabic replies')
    // Only the chat has notes: the block is still there.
    expect(memoryBlock(tmp(), 400, a)).toContain('Arabic replies')
  })

  it('the memory tool writes and lists this chat\'s notes with scope "session"', async () => {
    const cwd = tmp()
    const id = savedChat('dddd0001')
    const tool = makeMemoryTool(() => ({ enabled: true, agentWrites: 'auto', maxTokens: 400 }))
    const r = await tool.execute({ action: 'add', scope: 'session', text: 'deadline is Friday' }, ctx(cwd, id))
    expect(r.ok).toBe(true)
    expect(readNotes('session', cwd, id)).toEqual(['deadline is Friday'])
    expect(readNotes('project', cwd)).toEqual([])
    const view = await tool.execute({ action: 'view' }, ctx(cwd, id))
    expect(view.output).toContain('session: \n1. deadline is Friday')
    // A sub-agent's chat is never saved: refused, nothing written.
    const sub = await tool.execute({ action: 'add', scope: 'session', text: 'x' }, ctx(cwd, 'subagent1'))
    expect(sub.ok).toBe(false)
    expect(sub.output).toMatch(/not saved/)
  })

  it('asks with "this chat" in the approval title', async () => {
    const cwd = tmp()
    const id = savedChat('eeee0001')
    const tool = makeMemoryTool(() => ({ enabled: true, agentWrites: 'ask', maxTokens: 400 }))
    const titles: string[] = []
    await tool.execute({ action: 'add', scope: 'session', text: 'use the staging DB' }, { ...ctx(cwd, id), approve: async (q) => (titles.push(q.title), { approved: true }) })
    expect(titles[0]).toBe('Memory (this chat): remember: use the staging DB')
  })
})

class Echo implements Provider {
  id = 'openai' as const
  async *chat(): AsyncIterable<ProviderEvent> {
    yield { type: 'done', result: { content: 'hi', toolCalls: [] } }
  }
}

describe("web: a chat's notes (owner only)", () => {
  let dir: string
  let work: string
  let config: VaraConfig
  let host: VaraHost
  let server: RunningServer
  let base: string
  const ownerToken = newOwnerToken()

  beforeAll(async () => {
    dir = await mkdtemp(join(tmpdir(), 'vara-smemhost-'))
    work = await mkdtemp(join(tmpdir(), 'vara-smemhost-work-'))
    config = ensureProviders({ ...DEFAULT_CONFIG, memory: { ...DEFAULT_CONFIG.memory, enabled: true } })
    const manager = new Manager({
      config: () => config,
      apply: async (next) => void (config = next),
      hub: new McpHub(),
      cwd: work,
      discover: async () => [],
      check: async () => ({ status: 'ok', detail: '', latencyMs: 1 }),
      endpoint: async (e) => ({ type: e.type, baseUrl: e.baseUrl, apiKey: 'k' }),
      saveKey: async () => {},
      deleteKey: async () => true,
      secretNames: async () => [],
      keyState: async () => 'none',
      mapLimit: async (items, _l, fn) => Promise.all(items.map(fn)),
    })
    host = new VaraHost({ config: () => config, provider: () => new Echo(), hub: new McpHub(), access: new AccessStore(join(dir, 'host')), cwd: work })
    server = await startServer({ host, manager, ownerToken, port: 0, limits: { failures: 10_000, joins: 10_000 } })
    base = `http://127.0.0.1:${server.port}`
  })
  afterAll(async () => {
    await host.closeAll()
    await server.close()
    await rm(dir, { recursive: true, force: true })
    await rm(work, { recursive: true, force: true })
  })

  const call = async (path: string, token: string | null, method = 'GET', json?: unknown) => {
    const res = await fetch(base + path, {
      method,
      headers: { ...(token ? { authorization: `Bearer ${token}` } : {}), ...(json !== undefined ? { 'content-type': 'application/json' } : {}) },
      ...(json !== undefined ? { body: JSON.stringify(json) } : {}),
    })
    return { status: res.status, body: (await res.json().catch(() => ({}))) as any }
  }

  it("the owner reads and replaces one chat's notes; other chats and the project are untouched", async () => {
    const s = await call('/api/sessions', ownerToken, 'POST', { message: 'hello' })
    expect(s.status).toBe(200)
    const id = s.body.id as string
    const empty = await call(`/api/manage/memory/${id}`, ownerToken)
    expect(empty.status).toBe(200)
    expect(empty.body.session).toEqual({ file: join(sessionDir(id), 'memory.md'), notes: [] })
    const saved = await call(`/api/manage/memory/${id}`, ownerToken, 'PUT', { scope: 'session', notes: ['the logo is teal'] })
    expect(saved.status).toBe(200)
    expect(saved.body.session.notes).toEqual(['the logo is teal'])
    expect(readNotes('session', work, id)).toEqual(['the logo is teal'])
    expect(readNotes('project', work)).toEqual([])
    const secret = await call(`/api/manage/memory/${id}`, ownerToken, 'PUT', { scope: 'session', notes: ['password: hunter2hunter2'] })
    expect(secret.status).toBe(400)
    expect(readNotes('session', work, id)).toEqual(['the logo is teal'])
  })

  it('refuses a bad id, an unknown chat, and the session scope without a chat', async () => {
    expect((await call('/api/manage/memory/..%2F..%2Fconfig', ownerToken)).status).toBe(400)
    expect((await call('/api/manage/memory/feedf00d', ownerToken)).status).toBe(404)
    expect((await call('/api/manage/memory', ownerToken, 'PUT', { scope: 'session', notes: ['x'] })).status).toBe(400)
  })

  it("nobody but the owner can read or change a chat's notes", async () => {
    const s = await call('/api/sessions', ownerToken, 'POST', { message: 'private' })
    const id = s.body.id as string
    expect((await call(`/api/manage/memory/${id}`, null)).status).toBe(401)
    const invite = await call('/api/admin/invites', ownerToken, 'POST', { preset: 'collaborator' })
    const guest = (await call('/api/join', null, 'POST', { invite: invite.body.token, name: 'Noor' })).body.accessToken as string
    expect((await call(`/api/manage/memory/${id}`, guest)).status).toBe(403)
    expect((await call(`/api/manage/memory/${id}`, guest, 'PUT', { scope: 'session', notes: ['x'] })).status).toBe(403)
    expect(readNotes('session', work, id)).toEqual([])
  })
})
