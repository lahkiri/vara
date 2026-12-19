import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { streamEvents } from '../ui/src/api'
import { DEFAULT_CONFIG } from '../src/config/config.js'
import type { Provider, ProviderEvent } from '../src/llm/provider.js'
import { McpHub } from '../src/mcp/hub.js'
import { AccessStore } from '../src/server/access.js'
import { VaraHost, type StampedEvent } from '../src/server/host.js'
import { dropSessionLog } from '../src/core/event-log.js'

/**
 * A host behind a tunnel or on a phone network can lose its line without the socket ever
 * closing, and a host can restart while a tab is open. Neither may leave the page frozen or
 * silently missing events.
 */

const enc = new TextEncoder()

/** A fetch whose streams send `frames` and then stay silent (a half-open line) until aborted. */
function silentAfter(frames: (call: number) => string) {
  const calls: string[] = []
  const impl = (async (url: string, init?: RequestInit) => {
    calls.push(url)
    const n = calls.length
    const body = new ReadableStream<Uint8Array>({
      start(c) {
        c.enqueue(enc.encode(frames(n)))
        init?.signal?.addEventListener('abort', () => c.error(new DOMException('aborted', 'AbortError')))
      },
    })
    return new Response(body, { status: 200 })
  }) as typeof fetch
  return { impl, calls }
}

const stops: Array<() => void> = []
afterEach(() => {
  while (stops.length) stops.pop()!()
})

describe('the live event stream in the browser', () => {
  it('drops a line that went quiet, reopens it after the last event id, and flags the reconnect', async () => {
    const f = silentAfter((n) => (n === 1 ? ': connected\n\nid: 41\ndata: {"type":"state","state":"running"}\n\n' : ': connected\n\n'))
    const status: Array<[boolean, boolean | undefined]> = []
    const events: string[] = []
    stops.push(streamEvents('s1', { onEvent: (e) => events.push(e.type), onStatus: (up, again) => status.push([up, again]) }, { idleMs: 60, fetchImpl: f.impl, wake: { add: () => () => undefined } }))
    await expect.poll(() => f.calls.length, { timeout: 3000 }).toBeGreaterThanOrEqual(2)
    expect(f.calls[0]).toContain('after=0')
    expect(f.calls[1]).toContain('after=41')
    expect(events).toEqual(['state'])
    await expect.poll(() => status.some(([up, again]) => up && again === true), { timeout: 3000 }).toBe(true)
    expect(status[0]).toEqual([true, false])
  })

  it('a line that keeps getting the host\'s pings is not dropped', async () => {
    let pinger: ReturnType<typeof setInterval> | undefined
    const calls: string[] = []
    const impl = (async (url: string, init?: RequestInit) => {
      calls.push(url)
      const body = new ReadableStream<Uint8Array>({
        start(c) {
          c.enqueue(enc.encode(': connected\n\n'))
          pinger = setInterval(() => c.enqueue(enc.encode(': ping\n\n')), 20)
          init?.signal?.addEventListener('abort', () => {
            clearInterval(pinger)
            c.error(new DOMException('aborted', 'AbortError'))
          })
        },
      })
      return new Response(body, { status: 200 })
    }) as typeof fetch
    stops.push(streamEvents('s2', { onEvent: () => undefined, onStatus: () => undefined }, { idleMs: 100, fetchImpl: impl, wake: { add: () => () => undefined } }))
    await new Promise((r) => setTimeout(r, 400))
    clearInterval(pinger)
    expect(calls).toHaveLength(1)
  })

  it('coming back online retries at once instead of waiting out the backoff', async () => {
    let wake: () => void = () => undefined
    let n = 0
    const impl = (async () => {
      n += 1
      if (n < 4) return new Response('down', { status: 502 }) // the tunnel answers but the host is gone
      return new Response(new ReadableStream({ start: (c) => c.enqueue(enc.encode(': connected\n\n')) }), { status: 200 })
    }) as typeof fetch
    const ups: boolean[] = []
    stops.push(streamEvents('s3', { onEvent: () => undefined, onStatus: (up) => ups.push(up) }, { fetchImpl: impl, wake: { add: (fn) => ((wake = fn), () => undefined) } }))
    // backoff would be 0.5 s + 1 s + 2 s; each wake skips the wait
    for (let i = 0; i < 6 && !ups.includes(true); i++) {
      await new Promise((r) => setTimeout(r, 30))
      wake()
    }
    await expect.poll(() => ups.includes(true), { timeout: 400 }).toBe(true)
    expect(n).toBe(4)
  })
})

describe('event ids across a host restart', () => {
  class Echo implements Provider {
    id = 'openai' as const
    async *chat(): AsyncIterable<ProviderEvent> {
      yield { type: 'text', delta: 'hi' }
      yield { type: 'done', result: { content: 'hi', toolCalls: [] } }
    }
  }

  const backlog = async (host: VaraHost, id: string, after: number): Promise<StampedEvent[]> => {
    const sub = await host.subscribe({ kind: 'owner' }, id, after, { send: () => undefined, close: () => undefined })
    if (!sub.ok) throw new Error(sub.error)
    sub.value.unsubscribe()
    return sub.value.backlog
  }

  it('a restarted host continues the same numbers: a tab resumes exactly where it was; an old clock-based id is told to reload', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'vara-live-'))
    const make = () => new VaraHost({ config: () => DEFAULT_CONFIG, provider: () => new Echo(), hub: new McpHub(), access: new AccessStore(join(dir, 'host')), cwd: dir })
    const first = make()
    try {
      const created = await first.create({ kind: 'owner' }, { message: 'hello' })
      if (!created.ok) throw new Error(created.error)
      const id = created.value.id
      await expect.poll(async () => ((await first.get({ kind: 'owner' }, id)) as { ok: true; value: { state: string } }).value.state, { timeout: 5000 }).toBe('ready')
      const before = await backlog(first, id, 0)
      expect(before.length).toBeGreaterThan(1)
      expect(before.every((e) => e.event.type !== 'resync')).toBe(true)
      // numbered 1, 2, 3… with no gap
      const ids = before.map((e) => e.id!)
      expect(ids).toEqual(ids.map((_, i) => ids[0]! + i))
      const lastSeen = Math.max(...ids)
      await first.closeAll()
      dropSessionLog(id) // a new process: the log is read back from disk

      const second = make()
      try {
        await second.send({ kind: 'owner' }, id, 'and again')
        // the second run has ended once its own `ready` is in the log
        await expect.poll(async () => (await backlog(second, id, lastSeen)).some((e) => e.event.type === 'state' && (e.event as { state?: string }).state === 'ready'), { timeout: 5000 }).toBe(true)
        const after = await backlog(second, id, lastSeen)
        // exactly what came after, nothing lost, nothing repeated, no reload needed
        expect(after.length).toBeGreaterThan(1)
        expect(after.every((e) => e.event.type !== 'resync')).toBe(true)
        expect(after.map((e) => e.id)).toEqual(after.map((_, i) => lastSeen + 1 + i))
        expect(after.some((e) => e.event.type === 'message')).toBe(true)
        // a tab from before numbered logs (clock-based ids) must reload
        const old = await backlog(second, id, Date.now() * 1000)
        expect(old.map((e) => e.event.type)).toEqual(['resync'])
        // a tab that is up to date gets nothing
        const now = Math.max(...after.map((e) => e.id!))
        expect(await backlog(second, id, now)).toEqual([])
      } finally {
        await second.closeAll()
      }
    } finally {
      await rm(dir, { recursive: true, force: true }).catch(() => undefined)
    }
  })
})
