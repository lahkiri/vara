import { createHash } from 'node:crypto'
import { execFile } from 'node:child_process'
import { constants } from 'node:fs'
import { chmod, copyFile, lstat, mkdir, open, readdir, readlink, realpath, rm, stat, statfs, symlink, writeFile, readFile } from 'node:fs/promises'
import { dirname, isAbsolute, join, relative, resolve, sep } from 'node:path'
import { promisify } from 'node:util'
import { hiddenPath } from '../security/secret-files.js'
import { staysInside } from '../tools/real-path.js'

/**
 * The copy an outside agent works on, and what is different in it afterwards.
 *
 * It is a folder with files, not a git worktree. A worktree is not a copy of a repository, it is a second window on the
 * same one: a commit, a `git stash`, a moved branch, a changed config or a push in there happens in the person's own
 * repository, and its `.git` file says where that is. So the copy gets a small repository of its own with one commit,
 * enough for the agent to see its own changes, and the project's history and remotes stay out of it.
 *
 * What goes in: in a git project everything git knows or would add (with the changes not committed yet, as they are on
 * disk), elsewhere every file outside the folders that programs fill. Private files (security/secret-files.ts) and
 * links that lead out of the project stay out, by name, so the person can be told.
 */
const run = promisify(execFile)

const MAX_FILES = 30_000
const MAX_BYTES = 500_000_000
/** The most one file may have to come back: VARA keeps the earlier version of files up to this size (tools/file-guard.ts). */
export const MAX_BACK = 2_000_000
const MAX_CHANGES = 500

/** Folders that programs fill: never copied from a folder without git, and never brought back when the agent made them. */
const FILLED = new Set(['.git', 'node_modules', '.venv', 'venv', '__pycache__', '.next', '.nuxt', '.turbo', '.cache', '.parcel-cache', '.pytest_cache', '.mypy_cache', '.tox', '.gradle', '.svelte-kit', '.angular', 'coverage'])

export interface Kept {
  hash: string
  /** Links are compared by where they point. */
  link?: true
}
export interface Copy {
  /** The folder of this run; the copy is `work` inside it. */
  dir: string
  work: string
  /** The name of the outside agent it was made for. */
  agent: string
  project: string
  before: Record<string, Kept>
  leftOut: { private: string[]; links: string[]; other: string[] }
  files: number
}

const digest = (b: Buffer): string => createHash('sha256').update(b).digest('hex')
const slash = (p: string): string => p.split(sep).join('/')

/** `null` when the folder is not in a git repository (or git is missing). */
async function gitFiles(project: string): Promise<string[] | null> {
  try {
    const { stdout } = await run('git', ['ls-files', '-z', '--cached', '--others', '--exclude-standard'], { cwd: project, windowsHide: true, maxBuffer: 64_000_000, env: { ...process.env, GIT_OPTIONAL_LOCKS: '0' } })
    return [...new Set(stdout.split('\0').filter(Boolean))]
  } catch {
    return null
  }
}

async function walk(root: string, skip: (name: string, rel: string) => boolean): Promise<string[]> {
  const out: string[] = []
  const queue = ['']
  while (queue.length) {
    const at = queue.pop()!
    for (const e of await readdir(join(root, at), { withFileTypes: true }).catch(() => [])) {
      const rel = at ? `${at}/${e.name}` : e.name
      if (skip(e.name, rel)) continue
      if (e.isDirectory()) queue.push(rel)
      else out.push(rel)
      if (out.length > MAX_FILES * 2) return out
    }
  }
  return out
}

