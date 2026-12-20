import { lstat, open, readdir, realpath, stat } from 'node:fs/promises'
import { homedir } from 'node:os'
import { join, relative, resolve, sep } from 'node:path'

/**
 * Browsing a session's working folder one level at a time (the Files view in the browser and the phone). Every
 * path is relative to the folder and checked here: no absolute path, no "..", no link followed, nothing outside.
 */
export interface TreeEntry {
  path: string
  name: string
  dir: boolean
  size: number
  modified: string
  /** How many entries a folder holds (-1 for a file). */
  items: number
}

/**
 * Never shown, listed, searched, read or downloaded, whatever folder a chat works in: every dot-entry except a
 * short list of project files (".aws", ".ssh", ".claude", ".vara", ".env", ".git" with its tokens…), and key or
 * credential files by name. The agent's own tools have their own rules; this is the browser's view of the disk.
 */
const DOT_ALLOWED = new Set(['.github', '.gitignore', '.gitattributes', '.editorconfig', '.prettierrc', '.prettierignore', '.eslintrc', '.eslintrc.json', '.eslintrc.js', '.eslintrc.cjs', '.eslintignore', '.nvmrc', '.node-version', '.dockerignore', '.vscode', '.devcontainer', '.husky', '.changeset', '.storybook'])
const SECRET_NAME = /^(id_(rsa|dsa|ecdsa|ed25519)(\.pub)?|.*\.(pem|key|p12|pfx|jks|keystore|kdbx|ovpn)|credentials(\.json)?|secrets?\.(json|ya?ml|toml|env)|service[-_]account.*\.json|known_hosts|authorized_keys|htpasswd|shadow)$/i
export function hiddenName(name: string): boolean {
  if (name.startsWith('.')) return !DOT_ALLOWED.has(name.toLowerCase())
  return SECRET_NAME.test(name)
}

/**
 * A folder too wide to browse: the disk's root, a home folder, or a system folder. A chat working there would show
 * the whole machine (another project's keys, other users' files), so the browser refuses it and says why.
 */
export function tooWide(root: string): boolean {
  const r = (/^[a-z]:/i.test(root) ? root : resolve(root)).replace(/[\\/]+$/, '') || sep
  const home = resolve(homedir()).replace(/[\\/]+$/, '')
  const all = r.split(/[\\/]/).filter(Boolean)
  // A drive letter ("C:") is the disk's root; what follows is judged like any other path.
  const parts = /^[a-z]:$/i.test(all[0] ?? '') ? all.slice(1) : all
  if (parts.length === 0 || r === home) return true
  const top = (parts[0] ?? '').toLowerCase()
  if (parts.length === 1 && ['root', 'home', 'users', 'etc', 'usr', 'var', 'bin', 'sbin', 'lib', 'lib64', 'proc', 'sys', 'dev', 'boot', 'run', 'tmp', 'mnt', 'media', 'srv', 'opt', 'snap', 'private', 'system', 'library', 'applications', 'volumes', 'data', 'sdcard', 'storage', 'windows', 'program files', 'program files (x86)', 'programdata'].includes(top)) return true
  // /home/<user>, /Users/<user>, C:\Users\<user>, /storage/emulated
  if (parts.length === 2 && ['home', 'users', 'storage', 'sdcard'].includes(top)) return true
  return false
}

const HEAVY = new Set(['node_modules', '.git', 'dist', 'build', '.gradle', '__pycache__', 'venv', '.venv', 'target', 'coverage'])

/** The real path of `rel` inside `root`, or null when it is outside, goes through a link, or does not exist. */
export async function inside(root: string, rel: string): Promise<string | null> {
  const p = rel.trim().replace(/\\/g, '/').replace(/^\/+|\/+$/g, '')
  let realRoot: string
  try {
    realRoot = await realpath(root)
  } catch {
    return null
  }
  if (!p) return realRoot
  if (p.includes('\0') || /^[A-Za-z]:/.test(p) || p.split('/').some((s) => s === '..' || s === '.' || s === '' || hiddenName(s))) return null
  // No link anywhere along the path (a link inside the folder could point anywhere).
  let cur = realRoot
  for (const part of p.split('/')) {
    cur = join(cur, part)
    try {
      if ((await lstat(cur)).isSymbolicLink()) return null
    } catch {
      return null
    }
  }
  const real = await realpath(cur).catch(() => null)
  if (!real || (real !== realRoot && !real.startsWith(realRoot + sep))) return null
  return real
}

