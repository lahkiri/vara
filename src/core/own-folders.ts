import { cpSync, existsSync, lstatSync, mkdirSync, readdirSync, readFileSync, renameSync, statSync, writeFileSync } from 'node:fs'
import { join, relative, resolve, sep } from 'node:path'
import { VARA_HOME } from '../config/paths.js'
import type { VaraConfig } from '../config/config.js'
import { firstVersions, moveCheckpoints } from '../tools/file-guard.js'
import { listSessions, loadSession, saveSession } from './store.js'
import type { Session } from './types.js'

/**
 * A folder for every chat. In the phone's Linux all chats used to work in one folder, where the files of one lay among
 * those of the others. On there unless the owner says otherwise; on a computer, where people open their own project
 * folders, off unless they ask for it.
 */
export const ownFolderOn = (c: Pick<VaraConfig, 'agent'>, env: NodeJS.ProcessEnv = process.env): boolean => c.agent.ownFolder ?? (env['VARA_RUNTIME'] ?? '').startsWith('android')

/** A few words of the first message, as a folder's name, and the chat's id so that no two are the same. */
export function folderName(title: string, id: string): string {
  const words = title
    .normalize('NFC')
    .replace(/https?:\/\/\S+/g, ' ')
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim()
    .split(' ')
    .slice(0, 5)
    .join('-')
    .toLowerCase()
  return `${[...words].slice(0, 32).join('').replace(/-+$/, '') || 'chat'}-${id}`
}

export function makeOwnFolder(base: string, title: string, id: string): string {
  const dir = join(base, folderName(title, id))
  mkdirSync(dir, { recursive: true })
  return dir
}

const MARK = (): string => join(VARA_HOME, 'own-folders.json')
/** Copied for a second chat only up to this much; beyond it the chat is told where the files are. */
const COPY_MAX = 300 * 1024 * 1024

export interface Separated {
  chats: number
  /** What no chat had worked on, and is where it was. */
  left: string[]
}

/**
 * Once, after the update: every chat that still works in the shared folder gets one of its own, with the files it made or
 * worked on. Nothing is deleted. A file or folder that several chats worked on goes to the one used last, and the others
 * get a copy. What nobody touched stays where it is. The chat itself, its changes and its undo go on in the new place.
 */
export async function separateFolders(base: string): Promise<Separated | null> {
  const root = resolve(base)
  const done = marks()
  if (done[root] || !existsSync(root)) return null
  const here = (p: string): boolean => resolve(p) === root
  const rows = (await listSessions()).filter((r) => here(r.cwd) && !r.participant).sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))
  if (!rows.length) {
    mark(root, done, { chats: 0, left: [] })
    return null
  }
  const loose = readdirSync(root)
  // Cut off half-way (the phone was switched off): what had moved is found in the new folders, and it goes on from there.
  const all = await Promise.all(rows.map((r) => loadSession(r.id)))
  const moved = all.flatMap((s) => {
    const d = s ? join(root, folderName(s.config.objective, s.id)) : ''
    return d && existsSync(d) ? readdirSync(d).map((n) => ({ n, at: join(d, n), id: s!.id })) : []
  })
  const things = [...new Set([...loose, ...moved.map((m) => m.n)])]
  const chats: Array<{ s: Session; dir: string; mine: string[] }> = []
  for (const s of all) {
    if (!s) continue
    const had = moved.filter((m) => m.id === s.id).map((m) => m.n)
    chats.push({ s, dir: join(root, folderName(s.config.objective, s.id)), mine: [...new Set([...had, ...(await workedOn(s, root, things))])] })
  }
  const taken = new Map<string, string>(moved.map((m) => [m.n, m.at]))
  for (const c of chats) {
    mkdirSync(c.dir, { recursive: true })
    const far: string[] = []
    for (const n of c.mine) {
      const to = join(c.dir, n)
      if (existsSync(to)) continue
      const at = taken.get(n)
      if (!at) {
        // Used last by this one: it moves. The same disk, so it is a new name and not a copy that could break off.
        renameSync(join(root, n), to)
        taken.set(n, to)
      } else if (weight(at) <= COPY_MAX) cpSync(at, to, { recursive: true, verbatimSymlinks: true })
      else far.push(at)
    }
    const old = c.s.config.cwd
    c.s.config.cwd = c.dir
    c.s.config.startedIn = root
    c.s.config.ownFolder = true
    await moveCheckpoints(c.s.id, old, c.dir)
    // The conversation names the old place: the model is told, once, in its own words of the system.
    c.s.transcript.push({ role: 'user', content: `[SYSTEM] VARA was updated and every chat now has a folder of its own. This chat works in ${c.dir}. Its files (${c.mine.join(', ') || 'none so far'}) are there under the same names; paths above that begin with ${root}/ mean that folder now.${far.length ? ` Too large to copy, used by another chat too: ${far.join(', ')}.` : ''}` } as Session['transcript'][number])
    await saveSession(c.s)
  }
  const result = { chats: chats.length, left: things.filter((n) => existsSync(join(root, n)) && !chats.some((c) => c.dir === join(root, n))) }
  mark(root, done, result)
  return result
}

