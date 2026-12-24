import { appendFileSync, closeSync, existsSync, mkdirSync, openSync, readFileSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { randomUUID } from 'node:crypto'
import { dirname, join, resolve } from 'node:path'
import { scheduleLogsDir, schedulesFile } from '../config/paths.js'
import { scrubSystem } from '../security/redact.js'
import { nextRun, parseSpec } from './spec.js'

/**
 * Scheduled jobs live in one small JSON file in VARA_HOME, written by the local `vara schedule` command and by the host (its scheduler, the browser's Schedule page and the paired phone's Scheduling screen)
 * (there is no agent tool for it: only the owner can add or run a job, at this machine, in the browser or from a paired phone).
 */

export interface Job {
  id: string
  name: string
  /** Spec text, re-parsed on load (the source of truth is the text the owner typed). */
  spec: string
  prompt: string
  cwd: string
  /** plan = read-only (default); build = may change files and run commands, never publish. */
  mode: 'plan' | 'build'
  paused: boolean
  createdAt: string
  nextAt: string
  lastStartedAt?: string
  lastFinishedAt?: string
  lastStatus?: 'ok' | 'failed' | 'skipped'
  lastNote?: string
  /** The session of the last run, what it cost, and how much of it was proven. */
  lastSession?: string
  lastCostUsd?: number | null
  lastProof?: { proven: number; total: number }
  /** Commands the last run was refused because they need a yes and nobody was there. */
  refused?: Array<{ command: string; why: string }>
  /** Commands the owner allows for this work, exactly as written. */
  allowed?: string[]
  /** After this the work is over: it is paused by itself and says so. */
  until?: string
  /** Set while a run is in progress; a mark older than the run limit is treated as stale. */
  runningSince?: string
}

function read(): Job[] {
  try {
    return existsSync(schedulesFile) ? (JSON.parse(readFileSync(schedulesFile, 'utf8')) as { jobs: Job[] }).jobs ?? [] : []
  } catch {
    return []
  }
}

function write(jobs: Job[]): void {
  mkdirSync(dirname(schedulesFile), { recursive: true })
  const tmp = `${schedulesFile}.${process.pid}.tmp`
  writeFileSync(tmp, JSON.stringify({ jobs }, null, 2), { encoding: 'utf8', mode: 0o600 })
  renameSync(tmp, schedulesFile)
}

/**
 * One writer at a time across processes: a running host and `vara schedule start` share this file, and both look
 * for due jobs. The lock is held for one read and one write; one left behind by a killed process expires.
 */
const LOCK_STALE_MS = 10_000
function locked<T>(change: () => T): T {
  mkdirSync(dirname(schedulesFile), { recursive: true })
  const lock = `${schedulesFile}.lock`
  const end = Date.now() + LOCK_STALE_MS + 2_000
  for (;;) {
    try {
      closeSync(openSync(lock, 'wx', 0o600))
      break
    } catch (e) {
      const code = (e as NodeJS.ErrnoException).code
      // Windows answers EPERM while another process is deleting the lock.
      if (code !== 'EEXIST' && code !== 'EPERM') throw e
      try {
        if (Date.now() - statSync(lock).mtimeMs > LOCK_STALE_MS) rmSync(lock, { force: true })
      } catch {
        /* released meanwhile: try again */
      }
      if (Date.now() > end) throw new Error('The schedule file is busy; try again.')
      Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 20)
    }
  }
  try {
    return change()
  } finally {
    rmSync(lock, { force: true })
  }
}

export const listJobs = (): Job[] => read()
export const getJob = (idOrName: string): Job | undefined => read().find((j) => j.id === idOrName || j.name === idOrName)

export interface NewJob {
  spec: string
  prompt: string
  cwd: string
  name?: string
  mode?: 'plan' | 'build'
}

export function addJob(input: NewJob, limits: { maxJobs: number; minIntervalMinutes: number }, now = new Date()): Job {
  return locked(() => addLocked(input, limits, now))
}

