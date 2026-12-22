import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { DEFAULT_CONFIG } from '../src/config/config.js'
import { createSession, CreateSessionInput } from '../src/core/session.js'
import { ensureStore, saveSession } from '../src/core/store.js'
import { sessionSearchTool } from '../src/tools/session-search.js'

let work: string
let other: string
beforeAll(async () => {
  await ensureStore()
  work = await mkdtemp(join(tmpdir(), 'vara-ss-'))
  other = await mkdtemp(join(tmpdir(), 'vara-ss2-'))
})
afterAll(async () => {
  await rm(work, { recursive: true, force: true })
  await rm(other, { recursive: true, force: true })
})

const make = async (cwd: string, objective: string, said: string) => {
  const s = createSession(CreateSessionInput.parse({ kind: 'task', mode: 'build', objective, acceptance: ['x'], cwd, auto: false }), DEFAULT_CONFIG)
  s.transcript.push({ role: 'user', content: said, at: new Date().toISOString() })
  await saveSession(s)
  return s
}

describe('session_search', () => {
  it('finds what was said in an earlier session of this folder, with its id, and not in other folders unless asked', async () => {
    const a = await make(work, 'tune the retry logic', 'We decided the retry logic uses exponential backoff with jitter, max 5 tries.')
    await make(other, 'something else', 'The retry logic in the other project is linear.')
    // The owner allows reading other chats (Settings → How it works → Read your other sessions); see the cases below for the other answers.
    const ctx = { cwd: work, mode: 'build' as const, sessionId: 'current', scope: 's', env: {}, allowPublish: false, admin: { system: { otherChats: () => 'all' } } } as never
    const here = await sessionSearchTool.execute({ query: 'retry logic' }, ctx)
    expect(here.ok).toBe(true)
    expect(here.output).toContain(a.id)
    expect(here.output).toContain('exponential backoff')
    expect(here.output).not.toContain('linear')
    const all = await sessionSearchTool.execute({ query: 'retry logic', allFolders: true }, ctx)
    expect(all.output).toContain('linear')
    expect((await sessionSearchTool.execute({ query: 'zebra unicorn' }, ctx)).output).toMatch(/No earlier session/)
  })

  it('with Other chats off it reads nothing; in a guest\'s chat never; in workspace scope only that workspace', async () => {
    await make(work, 'pricing chat', 'The pricing table lives in docs/PRICES.md.')
    const base = { cwd: work, mode: 'build' as const, scope: 's', env: {}, allowPublish: false }
    const off = await sessionSearchTool.execute({ query: 'pricing table' }, { ...base, sessionId: 'current', admin: { system: { otherChats: () => 'off' } } } as never)
    expect(off.ok).toBe(false)
    expect(off.output).toMatch(/Read your other sessions/)
    // No admin port and nothing in the saved config: off as well.
    expect((await sessionSearchTool.execute({ query: 'pricing table' }, { ...base, sessionId: 'current' } as never)).ok).toBe(false)

    const guest = createSession(CreateSessionInput.parse({ kind: 'task', mode: 'plan', objective: 'guest chat', cwd: work }), DEFAULT_CONFIG)
    guest.participant = { id: 'g1', name: 'Noor' }
    await saveSession(guest)
    const g = await sessionSearchTool.execute({ query: 'pricing table' }, { ...base, sessionId: guest.id } as never)
    expect(g.ok).toBe(false)
    expect(g.output).not.toContain('PRICES')

    const mate = await make(work, 'workspace mate', 'The invoice format is described in docs/INVOICE.md.')
    mate.workspaceId = 'ws_x'
    await saveSession(mate)
    await make(work, 'outsider', 'The invoice format elsewhere is CSV.')
    const me = createSession(CreateSessionInput.parse({ kind: 'task', mode: 'build', objective: 'me', cwd: work }), DEFAULT_CONFIG)
    me.workspaceId = 'ws_x'
    await saveSession(me)
    const ws = await sessionSearchTool.execute({ query: 'invoice format' }, { ...base, sessionId: me.id, admin: { system: { otherChats: () => 'workspace' } } } as never)
    expect(ws.output).toContain('INVOICE.md')
    expect(ws.output).not.toContain('CSV')
  })
})