async function entry(realRoot: string, full: string, name: string): Promise<TreeEntry | null> {
  try {
    const st = await lstat(full)
    if (st.isSymbolicLink()) return null
    const dir = st.isDirectory()
    const items = dir ? (await readdir(full).catch(() => [])).length : -1
    return { path: relative(realRoot, full).split(sep).join('/'), name, dir, size: dir ? 0 : st.size, modified: st.mtime.toISOString(), items }
  } catch {
    return null
  }
}

const order = (a: TreeEntry, b: TreeEntry): number => (a.dir === b.dir ? a.name.toLowerCase().localeCompare(b.name.toLowerCase()) : a.dir ? -1 : 1)

/** What is directly inside the folder `rel`: folders first, then files, each by name. Links are left out. */
export async function listDir(root: string, rel: string, limit = 2000): Promise<TreeEntry[] | null> {
  const realRoot = await inside(root, '')
  const at = await inside(root, rel)
  if (!realRoot || !at) return null
  if (!(await stat(at)).isDirectory()) return null
  const names = (await readdir(at)).filter((n) => !hiddenName(n)).slice(0, limit)
  const out = (await Promise.all(names.map((n) => entry(realRoot, join(at, n), n)))).filter((e): e is TreeEntry => e !== null)
  return out.sort(order)
}

/** Files and folders whose name holds `query`, anywhere below the folder (heavy build folders skipped). */
export async function searchTree(root: string, query: string, limit = 200): Promise<TreeEntry[]> {
  const q = query.trim().toLowerCase().slice(0, 100)
  const realRoot = await inside(root, '')
  if (!q || !realRoot) return []
  const out: TreeEntry[] = []
  let seen = 0
  const walk = async (dir: string, depth: number): Promise<void> => {
    if (out.length >= limit || depth > 12 || seen > 50_000) return
    const items = await readdir(dir, { withFileTypes: true }).catch(() => [])
    for (const d of items) {
      if (out.length >= limit) return
      seen++
      if (d.isSymbolicLink() || hiddenName(d.name)) continue
      const full = join(dir, d.name)
      if (d.name.toLowerCase().includes(q)) {
        const e = await entry(realRoot, full, d.name)
        if (e) out.push(e)
      }
      if (d.isDirectory() && !HEAVY.has(d.name)) await walk(full, depth + 1)
    }
  }
  await walk(realRoot, 0)
  return out.sort((a, b) => (a.dir === b.dir ? a.path.toLowerCase().localeCompare(b.path.toLowerCase()) : a.dir ? -1 : 1))
}

/** The start of a text file (at most `max` bytes), or `binary: true` when it does not look like text. */
export async function readText(root: string, rel: string, max = 200_000): Promise<{ text: string; truncated: boolean; size: number } | { binary: true; size: number } | null> {
  const at = await inside(root, rel)
  if (!at) return null
  const st = await stat(at)
  if (!st.isFile()) return null
  const fh = await open(at, 'r')
  try {
    const buf = Buffer.alloc(Math.min(max, st.size))
    const { bytesRead } = await fh.read(buf, 0, buf.length, 0)
    const head = buf.subarray(0, bytesRead)
    if (head.subarray(0, 8192).includes(0)) return { binary: true, size: st.size }
    return { text: head.toString('utf8'), truncated: st.size > max, size: st.size }
  } finally {
    await fh.close()
  }
}

/** A file to send as is (download or picture preview): its real path, name and size. */
export async function rawFile(root: string, rel: string): Promise<{ path: string; name: string; size: number } | null> {
  const at = await inside(root, rel)
  if (!at) return null
  const st = await stat(at)
  if (!st.isFile()) return null
  return { path: at, name: at.split(sep).pop() ?? 'file', size: st.size }
}
