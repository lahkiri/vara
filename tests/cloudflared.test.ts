import { createHash } from 'node:crypto'
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { cloudflaredFile, fetchCloudflared } from '../src/server/cloudflared.js'
import { availableProviders } from '../src/server/tunnel.js'

const program = Buffer.from('#!/bin/sh\necho tunnel\n'.repeat(2_000))
const sum = createHash('sha256').update(program).digest('hex')
const from = 'https://github.com/cloudflare/cloudflared/releases/download/2026.12.2/cloudflared-linux-arm64'

const github = (asset: Record<string, unknown>, body: Buffer = program) =>
  (async (url: string | URL | Request) =>
    String(url).startsWith('https://api.github.com/')
      ? new Response(JSON.stringify({ assets: [{ name: 'cloudflared-linux-amd64' }, { name: 'cloudflared-linux-arm64', size: body.length, digest: `sha256:${sum}`, browser_download_url: from, ...asset }] }))
      : new Response(new Uint8Array(body))) as typeof fetch

describe('getting Cloudflare\'s program for someone who asked for a public link', () => {
  let dir = ''
  let target = ''
  beforeEach(async () => {
    dir = await mkdtemp(join(tmpdir(), 'vara-cf-'))
    target = join(dir, 'bin', 'cloudflared')
  })
  afterEach(() => rm(dir, { recursive: true, force: true }))
  const file = 'cloudflared-linux-arm64'

  it('puts the file in place, ready to run, and says how far it is', async () => {
    const heard: number[] = []
    await fetchCloudflared({ fetch: github({}), file, target, onProgress: (done, total) => heard.push(done / total) })
    expect(readFileSync(target).equals(program)).toBe(true)
    if (process.platform !== 'win32') expect(statSync(target).mode & 0o111).toBeTruthy()
    expect(heard.at(-1)).toBe(1)
  })

  it('leaves nothing behind when the file is not the published one, comes from elsewhere, or has no checksum', async () => {
    const none = (): void => expect(existsSync(join(dir, 'bin')) ? readdirSync(join(dir, 'bin')) : []).toEqual([])
    await expect(fetchCloudflared({ fetch: github({}, Buffer.from('something else')), file, target })).rejects.toThrow(/checksum/)
    none()
    await expect(fetchCloudflared({ fetch: github({ browser_download_url: 'https://evil.example/cloudflared' }), file, target })).rejects.toThrow(/no cloudflared-linux-arm64/)
    await expect(fetchCloudflared({ fetch: github({ digest: undefined }), file, target })).rejects.toThrow(/checksum/)
    await expect(fetchCloudflared({ fetch: (async () => new Response('', { status: 403 })) as typeof fetch, file, target })).rejects.toThrow(/403/)
    none()
  })

  it('stops when the owner changes their mind, or when nothing arrives', async () => {
    const silent = ((_u: unknown, o?: RequestInit) => new Promise((_r, reject) => o?.signal?.addEventListener('abort', () => reject(new Error('aborted'))))) as typeof fetch
    await expect(fetchCloudflared({ fetch: silent, file, target, stallMs: 20 })).rejects.toThrow('the download stopped')
    const stop = new AbortController()
    setTimeout(() => stop.abort(), 5)
    await expect(fetchCloudflared({ fetch: silent, file, target, signal: stop.signal })).rejects.toThrow()
    expect(existsSync(target)).toBe(false)
  })

  it('knows the file for each machine, and says when there is none', async () => {
    expect(cloudflaredFile('linux', 'arm')).toBe('cloudflared-linux-armhf')
    expect(cloudflaredFile('win32', 'arm64')).toBe('cloudflared-windows-amd64.exe')
    expect(cloudflaredFile('darwin', 'arm64')).toBe('cloudflared-darwin-arm64.tgz')
    expect(cloudflaredFile('freebsd', 'x64')).toBeNull()
    await expect(fetchCloudflared({ file: null, target })).rejects.toThrow(/no tunnel program/)
  })

  it('its own copy counts as installed, after one that the system has', async () => {
    expect((await availableProviders({ has: async (b) => b === 'ssh', own: () => target })).map((p) => p.id)).toEqual(['cloudflared', 'ssh'])
    expect((await availableProviders({ has: async (b) => b === 'ssh' })).map((p) => p.id)).toEqual(['ssh'])
  })
})
