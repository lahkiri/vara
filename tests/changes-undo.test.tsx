import React from 'react'
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { render } from 'ink-testing-library'
import { afterAll, beforeAll, expect, it, vi } from 'vitest'
import { writeFileTool } from '../src/tools/fs-tools.js'
import { undoFile } from '../src/tools/file-guard.js'
import { ChangesScreen } from '../src/tui/changes.js'

let work: string
beforeAll(async () => {
  work = await mkdtemp(join(tmpdir(), 'vara-undo-'))
})
afterAll(async () => {
  await rm(work, { recursive: true, force: true })
})

/** One file back, from the screen where you see what it would lose. It takes two keys, because it loses work. */
it('puts the chosen file back after u and y, and nothing after u and any other key', async () => {
  const file = join(work, 'a.txt')
  await writeFile(file, 'before\n')
  const { readFileTool } = await import('../src/tools/fs-tools.js')
  const ctx = { cwd: work, mode: 'build', allowPublish: false, sessionId: 'undo-screen', evidence: async () => {} } as never
  await readFileTool.execute({ path: 'a.txt' } as never, ctx)
  expect((await writeFileTool.execute({ path: 'a.txt', content: 'after\n' } as never, ctx)).ok).toBe(true)
  const { lastFrame, stdin, unmount } = render(
    <ChangesScreen sessionId="undo-screen" maxRows={12} onClose={() => {}} onUndo={async (p) => ((await undoFile('undo-screen', p)).failed.length ? { ok: false, text: 'no' } : { ok: true, text: `Put back: ${p}` })} />,
  )
  // The screen listens again after each draw; a key pressed in between would go to the old listener.
  const key = async (k: string): Promise<void> => {
    await new Promise((r) => setTimeout(r, 60))
    stdin.write(k)
  }
  await vi.waitFor(() => expect(lastFrame()).toContain('after'))
  await key('u')
  await vi.waitFor(() => expect(lastFrame()).toContain('as it was before this session?'))
  await key('n')
  await vi.waitFor(() => expect(lastFrame()).not.toContain('as it was before this session?'))
  expect(await readFile(file, 'utf8')).toBe('after\n')
  await key('u')
  await vi.waitFor(() => expect(lastFrame()).toContain('as it was before this session?'))
  await key('y')
  await vi.waitFor(() => expect(lastFrame()).toContain('Put back:'))
  expect(await readFile(file, 'utf8')).toBe('before\n')
  unmount()
})
