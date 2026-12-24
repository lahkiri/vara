import { existsSync, readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { COPY } from '../landing/src/i18n.js'
import { docUrl, fallbackAssetUrl, findAsset, getSnapshotReleases, type OsKey } from '../landing/src/github.js'

/** The landing page must keep its two languages in step, link real GitHub release assets, and ship every image it renders. */

const walk = (a: unknown, b: unknown, path = ''): string[] => {
  if (typeof a !== typeof b) return [`${path}: type mismatch`]
  if (Array.isArray(a) && Array.isArray(b)) {
    if (a.length !== b.length) return [`${path}: length ${a.length} != ${b.length}`]
    return a.flatMap((v, i) => walk(v, b[i], `${path}[${i}]`))
  }
  if (a && typeof a === 'object' && b && typeof b === 'object') {
    const ka = Object.keys(a).sort()
    const kb = Object.keys(b).sort()
    if (ka.join(',') !== kb.join(',')) return [`${path}: keys ${ka.join(',')} != ${kb.join(',')}`]
    return ka.flatMap((k) => walk((a as Record<string, unknown>)[k], (b as Record<string, unknown>)[k], `${path}.${k}`))
  }
  if (typeof a === 'string' && (a.trim() === '' || (typeof b === 'string' && b.trim() === ''))) return [`${path}: empty string`]
  return []
}

describe('landing page', () => {
  it('English and Arabic copy have the same shape and no empty strings', () => {
    expect(walk(COPY.en, COPY.ar)).toEqual([])
  })

  it('every OS download and checksum resolves to a real asset in a snapshot release, with working fallback URLs', () => {
    const releases = getSnapshotReleases()
    expect(releases.length).toBeGreaterThan(0)
    const kinds: Array<OsKey | 'sha256'> = ['windows', 'macos', 'linux', 'android', 'sha256']
    // A tagged release (stable or beta with packaged files) must carry every platform file.
    const packaged = releases.find((r) => kinds.every((k) => findAsset(r, k) !== undefined))
    expect(packaged, 'snapshot release with all platform assets').toBeDefined()
    for (const r of releases.slice(0, 3)) {
      for (const k of ['windows', 'macos', 'linux', 'android'] as OsKey[]) {
        const url = fallbackAssetUrl(r.tag_name, k)
        expect(url.startsWith(`https://github.com/lahkiri/vara/releases/download/${r.tag_name}/`)).toBe(true)
      }
    }
  })

  it('documentation links point to paths that exist on main in both languages', () => {
    expect(docUrl('REFERENCE.md', 'en')).toBe('https://github.com/lahkiri/vara/blob/main/docs/REFERENCE.md')
    expect(docUrl('REFERENCE.md', 'ar')).toBe('https://github.com/lahkiri/vara/blob/main/docs/ar/REFERENCE.md')
    // SECURITY.md is at the repository root in English and under docs/ar in Arabic.
    expect(docUrl('SECURITY.md', 'en')).toBe('https://github.com/lahkiri/vara/blob/main/SECURITY.md')
    expect(docUrl('SECURITY.md', 'ar')).toBe('https://github.com/lahkiri/vara/blob/main/docs/ar/SECURITY.md')
    expect(docUrl('CHANGELOG.md', 'ar')).toBe('https://github.com/lahkiri/vara/blob/main/CHANGELOG.ar.md')
    for (const f of ['ARCHITECTURE.md', 'REFERENCE.md', 'AUTOMATION.md', 'MOBILE.md', 'INSTALL.md', 'BENCHMARK.md', 'BENCHMARK-OPENCODE.md']) {
      expect(existsSync(docUrl(f, 'en').replace('https://github.com/lahkiri/vara/blob/main/', '')), f).toBe(true)
      expect(existsSync(docUrl(f, 'ar').replace('https://github.com/lahkiri/vara/blob/main/', '')), `ar ${f}`).toBe(true)
    }
  })

  it('every local image, video and font referenced by the landing page exists on disk', () => {
    const files = ['landing/src/App.tsx', 'landing/src/components/Capabilities.tsx', 'landing/src/index.css']
    const refs = new Set<string>()
    for (const f of files) {
      const text = readFileSync(f, 'utf8')
      for (const m of text.matchAll(/(?:art|media|screens|brand)\/[A-Za-z0-9._-]+\.(?:webp|png|jpg|mp4|svg)/g)) refs.add(`landing/public/${m[0]}`)
      for (const m of text.matchAll(/\.\/assets\/fonts\/[A-Za-z0-9._-]+\.woff2/g)) refs.add(`landing/src/${m[0].slice(2)}`)
    }
    for (const name of ['adv-1.webp', 'adv-2.webp', 'adv-3.webp', 'adv-4.webp', 'adv-5.webp']) refs.add(`landing/public/art/${name}`)
    expect(refs.size).toBeGreaterThan(20)
    for (const r of refs) expect(existsSync(r), r).toBe(true)
  })

  it('ships without third-party template names or reference-site credits in code', () => {
    const forbidden = new RegExp(['ax' + 'em', 'fra' + 'mer', 'shad' + 'cn', 'ci' + 'lo', 'koko' + 'nut'].join('|'), 'i')
    const files = [
      'landing/index.html',
      'landing/README.md',
      'landing/README.ar.md',
      'landing/src/index.css',
      'landing/src/App.tsx',
      'landing/src/components/Capabilities.tsx',
      'landing/src/components/FaqList.tsx',
    ]
    for (const f of files) expect(readFileSync(f, 'utf8'), f).not.toMatch(forbidden)
  })
})
