import { createHash } from 'node:crypto'
import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
// @ts-expect-error a plain .mjs script, shared with the release workflows
import { betaTag, manifest, versionCode } from '../scripts/release-meta.mjs'

describe('Android versionCode', () => {
  it('every new code is above 0.7.0 (70099, the old formula)', () => {
    expect(versionCode('0.7.1')).toBeGreaterThan(70099)
    expect(versionCode('0.8.0-beta.1')).toBeGreaterThan(70099)
  })

  it('grows: stable < next beta < next stable', () => {
    const order = ['0.8.0', '0.8.1-beta.1', '0.8.1-beta.2', '0.8.1-beta.57', '0.8.1', '0.8.2-beta.3', '0.9.0-beta.1', '0.9.0', '1.0.0']
    const codes = order.map(versionCode)
    for (let i = 1; i < codes.length; i++) expect(codes[i]).toBeGreaterThan(codes[i - 1])
  })

  it('a beta numbered past the cap never reaches the stable release', () => {
    expect(versionCode('0.8.1-beta.123456')).toBeLessThan(versionCode('0.8.1'))
  })

  it('refuses what it cannot encode', () => {
    expect(() => versionCode('banana')).toThrow()
    expect(() => versionCode('0.100.0')).toThrow()
    expect(versionCode('20.99.99')).toBeLessThan(2_100_000_000)
  })
})

describe('automatic beta tags from dev', () => {
  it('the next patch, numbered by the run', () => {
    expect(betaTag('0.8.0', 57)).toBe('v0.8.1-beta.57')
  })
  it('dev already on a pre-release keeps that version', () => {
    expect(betaTag('0.9.0-beta.1', 4)).toBe('v0.9.0-beta.4')
  })
  it('refuses a bad run number', () => {
    expect(() => betaTag('0.8.0', 0)).toThrow()
    expect(() => betaTag('0.8.0', 'x')).toThrow()
  })
})

describe('update.json', () => {
  it('names the APK and the core with their SHA-256', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'vara-manifest-'))
    try {
      await writeFile(join(dir, 'vara-mobile-0.8.1-beta.2.apk'), 'apk')
      await writeFile(join(dir, 'vara.mjs'), 'core')
      await writeFile(join(dir, 'vara-linux-x64.tar.gz'), 'x')
      const m = manifest('v0.8.1-beta.2', dir, 'notes')
      expect(m.prerelease).toBe(true)
      expect(m.versionCode).toBe(versionCode('0.8.1-beta.2'))
      expect(m.apk).toEqual({ name: 'vara-mobile-0.8.1-beta.2.apk', sha256: createHash('sha256').update('apk').digest('hex'), size: 3 })
      expect(m.core.name).toBe('vara.mjs')
    } finally {
      await rm(dir, { recursive: true, force: true })
    }
  })
})
