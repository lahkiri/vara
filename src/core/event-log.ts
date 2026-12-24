import { closeSync, existsSync, fstatSync, openSync, readSync } from 'node:fs'
import { appendFile, mkdir, open } from 'node:fs/promises'
import { sessionDir, sessionEventsFile } from '../config/paths.js'
import { reasoningForDisk, scrubDeep } from '../security/redact.js'
import { readEventLogChecked } from './store.js'

/**
 * A session's event log with sequence numbers: the contract clients sync on (VARA Mobile spec §3.3, §7.1).
 *
 * - Every event gets `seq`, increasing by one within the session, assigned the moment it is appended, so
 *   the order on disk is the order things happened (the engine used to fire-and-forget each write).
 * - The same number is the SSE `id`, so a client that reconnects with `Last-Event-ID: n` gets exactly what
 *   came after n, from memory or from disk, across host restarts.
 * - Text deltas are grouped: one record per {@link TEXT_FLUSH_MS} of streaming (or up to the next other
 *   event). Live clients get the same grouped record, so what they saw and what is stored are the same
 *   events with the same numbers. The joined deltas rebuild the reply exactly.
 * - Reasoning (`thinking`) is live only: no number, never stored.
 * - Writes are queued in order; an approval, an answer, a completion or an error is flushed to disk
 *   (fdatasync) before the next write, so a crash cannot lose it.
 * - What is stored is scrubbed of secrets (store.ts scrubDeep).
 *
 * Lines written before sequence numbers existed count as 1, 2, 3… in file order, so old sessions keep a
 * consistent numbering and new events continue after them.
 */

export interface LogEvent {
  type: string
  [key: string]: unknown
}

export interface LogRecord {
  /** Absent only for live-only events (reasoning). */
  seq?: number
  at: string
  event: LogEvent
}

export const TEXT_FLUSH_MS = 100
const MEMORY = 2_000
/** Events that must survive a crash the moment they are written. */
const DURABLE = new Set(['approval_request', 'approval_resolved', 'completed', 'error', 'question', 'answer', 'budget_exhausted', 'session_summary', 'message'])

/** Events that come after the message being written was finished (or given up). A person's message does not end it. */
const WRITTEN = new Set(['turn', 'tool_start', 'state', 'completed'])

type Listener = (r: LogRecord) => void

export class SessionLog {
  private last: number
  private readonly memory: LogRecord[] = []
  private text = ''
  private textAt = ''
  private timer: ReturnType<typeof setTimeout> | null = null
  private readonly listeners = new Set<Listener>()
  /** The message the model is writing now, as far as it got. It is in no saved transcript until it is finished. */
  private unfinished = ''
  private pending: Array<{ line: string; durable: boolean }> = []
  private writing: Promise<void> | null = null

  constructor(readonly sessionId: string) {
    this.last = lastSeqOnDisk(sessionId)
  }

  /** The highest number handed out so far (0 for an empty log). */
  get lastSeq(): number {
    return this.last
  }

  /** The oldest number still held in memory (anything older is read from disk). */
  get oldestInMemory(): number {
    return this.memory[0]?.seq ?? this.last + 1
  }

  subscribe(fn: Listener): () => void {
    this.listeners.add(fn)
    return () => this.listeners.delete(fn)
  }

  /** Append one event. Returns its record (text deltas return null: they arrive grouped a moment later). */
  append(event: LogEvent): LogRecord | null {
    if (event.type === 'text') {
      if (!this.text) this.textAt = new Date().toISOString()
      this.text += String(event.delta ?? '')
      this.timer ??= setTimeout(() => this.flushText(), TEXT_FLUSH_MS)
      return null
    }
    this.flushText()
    if (event.type === 'thinking' || event.type === 'model_wait' || event.type === 'browser') {
      const r: LogRecord = { at: new Date().toISOString(), event }
      this.emit(r)
      return r
    }
    return this.record(event, new Date().toISOString())
  }

  /** Send any text still being grouped now. */
  flushText(): void {
    if (this.timer) clearTimeout(this.timer)
    this.timer = null
    if (!this.text) return
    const delta = this.text
    this.text = ''
    this.record({ type: 'text', delta }, this.textAt)
  }

  /**
   * Where the log stands and what is being written at this moment, for a snapshot of the session: a client that
   * takes the snapshot and then every event after `seq` has everything exactly once, however late it joined.
   */
  position(): { seq: number; draft: string } {
    this.flushText()
    return { seq: this.last, draft: this.unfinished }
  }

  /** The records held in memory (the recent tail), oldest first. */
  recent(): LogRecord[] {
    this.flushText()
    return [...this.memory]
  }

  /** Records after `after` still held in memory, or null when some of them are only on disk. */
  fromMemory(after: number): LogRecord[] | null {
    if (after + 1 < this.oldestInMemory && after < this.last) return null
    return this.memory.filter((r) => (r.seq ?? 0) > after)
  }

