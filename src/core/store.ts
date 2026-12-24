import { proofOf, wholeObjective } from './proof.js'
import { reasoningForDisk, scrubDeep } from '../security/redact.js'
import { mkdir, readFile, writeFile, readdir, rename, stat, unlink } from 'node:fs/promises'
import { existsSync, statSync } from 'node:fs'
import { randomUUID } from 'node:crypto'
import { z } from 'zod'
import { sessionDir, sessionEventsFile, sessionStateFile, sessionsDir } from '../config/paths.js'
import { aggregateModelCalls } from '../llm/cost.js'
import { runsElsewhere } from './run-mark.js'
import type { EngineEvent, Session } from './types.js'

/**
 * Persistence: append-only event log (JSONL) + periodic state snapshot.
 *
 * The event log is the source of truth for auditing what happened.
 * The snapshot is the fast path for resume. If the process dies mid-turn,
 * the snapshot still says `running`; loadSession() marks it `interrupted`
 * so nobody assumes the interrupted turn completed successfully.
 */
export async function ensureStore(): Promise<void> {
  await mkdir(sessionsDir, { recursive: true })
}

export async function saveSession(session: Session): Promise<void> {
  const dir = sessionDir(session.id)
  await mkdir(dir, { recursive: true })
  // Never write over a different session that happens to share the short id.
  session.uid ??= randomUUID()
  const onDisk = await storedUid(session.id)
  if (onDisk && onDisk !== session.uid) throw new Error(`session ${session.id} on disk is a different session (${onDisk.slice(0, 13)}…); not overwriting it`)
  // Secrets never reach the disk: the model's own text, tool arguments and the user's words are scrubbed in
  // the stored copy (the live session keeps them for the run in progress). Audit 2026-12-19, spec §3.3.
  const state: Session = scrubDeep({ ...session, updatedAt: new Date().toISOString() }, reasoningForDisk)
  const at = await writeAtomic(sessionStateFile(session.id), JSON.stringify(state, null, 2))
  if (at) known.set(session.id, at)
}

/** The state file of each session as this process last wrote or took it: another file there now is another process's. */
const known = new Map<string, string>()
const markOf = (s: { mtimeMs: number; size: number; ino: number }): string => `${s.mtimeMs}:${s.size}:${s.ino}`

/** Another VARA process saved this session since this one wrote it or took it (`seenSession`). */
export function changedElsewhere(id: string): boolean {
  const had = known.get(id)
  if (!had) return false
  try {
    return markOf(statSync(sessionStateFile(id))) !== had
  } catch {
    return false
  }
}

/** Remember the state file as it is now. Called before the file is read, so a change during the read still shows. */
export function seenSession(id: string): void {
  try {
    known.set(id, markOf(statSync(sessionStateFile(id))))
  } catch {
    known.delete(id)
  }
}

let tmpCounter = 0

/**
 * Write-then-rename: a concurrent reader (the session list, another client of a
 * shared host) sees the old file or the new one, never half of one. Windows can
 * briefly refuse the rename while a reader holds the file, so retry a few times.
 */
async function writeAtomic(file: string, text: string): Promise<string | null> {
  const tmp = `${file}.${process.pid}.${tmpCounter++}.tmp`
  await writeFile(tmp, text, 'utf8')
  const mark = await stat(tmp).then(markOf).catch(() => null)
  for (let attempt = 0; ; attempt++) {
    try {
      await rename(tmp, file)
      return mark
    } catch (err) {
      const code = (err as NodeJS.ErrnoException).code
      if (attempt < 8 && (code === 'EPERM' || code === 'EBUSY' || code === 'EACCES')) {
        await new Promise((r) => setTimeout(r, 15 * (attempt + 1)))
        continue
      }
      await unlink(tmp).catch(() => {})
      throw err
    }
  }
}

export async function appendEvent(sessionId: string, event: EngineEvent): Promise<void> {
  const file = sessionEventsFile(sessionId)
  await mkdir(sessionDir(sessionId), { recursive: true })
  const line = JSON.stringify(scrubDeep({ at: new Date().toISOString(), ...event }, reasoningForDisk)) + '\n'
  const { appendFile } = await import('node:fs/promises')
  await appendFile(file, line, 'utf8')
}

