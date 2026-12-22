/**
 * Import this FIRST in every script that runs VARA on demo data: it moves the data folder to a throw-away one before
 * any VARA module loads. The paths are fixed at import time (src/config/paths.ts), so setting VARA_HOME later, or
 * after an import that reaches paths.ts, silently writes the demo into the person's real ~/.vara.
 */
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

export const demoWork = mkdtempSync(join(tmpdir(), 'vara-demo-'))
export const demoHome = join(demoWork, 'home')
process.env['VARA_HOME'] = demoHome

process.once('exit', () => {
  try {
    rmSync(demoWork, { recursive: true, force: true })
  } catch {
    /* the system cleans its temp folder */
  }
})
