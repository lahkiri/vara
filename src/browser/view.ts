import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { VARA_HOME } from '../config/paths.js'
import type { View } from './tab.js'

/** The person's choice between a phone's page and a computer's, kept on this machine. Unchosen: what this machine is. */
const file = (): string => join(VARA_HOME, 'browser', 'view.json')

export function savedView(): View {
  try {
    if (existsSync(file())) {
      const v = (JSON.parse(readFileSync(file(), 'utf8')) as { view?: unknown }).view
      if (v === 'phone' || v === 'computer') return v
    }
  } catch {
    /* unreadable: as if never chosen */
  }
  return process.env['VARA_BROWSER_DOOR'] ? 'phone' : 'computer'
}

export function saveView(view: View): void {
  mkdirSync(dirname(file()), { recursive: true })
  writeFileSync(file(), JSON.stringify({ view }))
}
