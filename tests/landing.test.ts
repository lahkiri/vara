import { existsSync, readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { COPY } from '../landing/src/i18n.js'
import { docUrl, findAsset, getSnapshotReleases, verifyCommand, type OsKey } from '../landing/src/github.js'
import { MAX_SWARM_TASKS } from '../src/core/swarm.js'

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

  it('every OS download and checksum resolves to a real asset in a snapshot release, and a release without one gets no made-up link', () => {
    const releases = getSnapshotReleases()
    expect(releases.length).toBeGreaterThan(0)
    const kinds: Array<OsKey | 'sha256'> = ['windows', 'macos', 'linux', 'android', 'sha256']
    // A tagged release (stable or beta with packaged files) must carry every platform file.
    const packaged = releases.find((r) => kinds.every((k) => findAsset(r, k) !== undefined))
    expect(packaged, 'snapshot release with all platform assets').toBeDefined()
    for (const k of ['windows', 'macos', 'linux', 'android'] as OsKey[]) {
      const a = findAsset(packaged, k)
      expect(a?.browser_download_url.startsWith(`https://github.com/lahkiri/vara/releases/download/${packaged!.tag_name}/`), k).toBe(true)
    }
    // A release that shipped no APK reports none, so the page shows no link instead of a 404.
    expect(releases.find((r) => findAsset(r, 'android') === undefined), 'snapshot release without an APK').toBeDefined()
    // The page never builds a download URL itself: every link comes from the release's own asset list.
    const center = readFileSync('landing/src/components/GitHubCenter.tsx', 'utf8')
    expect(center).not.toMatch(/releases\/download\//)
  })

  it('the checksum commands keep the check’s own failure status', () => {
    expect(verifyCommand('macos')).toContain('shasum -a 256 -c -')
    expect(verifyCommand('macos')).not.toContain('||')
    expect(verifyCommand('linux')).toBe('sha256sum --ignore-missing -c SHA256SUMS.txt')
    expect(verifyCommand('windows')).toContain('Get-FileHash')
  })

  it('the advertised agent limit matches MAX_SWARM_TASKS in the code', () => {
    expect(COPY.en.advantages.cards.find((c) => c.title.includes('agents'))?.title).toBe(`Up to ${MAX_SWARM_TASKS} agents`)
    expect(COPY.ar.advantages.cards.find((c) => c.title.includes('وكيلًا'))?.title).toBe(`حتى ${MAX_SWARM_TASKS} وكيلًا`)
    const caps = readFileSync('landing/src/components/Capabilities.tsx', 'utf8')
    expect(caps).toContain(`Up to ${MAX_SWARM_TASKS} agents, one record.`)
    expect(caps).toContain(`حتى ${MAX_SWARM_TASKS} وكيلًا، بسجل واحد.`)
    expect(caps).toContain(`+${MAX_SWARM_TASKS - 4} idle`)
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