/** Make the copy. Throws, with words for a person, when the project is too large for one. */
export async function makeCopy(project: string, dir: string, agent: string): Promise<Copy> {
  const root = await realpath(project)
  await mkdir(join(dir, 'work'), { recursive: true, mode: 0o700 })
  const work = await realpath(join(dir, 'work'))
  const leftOut: Copy['leftOut'] = { private: [], links: [], other: [] }
  const list = (await gitFiles(root)) ?? (await walk(root, (name, rel) => FILLED.has(name) || resolve(root, rel) === resolve(dir)))
  const take: Array<{ rel: string; size: number; mode: number; to?: string }> = []
  let bytes = 0
  for (const rel of list.sort()) {
    if (hiddenPath(rel)) {
      leftOut.private.push(rel)
      continue
    }
    const path = join(root, rel)
    const s = await lstat(path).catch(() => null)
    if (!s) continue // deleted and not committed: it is not in the copy either
    if (s.isSymbolicLink()) {
      const to = await readlink(path)
      if (isAbsolute(to) || !staysInside(root, path) || hiddenPath(slash(relative(root, resolve(dirname(path), to))))) leftOut.links.push(rel)
      else take.push({ rel, size: 0, mode: 0, to })
      continue
    }
    // A submodule is a folder here; a socket or a pipe is no file.
    if (!s.isFile() || !staysInside(root, path)) {
      leftOut.other.push(rel)
      continue
    }
    bytes += s.size
    take.push({ rel, size: s.size, mode: s.mode })
  }
  if (take.length > MAX_FILES) throw new Error(`The project has ${take.length} files, and a copy may have ${MAX_FILES}. Work in a smaller folder of it.`)
  if (bytes > MAX_BYTES) throw new Error(`The project is ${Math.round(bytes / 1e6)} MB, and a copy may be ${MAX_BYTES / 1e6} MB. Work in a smaller folder of it, or leave large files to .gitignore.`)
  const disk = await statfs(work).catch(() => null)
  if (disk && disk.bavail * disk.bsize < bytes * 2 + 200_000_000) throw new Error('There is not enough room on the disk for a copy of the project.')

  const before: Record<string, Kept> = Object.create(null) as Record<string, Kept>
  for (const f of take) {
    const to = join(work, f.rel)
    await mkdir(dirname(to), { recursive: true })
    if (f.to !== undefined) {
      await symlink(f.to, to)
      before[f.rel] = { hash: f.to, link: true }
      continue
    }
    await copyFile(join(root, f.rel), to)
    // As it is in the copy: a file saved in between is then a change of the person's, and shows as one.
    before[f.rel] = { hash: digest(await readFile(to)) }
    if (process.platform !== 'win32') await chmod(to, 0o600 | (f.mode & 0o111 ? 0o100 : 0))
  }
  await ownRepository(work)
  const copy: Copy = { dir, work, agent, project: root, before, leftOut, files: take.length }
  await writeFile(join(dir, 'copy.json'), JSON.stringify(copy), { mode: 0o600 })
  return copy
}

/** One commit of the start, so that `git diff` in there shows the agent its own work. No remote, no hooks, no signing. */
async function ownRepository(work: string): Promise<void> {
  const env = { ...process.env, GIT_CONFIG_GLOBAL: process.platform === 'win32' ? 'NUL' : '/dev/null', GIT_CONFIG_NOSYSTEM: '1', GIT_AUTHOR_NAME: 'VARA', GIT_AUTHOR_EMAIL: 'vara@localhost', GIT_COMMITTER_NAME: 'VARA', GIT_COMMITTER_EMAIL: 'vara@localhost' }
  for (const k of ['GIT_DIR', 'GIT_WORK_TREE', 'GIT_INDEX_FILE']) delete (env as Record<string, unknown>)[k]
  const git = (...a: string[]): Promise<unknown> => run('git', a, { cwd: work, env, windowsHide: true, maxBuffer: 64_000_000 })
  try {
    await git('init', '-q', '--template=', '-b', 'main')
    await git('add', '-A', '-f')
    await git('commit', '-q', '--allow-empty', '-m', 'The project as it was handed over')
  } catch {
    /* without git the agent works on plain files */
  }
}

/** The copy of an earlier run that is still there, or null. */
export async function openCopy(dir: string): Promise<Copy | null> {
  try {
    const c = JSON.parse(await readFile(join(dir, 'copy.json'), 'utf8')) as Copy
    return c.work === (await realpath(join(dir, 'work'))) ? { ...c, before: Object.assign(Object.create(null), c.before) as Copy['before'] } : null
  } catch {
    return null
  }
}

export interface Change {
  path: string
  status: 'added' | 'modified' | 'deleted'
  /** What it is now; absent for a deletion. Read once: what is shown, checked and written is this. */
  now?: Buffer
  run?: true
}
/** Something the agent did that does not come back, and why. */
export interface Refused {
  path: string
  why: 'private' | 'link' | 'large' | 'special' | 'ignored'
}

