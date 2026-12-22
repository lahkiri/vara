import { mkdtemp, rm } from 'node:fs/promises'
import { homedir, tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import type { AssistantTurn, Provider, ProviderEvent } from '../src/llm/provider.js'
import { DEFAULT_CONFIG, type VaraConfig } from '../src/config/config.js'
import { McpHub } from '../src/mcp/hub.js'
import { AccessStore } from '../src/server/access.js'
import { VaraHost } from '../src/server/host.js'
import { Manager, type ManagerDeps } from '../src/server/manage.js'
import { grantProblem, newOwnerToken, qrRows, sanitizeGrant, startServer, type RunningServer } from '../src/server/http.js'
import { appendLog, listJobs, removeJob, type Job } from '../src/schedule/store.js'

/**
 * The phone app's Workspaces, Team/guests and Scheduling screens, from the host's side: the same routes
 * the app calls, owner-only, with the grant rules that keep a form from widening a guest's access by
 * accident (a cap of 0 is refused; emptying a cap clears it only when sent as null).
 */

class Echo implements Provider {
  id = 'openai' as const
  async *chat(): AsyncIterable<ProviderEvent> {
    const turn: AssistantTurn = { content: 'hi', toolCalls: [] }
    yield { type: 'text', delta: 'hi' }
    yield { type: 'done', result: turn }
  }
}

let dir: string
let work: string
let config: VaraConfig
let manager: Manager
let host: VaraHost
let server: RunningServer
let base: string
const ownerToken = newOwnerToken()

/** The fake runner: records the job, then waits until the test lets it finish. */
const ran: Job[] = []
let finishRun: (() => void) | null = null

beforeAll(async () => {
  dir = await mkdtemp(join(tmpdir(), 'vara-wgs-'))
  work = await mkdtemp(join(tmpdir(), 'vara-wgs-work-'))
  config = { ...DEFAULT_CONFIG }
  manager = new Manager({
    config: () => config,
    apply: async (next: VaraConfig) => void (config = next),
    hub: new McpHub(),
    cwd: work,
    scheduleRun: (job: Job) =>
      new Promise((resolve) => {
        ran.push(job)
        finishRun = () => resolve({ ok: true, note: 'ready (session test)' })
      }),
  } as unknown as ManagerDeps)
  host = new VaraHost({ config: () => config, provider: () => new Echo(), hub: new McpHub(), access: new AccessStore(join(dir, 'host')), cwd: work })
  server = await startServer({ host, manager, ownerToken, port: 0, limits: { failures: 10_000, joins: 10_000 } })
  base = `http://127.0.0.1:${server.port}`
})
afterAll(async () => {
  for (const j of listJobs()) removeJob(j.id)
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
  const text = await res.text()
  let body: any = text
  try {
    body = JSON.parse(text)
  } catch {
    /* text */
  }
  return { status: res.status, body }
}

const route = (method: string, parts: string[], body: Record<string, unknown> = {}) => manager.route(method, parts, body)
const value = (r: Awaited<ReturnType<typeof route>>): any => {
  expect(r.ok).toBe(true)
  return (r as { value: unknown }).value
}

describe('scheduling from the app (owner manage routes)', () => {
  it('is off by default, refuses jobs while off, and validates its limits', async () => {
    const s = value(await route('GET', ['schedule']))
    expect(s).toMatchObject({ enabled: false, maxJobs: 10, maxRunMinutes: 20, minIntervalMinutes: 5, canRun: true, jobs: [] })
    expect((await route('POST', ['schedule', 'jobs'], { spec: 'every 1h', prompt: 'x' })).ok).toBe(false)
    expect((await route('PATCH', ['schedule'], { maxJobs: 0 })).ok).toBe(false)
    expect((await route('PATCH', ['schedule'], { maxRunMinutes: 241 })).ok).toBe(false)
    expect((await route('PATCH', ['schedule'], {})).ok).toBe(false)
    const on = value(await route('PATCH', ['schedule'], { enabled: true, maxJobs: 5 }))
    expect(on).toMatchObject({ enabled: true, maxJobs: 5 })
    expect(config.schedule.enabled).toBe(true)
  })

  it('adds, edits, pauses, resumes and removes a job; bad input is refused with the reason', async () => {
    const added = value(await route('POST', ['schedule', 'jobs'], { spec: 'every 1h', prompt: 'review the branch', name: 'morning' }))
    expect(added.jobs).toHaveLength(1)
    const job = added.jobs[0]
    expect(job).toMatchObject({ name: 'morning', mode: 'plan', paused: false, cwd: work, running: false })
    expect(new Date(job.nextAt).getTime()).toBeGreaterThan(Date.now())

    expect((await route('POST', ['schedule', 'jobs'], { spec: 'every 1h', prompt: 'x', name: 'morning' })).ok).toBe(false)
    expect((await route('POST', ['schedule', 'jobs'], { spec: 'whenever', prompt: 'x' })).ok).toBe(false)
    expect((await route('POST', ['schedule', 'jobs'], { spec: 'every 1m', prompt: 'x' })).ok).toBe(false)
    expect((await route('POST', ['schedule', 'jobs'], { spec: 'every 1h', prompt: '  ' })).ok).toBe(false)
    expect((await route('POST', ['schedule', 'jobs'], { spec: 'every 1h', prompt: 'x', cwd: homedir() })).ok).toBe(false)
    expect((await route('POST', ['schedule', 'jobs'], { spec: 'every 1h', prompt: 'x', cwd: join(work, 'nope') })).ok).toBe(false)
    expect((await route('POST', ['schedule', 'jobs'], { spec: 'every 1h', prompt: 'x', mode: 'bypass' })).ok).toBe(false)

    const edited = value(await route('PATCH', ['schedule', 'jobs', job.id], { spec: '0 9 * * 1-5', prompt: 'check the tests', mode: 'build' }))
    expect(edited.jobs[0]).toMatchObject({ spec: '0 9 * * 1-5', prompt: 'check the tests', mode: 'build' })
    expect(new Date(edited.jobs[0].nextAt).getHours()).toBe(9)

    const paused = value(await route('PATCH', ['schedule', 'jobs', job.id], { paused: true }))
    expect(paused.jobs[0].paused).toBe(true)
    const resumed = value(await route('PATCH', ['schedule', 'jobs', job.id], { paused: false }))
    expect(resumed.jobs[0].paused).toBe(false)
    expect(new Date(resumed.jobs[0].nextAt).getTime()).toBeGreaterThan(Date.now())
    expect((await route('PATCH', ['schedule', 'jobs', 'nope'], { paused: true })).ok).toBe(false)
  })

  it('runs a job now in the background, refuses a second run, and serves its log', async () => {
    const job = value(await route('GET', ['schedule'])).jobs[0]
    appendLog(job.id, 'earlier run output\n')
    const started = value(await route('POST', ['schedule', 'jobs', job.id, 'run']))
    expect(started.jobs[0].running).toBe(true)
    expect(ran.map((j) => j.id)).toEqual([job.id])
    expect((await route('POST', ['schedule', 'jobs', job.id, 'run'])).ok).toBe(false)
    expect((await route('PATCH', ['schedule', 'jobs', job.id], { prompt: 'changed mid-run' })).ok).toBe(false)
    expect((await route('DELETE', ['schedule', 'jobs', job.id])).ok).toBe(false)
    // Pausing mid-run is allowed: it stops the next run, not this one.
    expect((await route('PATCH', ['schedule', 'jobs', job.id], { paused: true })).ok).toBe(true)

    const log = value(await route('GET', ['schedule', 'jobs', job.id, 'log']))
    expect(log.log).toContain('earlier run output')

    finishRun?.()
    await new Promise((r) => setTimeout(r, 20))
    const after = value(await route('PATCH', ['schedule', 'jobs', job.id], { paused: false }))
    expect(after.jobs[0].running).toBe(false)
    const removed = value(await route('DELETE', ['schedule', 'jobs', job.id]))
    expect(removed.jobs).toEqual([])
  })
})

describe('team and workspaces from the app (owner only)', () => {
  it('a guest reaches none of workspaces, team or scheduling', async () => {
    const inv = await call('/api/admin/invites', ownerToken, 'POST', { preset: 'collaborator' })
    expect(inv.status).toBe(200)
    const joined = await call('/api/join', null, 'POST', { invite: inv.body.token, name: 'Sam' })
    expect(joined.status).toBe(200)
    const guest = joined.body.accessToken as string
    for (const [method, path] of [
      ['GET', '/api/workspaces'],
      ['POST', '/api/workspaces'],
      ['GET', '/api/admin/overview'],
      ['GET', '/api/admin/guests'],
      ['GET', '/api/admin/invites'],
      ['GET', '/api/manage/schedule'],
      ['PATCH', '/api/manage/schedule'],
    ] as const) {
      const r = await call(path, guest, method, method === 'GET' ? undefined : {})
      expect(r.status, `${method} ${path}`).toBe(403)
    }
  })

  it('an invite keeps its preset untouched, becomes custom when changed, and carries a QR', async () => {
    const plain = await call('/api/admin/invites', ownerToken, 'POST', { preset: 'viewer', label: 'look', ttlMinutes: 60, maxUses: 2 })
    expect(plain.status).toBe(200)
    expect(plain.body.grant.preset).toBe('viewer')
    expect(plain.body.link).toContain('/join/')
    expect(Array.isArray(plain.body.qr)).toBe(true)
    expect(plain.body.qr.length).toBeGreaterThan(20)
    expect(plain.body.qr.every((row: string) => row.length === plain.body.qr.length && /^[01]+$/.test(row))).toBe(true)

    const changed = await call('/api/admin/invites', ownerToken, 'POST', { preset: 'viewer', grant: { ownSession: true, maxModelCalls: 50 } })
    expect(changed.body.grant).toMatchObject({ preset: 'custom', ownSession: true, maxModelCalls: 50 })

    // A typed 0 must never become "no limit".
    expect((await call('/api/admin/invites', ownerToken, 'POST', { preset: 'viewer', grant: { maxModelCalls: 0 } })).status).toBe(400)
    expect((await call('/api/admin/invites', ownerToken, 'POST', { preset: 'viewer', grant: { maxCostUsd: -1 } })).status).toBe(400)
  })

  it('editing a guest: emptying a cap clears it (null), a 0 is refused and changes nothing', async () => {
    const inv = await call('/api/admin/invites', ownerToken, 'POST', { preset: 'collaborator', grant: { maxModelCalls: 10, maxCostUsd: 2 } })
    const joined = await call('/api/join', null, 'POST', { invite: inv.body.token, name: 'Capped' })
    const guests = await call('/api/admin/guests', ownerToken)
    const guest = guests.body.find((g: any) => g.name === 'Capped')
    expect(guest.grant).toMatchObject({ maxModelCalls: 10, maxCostUsd: 2 })

    const refused = await call(`/api/admin/guests/${guest.id}`, ownerToken, 'PATCH', { grant: { ...guest.grant, maxModelCalls: 0 } })
    expect(refused.status).toBe(400)
    const still = (await call('/api/admin/guests', ownerToken)).body.find((g: any) => g.id === guest.id)
    expect(still.grant.maxModelCalls).toBe(10)

    const cleared = await call(`/api/admin/guests/${guest.id}`, ownerToken, 'PATCH', {
      grant: { ...guest.grant, maxModelCalls: null, maxCostUsd: null, mode: 'plan', canChangeMode: true },
    })
    expect(cleared.status).toBe(200)
    expect(cleared.body.maxModelCalls).toBeUndefined()
    expect(cleared.body.maxCostUsd).toBeUndefined()
    // Plan is the ceiling: can-change-mode is clamped off, whatever the form sent.
    expect(cleared.body.canChangeMode).toBe(false)
    expect(joined.status).toBe(200)
  })

  it('grant validation and sanitising, directly', () => {
    expect(grantProblem(undefined)).toBeNull()
    expect(grantProblem({ maxModelCalls: null, maxCostUsd: null, expiresAt: null })).toBeNull()
    expect(grantProblem({ maxModelCalls: 0 })).toContain('empty for no limit')
    expect(grantProblem({ maxCostUsd: Number.NaN })).toContain('empty for no limit')
    expect(sanitizeGrant({ maxModelCalls: null, allowedModels: [' a ', '', 3, 'b'], junk: true })).toEqual({ maxModelCalls: null, allowedModels: ['a', 'b'] })
    expect(qrRows('https://example.com/join/abc').length).toBeGreaterThan(20)
  })

  it('workspaces: create, list with chat counts, edit and delete keep the chats', async () => {
    const made = await call('/api/workspaces', ownerToken, 'POST', { name: 'VARA', instructions: 'Be brief.', folder: '' })
    expect(made.status).toBe(200)
    const id = made.body.id as string
    const list = await call('/api/workspaces', ownerToken)
    expect(list.body.find((w: any) => w.id === id)).toMatchObject({ name: 'VARA', instructions: 'Be brief.', sessions: 0 })
    const edited = await call(`/api/workspaces/${id}`, ownerToken, 'PATCH', { name: 'VARA app', instructions: '', folder: work })
    expect(edited.body).toMatchObject({ name: 'VARA app', instructions: '', folder: work })
    expect((await call('/api/workspaces', ownerToken, 'POST', { name: '  ' })).status).toBe(400)
    expect((await call(`/api/workspaces/${id}`, ownerToken, 'DELETE')).status).toBe(200)
    expect((await call('/api/workspaces', ownerToken)).body.some((w: any) => w.id === id)).toBe(false)
  })
})
