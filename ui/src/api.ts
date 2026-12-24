import type { FrameAnswer } from './browser-live'
import { currentLang } from './i18n'
import type { HostEvent, ProblemCode } from './types'

/**
 * Talks to the VARA host. The token lives in sessionStorage for the owner (gone when the
 * tab closes) and in localStorage for a guest (so a reload or a return visit keeps them in).
 * It is only ever sent as an Authorization header, never in a URL.
 */

const KEY = 'vara.token'
const KEY_KIND = 'vara.token.kind'

export const auth = {
  get(): string {
    try {
      return sessionStorage.getItem(KEY) ?? localStorage.getItem(KEY) ?? ''
    } catch {
      return memory
    }
  },
  set(token: string, where: 'session' | 'local'): void {
    memory = token
    try {
      sessionStorage.removeItem(KEY)
      localStorage.removeItem(KEY)
      ;(where === 'session' ? sessionStorage : localStorage).setItem(KEY, token)
      localStorage.setItem(KEY_KIND, where)
    } catch {
      /* private mode: keep it in memory for this tab */
    }
  },
  clear(): void {
    memory = ''
    try {
      sessionStorage.removeItem(KEY)
      localStorage.removeItem(KEY)
    } catch {
      /* nothing stored */
    }
  },
}
let memory = ''

export class ApiError extends Error {
  constructor(readonly status: number, message: string, /** The kind of failure (core/problem.ts on the host); the words are in i18n. */ readonly code: ProblemCode = 'unknown', /** Whose key it was, when a provider was being added and the key says so. */ readonly provider?: string) {
    super(message)
  }
}

/** A request that never got an answer is a kind of its own: there is nothing wrong with what was asked. */
async function reach(path: string, init: RequestInit): Promise<Response> {
  try {
    return await fetch(path, init)
  } catch (e) {
    if ((e as Error).name === 'AbortError') throw e
    throw new ApiError(0, (e as Error).message, 'offline')
  }
}

/** Set by the page: shows the dialog about a key typed in a message, true = keep it in the vault and send. */
let askAboutSecret: (() => Promise<boolean>) | null = null
export const onSecretTyped = (fn: typeof askAboutSecret): void => void (askAboutSecret = fn)

const unauthorizedListeners = new Set<() => void>()
export const onUnauthorized = (fn: () => void): (() => void) => {
  unauthorizedListeners.add(fn)
  return () => unauthorizedListeners.delete(fn)
}

export interface UploadInfo {
  id: string
  name: string
  kind: 'image' | 'text' | 'binary'
  mime?: string
  size: number
  note?: string
}

/** Send one file (raw bytes) to be attached to the next message. */
export async function uploadFile(file: File): Promise<UploadInfo> {
  const res = await reach('/api/uploads', {
    method: 'POST',
    headers: { authorization: `Bearer ${auth.get()}`, 'content-type': 'application/octet-stream', 'x-file-name': encodeURIComponent(file.name || 'pasted-image') },
    body: file,
  })
  const data = (await res.json().catch(() => ({}))) as UploadInfo & { error?: string; code?: ProblemCode }
  if (!res.ok) throw new ApiError(res.status, data.error ?? `HTTP ${res.status}`, data.code)
  return data
}

export async function api<T>(method: string, path: string, body?: unknown, opts: { anonymous?: boolean; signal?: AbortSignal } = {}): Promise<T> {
  const token = auth.get()
  const res = await reach(path, {
    method,
    headers: {
      ...(body !== undefined ? { 'content-type': 'application/json' } : {}),
      ...(token && !opts.anonymous ? { authorization: `Bearer ${token}` } : {}),
      // Which client this is (src/core/surfaces.ts): the agent names this interface's own pages, in its language.
      'x-vara-client': `pc-web; lang=${currentLang()}`,
    },
    ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
    ...(opts.signal ? { signal: opts.signal } : {}),
  })
  let data: unknown = null
  const text = await res.text()
  if (text) {
    try {
      data = JSON.parse(text)
    } catch {
      data = text
    }
  }
  // A key in a message: it was stopped at the door. The person decides, and the message goes again without it.
  if (res.status === 422 && (data as { code?: string } | null)?.code === 'secret_in_chat' && askAboutSecret && body && !(body as { keepSecrets?: boolean }).keepSecrets) {
    if (await askAboutSecret()) return api<T>(method, path, { ...(body as object), keepSecrets: true }, opts)
  }
  if (!res.ok) {
    if (res.status === 401 && !opts.anonymous) for (const l of unauthorizedListeners) l()
    const msg = typeof data === 'object' && data && 'error' in data ? String((data as { error: unknown }).error) : `HTTP ${res.status}`
    const more = data as { code?: ProblemCode; provider?: string } | null
    throw new ApiError(res.status, msg, more?.code, more?.provider)
  }
  return data as T
}

/** The next picture of a chat's browser: newer than `after`, or nothing yet, or no page is open. */
export async function browserFrame(sessionId: string, after: number, signal: AbortSignal): Promise<FrameAnswer> {
  const res = await reach(`/api/sessions/${encodeURIComponent(sessionId)}/browser/frame?after=${after}`, { headers: { authorization: `Bearer ${auth.get()}` }, signal, cache: 'no-store' })
  if (res.status === 200) return { kind: 'frame', n: Number(res.headers.get('x-frame')) || 0, width: Number(res.headers.get('x-width')) || 0, height: Number(res.headers.get('x-height')) || 0, body: () => res.blob() }
  void res.body?.cancel()
  if (res.status === 204) return { kind: 'none' }
  if (res.status === 409) return { kind: 'closed' }
  if (res.status === 401) for (const l of unauthorizedListeners) l()
  throw new ApiError(res.status, `HTTP ${res.status}`)
}

