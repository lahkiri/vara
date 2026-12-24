import { createHash } from 'node:crypto'
import { appendFileSync, closeSync, existsSync, mkdirSync, openSync, readdirSync, readFileSync, readSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { VARA_HOME } from '../config/paths.js'
import { scrubSystem } from './redact.js'

/**
 * The record of what was done in the owner's name: every approval asked and answered, every write, send and private
 * read, connections made and cut, guests, devices and rules. One line each, in `VARA_HOME/audit/<month>.jsonl`, readable
 * by the owner only and scrubbed of secrets. Each line carries the hash of the one before it, so a line that was changed
 * or taken out shows (`verifyAudit`). It is a record, not a lock: whoever owns the machine can delete the folder.
 */

export type AuditWhat = 'asked' | 'allowed' | 'declined' | 'did' | 'connected' | 'disconnected' | 'rule' | 'guest' | 'device' | 'secret' | 'opened' | 'closed' | 'undone'
/** `unsure`: it was sent and nothing came back that proves either way. */
export type AuditResult = 'done' | 'failed' | 'waiting' | 'unsure'

export interface AuditEntry {
  at: string
  /** Who acted: owner, guest:<name>, device:<name>, agent, rule, timeout. */
  who: string
  what: AuditWhat
  /** files, commands, send, publish, private, connect… */
  kind?: string
  /** One line of what it was. */
  text: string
  /** Where it went: a host, a repository, a person. */
  to?: string
  result?: AuditResult
  session?: string
  /** The number of the exact action that was asked about; the same one stands on what was then done. */
  digest?: string
  /** The owner's bypass answered, or a remembered choice did. */
  by?: string
}
export type AuditLine = AuditEntry & { seq: number; prev: string; hash: string }

const dir = (): string => join(process.env['VARA_HOME'] ?? VARA_HOME, 'audit')
const files = (): string[] => (existsSync(dir()) ? readdirSync(dir()).filter((f) => /^\d{4}-\d{2}\.jsonl$/.test(f)).sort() : [])
const hashOf = (l: Omit<AuditLine, 'hash'>): string => createHash('sha256').update(JSON.stringify(l)).digest('hex')
const parse = (text: string): AuditLine[] =>
  text.split('\n').flatMap((l) => {
    try {
      return l ? [JSON.parse(l) as AuditLine] : []
    } catch {
      return []
    }
  })

/** The last line on disk: another VARA process may have written since. Only the end of the file is read. */
function last(): { seq: number; hash: string } {
  const f = files().at(-1)
  if (!f) return { seq: 0, hash: '' }
  const path = join(dir(), f)
  const size = statSync(path).size
  const take = Math.min(size, 16_384)
  const buf = Buffer.alloc(take)
  const fd = openSync(path, 'r')
  try {
    readSync(fd, buf, 0, take, size - take)
  } finally {
    closeSync(fd)
  }
  const line = parse(buf.toString('utf8')).at(-1)
  return line ? { seq: line.seq, hash: line.hash } : { seq: 0, hash: '' }
}

const listeners = new Set<(l: AuditLine) => void>()
export const onAudit = (fn: (l: AuditLine) => void): (() => void) => (listeners.add(fn), () => listeners.delete(fn))

/** Write one line. Never throws: a full disk must not stop the work, and is said once in the log. */
export function audit(e: Omit<AuditEntry, 'at'>): AuditLine | null {
  try {
    mkdirSync(dir(), { recursive: true, mode: 0o700 })
    const at = new Date().toISOString()
    const before = last()
    const body: Omit<AuditLine, 'hash'> = {
      seq: before.seq + 1,
      at,
      who: scrubSystem(e.who).slice(0, 80),
      what: e.what,
      ...(e.kind ? { kind: e.kind } : {}),
      text: scrubSystem(e.text).replace(/\s+/g, ' ').trim().slice(0, 300),
      ...(e.to ? { to: scrubSystem(e.to).slice(0, 200) } : {}),
      ...(e.result ? { result: e.result } : {}),
      ...(e.session ? { session: e.session } : {}),
      ...(e.digest ? { digest: e.digest } : {}),
      ...(e.by ? { by: e.by.slice(0, 80) } : {}),
      prev: before.hash,
    }
    const line: AuditLine = { ...body, hash: hashOf(body) }
    appendFileSync(join(dir(), `${at.slice(0, 7)}.jsonl`), JSON.stringify(line) + '\n', { mode: 0o600 })
    for (const l of listeners) l(line)
    return line
  } catch (err) {
    if (!warned) console.error(`[vara] the activity record could not be written: ${(err as Error).message}`)
    warned = true
    return null
  }
}
let warned = false

export interface AuditQuery {
  limit?: number
  /** Only lines before this number (the page after). */
  before?: number
  what?: string
  kind?: string
  session?: string
  text?: string
}

/** Newest first. */
export function readAudit(q: AuditQuery = {}): AuditLine[] {
  const want = Math.min(Math.max(1, q.limit ?? 100), 500)
  const find = q.text?.toLowerCase()
  const out: AuditLine[] = []
  for (const f of files().reverse()) {
    for (const l of parse(readFileSync(join(dir(), f), 'utf8')).reverse()) {
      if (q.before && l.seq >= q.before) continue
      if ((q.what && l.what !== q.what) || (q.kind && l.kind !== q.kind) || (q.session && l.session !== q.session)) continue
      if (find && !`${l.text} ${l.to ?? ''} ${l.who}`.toLowerCase().includes(find)) continue
      out.push(l)
      if (out.length >= want) return out
    }
  }
  return out
}

/** Whether every line is still as it was written, and none is missing between two others. */
export function verifyAudit(): { ok: true; lines: number } | { ok: false; at: number; lines: number } {
  let prev = ''
  let n = 0
  for (const f of files())
    for (const { hash, ...body } of parse(readFileSync(join(dir(), f), 'utf8'))) {
      n++
      // The first line there is may follow months that were deleted on purpose: it starts the chain.
      if ((n > 1 && body.prev !== prev) || hashOf(body) !== hash) return { ok: false, at: body.seq, lines: n }
      prev = hash
    }
  return { ok: true, lines: n }
}
