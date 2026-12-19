import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { CLI_GROUPS, cliCommandHelp, cliUsage, findCliCommand, suggestCliCommand, unknownCommandMessage } from '../src/cli-help.js'

const all = CLI_GROUPS.flatMap((g) => g.commands)

describe('vara help', () => {
  it('lists every command cli.tsx runs', () => {
    const src = readFileSync(new URL('../src/cli.tsx', import.meta.url), 'utf8')
    const dispatched = [...src.matchAll(/cmd === '([a-z][a-z-]*)'/g)].map((m) => m[1]!)
    const usage = cliUsage(100)
    // `tui` is the old spelling of plain `vara`; `version`/`help` are listed by their flags.
    for (const name of new Set(dispatched)) {
      if (['tui', 'version'].includes(name)) continue
      expect(findCliCommand(name), `vara ${name} has a help entry`).toBeDefined()
      expect(usage, `vara ${name} is in the list`).toContain(`vara ${name === 'help' ? 'help' : name}`)
    }
  })

  it.each([60, 80, 120])('fits %i columns', (width) => {
    for (const line of cliUsage(width).split('\n')) expect(line.length, line).toBeLessThanOrEqual(Math.max(width, 50))
  })

  it('shows one command in full', () => {
    expect(cliCommandHelp('run')).toContain('--verify <cmd>')
    expect(cliCommandHelp('serve')).toContain('VARA_OWNER_TOKEN')
    expect(cliCommandHelp('share')).toContain('--share-via')
    expect(cliCommandHelp('nothing-like-this')).toBeNull()
  })

  it('every entry has a summary and a usage that starts with vara', () => {
    for (const c of all) {
      expect(c.usage.startsWith('vara'), c.usage).toBe(true)
      expect(c.summary.length, c.usage).toBeGreaterThan(5)
    }
  })
})

describe('an unknown command', () => {
  it.each([
    ['setings', 'settings'],
    ['serv', 'serve'],
    ['updat', 'update'],
    ['models', 'providers'],
    ['preferences', 'settings'],
    ['upgrade', 'update'],
    ['docter', 'doctor'],
  ])('%s → vara %s', (typed, meant) => {
    expect(suggestCliCommand(typed)?.name).toBe(meant)
  })

  it('suggests nothing when nothing is close, and never prints the whole list', () => {
    expect(suggestCliCommand('foo')).toBeNull()
    const msg = unknownCommandMessage('foo')
    expect(msg).toBe('Unknown command: foo\nAll commands: vara help')
    expect(unknownCommandMessage('setings').split('\n')).toHaveLength(2)
  })
})
