import { describe, expect, it } from 'vitest'
import { execFileSync } from 'node:child_process'
import { readFileSync, readdirSync } from 'node:fs'
import { THEMES } from '../design/tokens.mjs'

const lum = (hex: string): number => {
  const n = parseInt(hex.slice(1), 16)
  const f = (c: number): number => ((c /= 255) <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4)
  return 0.2126 * f((n >> 16) & 255) + 0.7152 * f((n >> 8) & 255) + 0.0722 * f(n & 255)
}
const ratio = (a: string, b: string): number => (Math.max(lum(a), lum(b)) + 0.05) / (Math.min(lum(a), lum(b)) + 0.05)

describe('design tokens', () => {
  it('the web interface carries the generated stylesheet, byte for byte', () => {
    expect(() => execFileSync('node', ['scripts/build-tokens.mjs', '--check'], { stdio: 'pipe' })).not.toThrow()
  })

  it('every theme answers the same questions', () => {
    for (const [name, t] of Object.entries(THEMES)) expect(Object.keys(t), name).toEqual(Object.keys(THEMES.dark))
  })

  it('every text colour reads on every surface it sits on (4.5:1)', () => {
    for (const [name, t] of Object.entries(THEMES as Record<string, Record<string, string>>)) {
      for (const fg of ['--text', '--text-2', '--muted', '--ok', '--warn', '--err', '--run']) {
        for (const bg of ['--bg', '--surface', '--surface-2']) expect(ratio(t[fg]!, t[bg]!), `${name} ${fg} on ${bg}`).toBeGreaterThanOrEqual(4.5)
        expect(ratio(t[fg]!, t['--surface-3']!), `${name} ${fg} on a chosen row`).toBeGreaterThanOrEqual(4.3)
      }
      expect(ratio(t['--pri']!, t['--on-pri']!), `${name} primary button`).toBeGreaterThanOrEqual(7)
      for (const s of ['k', 's', 'f', 'n']) for (const bg of ['--surface', '--add', '--del']) expect(ratio(t[`--syn-${s}`]!, t[bg]!), `${name} code ${s} on ${bg}`).toBeGreaterThanOrEqual(4.5)
      for (const w of ['--add-w', '--del-w']) expect(ratio(t['--text']!, t[w]!), `${name} text on ${w}`).toBeGreaterThanOrEqual(4.5)
    }
  })

  it('the app carries the same values (Theme.kt)', () => {
    const kt = readFileSync('android/app/src/main/java/io/github/lahkiri/vara/mobile/ui/Theme.kt', 'utf8')
    for (const [name, key] of [['DarkVara', 'dark'], ['LightVara', 'light']] as const) {
      const block = new RegExp(`val ${name} = VaraColors\\(([\\s\\S]*?)\\n\\)`).exec(kt)![1]!
      const got = Object.fromEntries([...block.matchAll(/(\w+) = Color\(0xFF([0-9A-F]{6})\)/g)].map((m) => [m[1], `#${m[2]}`]))
      const t = THEMES[key] as Record<string, string>
      expect(got, name).toEqual({ soft: t['--text-2'], muted: t['--muted'], running: t['--run'], waiting: t['--warn'], done: t['--ok'], failed: t['--err'], code: t['--bg'], add: t['--add'], addWord: t['--add-w'], del: t['--del'], delWord: t['--del-w'] })
    }
  })

  it('no stylesheet invents a colour: hex values live in the tokens', () => {
    const allowed = new Set(['tokens.css', 'fonts.css'])
    for (const f of readdirSync('ui/src').filter((n) => n.endsWith('.css') && !allowed.has(n))) {
      const found = [...readFileSync(`ui/src/${f}`, 'utf8').matchAll(/#[0-9a-fA-F]{3,8}\b/g)].map((m) => m[0])
      expect(found, f).toEqual([])
    }
  })
})
