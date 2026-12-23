import { spawn } from 'node:child_process'
import { createHash } from 'node:crypto'
import { chmodSync, createWriteStream, existsSync, mkdirSync, renameSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { Readable } from 'node:stream'
import { pipeline } from 'node:stream/promises'
import { VARA_HOME } from '../config/paths.js'

/**
 * Cloudflare's own tunnel program, fetched for a person who asked for a public link and does not have it. It comes from
 * Cloudflare's releases on GitHub, must match the SHA-256 GitHub publishes for that file, and is kept in VARA's own
 * folder: nothing is installed on the system, and a cloudflared that is already installed is always used instead.
 * The other way out, localhost.run over ssh, needs no program but slows free links so much that a page takes minutes.
 */

const LATEST = 'https://api.github.com/repos/cloudflare/cloudflared/releases/latest'
/** About what every build weighs, said before anything is downloaded. */
export const CLOUDFLARED_MB = 40

export const cloudflaredPath = (): string => join(VARA_HOME, 'bin', process.platform === 'win32' ? 'cloudflared.exe' : 'cloudflared')
export const hasOwnCloudflared = (): boolean => existsSync(cloudflaredPath())

/** The file for this machine, or null where Cloudflare offers none. */
export function cloudflaredFile(platform: string = process.platform, arch: string = process.arch): string | null {
  if (platform === 'linux') {
    const a = ({ x64: 'amd64', arm64: 'arm64', arm: 'armhf', ia32: '386' } as Record<string, string>)[arch]
    return a ? `cloudflared-linux-${a}` : null
  }
  // Windows on ARM runs the x64 build.
  if (platform === 'win32') return arch === 'ia32' ? 'cloudflared-windows-386.exe' : 'cloudflared-windows-amd64.exe'
  if (platform === 'darwin') return arch === 'arm64' ? 'cloudflared-darwin-arm64.tgz' : 'cloudflared-darwin-amd64.tgz'
  return null
}

export interface FetchDeps {
  fetch?: typeof fetch
  file?: string | null
  target?: string
  signal?: AbortSignal
  onProgress?: (done: number, total: number) => void
  /** Give up when nothing arrives for this long. */
  stallMs?: number
}

/** Download it, check it, put it in place. Throws with the reason; a half-made file is never left where it would run. */
export async function fetchCloudflared(d: FetchDeps = {}): Promise<void> {
  const get = d.fetch ?? fetch
  const file = d.file === undefined ? cloudflaredFile() : d.file
  if (!file) throw new Error('Cloudflare offers no tunnel program for this kind of machine')
  const target = d.target ?? cloudflaredPath()
  const stop = new AbortController()
  const signal = d.signal ? AbortSignal.any([stop.signal, d.signal]) : stop.signal
  let stalled: ReturnType<typeof setTimeout> | undefined
  const alive = (): void => {
    clearTimeout(stalled)
    stalled = setTimeout(() => stop.abort(new Error('the download stopped')), d.stallMs ?? 30_000)
  }
  const part = `${target}.${process.pid}.part`
  try {
    alive()
    const r = await get(LATEST, { signal, headers: { accept: 'application/vnd.github+json', 'user-agent': 'vara' } })
    if (!r.ok) throw new Error(`GitHub answered ${r.status}`)
    const assets = ((await r.json()) as { assets?: Array<{ name?: string; digest?: string; size?: number; browser_download_url?: string }> }).assets ?? []
    const a = assets.find((x) => x.name === file)
    const sum = /^sha256:([0-9a-f]{64})$/.exec(a?.digest ?? '')?.[1]
    if (!a?.browser_download_url?.startsWith('https://github.com/cloudflare/cloudflared/releases/download/') || !sum) throw new Error(`the release has no ${file} with a checksum`)
    alive()
    const res = await get(a.browser_download_url, { signal })
    if (!res.ok || !res.body) throw new Error(`the download answered ${res.status}`)
    mkdirSync(join(target, '..'), { recursive: true })
    const hash = createHash('sha256')
    let done = 0
    await pipeline(
      Readable.fromWeb(res.body as Parameters<typeof Readable.fromWeb>[0]),
      async function* (chunks: AsyncIterable<Buffer>) {
        for await (const c of chunks) {
          alive()
          hash.update(c)
          done += c.length
          d.onProgress?.(done, a.size ?? 0)
          yield c
        }
      },
      createWriteStream(part, { mode: 0o600 }),
      { signal },
    )
    if (hash.digest('hex') !== sum) throw new Error('the downloaded file does not match its checksum')
    if (file.endsWith('.tgz')) await unpack(part, target)
    else renameSync(part, target)
    chmodSync(target, 0o755)
  } catch (err) {
    throw signal.aborted && signal.reason instanceof Error ? signal.reason : err
  } finally {
    clearTimeout(stalled)
    rmSync(part, { force: true })
  }
}

/** macOS builds come as an archive with the one program in it. */
async function unpack(archive: string, target: string): Promise<void> {
  const out = createWriteStream(`${target}.new`, { mode: 0o755 })
  const tar = spawn('tar', ['-xzOf', archive, 'cloudflared'], { stdio: ['ignore', 'pipe', 'ignore'] })
  const ended = new Promise<number | null>((resolve, reject) => {
    tar.once('error', reject)
    tar.once('close', resolve)
  })
  await pipeline(tar.stdout, out)
  if ((await ended) !== 0) {
    rmSync(`${target}.new`, { force: true })
    throw new Error('the downloaded archive could not be opened')
  }
  renameSync(`${target}.new`, target)
}
