import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

// Must run before any test module imports src/**: path resolution in
// src/config/paths.ts reads VARA_HOME at import time. Without this, tests
// would write sessions and vault data into the real ~/.vara.
process.env['VARA_HOME'] = mkdtempSync(join(tmpdir(), 'vara-test-'))
// Chats started in a home or system folder get a folder of their own (security/wide-folders.ts): keep those in tmp.
process.env['VARA_CHATS'] = mkdtempSync(join(tmpdir(), 'vara-chats-'))
