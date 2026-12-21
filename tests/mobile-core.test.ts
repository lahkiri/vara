import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { DEFAULT_CONFIG } from '../src/config/config.js'
import { sessionLog } from '../src/core/event-log.js'
import type { AssistantTurn, Provider, ProviderEvent, ProviderRequest } from '../src/llm/provider.js'
import { McpHub } from '../src/mcp/hub.js'
import { AccessStore } from '../src/server/access.js'
import { VaraHost } from '../src/server/host.js'
import { CAPABILITIES, newOwnerToken, PROTOCOL_VERSION, startServer, type RunningServer } from '../src/server/http.js'
import { PairedDevices } from '../src/server/paired.js'

/** Asks to run a command once for a task that mentions "echo inbox"; otherwise a plain "ok". */
class Scripted implements Provider {
  id = 'openai' as const
  constructor(public script: AssistantTurn[]) {}
  async *chat(req: ProviderRequest): AsyncIterable<ProviderEvent> {
    const text = JSON.stringify(req.messages)
    const wants = text.includes('echo inbox') && !text.includes('"role":"tool"')
    yield { type: 'done', result: wants ? shell('echo inbox') : { content: 'ok', toolCalls: [] } }
  }
}
const shell = (command: string): AssistantTurn => ({ content: '', toolCalls: [{ id: `c${Math.random()}`, name: 'shell', arguments: JSON.stringify({ command }) }] })

let dir: string
let server: RunningServer
let host: VaraHost
const provider = new Scripted([])
const ownerToken = newOwnerToken()
const base = (): string => `http://127.0.0.1:${server.port}`
const api = async (method: string, path: string, body?: unknown, token = ownerToken): Promise<{ status: number; body: any }> => {
  const r = await fetch(base() + path, { method, headers: { authorization: `Bearer ${token}`, ...(body ? { 'content-type': 'application/json' } : {}) }, body: body ? JSON.stringify(body) : undefined })
  return { status: r.status, body: await r.json().catch(() => null) }
}

beforeAll(async () => {
  dir = await mkdtemp(join(tmpdir(), 'vara-mcore-'))
  host = new VaraHost({
    config: () => ({ ...DEFAULT_CONFIG, agent: { ...DEFAULT_CONFIG.agent, shellApproval: 'all' } }),
    provider: () => provider,
    hub: new McpHub(),
    access: new AccessStore(join(dir, 'host')),
    cwd: dir,
    applyConfig: async (c) => c,
  })
  server = await startServer({ host, ownerToken, port: 0, paired: new PairedDevices(join(dir, 'host')), limits: { failures: 10_000, joins: 10_000 } })
})
afterAll(async () => {
  await host.closeAll()
  await server.close()
  await rm(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 })
})

async function guestToken(): Promise<string> {
  const inv = await api('POST', '/api/admin/invites', { preset: 'collaborator' })
  const g = await fetch(base() + '/api/join', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ invite: inv.body.token, name: 'Eve' }) })
  return ((await g.json()) as { accessToken: string }).accessToken
}

/** Read an SSE stream into parsed `{event, data}` records until `until` holds. */
async function readSse(path: string, until: (events: Array<{ event: string; data: any }>) => boolean, ms = 8000, during?: () => Promise<void>): Promise<Array<{ event: string; data: any }>> {
  const ctl = new AbortController()
  const res = await fetch(base() + path, { headers: { authorization: `Bearer ${ownerToken}` }, signal: ctl.signal })
  expect(res.status).toBe(200)
  const reader = res.body!.getReader()
  const dec = new TextDecoder()
  let buf = ''
  const out: Array<{ event: string; data: any }> = []
  const end = Date.now() + ms
  let started = false
  let pending: ReturnType<typeof reader.read> | null = null
  try {
    while (Date.now() < end && !until(out)) {
      // One read at a time, kept across the 100 ms looks at the clock: a read left behind would swallow the next event.
      pending ??= reader.read()
      const r = await Promise.race([pending, new Promise<null>((x) => setTimeout(() => x(null), 100))])
      if (!r) continue
      pending = null
      if (r.value) buf += dec.decode(r.value)
      if (r.done) break
      let i: number
      while ((i = buf.indexOf('\n\n')) >= 0) {
        const block = buf.slice(0, i)
        buf = buf.slice(i + 2)
        const ev = /^event: (.+)$/m.exec(block)?.[1] ?? 'message'
        const data = /^data: (.+)$/m.exec(block)?.[1]
        if (data) out.push({ event: ev, data: JSON.parse(data) })
      }
      if (!started && buf === '' && out.length && during) {
        started = true
        void during()
      }
    }
  } finally {
    ctl.abort()
  }
  return out
}

// VARA Mobile spec §5 (phone protocol): one inbox stream for every session, and retries that never do a thing twice.
describe('the host tells an app what it is', () => {
  it('GET /api/host: version, protocol and capabilities for everyone; the machine name and key fingerprint for the owner only', async () => {
    const owner = await api('GET', '/api/host')
    expect(owner.body).toMatchObject({ app: 'vara', protocolVersion: PROTOCOL_VERSION, capabilities: [...CAPABILITIES] })
    expect(typeof owner.body.name).toBe('string')
    expect(owner.body.fingerprint).toMatch(/^[A-Za-z0-9_-]{16}$/)
    const guest = await api('GET', '/api/host', undefined, await guestToken())
    expect(guest.status).toBe(200)
    expect(guest.body.name).toBeUndefined()
    expect(guest.body.fingerprint).toBeUndefined()
  })
})

