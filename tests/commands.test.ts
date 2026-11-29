import { describe, expect, it } from 'vitest'
import { COMMANDS, COMMAND_GROUPS, KEYS_HELP, helpLines, helpText, type HelpLine } from '../src/tui/commands.js'

/**
 * The interface must never advertise a shortcut or command that does not
 * exist, and /help must list every command the palette can pick.
 */

describe('command definitions', () => {
  it('every command has a slash-name and a description', () => {
    for (const c of COMMANDS) {
      expect(c.name, 'command name').toMatch(/^\/[a-z]+$/)
      expect(c.description.length, `description for ${c.name}`).toBeGreaterThan(0)
    }
  })

  it('names are unique (the palette keys by name)', () => {
    const names = COMMANDS.map((c) => c.name)
    expect(new Set(names).size).toBe(names.length)
  })

  it('the palette command exists — dispatch and palette must agree', () => {
    expect(COMMANDS.some((c) => c.name === '/palette')).toBe(true)
  })

  it('commands the palette inserts are the ones that need arguments', () => {
    const resume = COMMANDS.find((c) => c.name === '/resume')
    expect(resume?.needsArgs).toBe(true)
    // /new opens the focused objective entry even without arguments.
    const neu = COMMANDS.find((c) => c.name === '/new')
    expect(neu?.needsArgs).toBe(false)
  })
})

describe('help text', () => {
  const help = helpText()

  it('lists every command', () => {
    for (const c of COMMANDS) expect(help, `help lists ${c.name}`).toContain(c.name)
  })

  it('documents every advertised keyboard chord', () => {
    for (const chord of ['Ctrl+C', 'Ctrl+K', 'Ctrl+N', 'Ctrl+J', 'Ctrl+B', 'Ctrl+W', 'Ctrl+G', 'Tab', 'Alt+←', 'PgUp', 'Esc', 'Enter']) {
      expect(KEYS_HELP, `KEYS_HELP mentions ${chord}`).toContain(chord)
      expect(help, `helpText mentions ${chord}`).toContain(chord)
    }
  })

  it('command hints appear in the keyboard section they reference', () => {
    for (const c of COMMANDS) {
      if (c.hint) expect(KEYS_HELP, `${c.name} hint ${c.hint}`).toContain(c.hint)
    }
  })
})

describe('/help layout', () => {
  const textOf = (l: HelpLine): string => {
    switch (l.kind) {
      case 'command':
        return l.text ? `${l.head}  ${l.text}${l.hint ? '  ' + l.hint : ''}` : l.head
      case 'more':
        return `${l.text}${l.hint ? '  ' + l.hint : ''}`
      case 'key':
        return `${l.keys}  ${l.text}`
      case 'section':
      case 'none':
        return l.text
      case 'blank':
        return ''
    }
  }

  it('every command belongs to a group /help shows', () => {
    const groups = new Set(COMMAND_GROUPS.map((g) => g.id))
    for (const c of COMMANDS) expect(groups.has(c.group), `${c.name} group ${c.group}`).toBe(true)
    for (const g of COMMAND_GROUPS) expect(COMMANDS.some((c) => c.group === g.id), `group ${g.id} is not empty`).toBe(true)
  })

  it.each([40, 60, 80, 120])('nothing is wider than the box at %i columns', (width) => {
    const lines = helpLines(width)
    const left = Math.max(0, ...lines.map((l) => (l.kind === 'command' && l.text ? l.head.length : 0)))
    for (const l of lines) {
      // Description rows sit after the command column; measure them where they are drawn.
      const drawn = l.kind === 'more' && l.under !== 'key' ? left + 2 + textOf(l).length : l.kind === 'command' && l.text ? left + 2 + textOf(l).length - l.head.length - 2 : textOf(l).length
      expect(drawn, `${l.kind}: ${textOf(l)}`).toBeLessThanOrEqual(width)
    }
    for (const c of COMMANDS) expect(lines.some((l) => l.kind === 'command' && l.name === c.name), `${c.name} at ${width}`).toBe(true)
  })

  it('the description column no longer waits for the longest command', () => {
    // /limit's arguments are ~70 characters; before, every description started after them.
    const lines = helpLines(80)
    const limit = lines.findIndex((l) => l.kind === 'command' && l.name === '/limit')
    expect(lines[limit]).toMatchObject({ kind: 'command', text: '' })
    const quit = lines.find((l) => l.kind === 'command' && l.name === '/quit')
    expect(quit?.kind === 'command' && quit.head.length).toBeLessThan(31)
  })

  it('a word filters commands and keys; a miss says so', () => {
    const names = (q: string) => helpLines(100, q).flatMap((l) => (l.kind === 'command' && l.name ? [l.name] : []))
    expect(names('undo')).toEqual(['/undo', '/checkpoints'])
    expect(names('cost')).toContain('/cost')
    expect(names('cost')).not.toContain('/theme')
    expect(helpLines(100, 'tab').some((l) => l.kind === 'key' && l.keys === 'Tab')).toBe(true)
    expect(helpLines(100, 'zzzz')).toEqual([{ kind: 'none', text: 'Nothing matches “zzzz”.' }])
  })
})
