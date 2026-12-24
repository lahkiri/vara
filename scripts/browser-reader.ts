import { mkdirSync, writeFileSync } from 'node:fs'
import { dirname } from 'node:path'
import { READER_JS } from '../src/browser/reader.js'

/** The app carries the same page reader as VARA itself: `npx tsx scripts/browser-reader.ts` writes it there. */
const to = 'android/app/src/main/assets/browser/reader.js'
mkdirSync(dirname(to), { recursive: true })
writeFileSync(to, READER_JS)