const marks = (): Record<string, unknown> => {
  try {
    return JSON.parse(readFileSync(MARK(), 'utf8')) as Record<string, unknown>
  } catch {
    return {}
  }
}
const mark = (root: string, all: Record<string, unknown>, r: Separated): void => {
  mkdirSync(VARA_HOME, { recursive: true })
  writeFileSync(MARK(), JSON.stringify({ ...all, [root]: { at: new Date().toISOString(), ...r } }, null, 1))
}

/** What of the shared folder a chat worked on, at its top level: changed files first, then what its commands and tools name. */
async function workedOn(s: Session, root: string, things: string[]): Promise<string[]> {
  const mine = new Set<string>()
  const add = (path: string): void => {
    const rel = relative(root, resolve(root, path))
    const top = rel.split(sep)[0]
    if (top && top !== '..' && things.includes(top)) mine.add(top)
  }
  for (const f of await firstVersions(s.id).catch(() => [])) add(f.abs)
  for (const e of s.evidence) for (const f of e.files ?? []) add(f)
  for (const p of s.completionClaim?.proof ?? []) for (const f of p.files ?? []) add(f.replace(/:\d.*$/, ''))
  const said = s.transcript.flatMap((m) => (m.toolCalls ?? []).map((c) => c.arguments)).join('\n')
  for (const n of things) {
    if (mine.has(n) || n.length < 3) continue
    // The name as a path: after a slash, a quote, a space or an equals sign, and ending there.
    const esc = n.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
    if (new RegExp(`(?:^|[\\s"'=/\\\\])${esc}(?=$|[\\s"'/\\\;&|)])`).test(said)) mine.add(n)
  }
  return [...mine]
}

function weight(path: string): number {
  const st = lstatSync(path)
  if (!st.isDirectory()) return st.size
  let sum = 0
  for (const e of readdirSync(path)) {
    sum += weight(join(path, e))
    if (sum > COPY_MAX) return sum
  }
  return sum
}

/** Files of a chat's folder, for a chat that may see them. Newest first; the folders of builds and packages are left out. */
export function filesOf(dir: string, max = 200): Array<{ path: string; bytes: number }> {
  const skip = new Set(['node_modules', '.git', 'dist', 'build', 'target', '__pycache__', 'venv', '.venv'])
  const out: Array<{ path: string; bytes: number; at: number }> = []
  const walk = (d: string, depth: number): void => {
    if (depth > 6 || out.length > 5000) return
    let list
    try {
      list = readdirSync(d, { withFileTypes: true })
    } catch {
      return
    }
    for (const e of list) {
      if (e.isDirectory()) {
        if (!skip.has(e.name)) walk(join(d, e.name), depth + 1)
      } else if (e.isFile()) {
        const st = statSync(join(d, e.name))
        out.push({ path: relative(dir, join(d, e.name)).split(sep).join('/'), bytes: st.size, at: st.mtimeMs })
      }
    }
  }
  walk(dir, 0)
  return out.sort((a, b) => b.at - a.at).slice(0, max).map(({ path, bytes }) => ({ path, bytes }))
}

