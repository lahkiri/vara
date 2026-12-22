import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { notes, oldBetas, readSection, short, title } from '../scripts/release-notes.mjs'

const LOG = `# Changelog

## Unreleased (on dev)
**In short:** steadier connections, and tabs in the app.

- **Streams resume.** Long text about it.
- **Tabs in the app,** like the browser.
- A line with no bold start.

### Known problems

- Not tried on a tablet.

## [2026-12-20]: something (v0.8.1)
**In short:** Linux on the phone.
- **Linux on the phone.** Text.
`

describe('release pages', () => {
  it('a beta takes the newest section, says it is a test version, and pins its own tag', () => {
    expect(title('v0.8.2-beta.55', LOG)).toBe('VARA 0.8.2 beta 55: steadier connections, and tabs in the app')
    const page = notes('v0.8.2-beta.55', LOG, { 'vara-linux-x64.tar.gz': 60 * 1048576, 'vara-mobile-0.8.2-beta.55.apk': 20 * 1048576, 'SHA256SUMS.txt': 10 })
    expect(page).toContain('A test version')
    expect(page).toContain('- Streams resume\n- Tabs in the app\n')
    expect(page).toContain('## Known problems\n\n- Not tried on a tablet.')
    expect(page).toContain('| Linux (x64) | [vara-linux-x64.tar.gz](https://github.com/lahkiri/vara/releases/download/v0.8.2-beta.55/vara-linux-x64.tar.gz) | 60 MB |')
    expect(page).toContain('VARA_VERSION=v0.8.2-beta.55 sh')
    expect(page).not.toContain('Linux on the phone')
    expect(short('v0.8.2-beta.55', LOG)).toBe('- Streams resume\n- Tabs in the app')
  })

  it('an official version takes the section that names it', () => {
    expect(title('v0.8.1', LOG)).toBe('VARA 0.8.1: Linux on the phone')
    const page = notes('v0.8.1', LOG)
    expect(page).not.toContain('A test version')
    expect(page).not.toContain('VARA_VERSION')
    expect(page).not.toContain('## Known problems')
  })

  it('the real changelog has a short line for the next release', () => {
    const s = readSection('v9.9.9-beta.1', readFileSync('CHANGELOG.md', 'utf8'))
    expect(s.inShort.length).toBeGreaterThan(10)
    expect(s.inShort.length).toBeLessThan(90)
    expect(s.entries.length).toBeGreaterThan(0)
  })

  it('only old beta pages are named for removal, newest kept', () => {
    expect(oldBetas(['v0.8.1', 'v0.7.0', 'v0.8.2-beta.9', 'v0.8.2-beta.55', 'v0.8.2-beta.54', 'v0.8.3-beta.60', 'v0.8.1-beta.10'])).toEqual(['v0.8.2-beta.55', 'v0.8.2-beta.54', 'v0.8.2-beta.9', 'v0.8.1-beta.10'])
    // An official version puts away every beta that led to it.
    expect(oldBetas(['v0.9.0', 'v0.8.1', 'v0.8.2-beta.56', 'v0.8.2-beta.55'])).toEqual(['v0.8.2-beta.56', 'v0.8.2-beta.55'])
    expect(oldBetas(['v0.9.0', 'v0.9.0-beta.3', 'v0.9.1-beta.57'])).toEqual(['v0.9.0-beta.3'])
    expect(oldBetas(['v0.8.1', 'v0.8.2-beta.1'])).toEqual([])
  })
})
