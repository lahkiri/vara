import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { beforeEach, describe, expect, it } from 'vitest'
import { DEFAULT_CONFIG } from '../src/config/config.js'
import { VARA_HOME } from '../src/config/paths.js'
import { folderName, ownFolderOn, separateFolders } from '../src/core/own-folders.js'
import { createSession, CreateSessionInput } from '../src/core/session.js'
import { ensureStore, loadSession, saveSession } from '../src/core/store.js'
import type { Session } from '../src/core/types.js'
import { checkpoint, listCheckpoints, undo } from '../src/tools/file-guard.js'

describe('a folder for every chat', () => {
  let base: string
  beforeEach(async () => {
    await ensureStore()
    base = realpathSync(mkdtempSync(join(tmpdir(), 'vara-own-')))
    rmSync(join(VARA_HOME, 'own-folders.json'), { force: true })
  })
  const chat = async (title: string, at: string, tools: string[] = []): Promise<Session> => {
    const s = createSession(CreateSessionInput.parse({ objective: title, cwd: base }), DEFAULT_CONFIG)
    s.transcript.push({ role: 'user', content: title }, { role: 'assistant', content: '', toolCalls: tools.map((a, i) => ({ id: `t${i}`, name: 'shell', arguments: a })) } as Session['transcript'][number])
    await saveSession(s)
    s.updatedAt = at
    return s
  }

  it('is made for new chats where that is on, named after what was asked', () => {
    const s = createSession(CreateSessionInput.parse({ objective: 'اصنع لي موقعًا بسيطًا للقهوة', cwd: base }), DEFAULT_CONFIG, { ownFolder: true })
    expect(s.config.cwd).toBe(join(base, folderName('اصنع لي موقعًا بسيطًا للقهوة', s.id)))
    expect(s.config).toMatchObject({ startedIn: base, ownFolder: true })
    expect(existsSync(s.config.cwd)).toBe(true)
    expect(createSession(CreateSessionInput.parse({ objective: 'x', cwd: base }), DEFAULT_CONFIG).config.cwd).toBe(base)
    expect([ownFolderOn(DEFAULT_CONFIG, {}), ownFolderOn(DEFAULT_CONFIG, { VARA_RUNTIME: 'android-linux' }), ownFolderOn({ agent: { ...DEFAULT_CONFIG.agent, ownFolder: false } }, { VARA_RUNTIME: 'android-linux' })]).toEqual([false, true, false])
    expect(folderName('  https://x.y/z ../../etc *?', 'ab12cd34')).toBe('etc-ab12cd34')
  })

  it('splits the shared one after the update: nobody loses a chat, a file, or its undo', async () => {
    const cafe = await chat('build a cafe site', '2026-12-20T10:00:00Z', ['{"command":"mkdir cafe && cd cafe && npm init -y"}'])
    const tip = await chat('a tip calculator', '2026-12-21T10:00:00Z')
    const talk = await chat('just a talk', '2026-12-22T10:00:00Z')
    mkdirSync(join(base, 'cafe'))
    writeFileSync(join(base, 'cafe', 'index.html'), '<h1>cafe</h1>')
    writeFileSync(join(base, 'tip.js'), 'old')
    await checkpoint(tip.id, join(base, 'tip.js'), 'tip.js', 'old', 'edit')
    writeFileSync(join(base, 'tip.js'), 'new')
    // Both worked on this one.
    writeFileSync(join(base, 'shared.txt'), 'both')
    await checkpoint(tip.id, join(base, 'shared.txt'), 'shared.txt', null, 'write')
    await checkpoint(cafe.id, join(base, 'shared.txt'), 'shared.txt', 'x', 'edit')
    writeFileSync(join(base, 'holiday.jpg'), 'mine')

    const r = await separateFolders(base)
    expect(r).toEqual({ chats: 3, left: ['holiday.jpg'] })
    const [c, t, k] = await Promise.all([cafe, tip, talk].map((s) => loadSession(s.id)))
    expect(readFileSync(join(c!.config.cwd, 'cafe', 'index.html'), 'utf8')).toBe('<h1>cafe</h1>')
    expect(readFileSync(join(t!.config.cwd, 'tip.js'), 'utf8')).toBe('new')
    for (const s of [c, t]) expect(readFileSync(join(s!.config.cwd, 'shared.txt'), 'utf8')).toBe('both')
    expect(readdirSync(k!.config.cwd)).toEqual([])
    expect(new Set([c, t, k].map((s) => s!.config.cwd)).size).toBe(3)
    expect(readFileSync(join(base, 'holiday.jpg'), 'utf8')).toBe('mine')
    // The conversation is whole, and the model is told once where its files are.
    expect(t!.transcript[0]!.content).toBe('a tip calculator')
    expect(t!.transcript.at(-1)!.content).toContain(t!.config.cwd)
    // Undo reaches the file in its new place.
    expect((await listCheckpoints(tip.id))[0]!.abs).toBe(join(t!.config.cwd, 'tip.js'))
    await undo(tip.id, 99)
    expect(readFileSync(join(t!.config.cwd, 'tip.js'), 'utf8')).toBe('old')
    // Once is enough.
    expect(await separateFolders(base)).toBeNull()
  })

  it('goes on where it was cut off', async () => {
    const s = await chat('half way', '2026-12-20T10:00:00Z', ['{"command":"cat notes.md"}'])
    const dir = join(base, folderName('half way', s.id))
    writeFileSync(join(base, 'notes.md'), 'kept')
    mkdirSync(dir)
    renameSync(join(base, 'notes.md'), join(dir, 'notes.md'))
    await separateFolders(base)
    const now = await loadSession(s.id)
    expect(now!.config.cwd).toBe(dir)
    expect(readFileSync(join(dir, 'notes.md'), 'utf8')).toBe('kept')
  })
})
