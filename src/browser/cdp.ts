import type { ChildProcess } from 'node:child_process'
import type { Readable, Writable } from 'node:stream'

/**
 * A small Chrome DevTools Protocol client with no dependency. `Transport` is the seam: a pipe to a Chrome that VARA
 * started, a WebSocket to an engine somebody else runs (the phone's), or a scripted fake in the tests.
 */
export type Json = Record<string, unknown>

export interface Transport {
  send(method: string, params?: Json, sessionId?: string): Promise<Json>
  on(event: string, handler: (params: Json, sessionId?: string) => void): () => void
  /** Told once when the other side is gone. */
  onClose(handler: () => void): void
  close(): void
}

type Pending = { resolve: (v: Json) => void; reject: (e: Error) => void; timer: ReturnType<typeof setTimeout> }

/** Everything but the wire: numbering, answers, events. */
function client(write: (text: string) => void, shut: () => void): { transport: Transport; take: (text: string) => void; gone: () => void } {
  let next = 1
  let over = false
  const pending = new Map<number, Pending>()
  const handlers = new Map<string, Set<(p: Json, s?: string) => void>>()
  const closers = new Set<() => void>()
  const gone = (): void => {
    if (over) return
    over = true
    for (const p of pending.values()) {
      clearTimeout(p.timer)
      p.reject(new Error('the browser closed'))
    }
    pending.clear()
    for (const c of closers) c()
  }
  return {
    gone,
    take: (text) => {
      let m: { id?: number; result?: Json; error?: { message: string }; method?: string; params?: Json; sessionId?: string }
      try {
        m = JSON.parse(text)
      } catch {
        return
      }
      if (m.id !== undefined) {
        const p = pending.get(m.id)
        if (!p) return
        pending.delete(m.id)
        clearTimeout(p.timer)
        if (m.error) p.reject(new Error(m.error.message))
        else p.resolve(m.result ?? {})
      } else if (m.method) for (const h of [...(handlers.get(m.method) ?? [])]) h(m.params ?? {}, m.sessionId)
    },
    transport: {
      send: (method, params = {}, sessionId) =>
        new Promise((resolve, reject) => {
          if (over) return reject(new Error('the browser closed'))
          const id = next++
          const timer = setTimeout(() => pending.delete(id) && reject(new Error(`${method} timed out`)), 30_000)
          timer.unref?.()
          pending.set(id, { resolve, reject, timer })
          write(JSON.stringify({ id, method, params, ...(sessionId ? { sessionId } : {}) }))
        }),
      on: (event, handler) => {
        const set = handlers.get(event) ?? new Set()
        set.add(handler)
        handlers.set(event, set)
        return () => set.delete(handler)
      },
      onClose: (h) => void (over ? h() : closers.add(h)),
      close: () => {
        shut()
        gone()
      },
    },
  }
}

/**
 * Chrome on two pipes (`--remote-debugging-pipe`), not on a port: a port on 127.0.0.1 would let every other program and
 * user of this machine drive a browser that is signed in to the owner's accounts.
 */
export function pipeTransport(child: ChildProcess): Transport {
  const out = child.stdio[3] as Writable
  const input = child.stdio[4] as Readable
  const c = client(
    (text) => void out.write(`${text}\0`),
    () => void out.end(),
  )
  let parts: Buffer[] = []
  input.on('data', (chunk: Buffer) => {
    let from = 0
    for (let at = chunk.indexOf(0); at !== -1; at = chunk.indexOf(0, from)) {
      parts.push(chunk.subarray(from, at))
      from = at + 1
      const text = Buffer.concat(parts).toString('utf8')
      parts = []
      c.take(text)
    }
    if (from < chunk.length) parts.push(chunk.subarray(from))
  })
  out.on('error', c.gone)
  input.on('error', c.gone)
  input.on('close', c.gone)
  child.once('exit', c.gone)
  return c.transport
}

export async function connectCdp(wsUrl: string, timeoutMs = 15_000): Promise<Transport> {
  const WS = (globalThis as unknown as { WebSocket?: new (u: string) => WebSocketLike }).WebSocket
  if (!WS) throw new Error('this needs Node.js 22 or newer (a built-in WebSocket); the VARA release packages include it')
  const ws = new WS(wsUrl)
  await new Promise<void>((resolve, reject) => {
    const t = setTimeout(() => reject(new Error('could not connect to the browser')), timeoutMs)
    ws.onopen = () => (clearTimeout(t), resolve())
    ws.onerror = () => (clearTimeout(t), reject(new Error('could not connect to the browser')))
  })
  const c = client(
    (text) => ws.send(text),
    () => ws.close(),
  )
  ws.onmessage = (ev) => c.take(String(ev.data))
  ws.onclose = c.gone
  return c.transport
}

interface WebSocketLike {
  onopen: (() => void) | null
  onerror: (() => void) | null
  onmessage: ((ev: { data: unknown }) => void) | null
  onclose: (() => void) | null
  send(data: string): void
  close(): void
}