function addLocked(input: NewJob, limits: { maxJobs: number; minIntervalMinutes: number }, now: Date): Job {
  const jobs = read()
  if (jobs.length >= limits.maxJobs) throw new Error(`At most ${limits.maxJobs} jobs (schedule.maxJobs). Remove one first.`)
  const prompt = input.prompt.trim()
  if (!prompt) throw new Error('A job needs a prompt.')
  if (prompt.length > 4000) throw new Error('The prompt is limited to 4000 characters.')
  if (scrubSystem(prompt) !== prompt) throw new Error('The prompt contains something that looks like a secret. Store it with `vara secret set` instead and describe where to find it.')
  const cwd = resolve(input.cwd)
  if (!existsSync(cwd) || !statSync(cwd).isDirectory()) throw new Error(`Folder not found: ${cwd}`)
  const spec = parseSpec(input.spec, limits.minIntervalMinutes)
  const id = randomUUID().slice(0, 8)
  const name = (input.name ?? id).trim().slice(0, 40) || id
  if (jobs.some((j) => j.name === name)) throw new Error(`A job named "${name}" exists.`)
  const next = nextRun(spec, now)!
  const job: Job = { id, name, spec: spec.text, prompt, cwd, mode: input.mode ?? 'plan', paused: false, createdAt: now.toISOString(), nextAt: next.toISOString() }
  write([...jobs, job])
  return job
}

export function updateJob(id: string, patch: Partial<Job>): Job | undefined {
  return locked(() => {
    const jobs = read()
    const i = jobs.findIndex((j) => j.id === id)
    if (i < 0) return undefined
    jobs[i] = { ...jobs[i]!, ...patch }
    write(jobs)
    return jobs[i]
  })
}

export function removeJob(idOrName: string): boolean {
  return locked(() => {
    const jobs = read()
    const keep = jobs.filter((j) => j.id !== idOrName && j.name !== idOrName)
    if (keep.length === jobs.length) return false
    write(keep)
    return true
  })
}

/** Jobs whose time has come. One run per job per tick, however many ticks were missed (no catch-up burst). */
export function dueJobs(now: Date, maxRunMinutes: number): Job[] {
  return read().filter((j) => isDue(j, now, maxRunMinutes))
}

/** Its last day is over. */
export const over = (j: Pick<Job, 'until'>, now: Date): boolean => !!j.until && Date.parse(j.until) <= now.getTime()

function isDue(j: Job, now: Date, maxRunMinutes: number): boolean {
  // Work with an end does not run after it.
  if (over(j, now)) return false
  if (j.paused || new Date(j.nextAt).getTime() > now.getTime()) return false
  return !(j.runningSince && now.getTime() - new Date(j.runningSince).getTime() < (maxRunMinutes + 5) * 60_000)
}

/**
 * Take a due job for this process: false when it is no longer due, was removed or paused, or another process runs
 * it. The list a pass starts with can be an hour old when its turn comes, so the file decides, not the list.
 */
export function claimJob(id: string, now: Date, maxRunMinutes: number): boolean {
  return locked(() => {
    const jobs = read()
    const job = jobs.find((j) => j.id === id)
    if (!job || !isDue(job, now, maxRunMinutes)) return false
    job.runningSince = now.toISOString()
    write(jobs)
    return true
  })
}

const LOG_CAP = 200_000

export function logFile(id: string): string {
  return join(scheduleLogsDir, `${id}.log`)
}

/** Append to a job's log (scrubbed). When it grows past the cap only its newest half is kept. */
export function appendLog(id: string, text: string): void {
  mkdirSync(scheduleLogsDir, { recursive: true })
  const file = logFile(id)
  appendFileSync(file, scrubSystem(text), 'utf8')
  try {
    if (statSync(file).size > LOG_CAP) writeFileSync(file, readFileSync(file, 'utf8').slice(-LOG_CAP / 2), 'utf8')
  } catch {
    /* the log is a convenience, never a failure */
  }
}

export function readLog(id: string, tail = 6000): string {
  try {
    return readFileSync(logFile(id), 'utf8').slice(-tail)
  } catch {
    return ''
  }
}

/** Where a job should run next after it started at `from`. */
export function nextAfter(job: Job, from: Date): Date {
  return nextRun(parseSpec(job.spec, 1), from) ?? new Date(from.getTime() + 86_400_000)
}
