import { appendFile, mkdir, readFile, writeFile } from 'node:fs/promises'
import { describe, expect, it } from 'vitest'
import { sessionDir, sessionEventsFile } from '../src/config/paths.js'
import { lastSeqOnDisk, readLogRecords, SessionLog, TEXT_FLUSH_MS, type LogRecord } from '../src/core/event-log.js'

let n = 0
const freshId = (): string => `log${(n++).toString(16).padStart(5, '0')}`
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms))

// VARA Mobile spec §3.3/§7.1, audit 2026-12-19 item 6: the log had no order, no numbers and no fsync.
describe('the numbered session log', () => {
  it('numbers every event 1, 2, 3… in the order appended, also when appends interleave', async () => {
    const id = freshId()
    const log = new SessionLog(id)
    await Promise.all(Array.from({ length: 8 }, async (_, w) => {
      for (let i = 0; i < 50; i++) {
        log.append({ type: 'tool_start', name: `w${w}`, i })
        if (i % 7 === 0) await sleep(0)
      }
    }))
    await log.drain()
    const stored = await readLogRecords(id)
    expect(stored.map((r) => r.seq)).toEqual(Array.from({ length: 400 }, (_, i) => i + 1))
    // the order on disk is the order of the appends
    const raw = (await readFile(sessionEventsFile(id), 'utf8')).trim().split('\n').map((l) => JSON.parse(l).seq)
    expect(raw).toEqual(stored.map((r) => r.seq))
  })

  it('groups text deltas into one numbered record; the joined text is exactly what streamed', async () => {
    const id = freshId()
    const log = new SessionLog(id)
    const seen: LogRecord[] = []
    log.subscribe((r) => seen.push(r))
    for (const d of ['Hel', 'lo, ', 'wor', 'ld']) log.append({ type: 'text', delta: d })
    expect(seen).toEqual([]) // grouped, not yet sent
    log.append({ type: 'tool_start', name: 'read_file' })
    log.append({ type: 'text', delta: '!' })
    await sleep(TEXT_FLUSH_MS + 60)
    await log.drain()
    expect(seen.map((r) => [r.seq, r.event.type])).toEqual([[1, 'text'], [2, 'tool_start'], [3, 'text']])
    const stored = await readLogRecords(id)
    expect(stored.filter((r) => r.event.type === 'text').map((r) => r.event.delta).join('')).toBe('Hello, world!')
    // live and stored are the same records
    expect(stored.map((r) => r.seq)).toEqual(seen.map((r) => r.seq))
  })

  it('reasoning is live only: no number, never stored', async () => {
    const id = freshId()
    const log = new SessionLog(id)
    const seen: LogRecord[] = []
    log.subscribe((r) => seen.push(r))
    log.append({ type: 'thinking', text: 'private' })
    log.append({ type: 'state', state: 'ready' })
    await log.drain()
    expect(seen[0]!.seq).toBeUndefined()
    expect(seen[1]!.seq).toBe(1)
    expect(await readFile(sessionEventsFile(id), 'utf8')).not.toContain('private')
  })

  it('a secret split across two deltas is still scrubbed in what is stored', async () => {
    const id = freshId()
    const log = new SessionLog(id)
    log.append({ type: 'text', delta: 'key: sk-ant-api03-AAAA' })
    log.append({ type: 'text', delta: 'BBBBCCCCDDDDEEEE done' })
    log.flushText()
    await log.drain()
    const raw = await readFile(sessionEventsFile(id), 'utf8')
    expect(raw).not.toContain('AAAABBBB')
    expect(raw).toContain('done')
  })

  it('an old log without numbers counts its lines, and new events continue after them', async () => {
    const id = freshId()
    await mkdir(sessionDir(id), { recursive: true })
    await writeFile(sessionEventsFile(id), ['{"type":"state","state":"running"}', '{"type":"tool_start","name":"a"}', '{"type":"state","state":"ready"}', ''].join('\n'))
    expect(lastSeqOnDisk(id)).toBe(3)
    const log = new SessionLog(id)
    expect(log.append({ type: 'state', state: 'running' })!.seq).toBe(4)
    await log.drain()
    expect((await readLogRecords(id, 2)).map((r) => [r.seq, r.event.type])).toEqual([[3, 'state'], [4, 'state']])
  })

  it('a torn line does not shift the numbers, and a new process continues from disk', async () => {
    const id = freshId()
    const a = new SessionLog(id)
    for (let i = 0; i < 5; i++) a.append({ type: 'turn', turn: i })
    await a.drain()
    await appendFile(sessionEventsFile(id), '{"seq":6,"type":"tu', 'utf8')
    const b = new SessionLog(id) // a restarted host
    expect(b.lastSeq).toBe(5)
    expect(await b.since(3)).toHaveLength(2)
    expect(b.append({ type: 'turn', turn: 9 })!.seq).toBe(6)
  })

  it('since() reads from disk what is no longer in memory', async () => {
    const id = freshId()
    const a = new SessionLog(id)
    for (let i = 0; i < 2_100; i++) a.append({ type: 'turn', turn: i })
    await a.drain()
    expect(a.oldestInMemory).toBeGreaterThan(1)
    const old = await a.since(10, 5)
    expect(old.map((r) => r.seq)).toEqual([11, 12, 13, 14, 15])
  })
})
