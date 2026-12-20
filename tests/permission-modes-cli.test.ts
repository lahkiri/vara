import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { PERMISSION_HELP, parsePermissionMode, permissionsFromSetting } from '../src/core/modes.js'
import { PERMISSION_MODES } from '../src/core/types.js'
import { shellApprovalFor } from '../src/tools/permissions.js'

describe('permission modes in the terminal', () => {
  it('reads exactly the four modes, whatever the case, and nothing else', () => {
    for (const m of PERMISSION_MODES) expect(parsePermissionMode(m.toUpperCase())).toBe(m)
    for (const bad of ['', 'yes', 'off', 'all', 'bypass;rm', undefined, 3]) expect(parsePermissionMode(bad)).toBeNull()
    expect(Object.keys(PERMISSION_HELP).sort()).toEqual([...PERMISSION_MODES].sort())
  })

  it('the default shown for a session is the same one the engine applies (round trip through shellApproval)', () => {
    for (const s of ['all', 'risky', 'off'] as const) expect(shellApprovalFor(permissionsFromSetting(s), 'risky')).toBe(s)
  })

  it('vara run --permissions sets the mode on that session only and refuses an unknown value', () => {
    const src = readFileSync(new URL('../src/cli.tsx', import.meta.url), 'utf8')
    const run = src.slice(src.indexOf('async function headlessRun'), src.indexOf('/* ---------------- setup & providers'))
    expect(run).toMatch(/flag\('--permissions'\)/)
    expect(run).toMatch(/if \(permissions === null\) fail\(/)
    expect(run).toMatch(/if \(permissions\) session\.config\.permissions = permissions/)
    // It never edits the saved config: the next run is back to the owner's setting.
    expect(run).not.toMatch(/persistConfig\(/)
  })
})
