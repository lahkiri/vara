import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll } from 'vitest'

// Must run before any test module imports src/**: path resolution in
// src/config/paths.ts reads VARA_HOME at import time. Without this, tests
// would write sessions and vault data into the real ~/.vara.
const home = mkdtempSync(join(tmpdir(), 'vara-test-'))
// Chats started in a home or system folder get a folder of their own (security/wide-folders.ts): keep those in tmp.
const chats = mkdtempSync(join(tmpdir(), 'vara-chats-'))
process.env['VARA_HOME'] = home
process.env['VARA_CHATS'] = chats

// Each test file has folders of its own; thousands of them once filled a disk.
afterAll(() => {
  for (const dir of [home, chats]) {
    try {
      rmSync(dir, { recursive: true, force: true, maxRetries: 2 })
    } catch {
      /* Windows may still hold a file: the system's own cleaning gets it */
    }
  }
})
