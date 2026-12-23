import { execFileSync } from 'node:child_process'
import { existsSync, readFileSync, statSync } from 'node:fs'
import { dirname, join, normalize } from 'node:path'
import { describe, expect, it } from 'vitest'

/** Every relative link and picture in the documentation leads somewhere, headings included, and every page has its Arabic twin. */
const files = execFileSync('git', ['ls-files', '-co', '--exclude-standard', '*.md'], { encoding: 'utf8' }).split('\n').filter((f) => f && existsSync(f))
const plain = (s: string): string => s.replace(/```[\s\S]*?```/g, '').replace(/`[^`\n]*`/g, '')
/** GitHub's anchor for a heading: lower case, punctuation dropped, spaces to dashes. */
const slug = (h: string): string => h.trim().toLowerCase().replace(/\[([^\]]*)\]\([^)]*\)/g, '$1').replace(/[^\p{L}\p{M}\p{N}\p{Pc}\- ]/gu, '').replace(/ /g, '-')
const anchors = (f: string): Set<string> => {
  const seen = new Map<string, number>()
  return new Set(
    [...readFileSync(f, 'utf8').replace(/```[\s\S]*?```/g, '').matchAll(/^#{1,6} (.+)$/gm)].map((m) => {
      const s = slug(m[1]!)
      const n = seen.get(s) ?? 0
      seen.set(s, n + 1)
      return n === 0 ? s : `${s}-${n}`
    }),
  )
}

describe('documentation links', () => {
  it('all resolve', () => {
    const broken: string[] = []
    for (const f of files) {
      const text = plain(readFileSync(f, 'utf8'))
      const links = [...text.matchAll(/\]\(([^)\s]+)(?: "[^"]*")?\)/g), ...text.matchAll(/(?:src|href|srcset)="([^"\s]+)"/g)].map((m) => m[1]!)
      for (const link of links) {
        if (/^[a-z]+:/i.test(link)) continue
        const [path, anchor] = link.replace(/\?[^#]*/, '').split('#') as [string, string | undefined]
        const target = path ? normalize(join(dirname(f), decodeURIComponent(path))) : f
        if (!existsSync(target)) broken.push(`${f} → ${link}`)
        else if (anchor && target.endsWith('.md') && !anchors(target).has(decodeURIComponent(anchor))) broken.push(`${f} → ${link} (no such heading)`)
      }
    }
    expect(broken).toEqual([])
  })

  it('every guide exists in both languages', () => {
    const docs = files.filter((f) => /^docs\/[^/]+\.md$/.test(f)).map((f) => f.slice(5)).sort()
    const ar = files.filter((f) => /^docs\/ar\/[^/]+\.md$/.test(f)).map((f) => f.slice(8)).sort()
    // The English ones are at the root, where GitHub looks for them; there it would pick the Arabic one first.
    const community = ['CODE_OF_CONDUCT.md', 'CONTRIBUTING.md', 'SECURITY.md']
    expect(ar).toEqual([...docs, ...community].sort())
    for (const f of community) expect(statSync(f).size, f).toBeGreaterThan(100)
    for (const f of ['README', 'CHANGELOG', 'THIRD_PARTY_NOTICES']) expect(statSync(`${f}.ar.md`).size, f).toBeGreaterThan(100)
  })
})
