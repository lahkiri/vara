import { mkdirSync, readFileSync, rmSync, statSync, utimesSync, writeFileSync } from 'node:fs'
import { hostname } from 'node:os'
import { join } from 'node:path'
import { sessionDir } from '../config/paths.js'

/**
 * "This session is running here": a small file beside the session while a run is going, so that two VARA processes (the
 * browser's host, a terminal, an editor that started `vara acp`) never work on one session at once. It is touched while
 * the run lives; one that stopped being touched, or whose process is gone, says nothing.
 */
const BEAT_MS = 15_000
const DEAD_MS = 60_000

const file = (id: string): string => join(sessionDir(id), 'running.json')
interface Mark { pid: number; host: string; by?: string }

const alive = (pid: number): boolean => {
  try {
    process.kill(pid, 0)
    return true
  } catch (err) {
    return (err as NodeJS.ErrnoException).code === 'EPERM'
  }
}

/** Mark the session as running in this process. The answer takes the mark away. Never throws: a full disk must not stop work. */
export function markRunning(id: string, by?: string): () => void {
  try {
    mkdirSync(sessionDir(id), { recursive: true })
    writeFileSync(file(id), JSON.stringify({ pid: process.pid, host: hostname(), ...(by ? { by } : {}) } satisfies Mark), { mode: 0o600 })
  } catch {
    return () => {}
  }
  const beat = setInterval(() => {
    try {
      utimesSync(file(id), new Date(), new Date())
    } catch {
      /* the session was deleted */
    }
  }, BEAT_MS)
  beat.unref()
  return () => {
    clearInterval(beat)
    rmSync(file(id), { force: true })
  }
}

/** Whether another VARA process runs this session right now, and which program it runs for (when it said so). */
export function runsElsewhere(id: string): { by?: string } | null {
  try {
    const age = Date.now() - statSync(file(id)).mtimeMs
    if (age > DEAD_MS) return null
    const m = JSON.parse(readFileSync(file(id), 'utf8')) as Mark
    // The number of a process means something only on the machine (or in the container) that gave it.
    if (m.host === hostname() && (m.pid === process.pid || !alive(m.pid))) return null
    return m.by ? { by: m.by } : {}
  } catch {
    return null
  }
}