/** Everything that is different in the copy. The agent's program must have ended. */
export async function changesIn(copy: Copy): Promise<{ changes: Change[]; refused: Refused[]; more: number }> {
  // Its `.git` is not looked at, and git is not run in there: a repository's own config can start programs.
  const found = new Set(await walk(copy.work, (name, rel) => rel === '.git' || (FILLED.has(name) && !Object.keys(copy.before).some((p) => p.startsWith(`${rel}/`)))))
  const changes: Change[] = []
  const refused: Refused[] = []
  let more = 0
  for (const rel of [...found].sort()) {
    const was = copy.before[rel]
    const path = join(copy.work, rel)
    const s = await lstat(path).catch(() => null)
    if (!s) continue
    if (s.isSymbolicLink()) {
      if (!was?.link || was.hash !== (await readlink(path).catch(() => ''))) refused.push({ path: rel, why: 'link' })
      continue
    }
    if (!s.isFile()) {
      refused.push({ path: rel, why: 'special' })
      continue
    }
    if (s.size > MAX_BACK) {
      // A large file that is as it was is nothing to report.
      if (!was || was.link || digest(await readFile(path)) !== was.hash) refused.push({ path: rel, why: 'large' })
      continue
    }
    const now = await readPlain(path)
    if (!now) {
      refused.push({ path: rel, why: 'special' })
      continue
    }
    if (was && !was.link && digest(now) === was.hash) continue
    if (hiddenPath(rel)) {
      refused.push({ path: rel, why: 'private' })
      continue
    }
    if (changes.length >= MAX_CHANGES) {
      more++
      continue
    }
    changes.push({ path: rel, status: was ? 'modified' : 'added', now, ...(s.mode & 0o111 && process.platform !== 'win32' ? { run: true as const } : {}) })
  }
  for (const [rel, was] of Object.entries(copy.before)) {
    if (found.has(rel)) continue
    if (was.link) refused.push({ path: rel, why: 'link' })
    else if (changes.length < MAX_CHANGES) changes.push({ path: rel, status: 'deleted' })
    else more++
  }
  const ignored = await ignoredIn(copy.project, changes.filter((c) => c.status === 'added').map((c) => c.path))
  return { changes: changes.filter((c) => !ignored.has(c.path)), refused: [...refused, ...[...ignored].map((path) => ({ path, why: 'ignored' as const }))], more }
}

async function readPlain(path: string): Promise<Buffer | null> {
  const h = await open(path, constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0) | (constants.O_NONBLOCK ?? 0)).catch(() => null)
  if (!h) return null
  try {
    const s = await h.stat()
    return s.isFile() && s.size <= MAX_BACK ? await h.readFile() : null
  } finally {
    await h.close()
  }
}

/** New files the project itself tells git to ignore: what a build or an install left. Asked in the project, by its rules as they are there. */
async function ignoredIn(project: string, paths: string[]): Promise<Set<string>> {
  if (!paths.length) return new Set()
  return new Promise((done) => {
    const child = execFile('git', ['check-ignore', '-z', '--stdin'], { cwd: project, windowsHide: true, maxBuffer: 16_000_000 }, (err, stdout) => done(new Set(err && !stdout ? [] : String(stdout).split('\0').filter(Boolean))))
    child.stdin?.on('error', () => {})
    child.stdin?.end(paths.join('\0') + '\0')
  })
}

/** How the project's own file stands beside what the agent was given: the same, or somebody changed it meanwhile. */
export async function untouched(copy: Copy, c: Change): Promise<boolean> {
  const path = join(copy.project, c.path)
  const was = copy.before[c.path]
  const s = await lstat(path).catch(() => null)
  if (!was) return s === null
  if (!s?.isFile() || !staysInside(copy.project, path) || s.size > MAX_BYTES) return false
  return digest(await readFile(path)) === was.hash
}

/** Whether the project already has exactly this (brought back before, or the person did the same). */
export async function already(copy: Copy, c: Change): Promise<boolean> {
  const now = await readFile(join(copy.project, c.path)).catch(() => null)
  return c.now === undefined ? now === null : now !== null && now.equals(c.now)
}

export const removeCopy = (dir: string): Promise<void> => rm(dir, { recursive: true, force: true, maxRetries: 3 }).catch(() => {})

/** Say that this copy stays, because something in it did not come back. */
export const keepCopy = (copy: Copy): Promise<void> => writeFile(join(copy.dir, 'kept'), '')

/** Kept copies go after a week, or when there are newer ones; one without the mark is what a crash left behind. */
export async function sweepCopies(runs: string, keep = 5, days = 7): Promise<void> {
  const at = async (p: string): Promise<number> => (await stat(p).catch(() => null))?.mtimeMs ?? 0
  const all = await Promise.all((await readdir(runs).catch(() => [])).map(async (n) => ({ dir: join(runs, n), at: await at(join(runs, n)), kept: await at(join(runs, n, 'kept')) })))
  const old = (t: number, d: number): boolean => Date.now() - t > d * 86_400_000
  const kept = all.filter((r) => r.kept).sort((a, b) => b.kept - a.kept)
  for (const r of all) if (r.kept ? kept.indexOf(r) >= keep || old(r.kept, days) : old(r.at, 1)) await removeCopy(r.dir)
}
