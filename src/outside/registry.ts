import { createHash } from 'node:crypto'
import { execFile } from 'node:child_process'
import { createReadStream, createWriteStream } from 'node:fs'
import { chmod, lstat, mkdir, readdir, readFile, readlink, rename, rm, stat, statfs, writeFile } from 'node:fs/promises'
import { dirname, isAbsolute, join, relative, resolve } from 'node:path'
import { Readable, Transform } from 'node:stream'
import { pipeline } from 'node:stream/promises'
import { promisify } from 'node:util'
import type { OutsideAgent } from './agents.js'
import { envProblem } from './agents.js'
import { plain } from './client.js'
import { outsideHome } from './launch.js'

/**
 * The public list of agents that speak the protocol (https://github.com/agentclientprotocol/registry, FORMAT.md), read
 * only when the person asks for it. It is a list somebody else keeps: every field is checked, cleaned and cut, an entry
 * that does not fit is left out, and nothing in it is started or downloaded because it is on the list. Being on it is no
 * review of the program by VARA.
 */
export const REGISTRY_URL = 'https://cdn.agentclientprotocol.com/registry/v1/latest/registry.json'
const MAX_LIST = 4_000_000
const MAX_ENTRIES = 1_000
const FRESH_MS = 24 * 3_600_000
const MAX_ARCHIVE = 600_000_000

export interface Binary {
  archive: string
  sha256?: string
  cmd: string
  args: string[]
  env: Record<string, string>
}
export interface RegistryEntry {
  id: string
  name: string
  version: string
  description: string
  /** Who made it, in the list's words. */
  by: string
  license: string
  licenseUrl: string
  url: string
  npx?: { package: string; args: string[]; env: Record<string, string> }
  uvx?: { package: string; args: string[]; env: Record<string, string> }
  /** The build for this computer, when there is one. */
  binary?: Binary
  /** It exists as a program to download, but not for this computer. */
  otherSystems?: true
}
export interface Registry {
  at: string
  entries: RegistryEntry[]
  /** Entries that did not fit the format. */
  skipped: number
}

/** The name the list has for this computer. On musl only a musl build fits (FORMAT.md). */
export function platformKey(platform: NodeJS.Platform = process.platform, arch: string = process.arch, musl = platform === 'linux' && isMusl()): string {
  const os = platform === 'win32' ? 'windows' : platform
  return `${os}-${arch === 'x64' ? 'x86_64' : arch === 'arm64' ? 'aarch64' : arch}${platform === 'linux' && musl ? '-musl' : ''}`
}
function isMusl(): boolean {
  const h = (process.report?.getReport() as { header?: { glibcVersionRuntime?: string } } | undefined)?.header
  return !!h && !h.glibcVersionRuntime
}

