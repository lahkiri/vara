import { readFile, stat } from 'node:fs/promises'
import { diffLines, type FileDiff } from './line-diff.js'
import { firstVersions } from '../tools/file-guard.js'
import { hiddenPath } from '../security/secret-files.js'
import { scrubAll } from '../security/redact.js'

/**
 * What a session did to the files, from the copies kept before every change (tools/file-guard.ts) and the files as
 * they are now. Only changes made with the file tools: a command that rewrites files (npm install) is git's to show.
 */
export interface ChangedFile {
  path: string
  status: 'added' | 'modified' | 'deleted'
  adds: number
  dels: number
  hunks: FileDiff['hunks']
  tail: number
  /** Why the text is not shown. */
  note?: 'private' | 'binary' | 'large' | 'unsaved'
  coarse?: true
}

const MAX_BYTES = 1_000_000
const MAX_LINES = 1500

export async function sessionChanges(sessionId: string): Promise<{ files: ChangedFile[]; adds: number; dels: number }> {
  const files: ChangedFile[] = []
  for (const f of await firstVersions(sessionId)) {
    let now: string | null = null
    let large = false
    try {
      large = (await stat(f.abs)).size > MAX_BYTES
      now = large ? '' : await readFile(f.abs, 'utf8')
    } catch {
      now = null
    }
    if (f.before === null && !f.unsaved && now === null) continue // created and deleted again
    const status = now === null ? 'deleted' : f.before === null && !f.unsaved ? 'added' : 'modified'
    const none = { adds: 0, dels: 0, hunks: [], tail: 0 }
    const note = hiddenPath(f.path) ? 'private' : large ? 'large' : f.unsaved ? 'unsaved' : /\0/.test((f.before ?? '') + (now ?? '')) ? 'binary' : undefined
    if (note) {
      files.push({ path: f.path, status, ...none, note })
      continue
    }
    const d = diffLines(f.before ?? '', now ?? '')
    if (!d.adds && !d.dels) continue // back to what it was
    let left = MAX_LINES
    const hunks = d.hunks.flatMap((h) => {
      if (left <= 0) return []
      const lines = h.lines.slice(0, left).map((l) => ({ ...l, s: scrubAll(l.s) }))
      left -= lines.length
      return [{ skipped: h.skipped, lines }]
    })
    files.push({ path: f.path, status, adds: d.adds, dels: d.dels, hunks, tail: d.tail, ...(d.coarse ? { coarse: true as const } : {}), ...(left <= 0 ? { note: 'large' as const } : {}) })
  }
  // What was there and changed reads first, then what is new, then what is gone.
  const order = { modified: 0, added: 1, deleted: 2 }
  files.sort((a, b) => order[a.status] - order[b.status])
  return { files, adds: files.reduce((n, f) => n + f.adds, 0), dels: files.reduce((n, f) => n + f.dels, 0) }
}
