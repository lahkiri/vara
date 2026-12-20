import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { mkdtemp, readFile, rm, stat, symlink, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type { ToolContext } from '../src/tools/types.js'
import type { PreviewManager } from '../src/preview/manager.js'
import { staysInside } from '../src/tools/real-path.js'
import { readFileTool, writeFileTool } from '../src/tools/fs-tools.js'
import { makeGlobTool, makeGrepTool } from '../src/tools/search.js'
import { shellTool } from '../src/tools/shell-tool.js'
import { makePreviewTool } from '../src/tools/preview-tool.js'

/** Path safety is one rule enforced at every tool boundary: a path stays inside
 *  the working directory only as text AND after following links. Text alone
 *  misses a Windows drive change (relative() returns an absolute path) and a
 *  symlink/junction that points out of the project while its path looks local. */

let workdir: string
let outside: string
let ctx: ToolContext
let linked = false

/** The preview manager is never reached: an escaping cwd is refused first. */
const noManager = {
  get: () => undefined,
  logs: () => '',
  stop: async () => {},
  start: async () => {
    throw new Error('preview.start must not be reached for an escaping cwd')
  },
} as unknown as PreviewManager
const previewTool = makePreviewTool(noManager)

beforeAll(async () => {
  workdir = await mkdtemp(join(tmpdir(), 'vara-hardening-'))
  outside = await mkdtemp(join(tmpdir(), 'vara-outside-'))
  await writeFile(join(outside, 'id_rsa'), 'PRIVATE KEY\n', 'utf8')
  ctx = {
    cwd: workdir,
    mode: 'build',
    sessionId: 'hardening',
    scope: 'session:hardening',
    env: { ...process.env } as Record<string, string>,
    allowPublish: false,
  }
  try {
    // A junction needs no elevation on Windows; a directory symlink does.
    await symlink(outside, join(workdir, 'door'), process.platform === 'win32' ? 'junction' : 'dir')
    linked = true
  } catch {
    linked = false
  }
})

afterAll(async () => {
  await rm(workdir, { recursive: true, force: true })
  await rm(outside, { recursive: true, force: true })
})

describe('staysInside', () => {
  it('refuses a Windows path on another drive, where relative() is not ".."', () => {
    if (process.platform !== 'win32') return // POSIX has a single root; the drive case cannot exist.
    // No filesystem access: the text check rejects it because relative('C:\\work',
    // 'D:\\secret.txt') returns the absolute path 'D:\\secret.txt'.
    expect(staysInside('C:\\work', 'D:\\secret.txt')).toBe(false)
  })

  it('refuses an absolute path outside the root', () => {
    expect(staysInside(workdir, join(outside, 'id_rsa'))).toBe(false)
    expect(staysInside(workdir, join(workdir, '..'))).toBe(false)
  })

  it('accepts a dotfile whose name starts with two dots', () => {
    expect(staysInside(workdir, join(workdir, '..notes.txt'))).toBe(true)
  })

  it('accepts a path that does not exist yet', () => {
    expect(staysInside(workdir, join(workdir, 'not', 'created', 'yet.txt'))).toBe(true)
  })
})

describe('a link inside the project that points out of it', () => {
  it('refuses to read through it', async ({ skip }) => {
    if (!linked) skip('symlinks are not available here')
    const result = await readFileTool.execute({ path: 'door/id_rsa' }, ctx)
    expect(result.ok).toBe(false)
    expect(result.output).toContain('escapes the working directory')
  })

  it('refuses to write through it, and writes nothing outside', async ({ skip }) => {
    if (!linked) skip('symlinks are not available here')
    const result = await writeFileTool.execute({ path: 'door/planted.txt', content: 'x' }, ctx)
    expect(result.ok).toBe(false)
    expect(result.output).toContain('escapes the working directory')
    await expect(stat(join(outside, 'planted.txt'))).rejects.toThrow()
  })

  it('refuses a new file in a folder that only exists past the link', async ({ skip }) => {
    if (!linked) skip('symlinks are not available here')
    const result = await writeFileTool.execute({ path: 'door/new/sub/planted.txt', content: 'x' }, ctx)
    expect(result.ok).toBe(false)
    expect(result.output).toContain('escapes the working directory')
  })

  it('refuses search and shell cwd through it', async ({ skip }) => {
    if (!linked) skip('symlinks are not available here')
    const grep = await makeGrepTool('node').execute({ pattern: 'PRIVATE', path: 'door' }, ctx)
    expect(grep.ok).toBe(false)
    expect(grep.output).toContain('escapes the working directory')

    const glob = await makeGlobTool('node').execute({ pattern: '*', path: 'door' }, ctx)
    expect(glob.ok).toBe(false)
    expect(glob.output).toContain('escapes the working directory')

    const shell = await shellTool.execute({ command: 'echo hi', cwd: 'door' }, ctx)
    expect(shell.ok).toBe(false)
    expect(shell.output).toContain('escapes the working directory')

    const preview = await previewTool.execute({ action: 'start', command: 'echo hi', cwd: 'door' }, ctx)
    expect(preview.ok).toBe(false)
    expect(preview.output).toContain('escapes the working directory')
  })
})

describe('paths that must keep working', () => {
  it('writes into a subfolder that does not exist yet', async () => {
    const result = await writeFileTool.execute({ path: 'deep/nested/new.txt', content: 'hi\n' }, ctx)
    expect(result.ok).toBe(true)
    expect(await readFile(join(workdir, 'deep/nested/new.txt'), 'utf8')).toBe('hi\n')
  })

  it('writes and reads a file named ..notes.txt', async () => {
    // A dot-name is private by default (it asks first); the path rule is what this test is about.
    const open: ToolContext = { ...ctx, privacy: 'open' }
    const wrote = await writeFileTool.execute({ path: '..notes.txt', content: 'note\n' }, open)
    expect(wrote.ok).toBe(true)
    const read = await readFileTool.execute({ path: '..notes.txt' }, open)
    expect(read.ok).toBe(true)
    expect(read.output).toContain('note')
  })
})
