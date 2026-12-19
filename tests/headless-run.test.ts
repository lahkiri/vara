import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'

/**
 * `vara run` must be the same agent as the terminal and the browser: skills, the cost engine
 * (smart reads, summaries, tool-output limits, the meter), MCP, budgets and routing all come from
 * makeSessionRunner. It used to build a bare Engine with none of them.
 */
describe('vara run is assembled like the interactive agent', () => {
  const src = readFileSync(new URL('../src/cli.tsx', import.meta.url), 'utf8')
  const headless = src.slice(src.indexOf('async function headlessRun'), src.indexOf('/* ---------------- setup & providers'))

  it('builds its agent with makeSessionRunner (through src/headless.ts)', () => {
    expect(headless).toMatch(/driveHeadless\(/)
    expect(readFileSync(new URL('../src/headless.ts', import.meta.url), 'utf8')).toMatch(/makeSessionRunner\(/)
  })

  it('does not build a bare Engine', () => {
    expect(headless).not.toMatch(/new Engine\(/)
  })

  it('--yes is the only way to switch the questions off, and only for that run', () => {
    expect(headless).toMatch(/args\.includes\('--yes'\)[^\n]*shellApproval: 'off'/)
  })
})
