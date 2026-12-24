import { closeSync, createReadStream, createWriteStream, existsSync, mkdirSync, openSync, readSync, renameSync, rmSync, statSync, symlinkSync, writeFileSync, chmodSync, fstatSync } from 'node:fs'
import { dirname, join, resolve, sep } from 'node:path'
import { Readable, Transform } from 'node:stream'
import { pipeline } from 'node:stream/promises'
import { createInflateRaw, inflateRawSync } from 'node:zlib'
import { createHash } from 'node:crypto'
import { VARA_HOME } from '../config/paths.js'

/**
 * A browser for a machine that has none: Google's own build of Chrome for automated use ("Chrome for Testing"), fetched
 * from Google after a person said yes to it, kept in VARA's folder and used by nothing else. An installed Chrome, Edge,
 * Chromium or Brave is always used instead: it is kept up to date by its own maker.
 */
const LIST = 'https://googlechromelabs.github.io/chrome-for-testing/last-known-good-versions-with-downloads.json'
const FROM = 'https://storage.googleapis.com/chrome-for-testing-public/'
/** About what every build weighs, said before anything is downloaded. */
export const CHROME_MB = 200

const home = (): string => join(VARA_HOME, 'browser', 'chrome')

export function chromePlatform(platform: string = process.platform, arch: string = process.arch): string | null {
  if (platform === 'linux') return arch === 'x64' ? 'linux64' : arch === 'arm64' ? 'linux-arm64' : null
  if (platform === 'darwin') return arch === 'arm64' ? 'mac-arm64' : 'mac-x64'
  if (platform === 'win32') return arch === 'ia32' ? 'win32' : 'win64'
  return null
}

const program = (kind: string): string =>
  join(home(), `chrome-${kind}`, ...(kind.startsWith('mac') ? ['Google Chrome for Testing.app', 'Contents', 'MacOS', 'Google Chrome for Testing'] : [kind.startsWith('win') ? 'chrome.exe' : 'chrome']))

/** The one VARA fetched, if it did. */
export function ownChrome(platform: string = process.platform, exists: (p: string) => boolean = existsSync): string | null {
  const kind = chromePlatform(platform)
  const p = kind ? program(kind) : null
  return p && exists(p) ? p : null
}

export interface ChromeFetch {
  fetch?: typeof fetch
  platform?: string | null
  signal?: AbortSignal
  onProgress?: (done: number, total: number) => void
  stallMs?: number
}

export async function fetchChrome(d: ChromeFetch = {}): Promise<string> {
  const get = d.fetch ?? fetch
  const kind = d.platform === undefined ? chromePlatform() : d.platform
  if (!kind) throw new Error('Google offers no Chrome for this kind of machine; install Chromium with the system\'s package manager')
  const stop = new AbortController()
  const signal = d.signal ? AbortSignal.any([stop.signal, d.signal]) : stop.signal
  let stalled: ReturnType<typeof setTimeout> | undefined
  const alive = (): void => {
    clearTimeout(stalled)
    stalled = setTimeout(() => stop.abort(new Error('the download stopped')), d.stallMs ?? 30_000)
  }
  mkdirSync(home(), { recursive: true })
  const part = join(home(), `${process.pid}.part`)
  const fresh = join(home(), `${process.pid}.new`)
  try {
    alive()
    const r = await get(LIST, { signal })
    if (!r.ok) throw new Error(`Google answered ${r.status}`)
    const url = ((await r.json()) as { channels?: { Stable?: { downloads?: { chrome?: Array<{ platform?: string; url?: string }> } } } }).channels?.Stable?.downloads?.chrome?.find((x) => x.platform === kind)?.url
    if (!url?.startsWith(FROM)) throw new Error(`no Chrome for ${kind} in Google's list`)
    alive()
    const res = await get(url, { signal })
    if (!res.ok || !res.body) throw new Error(`the download answered ${res.status}`)
    const total = Number(res.headers.get('content-length')) || 0
    // Google's storage names each file's MD5: it catches a damaged download. Who sent it is what HTTPS answers for.
    const sum = /md5=([A-Za-z0-9+/=]+)/.exec(res.headers.get('x-goog-hash') ?? '')?.[1]
    const hash = createHash('md5')
    let done = 0
    await pipeline(
      Readable.fromWeb(res.body as Parameters<typeof Readable.fromWeb>[0]),
      new Transform({
        transform(c: Buffer, _e, next) {
          alive()
          hash.update(c)
          done += c.length
          d.onProgress?.(done, total)
          next(null, c)
        },
      }),
      createWriteStream(part, { mode: 0o600 }),
      { signal },
    )
    clearTimeout(stalled)
    if ((total && done !== total) || (sum && hash.digest('base64') !== sum)) throw new Error('the downloaded file is damaged')
    rmSync(fresh, { recursive: true, force: true })
    await unzip(part, fresh)
    const target = join(home(), `chrome-${kind}`)
    rmSync(target, { recursive: true, force: true })
    renameSync(join(fresh, `chrome-${kind}`), target)
    if (!existsSync(program(kind))) throw new Error('the download has no browser in it')
    return program(kind)
  } catch (err) {
    throw signal.aborted && signal.reason instanceof Error ? signal.reason : err
  } finally {
    clearTimeout(stalled)
    rmSync(part, { force: true })
    rmSync(fresh, { recursive: true, force: true })
  }
}