const obj = (v: unknown): Record<string, unknown> => (v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : {})
const web = (v: unknown): string => (typeof v === 'string' && /^https:\/\/[^\s"'<>\\]{1,500}$/.test(v) ? v : '')
const words = (v: unknown): string[] | null => {
  if (v === undefined || v === null) return []
  if (!Array.isArray(v) || v.length > 30) return null
  // What is started is shown word by word: a word with something invisible in it is not shown as it is, so it is refused.
  return v.every((a) => typeof a === 'string' && a.length <= 300 && plain(a, 400) === a) ? (v as string[]) : null
}
const settings = (v: unknown): Record<string, string> | null => {
  const e = obj(v)
  if (Object.keys(e).length > 20 || !Object.values(e).every((x) => typeof x === 'string')) return null
  return envProblem(e as Record<string, string>) ? null : (e as Record<string, string>)
}

/** One entry as VARA uses it, or null when it cannot be trusted to mean what it shows. */
function entryOf(raw: unknown, key: string): RegistryEntry | null {
  const r = obj(raw)
  const id = String(r['id'] ?? '')
  const version = String(r['version'] ?? '')
  if (!/^[a-z][a-z0-9-]{0,60}$/.test(id) || !/^[\w.+-]{1,60}$/.test(version) || typeof r['name'] !== 'string') return null
  const e: RegistryEntry = {
    id,
    name: plain(r['name'], 60).trim() || id,
    version,
    description: plain(r['description'], 240).trim(),
    by: (Array.isArray(r['authors']) ? r['authors'] : []).map((a) => plain(a, 80).replace(/\s*<[^>]*>/g, '').trim()).filter(Boolean).slice(0, 4).join(', '),
    license: plain(r['license'], 40).trim(),
    licenseUrl: web(r['license_url']),
    url: web(r['repository']) || web(r['website']),
  }
  const d = obj(r['distribution'])
  for (const [how, shape] of [['npx', /^(@[\w.-]+\/)?[\w.-]+(@[\w.+-]+)?$/], ['uvx', /^[\w.-]+(\[[\w,.-]+\])?((==|@)[\w.+!-]+)?$/]] as const) {
    const p = obj(d[how])
    if (typeof p['package'] !== 'string') continue
    const args = words(p['args'])
    const env = settings(p['env'])
    if (shape.test(p['package']) && args && env) e[how] = { package: p['package'], args, env }
  }
  const builds = obj(d['binary'])
  const b = obj(builds[key])
  if (typeof b['archive'] === 'string') {
    const args = words(b['args'])
    const env = settings(b['env'])
    const cmd = String(b['cmd'] ?? '').replace(/\\/g, '/').replace(/^\.\//, '')
    const sum = b['sha256']
    // A checksum that is there and unreadable is not the same as none.
    const sumOk = sum === undefined || sum === null || (typeof sum === 'string' && /^[0-9a-f]{64}$/i.test(sum))
    if (web(b['archive']) && args && env && sumOk && cmd && !isAbsolute(cmd) && !cmd.split('/').includes('..') && plain(cmd, 300) === cmd)
      e.binary = { archive: b['archive'], cmd, args, env, ...(typeof sum === 'string' ? { sha256: sum.toLowerCase() } : {}) }
  } else if (Object.keys(builds).length) e.otherSystems = true
  return e.npx || e.uvx || e.binary || e.otherSystems ? e : null
}

export function readRegistry(text: string, at: string, key = platformKey()): Registry {
  const raw = obj(JSON.parse(text))['agents']
  if (!Array.isArray(raw)) throw new Error('The list has no agents in it.')
  const entries: RegistryEntry[] = []
  for (const x of raw.slice(0, MAX_ENTRIES)) {
    const e = entryOf(x, key)
    if (e && !entries.some((y) => y.id === e.id)) entries.push(e)
  }
  return { at, entries: entries.sort((a, b) => a.name.localeCompare(b.name)), skipped: raw.length - entries.length }
}

const cacheFile = (): string => join(outsideHome(), 'registry.json')

/** The list as it was last read, however old. Never goes to the network. */
export async function keptRegistry(): Promise<Registry | null> {
  try {
    const c = JSON.parse(await readFile(cacheFile(), 'utf8')) as { at: string; text: string }
    return readRegistry(c.text, c.at)
  } catch {
    return null
  }
}

/** Read the list: the kept one while it is less than a day old, unless `fresh`. */
export async function loadRegistry(o: { fresh?: boolean; fetchImpl?: typeof fetch } = {}): Promise<Registry> {
  const kept = await keptRegistry()
  if (kept && !o.fresh && Date.now() - Date.parse(kept.at) < FRESH_MS) return kept
  let text: string
  try {
    const res = await (o.fetchImpl ?? fetch)(REGISTRY_URL, { signal: AbortSignal.timeout(20_000), redirect: 'follow', headers: { accept: 'application/json' } })
    if (!res.ok) throw new Error(`it answered ${res.status}`)
    text = await limited(res, MAX_LIST)
  } catch (e) {
    throw new Error(`The list of agents could not be read (${REGISTRY_URL}): ${(e as Error).message}`)
  }
  const at = new Date().toISOString()
  const list = readRegistry(text, at)
  await mkdir(outsideHome(), { recursive: true, mode: 0o700 })
  await writeFile(cacheFile(), JSON.stringify({ at, text }), { mode: 0o600 })
  return list
}

async function limited(res: Response, max: number): Promise<string> {
  const parts: Buffer[] = []
  let n = 0
  for await (const c of res.body as unknown as AsyncIterable<Uint8Array>) {
    n += c.length
    if (n > max) throw new Error('it is far larger than such a list')
    parts.push(Buffer.from(c))
  }
  return Buffer.concat(parts).toString('utf8')
}

/** How an entry would be started here. `binary` still has to be fetched (`fetchBinary`) before that. */
export function agentFrom(e: RegistryEntry, how?: 'npx' | 'uvx' | 'binary'): OutsideAgent | string {
  const pick = how ?? (e.npx ? 'npx' : e.uvx ? 'uvx' : 'binary')
  const base = { title: e.name, env: {}, isolation: 'copy' as const, addedAt: '', registry: { id: e.id, version: e.version, license: e.license, by: e.by, url: e.url } }
  // `-y`: npx would otherwise ask on the line the protocol uses.
  if (pick === 'npx' && e.npx) return { ...base, how: 'npx', command: 'npx', args: ['-y', e.npx.package, ...e.npx.args], env: e.npx.env }
  if (pick === 'uvx' && e.uvx) return { ...base, how: 'uvx', command: 'uvx', args: [e.uvx.package, ...e.uvx.args], env: e.uvx.env }
  if (pick === 'binary' && e.binary) return { ...base, how: 'binary', command: join(binaryDir(e), ...e.binary.cmd.split('/')), args: e.binary.args, env: e.binary.env }
  return e.otherSystems && !e.npx && !e.uvx ? `${e.name} has no build for this computer (${platformKey()}).` : `${e.name} cannot be started that way.`
}

export const binaryDir = (e: Pick<RegistryEntry, 'id' | 'version'>): string => join(outsideHome(), 'programs', e.id, e.version.replace(/[^\w.+-]/g, '_'))

/**
 * Download a build over TLS, compare its checksum when the list gives one, and unpack it into a folder of its own under
 * VARA_HOME. Nothing is started. `checked: false`: the list has no checksum, so only the connection vouches for the file.
 */
export async function fetchBinary(e: RegistryEntry, o: { fetchImpl?: typeof fetch; onProgress?: (done: number, total: number) => void } = {}): Promise<{ checked: boolean }> {
  const b = e.binary
  if (!b) throw new Error(`${e.name} has no build for this computer.`)
  const dir = binaryDir(e)
  const part = `${dir}.new`
  await rm(part, { recursive: true, force: true })
  await mkdir(join(part, 'files'), { recursive: true, mode: 0o700 })
  try {
    const res = await (o.fetchImpl ?? fetch)(b.archive, { redirect: 'follow', signal: AbortSignal.timeout(30 * 60_000) })
    if (!res.ok || !res.body) throw new Error(`the download answered ${res.status}`)
    // A redirect may lead anywhere, but not off TLS.
    if (res.url && !res.url.startsWith('https://')) throw new Error('the download led to an address without TLS')
    const total = Number(res.headers.get('content-length') ?? 0)
    const disk = await statfs(part).catch(() => null)
    if (total > MAX_ARCHIVE) throw new Error(`the download is ${Math.round(total / 1e6)} MB, more than VARA fetches`)
    if (disk && disk.bavail * disk.bsize < total * 4 + 300_000_000) throw new Error('there is not enough room on the disk')
    const file = join(part, 'archive')
    const hash = createHash('sha256')
    let done = 0
    const meter = new Transform({
      transform(c: Buffer, _enc, cb) {
        done += c.length
        hash.update(c)
        o.onProgress?.(done, total)
        cb(done > MAX_ARCHIVE ? new Error('the download is larger than VARA fetches') : null, c)
      },
    })
    await pipeline(Readable.fromWeb(res.body as never), meter, createWriteStream(file, { mode: 0o600 }))
    const sum = hash.digest('hex')
    if (b.sha256 && sum !== b.sha256) throw new Error('the checksum does not match the list: the file is not what its maker registered')
    await unpack(file, join(part, 'files'), b)
    await rm(file, { force: true })
    const program = join(part, 'files', ...b.cmd.split('/'))
    const s = await stat(program).catch(() => null)
    if (!s?.isFile()) throw new Error(`the download has no ${b.cmd} in it`)
    if (process.platform !== 'win32') await chmod(program, (s.mode & 0o777) | 0o700)
    await rm(dir, { recursive: true, force: true })
    await mkdir(dirname(dir), { recursive: true, mode: 0o700 })
    await rename(join(part, 'files'), dir)
    return { checked: !!b.sha256 }
  } catch (err) {
    throw new Error(`${e.name} was not installed: ${(err as Error).message}.`)
  } finally {
    await rm(part, { recursive: true, force: true })
  }
}

/** What kind of file it is, by its first bytes: its name is only what somebody called it. */
async function kindOf(file: string): Promise<'zip' | 'gz' | 'bz2' | 'other'> {
  const head: Buffer[] = []
  for await (const c of createReadStream(file, { end: 3 })) head.push(c as Buffer)
  const h = Buffer.concat(head)
  return h.subarray(0, 4).equals(Buffer.from([0x50, 0x4b, 3, 4])) ? 'zip' : h[0] === 0x1f && h[1] === 0x8b ? 'gz' : h.subarray(0, 3).toString() === 'BZh' ? 'bz2' : 'other'
}

/**
 * The system's `tar` (which reads zip too on macOS and Windows) and `unzip` refuse paths that climb out, and do not write
 * through links they just made. What came out is looked at all the same: a link that leaves the folder, or a file that is
 * not a file, means nothing of it is kept.
 */
export async function unpack(file: string, to: string, b: Pick<Binary, 'archive' | 'cmd'>): Promise<void> {
  const run = promisify(execFile)
  const kind = await kindOf(file)
  const win = process.platform === 'win32'
  const tar = win ? join(process.env['SystemRoot'] ?? 'C:\\Windows', 'System32', 'tar.exe') : 'tar'
  const said = (e: unknown): never => {
    const x = e as { code?: string; stderr?: string; message: string }
    throw new Error(x.code === 'ENOENT' ? `this computer has no ${kind === 'zip' && process.platform === 'linux' ? '"unzip"' : '"tar"'}, which is needed to unpack it` : `it could not be unpacked safely (${plain(x.stderr || x.message, 200).trim().split('\n')[0]})`)
  }
  if (kind === 'other') {
    // Not an archive: the program itself. Its name in the list says where it belongs.
    if (/\.(tar|tgz|tbz2?|zip|gz|bz2|xz|dmg|pkg|deb|rpm|msi)$/i.test(new URL(b.archive).pathname)) throw new Error('it is not the archive its name promises')
    const at = join(to, ...b.cmd.split('/'))
    await mkdir(dirname(at), { recursive: true })
    await rename(file, at)
    return
  }
  if (kind === 'zip' && process.platform === 'linux') await run('unzip', ['-q', '-n', file, '-d', to], { maxBuffer: 16_000_000 }).catch(said)
  else await run(tar, ['-xf', file, '-C', to, ...(win || process.platform === 'darwin' ? [] : ['--no-same-owner', '--no-same-permissions'])], { maxBuffer: 16_000_000, windowsHide: true }).catch(said)
  let bytes = 0
  const queue = [to]
  while (queue.length) {
    const at = queue.pop()!
    for (const e of await readdir(at, { withFileTypes: true })) {
      const p = join(at, e.name)
      if (e.isDirectory()) queue.push(p)
      else if (e.isSymbolicLink()) {
        const l = await readlink(p)
        if (isAbsolute(l) || relative(to, resolve(dirname(p), l)).startsWith('..')) throw new Error('it has a link that leads out of its folder')
      } else {
        const s = await lstat(p)
        if (!s.isFile()) throw new Error('it has something in it that is not a file')
        // No program of another maker gets to run with more than the person's own rights.
        if (!win && s.mode & 0o6000) await chmod(p, s.mode & 0o777)
        bytes += s.size
        if (bytes > MAX_ARCHIVE * 4) throw new Error('it unpacks to far more than it should')
      }
    }
  }
}

/** Take away what was downloaded for it. */
export const removeBinary = (id: string): Promise<void> => (/^[a-z][a-z0-9-]{0,60}$/.test(id) ? rm(join(outsideHome(), 'programs', id), { recursive: true, force: true }) : Promise.resolve())