/** The short id of the session with this uid, or null. Reads each session's state file (a few KB each). */
export async function findSessionByUid(uid: string): Promise<string | null> {
  if (!existsSync(sessionsDir)) return null
  for (const entry of await readdir(sessionsDir, { withFileTypes: true })) {
    if (entry.isDirectory() && (await storedUid(entry.name)) === uid) return entry.name
  }
  return null
}

/** The uid stored for a short id (null when there is none yet, or the file cannot be read). */
async function storedUid(id: string): Promise<string | null> {
  const file = sessionStateFile(id)
  if (!existsSync(file)) return null
  try {
    const uid = (JSON.parse(await readFile(file, 'utf8')) as { uid?: unknown }).uid
    return typeof uid === 'string' ? uid : null
  } catch {
    return null
  }
}

/**
 * The minimum a saved session must have to be opened. Unknown fields pass through (older and newer
 * versions add fields); a file that lacks these, or has them in the wrong shape, is refused with a reason
 * instead of crashing somewhere later.
 */
const StoredSession = z
  .object({
    id: z.string().min(1),
    uid: z.string().optional(),
    createdAt: z.string(),
    updatedAt: z.string(),
    state: z.enum(['idle', 'running', 'waiting_user', 'paused', 'interrupted', 'ready', 'completed', 'failed', 'stopped']),
    config: z.object({ objective: z.string(), cwd: z.string(), kind: z.enum(['task', 'goal']), mode: z.string(), acceptance: z.array(z.string()).default([]) }).passthrough(),
    transcript: z.array(z.object({ role: z.enum(['system', 'user', 'assistant', 'tool']), content: z.string() }).passthrough()),
    followUps: z.array(z.unknown()).default([]),
    evidence: z.array(z.unknown()).default([]),
    usage: z.object({ turns: z.number(), modelCalls: z.number(), toolCalls: z.number() }).passthrough(),
  })
  .passthrough()

export async function loadSession(id: string): Promise<Session | null> {
  const file = sessionStateFile(id)
  if (!existsSync(file)) return null
  const raw = await readFile(file, 'utf8')
  let parsed: unknown
  try {
    parsed = JSON.parse(raw)
  } catch (err) {
    throw new Error(`session ${id}: state.json is not valid JSON (${(err as Error).message})`)
  }
  const checked = StoredSession.safeParse(parsed)
  if (!checked.success) {
    const issue = checked.error.issues[0]!
    throw new Error(`session ${id}: state.json is damaged (${issue.path.join('.') || 'root'}: ${issue.message})`)
  }
  if (checked.data.id !== id) throw new Error(`session ${id}: state.json belongs to session ${checked.data.id}`)
  const session = checked.data as unknown as Session

  // A session persisted as `running` was killed mid-turn. Recover, do not assume success.
  // Unless another VARA process is running it at this moment: then it is what it says.
  if (session.state === 'running' && !runsElsewhere(id)) {
    session.state = 'interrupted'
    session.stateReason =
      'Process ended while the session was running. The in-flight turn did NOT complete; resume to redo it.'
  }

  // Migrate sessions created before requirement tracking: an empty list would
  // let `complete` pass with 0/0 requirements "verified". Derive from the
  // acceptance conditions, or fall back to the objective itself.
  if (!session.activeRequirements?.length) {
    session.activeRequirements = session.config.acceptance.length
      ? [...session.config.acceptance]
      : [wholeObjective(session.config.objective)]
  }

  // Cost-truth migration: sessions persisted before usage accounting lack the
  // token/cost fields and the per-call ledger. Absent data stays UNKNOWN —
  // we never backfill zeros, because "not measured" is not "nothing spent".
  const usage = session.usage as Partial<Session['usage']> | undefined
  if (usage && usage.inputTokens === undefined) {
    usage.inputTokens = null
    usage.outputTokens = null
    usage.cachedInputTokens = null
    usage.cacheWriteTokens = null
    usage.costUsd = null
    // A legacy session that made model calls has unknown, not zero, cost.
    usage.costPartial = (usage.modelCalls ?? 0) > 0
    usage.unpricedCalls = usage.modelCalls ?? 0
    session.usage = usage as Session['usage']
  }
  session.modelCalls ??= []
  // The ledger is the source of truth: recompute totals from it so a resumed
  // (or externally edited) snapshot can never carry double-counted totals.
  if (session.modelCalls.length > 0) {
    const totals = aggregateModelCalls(session.modelCalls)
    session.usage.inputTokens = totals.inputTokens
    session.usage.outputTokens = totals.outputTokens
    session.usage.cachedInputTokens = totals.cachedInputTokens
    session.usage.cacheWriteTokens = totals.cacheWriteTokens
    session.usage.costUsd = totals.costUsd
    session.usage.costPartial = totals.costPartial
    session.usage.unpricedCalls = totals.unpricedCalls
  }
  return session
}

