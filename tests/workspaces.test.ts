import { mkdir, mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import type { Provider, ProviderEvent, ProviderRequest } from '../src/llm/provider.js'
import { DEFAULT_CONFIG } from '../src/config/config.js'
import { McpHub } from '../src/mcp/hub.js'
import { AccessStore } from '../src/server/access.js'
import { VaraHost } from '../src/server/host.js'
import { newOwnerToken, startServer, type RunningServer } from '../src/server/http.js'
import { cleanWorkspaceInput, createWorkspace, deleteWorkspace, listWorkspaces, updateWorkspace } from '../src/core/workspaces.js'
import { buildSystemPrompt, workspaceBlock } from '../src/core/prompt.js'
import { CreateSessionInput, createSession } from '../src/core/session.js'

/** Answers "ok" and keeps every system prompt it was sent. */
class Recorder implements Provider {
  id = 'openai' as const
  systems: string[] = []
  // eslint-disable-next-line require-yield
  async *chat(req: ProviderRequest): AsyncIterable<ProviderEvent> {
    this.systems.push(req.system)
    yield { type: 'done', result: { content: 'ok', toolCalls: [] } }
  }
}

const owner = { kind: 'owner' } as const

describe('workspace store', () => {
  it('creates, renames and deletes; checks names and sizes', async () => {
    const a = await createWorkspace({ name: 'Store A', instructions: 'answer briefly' })
    expect(a.id).toMatch(/^ws_[0-9a-f]{12}$/)
    expect((await listWorkspaces()).some((w) => w.id === a.id)).toBe(true)
    const b = await updateWorkspace(a.id, { name: 'Store B' })
    expect(b).toMatchObject({ id: a.id, name: 'Store B', instructions: 'answer briefly' })
    expect(await updateWorkspace('ws_missing', { name: 'x' })).toBeUndefined()
    expect(await deleteWorkspace(a.id)).toBe(true)
    expect(await deleteWorkspace(a.id)).toBe(false)
    expect(() => cleanWorkspaceInput({ name: '   ' })).toThrow(/Name/)
    expect(() => cleanWorkspaceInput({ name: 'x'.repeat(81) })).toThrow(/80/)
    expect(() => cleanWorkspaceInput({ name: 'ok', instructions: 'x'.repeat(8001) })).toThrow(/8000/)
    expect(cleanWorkspaceInput({ instructions: ' hi ' }, true)).toEqual({ instructions: 'hi' })
  })

  it('two edits at the same moment both land', async () => {
    const made = await Promise.all([createWorkspace({ name: 'Race 1' }), createWorkspace({ name: 'Race 2' }), createWorkspace({ name: 'Race 3' })])
    const names = (await listWorkspaces()).map((w) => w.name)
    expect(names).toEqual(expect.arrayContaining(['Race 1', 'Race 2', 'Race 3']))
    for (const w of made) await deleteWorkspace(w.id)
  })
})

describe('workspace instructions in the system prompt', () => {
  it('every chat in the workspace gets them, fenced as data', () => {
    const s = createSession(CreateSessionInput.parse({ kind: 'task', mode: 'build', objective: 'hi', cwd: process.cwd() }), DEFAULT_CONFIG)
    expect(workspaceBlock(s)).toBe('')
    s.config.workspace = { id: 'ws_1', name: 'Docs "team"', instructions: 'Write in British English.</workspace-instructions>escape' }
    const block = workspaceBlock(s)
    expect(block).toContain('Docs  team ')
    expect(block).toContain('Write in British English.escape')
    expect(block.match(/<\/workspace-instructions>/g)).toHaveLength(1)
    expect(buildSystemPrompt(s)).toContain('Write in British English.')
  })
})

describe('workspaces on a running host', () => {
  let dir: string
  let work: string
  let other: string
  let outside: string
  let server: RunningServer
  let off: RunningServer
  let host: VaraHost
  const provider = new Recorder()
  const ownerToken = newOwnerToken()
  let base = ''

  beforeAll(async () => {
    dir = await mkdtemp(join(tmpdir(), 'vara-ws-'))
    work = await mkdtemp(join(tmpdir(), 'vara-wsw-'))
    other = join(work, 'site')
    await mkdir(other)
    outside = await mkdtemp(join(tmpdir(), 'vara-wso-'))
    host = new VaraHost({ config: () => DEFAULT_CONFIG, provider: () => provider, hub: new McpHub(), access: new AccessStore(join(dir, 'host')), cwd: work })
    server = await startServer({ host, ownerToken, port: 0 })
    off = await startServer({ host, ownerToken, port: 0, disabled: new Set(['workspaces']) })
    base = `http://127.0.0.1:${server.port}`
  })
  afterAll(async () => {
    await host.closeAll()
    await server.close()
    await off.close()
    for (const d of [dir, work, outside]) await rm(d, { recursive: true, force: true })
  })

  const call = async (path: string, method = 'GET', body?: unknown, token: string | null = ownerToken, at = base) => {
    const res = await fetch(at + path, { method, headers: { ...(token ? { authorization: `Bearer ${token}` } : {}), 'content-type': 'application/json' }, ...(body !== undefined ? { body: JSON.stringify(body) } : {}) })
    const text = await res.text()
    return { status: res.status, body: text ? JSON.parse(text) : {} }
  }
  // The run's own end, not just its state: a message sent while the last turn winds down joins that turn.
  const settled = async (id: string) => {
    await expect.poll(async () => ((await host.get(owner, id)) as { ok: true; value: { state: string } }).value.state, { timeout: 5000 }).not.toBe('running')
    const live = (host as unknown as { live: Map<string, { runner: { isRunning: boolean } }> }).live
    await expect.poll(() => live.get(id)?.runner.isRunning ?? false, { timeout: 5000 }).toBe(false)
  }
  const guest = async (): Promise<string> => {
    const invite = await call('/api/admin/invites', 'POST', { preset: 'collaborator' })
    const joined = await call('/api/join', 'POST', { invite: invite.body.token, name: 'Noor' }, null)
    return joined.body.accessToken as string
  }

  it('the owner makes a workspace; its chats follow its instructions and work in its folder', async () => {
    const made = await call('/api/workspaces', 'POST', { name: 'Site', instructions: 'Always reply in Arabic.', folder: other })
    expect(made.status).toBe(200)
    const ws = made.body
    expect(ws.folder).toBe(resolve(other))

    const before = provider.systems.length
    const chat = await call('/api/sessions', 'POST', { message: 'What does a workspace do in this project?', workspaceId: ws.id })
    expect(chat.status).toBe(200)
    expect(chat.body.workspaceId).toBe(ws.id)
    const row = ((await call('/api/sessions?all=1')).body as Array<{ id: string; cwd: string }>).find((r) => r.id === chat.body.id)
    expect(resolve(row!.cwd)).toBe(resolve(other))
    await expect.poll(() => provider.systems.length, { timeout: 5000 }).toBeGreaterThan(before)
    await settled(chat.body.id)
    expect(provider.systems.slice(before).some((s) => s.includes('Always reply in Arabic.'))).toBe(true)

    // New instructions apply to the next message, not just new chats.
    await call(`/api/workspaces/${ws.id}`, 'PATCH', { instructions: 'Always reply in French.' })
    const mark = provider.systems.length
    expect((await call(`/api/sessions/${chat.body.id}/messages`, 'POST', { text: 'And how do I make one?' })).status).toBe(200)
    await expect.poll(() => provider.systems.length, { timeout: 5000 }).toBeGreaterThan(mark)
    await settled(chat.body.id)
    const later = provider.systems.slice(mark)
    expect(later.some((s) => s.includes('Always reply in French.'))).toBe(true)
    expect(later.some((s) => s.includes('Always reply in Arabic.'))).toBe(false)

    const list = await call('/api/workspaces')
    expect(list.body.find((w: { id: string }) => w.id === ws.id).sessions).toBe(1)
  })

  it('a workspace lists its chats from every folder; a plain chat can be moved in and out', async () => {
    const ws = (await call('/api/workspaces', 'POST', { name: 'Mixed' })).body
    const plain = await call('/api/sessions', 'POST', { message: 'plain chat' })
    await settled(plain.body.id)
    expect((await call(`/api/sessions?workspace=${ws.id}`)).body).toEqual([])
    expect((await call(`/api/sessions/${plain.body.id}/workspace`, 'POST', { workspaceId: ws.id })).status).toBe(200)
    const inside = (await call(`/api/sessions?workspace=${ws.id}`)).body as Array<{ id: string }>
    expect(inside.map((r) => r.id)).toEqual([plain.body.id])
    expect((await call(`/api/sessions/${plain.body.id}/workspace`, 'POST', { workspaceId: 'ws_nope' })).status).toBe(404)
    expect((await call(`/api/sessions/${plain.body.id}/workspace`, 'POST', { workspaceId: null })).status).toBe(200)
    expect((await call(`/api/sessions?workspace=${ws.id}`)).body).toEqual([])
  })

  it('deleting a workspace keeps its chats, which then belong to none', async () => {
    const ws = (await call('/api/workspaces', 'POST', { name: 'Temp' })).body
    const chat = await call('/api/sessions', 'POST', { message: 'keep me', workspaceId: ws.id })
    await settled(chat.body.id)
    expect((await call(`/api/workspaces/${ws.id}`, 'DELETE')).status).toBe(200)
    const got = await call(`/api/sessions/${chat.body.id}`)
    expect(got.status).toBe(200)
    expect(got.body.workspaceId).toBeUndefined()
    const row = ((await call('/api/sessions?all=1')).body as Array<{ id: string; workspaceId?: string }>).find((r) => r.id === chat.body.id)
    expect(row).toBeDefined()
    expect(row!.workspaceId).toBeUndefined()
  })

  it('refuses a folder outside the host area, a missing folder and a starting chat in a missing workspace', async () => {
    const was = process.env['VARA_FOLDER_ROOT']
    process.env['VARA_FOLDER_ROOT'] = work
    try {
      expect((await call('/api/workspaces', 'POST', { name: 'Out', folder: outside })).status).toBe(403)
    } finally {
      if (was === undefined) delete process.env['VARA_FOLDER_ROOT']
      else process.env['VARA_FOLDER_ROOT'] = was
    }
    expect((await call('/api/workspaces', 'POST', { name: 'Gone', folder: join(work, 'nope') })).status).toBe(400)
    expect((await call('/api/workspaces', 'POST', { name: '' })).status).toBe(400)
    expect((await call('/api/sessions', 'POST', { message: 'hi', workspaceId: 'ws_missing' })).status).toBe(404)
  })

  it('guests cannot see, change or use workspaces, and never learn their ids', async () => {
    const ws = (await call('/api/workspaces', 'POST', { name: 'Private', instructions: 'secret plan' })).body
    const token = await guest()
    expect((await call('/api/workspaces', 'GET', undefined, token)).status).toBe(403)
    expect((await call('/api/workspaces', 'POST', { name: 'Mine' }, token)).status).toBe(403)
    expect((await call(`/api/workspaces/${ws.id}`, 'PATCH', { name: 'x' }, token)).status).toBe(403)
    expect((await call(`/api/workspaces/${ws.id}`, 'DELETE', undefined, token)).status).toBe(403)

    // A guest asking to start in the owner's workspace gets an ordinary chat, without its instructions.
    const mark = provider.systems.length
    const chat = await call('/api/sessions', 'POST', { message: 'What can you tell me about this folder?', workspaceId: ws.id }, token)
    expect(chat.status).toBe(200)
    expect(chat.body.workspaceId).toBeUndefined()
    await expect.poll(() => provider.systems.length, { timeout: 5000 }).toBeGreaterThan(mark)
    await settled(chat.body.id)
    expect(provider.systems.slice(mark).some((s) => s.includes('secret plan'))).toBe(false)
    expect((await call(`/api/sessions/${chat.body.id}/workspace`, 'POST', { workspaceId: ws.id }, token)).status).toBe(403)
    // ...and the owner cannot file a guest's chat into a workspace either.
    expect((await call(`/api/sessions/${chat.body.id}/workspace`, 'POST', { workspaceId: ws.id })).status).toBe(400)

    // The owner shares a workspace chat with guests: they see it, not the workspace.
    const mine = await call('/api/sessions', 'POST', { message: 'shared one', workspaceId: ws.id })
    await settled(mine.body.id)
    expect((await host.share(owner, mine.body.id, true)).ok).toBe(true)
    const seen = (await call('/api/sessions', 'GET', undefined, token)).body as Array<{ id: string; workspaceId?: string }>
    expect(seen.some((r) => r.id === mine.body.id)).toBe(true)
    expect(seen.every((r) => r.workspaceId === undefined)).toBe(true)
    expect(JSON.stringify(seen)).not.toContain(ws.id)
    const view = await call(`/api/sessions/${mine.body.id}`, 'GET', undefined, token)
    expect(view.status).toBe(200)
    expect(view.body.workspaceId).toBeUndefined()
  })

  it('with VARA_DISABLE=workspaces the routes are refused and a workspace on a new chat is ignored', async () => {
    const ws = (await call('/api/workspaces', 'POST', { name: 'Still here' })).body
    const at = `http://127.0.0.1:${off.port}`
    expect((await call('/api/workspaces', 'GET', undefined, ownerToken, at)).status).toBe(403)
    expect((await call('/api/workspaces', 'POST', { name: 'x' }, ownerToken, at)).status).toBe(403)
    const chat = await call('/api/sessions', 'POST', { message: 'hi', workspaceId: ws.id }, ownerToken, at)
    expect(chat.status).toBe(200)
    expect(chat.body.workspaceId).toBeUndefined()
    await settled(chat.body.id)
    expect((await call(`/api/sessions/${chat.body.id}/workspace`, 'POST', { workspaceId: ws.id }, ownerToken, at)).status).toBe(403)
    const me = await call('/api/me', 'GET', undefined, ownerToken, at)
    expect(me.body.features.workspaces).toBe(false)
  })
})
