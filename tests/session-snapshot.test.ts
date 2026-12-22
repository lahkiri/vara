import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { DEFAULT_CONFIG } from '../src/config/config.js'
import type { Provider, ProviderEvent, ProviderRequest } from '../src/llm/provider.js'
import { McpHub } from '../src/mcp/hub.js'
import { AccessStore } from '../src/server/access.js'
import { VaraHost, type SessionView } from '../src/server/host.js'

/** Writes one half, waits to be let on, then writes the other (or is cut off by a pause). */
class Slow implements Provider {
  id = 'openai' as const
  go!: () => void
  calls = 0
  constructor(private readonly work = false) {}
  async *chat(req: ProviderRequest): AsyncIterable<ProviderEvent> {
    this.calls++
    if (this.work && this.calls === 1) {
      yield { type: 'done', result: { content: '', toolCalls: [{ id: 'c1', name: 'list_dir', arguments: '{"path":"."}' }] } }
      return
    }
    yield { type: 'text', delta: 'The first half, ' }
    await new Promise<void>((resolve) => {
      this.go = resolve
      req.signal?.addEventListener('abort', () => resolve())
    })
    if (req.signal?.aborted) throw new Error('aborted')
    yield { type: 'text', delta: 'and the second.' }
    yield { type: 'done', result: { content: 'The first half, and the second.', toolCalls: [] } }
  }
}

const owner = { kind: 'owner' as const }
const open: Array<() => Promise<void>> = []
afterEach(async () => {
  while (open.length) await open.pop()!()
})

async function start(message: string, provider: Slow): Promise<{ host: VaraHost; id: string; view: () => Promise<SessionView> }> {
  const dir = await mkdtemp(join(tmpdir(), 'vara-snap-'))
  const host = new VaraHost({ config: () => DEFAULT_CONFIG, provider: () => provider, hub: new McpHub(), access: new AccessStore(join(dir, 'host')), cwd: dir })
  open.push(async () => (await host.closeAll(), await rm(dir, { recursive: true, force: true }).catch(() => undefined)))
  const r = await host.create(owner, { message, ...(message.startsWith('Fix') ? { kind: 'task' as const } : {}) })
  if (!r.ok) throw new Error(r.error)
  const id = r.value.id
  return { host, id, view: async () => ((await host.get(owner, id)) as { ok: true; value: SessionView }).value }
}
const said = (v: SessionView): string[] => v.transcript.map((m) => `${m.role}: ${m.content}`)

describe('a snapshot taken at any moment', () => {
  it('holds the half-written reply, and the events after its number are exactly the rest', async () => {
    const p = new Slow()
    const s = await start('hello', p)
    await expect.poll(async () => (await s.view()).draft, { timeout: 5000 }).toBe('The first half, ')
    const v = await s.view()
    expect(said(v)).toEqual(['user: hello'])
    p.go()
    await expect.poll(async () => (await s.view()).state, { timeout: 5000 }).toBe('ready')
    const sub = await s.host.subscribe(owner, s.id, v.seq, { send: () => undefined, close: () => undefined })
    if (!sub.ok) throw new Error(sub.error)
    sub.value.unsubscribe()
    const rest = sub.value.backlog.filter((e) => e.event.type === 'text').map((e) => (e.event as { delta: string }).delta).join('')
    expect(v.draft! + rest).toBe('The first half, and the second.')
    const done = await s.view()
    expect(done.draft).toBeUndefined()
    expect(said(done)).toEqual(['user: hello', 'assistant: The first half, and the second.'])
  })

  it('a reply cut short by a pause stays in the conversation', async () => {
    const s = await start('hello', new Slow())
    await expect.poll(async () => (await s.view()).draft, { timeout: 5000 }).toBeTruthy()
    await s.host.pause(owner, s.id)
    await expect.poll(async () => (await s.view()).state, { timeout: 5000 }).toBe('paused')
    const v = await s.view()
    expect(said(v).at(-1)).toBe('assistant: The first half, ')
    expect(v.problem).toEqual({ code: 'you_paused' })
  })

  it('a message sent while the agent works is there at once, and still there after the agent has read it', async () => {
    const p = new Slow(true)
    const s = await start('Fix the failing test in this project and run the tests', p)
    await expect.poll(async () => (await s.view()).draft, { timeout: 8000 }).toBeTruthy()
    await s.host.send(owner, s.id, 'and use tabs')
    const waiting = (await s.view()).transcript.at(-1)
    expect(waiting).toMatchObject({ role: 'user', content: 'and use tabs', queued: true })
    p.go()
    await expect.poll(async () => (await s.view()).transcript.some((m) => m.content === 'and use tabs' && !(m as { queued?: boolean }).queued), { timeout: 8000 }).toBe(true)
    expect(said(await s.view()).some((x) => x.includes('FOLLOW-UP'))).toBe(false)
  })
})