/** Unpack a zip into a folder. Names that would land outside it are refused, and so are links that point out of it. */
export async function unzip(file: string, into: string): Promise<void> {
  const root = resolve(into)
  mkdirSync(root, { recursive: true })
  const fd = openSync(file, 'r')
  try {
    const size = fstatSync(fd).size
    const tail = Buffer.alloc(Math.min(size, 65_557))
    readSync(fd, tail, 0, tail.length, size - tail.length)
    const end = tail.lastIndexOf(Buffer.from([0x50, 0x4b, 5, 6]))
    if (end < 0) throw new Error('not a zip file')
    const count = tail.readUInt16LE(end + 10)
    const list = Buffer.alloc(tail.readUInt32LE(end + 12))
    readSync(fd, list, 0, list.length, tail.readUInt32LE(end + 16))
    let at = 0
    for (let i = 0; i < count; i++) {
      if (list.readUInt32LE(at) !== 0x02014b50) throw new Error('the zip file is damaged')
      const method = list.readUInt16LE(at + 10)
      const packed = list.readUInt32LE(at + 20)
      const whole = list.readUInt32LE(at + 24)
      const n = list.readUInt16LE(at + 28)
      const mode = list.readUInt32LE(at + 38) >>> 16
      const offset = list.readUInt32LE(at + 42)
      const name = list.toString('utf8', at + 46, at + 46 + n)
      at += 46 + n + list.readUInt16LE(at + 30) + list.readUInt16LE(at + 32)
      const target = resolve(root, name)
      if (target !== root && !target.startsWith(root + sep)) throw new Error('the zip file names a place outside its folder')
      if (name.endsWith('/')) {
        mkdirSync(target, { recursive: true })
        continue
      }
      mkdirSync(dirname(target), { recursive: true })
      const head = Buffer.alloc(30)
      readSync(fd, head, 0, 30, offset)
      const start = offset + 30 + head.readUInt16LE(26) + head.readUInt16LE(28)
      if ((mode & 0o170000) === 0o120000) {
        const link = Buffer.alloc(packed)
        readSync(fd, link, 0, packed, start)
        const to = method === 0 ? link.toString('utf8') : inflateRawSync(link).toString('utf8')
        if (!resolve(dirname(target), to).startsWith(root + sep)) throw new Error('the zip file has a link out of its folder')
        symlinkSync(to, target)
        continue
      }
      if (method !== 0 && method !== 8) throw new Error('the zip file is packed in an unknown way')
      if (packed === 0) writeFileSync(target, '')
      else {
        const from = createReadStream(file, { start, end: start + packed - 1 })
        await (method === 8 ? pipeline(from, createInflateRaw(), createWriteStream(target)) : pipeline(from, createWriteStream(target)))
        if (statSync(target).size !== whole) throw new Error('the zip file is damaged')
      }
      if (mode & 0o777) chmodSync(target, mode & 0o777)
    }
  } finally {
    closeSync(fd)
  }
}