export interface SessionSummary {
  id: string
  /** The folder it was started in, when it works in one of its own (security/wide-folders.ts). */
  startedIn?: string
  updatedAt: string
  objective: string
  state: string
  kind: string
  cwd: string
  costUsd: number | null
  unpricedCalls: number
  modelCalls: number
  turns: number
  mode: string
  model: string | undefined
  intent: string | undefined
  participant: { id: string; name: string } | undefined
  shared: boolean
  /** Workspace (owner only; never sent to guests). */
  workspaceId?: string
  /** How many points are proven, for work that was claimed done (core/proof.ts). */
  proof?: { proven: number; total: number }
  changed?: { files: number; adds: number; dels: number }
  /** What it is waiting for: the title of the approval, or the question. Cleaned by the caller like every other text. */
  asks?: { kind: 'approval' | 'question'; text: string }
}

/** A request whose time has run out is not waiting any more, whatever the file still says. */
const inTime = (r: { expiresAt?: string }): boolean => !r.expiresAt || Date.parse(r.expiresAt) > Date.now()

/** The parts of a summary that say how the session stands (also taken fresh from a live session). */
export function standing(s: Session): Pick<SessionSummary, 'proof' | 'asks' | 'changed'> {
  const approval = s.pendingApprovals?.find(inTime)
  const asks = approval ? { kind: 'approval' as const, text: approval.title } : s.pendingQuestion ? { kind: 'question' as const, text: s.pendingQuestion.text } : undefined
  const p = s.state === 'completed' && s.activeRequirements?.length ? proofOf(s) : undefined
  return { ...(s.changed ? { changed: s.changed } : {}), ...(p ? { proof: { proven: p.proven, total: p.total } } : {}), ...(asks ? { asks: { kind: asks.kind, text: asks.text.slice(0, 160) } } : {}) }
}

export async function listSessions(): Promise<SessionSummary[]> {
  if (!existsSync(sessionsDir)) return []
  const entries = await readdir(sessionsDir, { withFileTypes: true })
  const out: SessionSummary[] = []
  for (const entry of entries) {
    if (!entry.isDirectory()) continue
    let session: Session | null = null
    try {
      session = await loadSession(entry.name)
    } catch {
      continue // one damaged session must never hide the others
    }
    if (!session) continue
    out.push({
      id: session.id,
      updatedAt: session.updatedAt,
      objective: session.config.objective.slice(0, 100),
      state: session.state,
      kind: session.config.kind,
      cwd: session.config.cwd,
      ...(session.config.startedIn ? { startedIn: session.config.startedIn } : {}),
      costUsd: session.usage.costUsd ?? null,
      unpricedCalls: session.usage.unpricedCalls ?? 0,
      modelCalls: session.usage.modelCalls ?? 0,
      turns: session.usage.turns ?? 0,
      mode: session.config.mode,
      model: session.config.model,
      intent: session.intent,
      participant: session.participant,
      shared: session.shared === true,
      ...(session.workspaceId ? { workspaceId: session.workspaceId } : {}),
      ...standing(session),
    })
  }
  return out.sort((a, b) => (a.updatedAt < b.updatedAt ? 1 : -1))
}

/**
 * The event log, line by line. A line that is not JSON (a write cut short by a crash or a full disk) is
 * skipped and counted, never allowed to make the whole log unreadable.
 */
export async function readEventLog(id: string): Promise<Array<Record<string, unknown>>> {
  return (await readEventLogChecked(id)).events
}

export async function readEventLogChecked(id: string): Promise<{ events: Array<Record<string, unknown>>; skipped: number }> {
  const file = sessionEventsFile(id)
  if (!existsSync(file)) return { events: [], skipped: 0 }
  const raw = await readFile(file, 'utf8')
  const events: Array<Record<string, unknown>> = []
  let skipped = 0
  for (const line of raw.split('\n')) {
    if (!line.trim()) continue
    try {
      const e = JSON.parse(line) as unknown
      if (e && typeof e === 'object' && !Array.isArray(e)) events.push(e as Record<string, unknown>)
      else skipped++
    } catch {
      skipped++
    }
  }
  return { events, skipped }
}
