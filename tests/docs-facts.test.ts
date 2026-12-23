import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { DEFAULT_CONFIG } from '../src/config/config.js'
import { MAX_ATTACHMENTS, MAX_GUEST_UPLOAD_BYTES, MAX_UPLOAD_BYTES } from '../src/core/attachments.js'

/**
 * Pages that describe VARA as it is today. A version written in one of them is old at the next release, so none is
 * written there: package.json and the changelog have it. Pages that record a measurement (BENCHMARK, COST, EVAL,
 * FIELD-REPORT, bench/) name the version they measured, and keep it.
 */
const living = [
  'README.md', 'README.ar.md', 'AGENTS.md', 'CONTRIBUTING.md', 'docs/ar/CONTRIBUTING.md', 'SECURITY.md', 'docs/ar/SECURITY.md', 'DESIGN.md',
  ...['INSTALL', 'DOCKER', 'MOBILE', 'REFERENCE', 'DEVELOPMENT', 'DEPLOYMENT', 'AUTOMATION', 'GATEWAY', 'OAUTH', 'RELEASES', 'ROADMAP', 'WEB-SEARCH'].flatMap((n) => [`docs/${n}.md`, `docs/ar/${n}.md`]),
]
/** Said on purpose: two releases that were taken back. History does not get old. */
const HISTORY: Record<string, string[]> = { 'docs/RELEASES.md': ['0.7.0', '0.4.0'], 'docs/ar/RELEASES.md': ['0.7.0', '0.4.0'] }
const read = (p: string): string => readFileSync(p, 'utf8')
const major = Number((JSON.parse(read('package.json')) as { version: string }).version.split('.')[0])

describe('facts that get old', () => {
  it.each(living)('%s names no version of VARA', (file) => {
    const found = [...read(file).matchAll(/(?<![\d.])v?(0\.\d+\.\d+)(?:-beta\.?\d*)?(?![\d.]*\d)/g)].map((m) => m[1]!)
    expect(found.filter((v) => !(HISTORY[file] ?? []).includes(v))).toEqual([])
    expect(read(file)).not.toMatch(/(version|النسخة|الإصدار) 0\.\d/)
  })

  it('README says it is before 1.0 only while it is', () => {
    expect(/not reached 1\.0/.test(read('README.md'))).toBe(major === 0)
    expect(/لم يبلغ 1\.0/.test(read('README.ar.md'))).toBe(major === 0)
  })

  it('no code sends a version written by hand', () => {
    const files = (d: string): string[] => readdirSync(d, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? files(`${d}/${e.name}`) : [`${d}/${e.name}`]))
    const bad = files('src').filter((f) => /\.tsx?$/.test(f) && !f.endsWith('ui-assets.ts') && /\bversion: '\d+\.\d+/.test(read(f)))
    expect(bad).toEqual([])
  })

  it('limits in the docs are the ones in the code', () => {
    const mb = (n: number): string => `${n / 1024 / 1024} MB`
    for (const f of ['docs/MOBILE.md', 'docs/ar/MOBILE.md', 'docs/ARCHITECTURE.md', 'docs/ar/ARCHITECTURE.md']) {
      expect(read(f), f).toContain(mb(MAX_UPLOAD_BYTES))
      expect(read(f), f).toContain(mb(MAX_GUEST_UPLOAD_BYTES))
    }
    for (const f of ['docs/MOBILE.md', 'docs/ar/MOBILE.md']) expect(read(f), f).toMatch(new RegExp(`${MAX_ATTACHMENTS} (files|ملفًا)`))
    for (const f of ['docs/COST.md', 'docs/ar/COST.md']) expect(read(f), f).toContain(`"toolOutputChars": ${DEFAULT_CONFIG.context.toolOutputChars}`)
  })

  it('the comparison with OpenCode says what its results say', async () => {
    type Sum = { runs: number; passed: number; falseDone: number; cost: number; requests: number; minutes: number }
    const m = (await import('../bench/2026-12-opencode/summarize.mjs' as string)) as { load: (r: string) => Array<{ agent: string }>; total: (x: unknown[]) => Sum }
    const side = (round: string, agent: string): Sum => m.total(m.load(round).filter((r) => r.agent === agent))
    const rows = (f: string): string[] =>
      read(f).split('**').join('').split(' من ').join(' of ').replace(/([0-9.]+)[$]/g, (_all, n: string) => `$${n}`).split('\n').filter((l) => l.startsWith('|'))
    const has = (f: string, want: string): void => expect(rows(f).some((r) => r.endsWith(want)), `${f}: ${want}`).toBe(true)
    for (const f of ['docs/BENCHMARK-OPENCODE.md', 'docs/ar/BENCHMARK-OPENCODE.md'])
      for (const round of ['v0.9.0', 'v0.9.1']) {
        const [v, o] = [side(round, 'vara'), side(round, 'opencode')]
        has(f, `| ${v.passed} of ${v.runs} | ${o.passed} of ${o.runs} |`)
        has(f, `| ${v.falseDone} | ${o.falseDone} |`)
        has(f, `| $${v.cost.toFixed(2)} | $${o.cost.toFixed(2)} |`)
        has(f, `| ${v.requests} | ${o.requests} |`)
        has(f, `| ${v.minutes.toFixed(1)} | ${o.minutes.toFixed(1)} |`)
      }
    const [v, o] = [side('v0.9.1', 'vara'), side('v0.9.1', 'opencode')]
    for (const f of ['README.md', 'README.ar.md']) {
      has(f, `| ${v.passed} of ${v.runs} | ${o.passed} of ${o.runs} |`)
      has(f, `| $${(v.cost / v.passed).toFixed(3)} | $${(o.cost / o.passed).toFixed(3)} |`)
      has(f, `| ${v.minutes.toFixed(1)} | ${o.minutes.toFixed(1)} |`)
    }
  })

  it('GitHub shows its community pages in English', () => {
    // It takes the first file whose name fits, and "CODE_OF_CONDUCT.ar.md" comes before "CODE_OF_CONDUCT.md".
    const pages = /^(?:code_of_conduct|contributing|security|support|governance|license)\b.*\.ar\./i
    for (const d of ['.', 'docs', '.github']) expect(readdirSync(d).filter((f) => pages.test(f)), d).toEqual([])
  })

  it('AGENTS.md points at files that exist', () => {
    const s = read('AGENTS.md')
    const paths = [...[...s.matchAll(/`([\w./-]+\/[\w./-]*|[\w-]+\.(?:md|json))`/g)].map((m) => m[1]!), ...[...s.matchAll(/\]\(([^)]+)\)/g)].map((m) => m[1]!)]
    expect(paths.length).toBeGreaterThan(15)
    expect(paths.filter((p) => !existsSync(p) && p !== 'src/server/ui-assets.ts')).toEqual([])
  })
})
