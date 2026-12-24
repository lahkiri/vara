import { execFileSync } from 'node:child_process'
import { readdirSync, readFileSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { COMMANDS } from '../src/tui/commands.js'

/** Everything a person can type or set is in the reference, in both languages, and nothing in it is invented. */
const files = (dir: string): string[] => readdirSync(dir).flatMap((f) => (statSync(join(dir, f)).isDirectory() ? files(join(dir, f)) : [join(dir, f)]))
const code = [...files('src').filter((f) => /\.tsx?$/.test(f) && !f.endsWith('ui-assets.ts')), 'install.sh', 'install.ps1'].map((f) => readFileSync(f, 'utf8')).join('\n')
/** Names that only look like settings: constants, a variable one part of VARA sets for another, a secret's pattern. */
const INTERNAL = new Set(['VARA_CREDENTIAL', 'VARA_OWN_NAMES', 'VARA_OAUTH', 'VARA_DESKTOP_ARGS', 'VARA_VERSION__', 'VARA_PLAN_KEY', 'VARA_RESTARTED'])
const settings = [...new Set(code.match(/\bVARA_[A-Z_]+\b/g))].filter((v) => !INTERNAL.has(v) && !v.endsWith('_')).sort()

describe.each(['docs/REFERENCE.md', 'docs/ar/REFERENCE.md'])('%s', (file) => {
  const doc = readFileSync(file, 'utf8')
  it('has every environment variable the code reads, and no other', () => {
    expect(settings.filter((v) => !doc.includes(`\`${v}\``))).toEqual([])
    expect([...new Set(doc.match(/`VARA_[A-Z_]+`/g))].map((v) => v.slice(1, -1)).filter((v) => !settings.includes(v))).toEqual([])
  })
  it('has every command of the terminal, and no other', () => {
    const listed = [...doc.matchAll(/^\| `(\/[a-z]+)/gm)].map((m) => m[1]!)
    expect(listed.sort()).toEqual(COMMANDS.map((c) => (c.name.startsWith('/') ? c.name : `/${c.name}`)).sort())
  })
  it('has every command of `vara help`', () => {
    const help = execFileSync(process.execPath, ['--import', 'tsx', 'src/cli.tsx', 'help'], { encoding: 'utf8' })
    const named = [...new Set([...help.matchAll(/^ {2}vara ([a-z]+)/gm)].map((m) => m[1]!))]
    expect(named.length).toBeGreaterThan(15)
    for (const n of named) expect(doc, n).toContain(`\`vara ${n}`)
  })
})
