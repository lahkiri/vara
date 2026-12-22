import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { toolsForMode } from '../src/tools/registry.js'
import { COMMANDS } from '../src/tui/commands.js'
import { MAX_SWARM_TASKS } from '../src/core/swarm.js'
import { THEMES } from '../src/tui/theme.js'
import { BUILTIN_SKILLS } from '../src/core/builtin-skills.js'

/**
 * The ARCHITECTURE size sections are read by people sizing the project: the numbers that can be checked
 * mechanically must match the code, and the snapshot must be of the current minor version (recount with
 * `node scripts/size.mjs` when it moves). An external audit found them two minors old.
 */
const read = (p: string): string => readFileSync(p, 'utf8')
const pkg = JSON.parse(read('package.json')) as { version: string; dependencies: Record<string, string> }
const minor = pkg.version.split('.').slice(0, 2).join('.')
const deps = Object.keys(pkg.dependencies).sort()

describe('size and counts in the docs match the code', () => {
  // The README names no sizes; what it says is in it can still be counted (tests/reference-doc.test.ts checks the lists).
  for (const file of ['README.md', 'README.ar.md']) {
    it(`${file}: every number it gives for what is built in is the real one`, () => {
      const s = read(file)
      const said = [...s.matchAll(/(\d+)\+? (?:of them |)?(built-in skills|agents side by side|مهارة|وكيلًا)/g)]
      const real: Record<string, number> = { 'built-in skills': BUILTIN_SKILLS.length, مهارة: BUILTIN_SKILLS.length, 'agents side by side': MAX_SWARM_TASKS, وكيلًا: MAX_SWARM_TASKS }
      expect(said.length).toBeGreaterThan(1)
      for (const [, n, what] of said) expect(Number(n), `${n} ${what}`).toBe(real[what!])
    })
  }

  for (const file of ['docs/ARCHITECTURE.md', 'docs/ar/ARCHITECTURE.md']) {
    it(`${file}: snapshot version and the dependency sentence`, () => {
      const s = read(file)
      expect(s).toMatch(new RegExp(`v${minor.replace('.', '\\.')}\\.\\d+`))
      expect(s).not.toMatch(/snapshot of v0\.5|لقطة من v0\.5/)
      for (const d of deps) expect(s).toContain(`\`${d}\``)
      expect(s).toContain(`${toolsForMode('build').length} `)
      expect(s).toContain(`(${COMMANDS.length} `)
      expect(THEMES.length).toBe(10)
    })
  }
})
