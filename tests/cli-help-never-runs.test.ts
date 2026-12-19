import { spawnSync } from 'node:child_process'
import { mkdtempSync, readdirSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, describe, expect, it } from 'vitest'
import { helpAfterCommand } from '../src/cli-help.js'

// Audit 2026-12-19 item 26: `vara update --help` updated, `vara invite --help` made a real invite,
// `vara config init --help` overwrote the settings. Help must explain and never run the command.
const home = mkdtempSync(join(tmpdir(), 'vara-help-'))
afterAll(() => rmSync(home, { recursive: true, force: true }))

function vara(...args: string[]): { out: string; status: number | null } {
  const r = spawnSync(process.execPath, ['--import', 'tsx', 'src/cli.tsx', ...args], {
    env: { ...process.env, VARA_HOME: home },
    encoding: 'utf8',
    timeout: 30_000,
  })
  return { out: `${r.stdout}${r.stderr}`, status: r.status }
}

describe('<command> --help never runs the command', () => {
  it.each([
    ['update', '--help'],
    ['invite', '--preset', 'collaborator', '--help'],
    ['config', 'init', '-h'],
    ['secret', 'delete', 'GITHUB_TOKEN', '--help'],
    ['guests', 'revoke', 'abc123', '--help'],
    ['schedule', 'daemon', '--help'],
    ['run', 'delete everything', '--help'],
  ])('vara %s …', (...args) => {
    const r = vara(...args)
    expect(r.status).toBe(0)
    expect(r.out).toContain(`vara ${args[0]}`)
    // Nothing was created or changed: the data folder is still empty.
    expect(readdirSync(home)).toEqual([])
  }, 40_000)

  it('help for an unknown command says so', () => {
    expect(helpAfterCommand(['frobnicate', '--help'])).toContain('Unknown command: frobnicate')
  })

  it('without --help nothing is intercepted', () => {
    expect(helpAfterCommand(['run', 'explain the --help flag'])).toBeNull()
    expect(helpAfterCommand(['help', 'run'])).toBeNull()
    expect(helpAfterCommand([])).toBeNull()
  })
})
