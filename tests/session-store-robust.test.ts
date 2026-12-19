import { appendFile, mkdir, readFile, writeFile } from 'node:fs/promises'
import { describe, expect, it } from 'vitest'
import { DEFAULT_CONFIG } from '../src/config/config.js'
import { sessionDir, sessionEventsFile, sessionStateFile } from '../src/config/paths.js'
import { createSession, CreateSessionInput, newSessionIdentity } from '../src/core/session.js'
import { appendEvent, listSessions, loadSession, readEventLog, readEventLogChecked, saveSession } from '../src/core/store.js'

const make = (objective = 'fix the bug') => createSession(CreateSessionInput.parse({ kind: 'task', mode: 'build', objective, cwd: process.cwd(), auto: false }), DEFAULT_CONFIG)

// Audit 2026-12-19 (spec §8 item 6): a torn line made the whole log unreadable; the 8-hex id had no
// collision check; loadSession trusted any JSON.
describe('the session store', () => {
  it('a torn last line is skipped, the rest of the log still reads', async () => {
    const s = make()
    await appendEvent(s.id, { type: 'state', state: 'running' })
    await appendEvent(s.id, { type: 'state', state: 'ready' })
    await appendFile(sessionEventsFile(s.id), '{"type":"tool_start","name":"sh', 'utf8')
    const events = await readEventLog(s.id)
    expect(events.map((e) => e.state)).toEqual(['running', 'ready'])
    expect((await readEventLogChecked(s.id)).skipped).toBe(1)
  })

  it('a new session never takes the short id of an existing one', () => {
    const taken = new Set<string>()
    let draws = 0
    const first = newSessionIdentity(() => false)
    taken.add(first.id)
    const second = newSessionIdentity((id) => {
      draws++
      return draws === 1 ? true : taken.has(id)
    })
    expect(draws).toBe(2)
    expect(second.uid).toMatch(/^[0-9a-f-]{36}$/)
    expect(second.id).toBe(second.uid.slice(0, 8))
  })

  it('saving refuses to write over a different session with the same short id', async () => {
    const a = make('first')
    await saveSession(a)
    const b = { ...make('second'), id: a.id, uid: '00000000-0000-4000-8000-000000000000' }
    await expect(saveSession(b)).rejects.toThrow(/different session/)
    expect((await loadSession(a.id))!.config.objective).toBe('first')
  })

  it('a damaged state.json is refused with a reason, and does not hide the other sessions', async () => {
    const good = make('good one')
    await saveSession(good)
    const bad = make('bad one')
    await saveSession(bad)
    const raw = JSON.parse(await readFile(sessionStateFile(bad.id), 'utf8'))
    delete raw.transcript
    await writeFile(sessionStateFile(bad.id), JSON.stringify(raw))
    await expect(loadSession(bad.id)).rejects.toThrow(/damaged \(transcript/)
    const ids = (await listSessions()).map((s) => s.id)
    expect(ids).toContain(good.id)
    expect(ids).not.toContain(bad.id)
  })

  it('a state.json copied under another folder name is refused', async () => {
    const s = make()
    await saveSession(s)
    await mkdir(sessionDir('ffffffff'), { recursive: true })
    await writeFile(sessionStateFile('ffffffff'), await readFile(sessionStateFile(s.id), 'utf8'))
    await expect(loadSession('ffffffff')).rejects.toThrow(/belongs to session/)
  })

  it('a session saved before uids opens, and is given one on the next save', async () => {
    const s = make('old session')
    const legacy = JSON.parse(JSON.stringify(s))
    delete legacy.uid
    await mkdir(sessionDir(s.id), { recursive: true })
    await writeFile(sessionStateFile(s.id), JSON.stringify(legacy))
    const opened = (await loadSession(s.id))!
    expect(opened.uid).toBeUndefined()
    await saveSession(opened)
    const again = (await loadSession(s.id))!
    expect(again.uid).toMatch(/^[0-9a-f-]{36}$/)
    expect(again.config.objective).toBe('old session')
  })
})
