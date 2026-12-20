import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { randomBytes } from 'node:crypto'
import { VARA_HOME } from '../config/paths.js'

/**
 * What the agent changed about itself, and how to take it back. Every config write the agent makes (behind its
 * approval) is diffed into the exact keys it touched, with the value before and after; an agent made for one chat
 * is recorded against that chat. Undo puts back only those keys, and only while each still holds what the agent
 * wrote, so a change the owner made by hand since is never overwritten. The owner's own Settings are not recorded.
 */
export interface ChangeOp {
  path: string[]
  /** Whether the key existed before / exists after (a value of `null` is a value). */
  wasSet: boolean
  isSet: boolean
  before?: unknown
  after?: unknown
}

export interface SelfChange {
  id: string
  at: string
  /** The chat whose agent made the change. */
  sessionId: string
  /** `config` = the owner's config; `chat` = that chat's own settings (its agents). */
  scope: 'config' | 'chat'
  title: string
  ops: ChangeOp[]
  undoneAt?: string
}

const MAX = 50
export const changesFile = (): string => join(VARA_HOME, 'self-changes.json')

const plain = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v)

/** Deep equality for JSON values. */
export function same(a: unknown, b: unknown): boolean {
  if (a === b) return true
  if (Array.isArray(a) && Array.isArray(b)) return a.length === b.length && a.every((x, i) => same(x, b[i]))
  if (plain(a) && plain(b)) {
    const ka = Object.keys(a).filter((k) => a[k] !== undefined)
    const kb = Object.keys(b).filter((k) => b[k] !== undefined)
    return ka.length === kb.length && ka.every((k) => Object.prototype.hasOwnProperty.call(b, k) && same(a[k], b[k]))
  }
  return false
}

/** The keys that differ between two config objects, as deep as both sides are objects. Arrays count as one value. */
export function diff(a: unknown, b: unknown, path: string[] = [], out: ChangeOp[] = []): ChangeOp[] {
  if (plain(a) && plain(b)) {
    for (const k of new Set([...Object.keys(a), ...Object.keys(b)])) {
      const wasSet = a[k] !== undefined
      const isSet = b[k] !== undefined
      if (!wasSet && !isSet) continue
      if (wasSet && isSet) diff(a[k], b[k], [...path, k], out)
      else out.push({ path: [...path, k], wasSet, isSet, ...(wasSet ? { before: a[k] } : {}), ...(isSet ? { after: b[k] } : {}) })
    }
    return out
  }
  if (!same(a, b)) out.push({ path, wasSet: true, isSet: true, before: a, after: b })
  return out
}

export function getPath(root: unknown, path: string[]): { set: boolean; value?: unknown } {
  let cur: unknown = root
  for (const k of path) {
    if (!plain(cur) || cur[k] === undefined) return { set: false }
    cur = cur[k]
  }
  return { set: true, value: cur }
}

/** A copy of `root` with `path` set to `value`, or removed when `set` is false. */
export function setPath<T>(root: T, path: string[], set: boolean, value?: unknown): T {
  if (!path.length) return (set ? value : root) as T
  const [k, ...rest] = path as [string, ...string[]]
  const obj: Record<string, unknown> = plain(root) ? root : {}
  if (!rest.length) {
    if (set) return { ...obj, [k]: value } as T
    const { [k]: _gone, ...left } = obj
    return left as T
  }
  return { ...obj, [k]: setPath(obj[k], rest, set, value) } as T
}

const short = (v: unknown): string => {
  const s = JSON.stringify(v) ?? 'none'
  return s.length > 60 ? `${s.slice(0, 59)}…` : s
}

/** A line a person understands: what kind of thing changed and how. */
export function describe(ops: ChangeOp[], scope: 'config' | 'chat' = 'config'): string {
  const parts = ops.slice(0, 3).map((o) => {
    const [a, b, c] = o.path
    const verb = !o.wasSet ? 'added' : !o.isSet ? 'removed' : 'changed'
    if (scope === 'chat' && a === 'agents') return `Agent @${b} (this chat only) ${verb}`
    if (a === 'swarm' && b === 'roles' && c) return `Agent @${c} ${verb}`
    if (a === 'modes' && b) return `Mode "${b}" ${verb}`
    if (a === 'mcp' && b === 'servers' && c) return `MCP server "${c}" ${verb}`
    if (a === 'skills' && b === 'disabled') return 'Skills switched on or off'
    return o.wasSet && o.isSet ? `${o.path.join('.')}: ${short(o.before)} → ${short(o.after)}` : `${o.path.join('.')} ${verb}`
  })
  const uniq = [...new Set(parts)]
  return uniq.join('; ') + (ops.length > 3 && uniq.length === parts.length ? ` (+${ops.length - 3} more)` : '')
}

export function listChanges(): SelfChange[] {
  try {
    const raw = JSON.parse(readFileSync(changesFile(), 'utf8')) as unknown
    return Array.isArray(raw) ? (raw as SelfChange[]) : []
  } catch {
    return []
  }
}

function save(all: SelfChange[]): void {
  const file = changesFile()
  if (!existsSync(dirname(file))) mkdirSync(dirname(file), { recursive: true })
  const tmp = `${file}.${process.pid}.tmp`
  writeFileSync(tmp, JSON.stringify(all.slice(-MAX), null, 2), { mode: 0o600 })
  renameSync(tmp, file)
}

/** Record one change (nothing when nothing changed). Returns the entry. */
export function recordChange(sessionId: string, scope: 'config' | 'chat', ops: ChangeOp[]): SelfChange | null {
  if (!ops.length) return null
  const entry: SelfChange = { id: randomBytes(5).toString('hex'), at: new Date().toISOString(), sessionId, scope, title: describe(ops, scope), ops }
  save([...listChanges(), entry])
  return entry
}

/** Why this change can't be undone now (null when it can). `root` is the config, or that chat's settings. */
export function undoProblem(entry: SelfChange, root: unknown): string | null {
  if (entry.undoneAt) return 'Already undone.'
  for (const o of entry.ops) {
    const now = getPath(root, o.path)
    const still = o.isSet ? now.set && same(now.value, o.after) : !now.set
    if (!still) return `"${o.path.join('.')}" was changed again since, so undoing would overwrite that. Change it back by hand instead.`
  }
  return null
}

/** `root` with every key of the change put back as it was. */
export function reverted<T>(entry: SelfChange, root: T): T {
  let out = root
  for (const o of [...entry.ops].reverse()) out = setPath(out, o.path, o.wasSet, o.before)
  return out
}

export function markUndone(id: string): void {
  save(listChanges().map((c) => (c.id === id ? { ...c, undoneAt: new Date().toISOString() } : c)))
}