/** Parse Server-Sent-Event frames out of a growing text buffer. Exported for tests. */
export function parseSse(buffer: string): { frames: Array<{ id: number | null; data: string }>; rest: string } {
  const frames: Array<{ id: number | null; data: string }> = []
  let rest = buffer
  for (;;) {
    const end = rest.indexOf('\n\n')
    if (end < 0) break
    const block = rest.slice(0, end)
    rest = rest.slice(end + 2)
    let id: number | null = null
    const data: string[] = []
    for (const line of block.split('\n')) {
      if (line.startsWith('id:')) id = Number(line.slice(3).trim())
      else if (line.startsWith('data:')) data.push(line.slice(5).replace(/^ /, ''))
    }
    if (data.length) frames.push({ id: Number.isFinite(id) ? id : null, data: data.join('\n') })
  }
  return { frames, rest }
}

export interface StreamOptions {
  /** No byte for this long (the host pings every 15 s) means the line is dead even if the socket looks open. */
  idleMs?: number
  fetchImpl?: typeof fetch
  /** The last event the caller already has. */
  after?: number
  /** Where `online` / `visibilitychange` are heard (the browser window); absent in tests. */
  wake?: { add: (fn: () => void) => () => void }
}

/** Wake a waiting stream when the network comes back or the tab is shown again (phones sleep tabs and drop sockets). */
function browserWake(): StreamOptions['wake'] {
  if (typeof window === 'undefined' || typeof document === 'undefined') return undefined
  return {
    add(fn) {
      const onVisible = (): void => {
        if (document.visibilityState === 'visible') fn()
      }
      window.addEventListener('online', fn)
      document.addEventListener('visibilitychange', onVisible)
      return () => {
        window.removeEventListener('online', fn)
        document.removeEventListener('visibilitychange', onVisible)
      }
    },
  }
}

/**
 * Live events of one session. Uses fetch (not EventSource) so the token stays in a header.
 * Reconnects with backoff and resumes after the last event id. A line that goes quiet past
 * `idleMs` is dropped and reopened (a tunnel or a phone network can leave a socket half-open
 * forever). `onStatus(true, true)` marks a reconnect: the caller should reload what it shows,
 * because events may have been missed while it was away. Returns a stop function.
 */
export function streamEvents(
  sessionId: string,
  handlers: { onEvent: (e: HostEvent) => void; onStatus: (connected: boolean, reconnected?: boolean) => void },
  opts: StreamOptions = {},
): () => void {
  let stopped = false
  let last = opts.after ?? 0
  let controller: AbortController | null = null
  let opened = 0
  let wakeWait: (() => void) | null = null
  const doFetch = opts.fetchImpl ?? fetch
  const idleMs = opts.idleMs ?? 40_000
  const wake = opts.wake ?? browserWake()
  let lastByte = Date.now()
  let connected = false
  const unwake = wake?.add(() => {
    // Back online or shown again: retry now instead of after the backoff, and drop a line that went quiet.
    if (wakeWait) wakeWait()
    else if (connected && Date.now() - lastByte > 20_000) controller?.abort()
  })

  const run = async (): Promise<void> => {
    let delay = 500
    while (!stopped) {
      controller = new AbortController()
      const ctl = controller
      let idle: ReturnType<typeof setInterval> | null = null
      try {
        const res = await doFetch(`/api/sessions/${encodeURIComponent(sessionId)}/events?after=${last}`, {
          headers: { authorization: `Bearer ${auth.get()}` },
          signal: ctl.signal,
        })
        if (res.status === 401) {
          for (const l of unauthorizedListeners) l()
          return
        }
        if (!res.ok || !res.body) throw new ApiError(res.status, 'stream failed')
        opened += 1
        connected = true
        lastByte = Date.now()
        handlers.onStatus(true, opened > 1)
        delay = 500
        idle = setInterval(() => {
          if (Date.now() - lastByte > idleMs) ctl.abort()
        }, Math.min(5_000, Math.max(10, idleMs / 4)))
        const reader = res.body.getReader()
        const dec = new TextDecoder()
        let buf = ''
        for (;;) {
          const { value, done } = await reader.read()
          if (done) break
          lastByte = Date.now()
          buf += dec.decode(value, { stream: true })
          const { frames, rest } = parseSse(buf)
          buf = rest
          for (const f of frames) {
            if (f.id !== null) last = Math.max(last, f.id)
            try {
              const e = JSON.parse(f.data) as HostEvent
              // This number is not from the host's log (it was restored, or started again): forget it, or every reconnect asks from there again.
              if (e.type === 'resync') last = 0
              handlers.onEvent(e)
              if (e.type === 'revoked') {
                stopped = true
                return
              }
            } catch {
              /* a malformed frame must not kill the stream */
            }
          }
        }
      } catch (err) {
        if (stopped) return
        if (err instanceof ApiError && (err.status === 403 || err.status === 404)) {
          connected = false
          handlers.onStatus(false)
          return
        }
      } finally {
        if (idle) clearInterval(idle)
      }
      connected = false
      handlers.onStatus(false)
      if (stopped) return
      // A little randomness so many tabs do not all come back in the same instant after a host restart.
      const wait = delay * (0.8 + Math.random() * 0.4)
      await new Promise<void>((resolve) => {
        const t = setTimeout(resolve, wait)
        wakeWait = () => {
          clearTimeout(t)
          resolve()
        }
      })
      wakeWait = null
      delay = Math.min(delay * 2, 8000)
    }
  }
  void run()
  return () => {
    stopped = true
    unwake?.()
    wakeWait?.()
    controller?.abort()
  }
}