describe('a retried request is done once', () => {
  it('creating a session twice with the same clientMsgId gives the same session, not two', async () => {
    const before = (await api('GET', '/api/sessions')).body.length
    const a = await api('POST', '/api/sessions', { message: 'hello once', clientMsgId: 'phone-create-0001' })
    const b = await api('POST', '/api/sessions', { message: 'hello once', clientMsgId: 'phone-create-0001' })
    expect(a.status).toBe(200)
    expect(b.body.id).toBe(a.body.id)
    expect((await api('GET', '/api/sessions')).body.length).toBe(before + 1)
  })

  it('sending a message twice with the same clientMsgId delivers it once, even after the host forgot (restart)', async () => {
    const s = await api('POST', '/api/sessions', { message: 'start' })
    await expect.poll(async () => (await api('GET', `/api/sessions/${s.body.id}`)).body.state, { timeout: 5000 }).not.toBe('running')
    const first = await api('POST', `/api/sessions/${s.body.id}/messages`, { text: 'only once', clientMsgId: 'phone-msg-0000001' })
    const again = await api('POST', `/api/sessions/${s.body.id}/messages`, { text: 'only once', clientMsgId: 'phone-msg-0000001' })
    expect(first.status).toBe(200)
    expect(again.status).toBe(200)
    // A new host (the in-memory record is gone) still finds it in the session log.
    const fresh = new VaraHost({ config: () => DEFAULT_CONFIG, provider: () => provider, hub: new McpHub(), access: new AccessStore(join(dir, 'host')), cwd: dir })
    const afterRestart = await fresh.send({ kind: 'owner' }, s.body.id, 'only once', undefined, 'phone-msg-0000001')
    expect(afterRestart).toMatchObject({ ok: true, value: { duplicate: true } })
    const copies = sessionLog(s.body.id).recent().filter((r) => r.event.type === 'message' && r.event.clientMsgId === 'phone-msg-0000001')
    expect(copies).toHaveLength(1)
    await fresh.closeAll()
  })

  it('a malformed clientMsgId is refused, and a guest cannot replay the owner\'s id into the owner\'s result', async () => {
    expect((await api('POST', '/api/sessions', { message: 'x', clientMsgId: 'bad id!' })).status).toBe(400)
    const g = await guestToken()
    const mine = await api('POST', '/api/sessions', { message: 'owner task', clientMsgId: 'shared-id-0000001' })
    const theirs = await api('POST', '/api/sessions', { message: 'guest task', clientMsgId: 'shared-id-0000001' }, g)
    expect(theirs.status).toBe(200)
    expect(theirs.body.id).not.toBe(mine.body.id)
  })
})

describe('the owner\'s inbox across sessions', () => {
  it('streams what waits, approval requests and answers from any device, and the end of a run; /api/approvals lists what waits', async () => {
    let sessionId = ''
    let approvalId = ''
    const events = await readSse(
      '/api/inbox/events',
      (ev) => ev.some((e) => e.event === 'item' && e.data.event.type === 'state' && e.data.sessionId === sessionId && ['completed', 'ready', 'waiting_user'].includes(e.data.event.state) && ev.some((x) => x.data.event?.type === 'approval_resolved')),
      15_000,
      async () => {
        const s = await api('POST', '/api/sessions', { message: 'run echo inbox', kind: 'task' })
        sessionId = s.body.id
        await expect.poll(async () => ((await api('GET', '/api/approvals')).body as Array<{ sessionId: string }>).filter((i) => i.sessionId === sessionId).length, { timeout: 5000 }).toBe(1)
        const listed = (await api('GET', '/api/approvals')).body.find((i: { sessionId: string }) => i.sessionId === sessionId)
        approvalId = listed.event.request.id
        expect(listed.title).toContain('echo inbox')
        const ok = await api('POST', `/api/sessions/${sessionId}/approvals/${approvalId}`, { approved: true })
        expect(ok.status).toBe(200)
        // the same answer again (the phone lost the reply) is fine; the opposite one is a conflict
        expect((await api('POST', `/api/sessions/${sessionId}/approvals/${approvalId}`, { approved: true })).status).toBe(200)
        expect((await api('POST', `/api/sessions/${sessionId}/approvals/${approvalId}`, { approved: false })).status).toBe(409)
      },
    )
    expect(events[0]!.event).toBe('pending')
    const items = events.filter((e) => e.event === 'item' && e.data.sessionId === sessionId).map((e) => e.data.event.type)
    expect(items).toContain('approval_request')
    expect(items).toContain('approval_resolved')
    expect(items).toContain('state')
    // nothing noisy: no text deltas or tool output in the inbox
    expect(events.every((e) => e.event !== 'item' || ['approval_request', 'approval_resolved', 'question', 'question_answered', 'state'].includes(e.data.event.type))).toBe(true)
  })

  it('a guest gets neither the inbox nor the approvals list', async () => {
    const g = await guestToken()
    expect((await fetch(base() + '/api/inbox/events', { headers: { authorization: `Bearer ${g}` } })).status).toBe(403)
    expect((await api('GET', '/api/approvals', undefined, g)).status).toBe(403)
  })
})