  /** Records after `after` (from memory when it covers them, else from disk), at most `limit`. */
  async since(after: number, limit = Infinity): Promise<LogRecord[]> {
    this.flushText()
    const mem = this.fromMemory(after)
    if (mem) return mem.slice(0, limit)
    await this.drain()
    return (await readLogRecords(this.sessionId, after, limit)).filter((r) => (r.seq ?? 0) <= this.last)
  }

  /** Wait until everything appended so far is on disk. */
  async drain(): Promise<void> {
    while (this.writing) await this.writing
  }

  private record(event: LogEvent, at: string): LogRecord {
    const r: LogRecord = { seq: ++this.last, at, event }
    if (event.type === 'text') this.unfinished += String(event.delta ?? '')
    else if (WRITTEN.has(event.type)) this.unfinished = ''
    this.memory.push(r)
    if (this.memory.length > MEMORY) this.memory.splice(0, this.memory.length - MEMORY)
    const stored = scrubDeep({ seq: r.seq, at, ...event }, reasoningForDisk)
    this.pending.push({ line: JSON.stringify(stored) + '\n', durable: DURABLE.has(event.type) || (event.type === 'state' && isEnd(event.state)) })
    this.write()
    this.emit(r)
    return r
  }

  private emit(r: LogRecord): void {
    for (const l of this.listeners) {
      try {
        l(r)
      } catch {
        /* one broken listener must not stop the others */
      }
    }
  }

  private write(): void {
    if (this.writing) return
    this.writing = (async () => {
      try {
        while (this.pending.length) {
          const batch = this.pending
          this.pending = []
          const file = sessionEventsFile(this.sessionId)
          await mkdir(sessionDir(this.sessionId), { recursive: true })
          if (batch.some((b) => b.durable)) {
            const fh = await open(file, 'a')
            try {
              await fh.appendFile(batch.map((b) => b.line).join(''), 'utf8')
              await fh.datasync()
            } finally {
              await fh.close()
            }
          } else await appendFile(file, batch.map((b) => b.line).join(''), 'utf8')
        }
      } catch {
        /* the log must never break the run; the session snapshot still saves */
      } finally {
        this.writing = null
      }
    })()
  }
}

const isEnd = (state: unknown): boolean => state === 'completed' || state === 'failed' || state === 'stopped' || state === 'waiting_user' || state === 'paused'

const logs = new Map<string, SessionLog>()

/** The one log of a session in this process. */
export function sessionLog(sessionId: string): SessionLog {
  let log = logs.get(sessionId)
  if (!log) {
    log = new SessionLog(sessionId)
    logs.set(sessionId, log)
  }
  return log
}

/** Forget a session's log (after the session is deleted). */
export function dropSessionLog(sessionId: string): void {
  logs.get(sessionId)?.flushText()
  logs.delete(sessionId)
}

/** The number of the last event stored on disk: read from the end of the file, counting old unnumbered lines. */
export function lastSeqOnDisk(sessionId: string): number {
  const file = sessionEventsFile(sessionId)
  if (!existsSync(file)) return 0
  const fd = openSync(file, 'r')
  try {
    const size = fstatSync(fd).size
    if (size === 0) return 0
    const tail = Math.min(size, 256 * 1024)
    const buf = Buffer.alloc(tail)
    readSync(fd, buf, 0, tail, size - tail)
    const lines = buf.toString('utf8').split('\n').filter((l) => l.trim())
    let unnumbered = 0
    for (let i = lines.length - 1; i >= 0; i--) {
      try {
        const seq = (JSON.parse(lines[i]!) as { seq?: unknown }).seq
        if (typeof seq === 'number') return seq + unnumbered
        unnumbered++
      } catch {
        /* a torn line: not a record */
      }
    }
    // No numbered line in the tail: an old log, numbered by position.
    const all = Buffer.alloc(size)
    readSync(fd, all, 0, size, 0)
    return countRecords(all.toString('utf8'))
  } finally {
    closeSync(fd)
  }
}

function countRecords(text: string): number {
  let n = 0
  for (const line of text.split('\n')) {
    if (!line.trim()) continue
    try {
      JSON.parse(line)
      n++
    } catch {
      /* torn */
    }
  }
  return n
}

/** Stored records after `after`, numbered (old unnumbered lines by position). */
export async function readLogRecords(sessionId: string, after = 0, limit = Infinity): Promise<LogRecord[]> {
  const { events } = await readEventLogChecked(sessionId)
  const out: LogRecord[] = []
  let position = 0
  for (const e of events) {
    position = typeof e.seq === 'number' ? e.seq : position + 1
    if (position <= after) continue
    const { seq: _seq, at, ...event } = e as { seq?: number; at?: string } & LogEvent
    out.push({ seq: position, at: typeof at === 'string' ? at : '', event: event as LogEvent })
    if (out.length >= limit) break
  }
  return out
}
