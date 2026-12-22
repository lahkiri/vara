import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { toolsForMode } from '../src/tools/registry.js'
import { COMMANDS } from '../src/tui/commands.js'
import { CONNECTORS } from '../src/mcp/connectors.js'
import { PRESETS } from '../src/llm/presets.js'
import { TASKS } from '../src/eval/tasks.js'
import { THEMES } from '../src/tui/theme.js'
import { BUILTIN_SKILLS } from '../src/core/builtin-skills.js'

/**
 * The README and ARCHITECTURE size sections are read by people sizing the project: the numbers that can be checked
 * mechanically must match the code, and the snapshot must be of the current minor version (recount with
 * `node scripts/size.mjs` when it moves). An external audit found them two minors old.
 */
const read = (p: string): string => readFileSync(p, 'utf8')
const pkg = JSON.parse(read('package.json')) as { version: string; dependencies: Record<string, string> }
const minor = pkg.version.split('.').slice(0, 2).join('.')
const deps = Object.keys(pkg.dependencies).sort()

describe('size and counts in the docs match the code', () => {
  for (const file of ['README.md', 'README.ar.md']) {
    it(`${file}: runtime dependencies, snapshot version and counts`, () => {
      const s = read(file)
      const row = s.split('\n').find((l) => /^\| (Runtime dependencies|اعتماديات التشغيل) \|/.test(l))!
      expect(row).toBeTruthy()
      expect(row).toContain(`**${deps.length}**`)
      expect([...row.matchAll(/`([a-z0-9-]+)`/g)].map((m) => m[1]).sort()).toEqual(deps)
      expect(s).toMatch(new RegExp(`\\(v${minor.replace('.', '\\.')}\\.\\d+ `))
      expect(s).toContain(`**${toolsForMode('build').length}**`)
      expect(s).toContain(`**${COMMANDS.length}**`)
      expect(s).toContain(`**${CONNECTORS.length}**`)
      expect(s).toContain(`**${PRESETS.length}**`)
      expect(s).toContain(`**${BUILTIN_SKILLS.length}**`)
      expect(s).toContain(`**${TASKS.length}**`)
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
