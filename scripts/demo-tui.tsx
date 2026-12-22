/**
 * The real terminal interface on the demo shop (demo-host.ts), for pictures and recordings. Run it in a terminal:
 *
 *   npx tsx scripts/demo-tui.tsx              → the start screen, with a week of sessions
 *   npx tsx scripts/demo-tui.tsx --first-run  → the very first start
 *
 * Type the request of the main story and it plays: "Checkout charges tax twice when a coupon is applied. …"
 */
import React from 'react'
import { render } from 'ink'
import { startDemoHost } from './demo-host.js'

const firstRun = process.argv.includes('--first-run')
const log = console.log
console.log = () => {}
const demo = await startDemoHost({ port: Number(process.env['PORT'] ?? 7791), pace: Number(process.env['PACE'] ?? 0), firstRun, seedOnly: true })
console.log = log
process.chdir(demo.project)
if (!firstRun) await (await import('../src/security/vault.js')).setSecret('DEEPSEEK_API_KEY', 'demo') // in the throw-away vault
const { App } = await import('../src/tui/App.js')
const { applyTheme } = await import('../src/tui/theme.js')
const theme = process.env['THEME'] ?? 'vara'
applyTheme(theme)
const config = demo.config()
process.stdout.write('\x1b[?1049h\x1b[H')
const app = render(<App session={null} provider={demo.teller} config={{ ...config, ui: { ...config.ui, theme }, updates: { ...config.updates, check: false } }} autoStart={false} />, { exitOnCtrlC: false })
await app.waitUntilExit()
process.stdout.write('\x1b[?1049l')
await demo.stop()
process.exit(0)
