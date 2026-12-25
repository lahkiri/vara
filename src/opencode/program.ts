import { execFile } from 'node:child_process'
import { createHash } from 'node:crypto'
import { chmodSync, createWriteStream, existsSync, mkdirSync, mkdtempSync, readFileSync, renameSync, rmSync } from 'node:fs'
import { homedir } from 'node:os'
import { delimiter, join } from 'node:path'
import { Readable } from 'node:stream'
import { pipeline } from 'node:stream/promises'
import { VARA_HOME } from '../config/paths.js'
import { maliciousPackages } from '../tools/package-check.js'

/**
 * The OpenCode program: the one the person has, or one VARA fetches when they ask for it. Fetched from the public npm
 * registry, where its makers publish it, and compared with the checksum the registry gives. It lies in VARA's own
 * folder and touches no OpenCode that is there already.
 */
export const OPENCODE_MB = 80
const REGISTRY = 'https://registry.npmjs.org'
const EXE = process.platform === 'win32' ? 'opencode.exe' : 'opencode'

export const ownOpenCode = (): string => join(process.env['VARA_HOME'] ?? VARA_HOME, 'bin', EXE)

/** Where it is, or null. A program of the person's own comes first. */
export function findOpenCode(env: NodeJS.ProcessEnv = process.env, exists: (p: string) => boolean = existsSync): string | null {
  const home = env['HOME'] ?? env['USERPROFILE'] ?? homedir()
  const named = env['VARA_OPENCODE']?.trim()
  if (named) return exists(named) ? named : null
  const dirs = [...(env['PATH'] ?? env['Path'] ?? '').split(delimiter).filter(Boolean), join(home, '.opencode', 'bin'), ...(process.platform === 'win32' && env['APPDATA'] ? [join(env['APPDATA'], 'npm')] : [join(home, '.local', 'bin')])]
  const names = process.platform === 'win32' ? ['opencode.exe', 'opencode.cmd'] : ['opencode']
  for (const d of dirs) for (const n of names) if (exists(join(d, n))) return join(d, n)
  return exists(ownOpenCode()) ? ownOpenCode() : null
}

/** The package for this machine, or null where its makers publish none. */
export function openCodePackage(platform: string = process.platform, arch: string = process.arch, o: { musl?: boolean; oldCpu?: boolean } = {}): string | null {
  const os = { linux: 'linux', darwin: 'darwin', win32: 'windows' }[platform]
  if (!os || (arch !== 'x64' && arch !== 'arm64')) return null
  return `opencode-${os}-${arch}${arch === 'x64' && o.oldCpu ? '-baseline' : ''}${platform === 'linux' && o.musl ? '-musl' : ''}`
}

function thisMachine(): { musl: boolean; oldCpu: boolean } {
  if (process.platform !== 'linux') return { musl: false, oldCpu: false }
  const musl = !(process.report?.getReport() as { header?: { glibcVersionRuntime?: string } } | undefined)?.header?.glibcVersionRuntime
  let oldCpu = false
  try {
    oldCpu = process.arch === 'x64' && !/\bavx2\b/.test(readFileSync('/proc/cpuinfo', 'utf8'))
  } catch {
    /* not told: the usual one */
  }
  return { musl, oldCpu }
}

export interface OpenCodeFetch {
  fetch?: typeof fetch
  target?: string
  pack?: string | null
  onProgress?: (done: number, total: number) => void
  signal?: AbortSignal
  stallMs?: number
  /** Unpack the archive into a folder. */
  unpack?: (archive: string, into: string) => Promise<void>
}

const untar = (archive: string, into: string): Promise<void> =>
  new Promise((done, fail) => {
    const tar = process.platform === 'win32' ? join(process.env['SystemRoot'] ?? 'C:\\Windows', 'System32', 'tar.exe') : 'tar'
    execFile(tar, ['-xzf', archive, '-C', into], { windowsHide: true }, (e) => (e ? fail(new Error(`could not unpack it: ${e.message}`)) : done()))
  })

/** Download, compare, put in place. Throws with the reason; a half-made file is never left where it would run. */
export async function fetchOpenCode(d: OpenCodeFetch = {}): Promise<{ version: string; path: string }> {
  const get = d.fetch ?? fetch
  const pack = d.pack === undefined ? openCodePackage(process.platform, process.arch, thisMachine()) : d.pack
  if (!pack) throw new Error('OpenCode is not published for this kind of machine')
  const target = d.target ?? ownOpenCode()
  const stop = new AbortController()
  const signal = d.signal ? AbortSignal.any([stop.signal, d.signal]) : stop.signal
  let stalled: ReturnType<typeof setTimeout> | undefined
  const alive = (): void => {
    clearTimeout(stalled)
    stalled = setTimeout(() => stop.abort(new Error('the download stopped')), d.stallMs ?? 30_000)
  }
  const dir = join(target, '..')
  mkdirSync(dir, { recursive: true })
  const work = mkdtempSync(join(dir, '.opencode-'))
  try {
    alive()
    const bad = d.fetch ? [] : await maliciousPackages(`npm install ${pack}`)
    if (bad.length) throw new Error(`${pack} is listed as malicious software (${bad[0]!.advisory})`)
    const about = await get(`${REGISTRY}/${pack}/latest`, { signal, headers: { accept: 'application/json' } })
    if (!about.ok) throw new Error(`the npm registry answered ${about.status}`)
    const { version, dist } = (await about.json()) as { version?: string; dist?: { tarball?: string; integrity?: string; unpackedSize?: number } }
    const sum = /^sha512-([A-Za-z0-9+/]+=*)$/.exec(dist?.integrity ?? '')?.[1]
    if (!version || !dist?.tarball?.startsWith(`${REGISTRY}/`) || !sum) throw new Error('the npm registry gives no checksum for it, so it is not installed')
    alive()
    const res = await get(dist.tarball, { signal })
    if (!res.ok || !res.body) throw new Error(`the download answered ${res.status}`)
    const total = Number(res.headers.get('content-length') ?? 0)
    const hash = createHash('sha512')
    let done = 0
    const archive = join(work, 'opencode.tgz')
    await pipeline(
      Readable.fromWeb(res.body as Parameters<typeof Readable.fromWeb>[0]),
      async function* (chunks: AsyncIterable<Buffer>) {
        for await (const c of chunks) {
          alive()
          hash.update(c)
          done += c.length
          d.onProgress?.(done, total)
          yield c
        }
      },
      createWriteStream(archive, { mode: 0o600 }),
      { signal },
    )
    clearTimeout(stalled)
    if (hash.digest('base64') !== sum) throw new Error('the downloaded file does not match its checksum')
    await (d.unpack ?? untar)(archive, work)
    const program = join(work, 'package', 'bin', EXE)
    if (!existsSync(program)) throw new Error('the download has no program in it')
    chmodSync(program, 0o755)
    rmSync(target, { force: true })
    renameSync(program, target)
    return { version, path: target }
  } catch (err) {
    throw signal.aborted && signal.reason instanceof Error ? signal.reason : err
  } finally {
    clearTimeout(stalled)
    rmSync(work, { recursive: true, force: true })
  }
}
