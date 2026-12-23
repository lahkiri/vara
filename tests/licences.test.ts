import { createHash } from 'node:crypto'
import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'

/** What ships beside VARA keeps its licence with it, and its source where the licence asks for it. */
const read = (f: string): string => readFileSync(f, 'utf8')
const TEXTS = 'android/app/src/main/assets/licenses'
const SOURCES = 'android/native/sources'

describe('licences of what ships in the phone app', () => {
  const list = read('android/app/src/main/java/io/github/lahkiri/vara/mobile/Licences.kt')
  const rows = [...list.matchAll(/Licence\("([^"]+)", "([^"]+)", listOf\(([^)]+)\)(?:, "([^"]+)")?\)/g)].map((m) => ({ name: m[1]!, licence: m[2]!, files: [...m[3]!.matchAll(/"([^"]+)"/g)].map((f) => f[1]!), version: m[4] }))

  it('every text is in the app, whole, and none is there without a row', () => {
    expect(rows.length).toBeGreaterThan(5)
    expect([...new Set(rows.flatMap((r) => r.files))].sort()).toEqual(readdirSync(TEXTS).sort())
    const opens: Record<string, RegExp> = { 'GPL-2.0.txt': /GNU GENERAL PUBLIC LICENSE\s+Version 2, June 1991/, 'GPL-3.0.txt': /GNU GENERAL PUBLIC LICENSE\s+Version 3, 29 June 2007/, 'LGPL-3.0.txt': /GNU LESSER GENERAL PUBLIC LICENSE\s+Version 3/, 'Apache-2.0.txt': /Apache License\s+Version 2\.0/, 'MIT-VARA.txt': /MIT License/, 'BSD-3-Clause-libandroid-shmem.txt': /Sergii Pylypenko[\s\S]+Redistributions in binary form/ }
    for (const f of readdirSync(TEXTS)) expect(read(`${TEXTS}/${f}`), f).toMatch(opens[f] ?? /SIL OPEN FONT LICENSE Version 1\.1/)
    expect(read(`${TEXTS}/GPL-2.0.txt`)).toContain('END OF TERMS AND CONDITIONS')
    expect(read(`${TEXTS}/MIT-VARA.txt`)).toBe(read('LICENSE'))
  })

  it('every native program has a row, in the version that is fetched, with its source and recipe here', () => {
    const fetched = new Map([...read('android/native/fetch-proot.sh').matchAll(/^\S+ \S+ (\S+) \S+\/[^_]+_([\d.]+)_\S+\.deb /gm)].map((m) => [m[1]!.replace('libtalloc', 'talloc'), m[2]!]))
    expect([...fetched.keys()].sort()).toEqual(['libandroid-shmem', 'proot', 'talloc'])
    for (const [name, version] of fetched) {
      expect(rows.find((r) => r.name === name)?.version, name).toBe(version)
      expect(readdirSync(SOURCES).some((f) => f.startsWith(`${name}-${version}.`)), `${name} ${version} source`).toBe(true)
      expect(read(`${SOURCES}/termux-recipes/${name === 'talloc' ? 'libtalloc' : name}/build.sh`)).toContain(version)
      expect(read('android/native/README.md')).toContain(`${name} ${version}`.replace('libandroid-shmem ', '`libandroid-shmem` '))
    }
    // Any other library in the app is VARA's own, built from android/app/src/main/cpp.
    const known = /^lib(proot|proot-loader|proot-loader32|talloc|android-shmem)\.so$/
    for (const abi of readdirSync('android/app/src/main/jniLibs')) for (const f of readdirSync(`android/app/src/main/jniLibs/${abi}`)) expect(f, abi).toMatch(known)
  })

  it('the sources are the upstream files the recipes ask for', () => {
    for (const line of read(`${SOURCES}/SHA256SUMS`).trim().split('\n')) {
      const [sum, file] = line.split(/\s+/) as [string, string]
      expect(createHash('sha256').update(readFileSync(`${SOURCES}/${file}`)).digest('hex'), file).toBe(sum)
      const recipe = file.startsWith('talloc') ? 'libtalloc' : file.replace(/-[\d.]+\.(zip|tar\.gz)$/, '')
      expect(read(`${SOURCES}/termux-recipes/${recipe}/build.sh`), file).toContain(sum)
    }
  })

  it('a release carries them: the app is compared with these texts, and the source goes up beside it', () => {
    const flow = read('.github/workflows/release.yml')
    expect(flow).toContain('vara-native-sources.tar.gz')
    expect(flow).toContain('assets/licenses/')
  })

  it('the fonts of the browser interface keep theirs', () => {
    for (const f of readdirSync('ui/fonts').filter((x) => x.endsWith('.woff2'))) {
      const family = f.startsWith('bricolage') ? 'Bricolage-Grotesque' : f.includes('arabic') ? 'IBM-Plex-Sans-Arabic' : f.includes('mono') ? 'IBM-Plex-Mono' : 'IBM-Plex-Sans'
      expect(existsSync(`ui/fonts/OFL-${family}.txt`), f).toBe(true)
    }
    expect(read('scripts/package-release.mjs')).toContain('OFL-')
  })
})
