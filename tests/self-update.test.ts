import { chmod, mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { spawnSync } from 'node:child_process'
import { SelfUpdate, startAgain, takeRestarted, type SelfUpdateDeps } from '../src/update/self-update.js'
import { Manager, type ManagerDeps } from '../src/server/manage.js'
import { VERSION } from '../src/version.js'

let dir: string
let root: string
beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), 'vara-self-'))
  root = join(dir, 'vara')
  await mkdir(root)
})
afterEach(() => rm(dir, { recursive: true, force: true }))

const make = (over: Partial<SelfUpdateDeps> = {}) => {
  const restarts: number[] = []
  const busy = { chats: 0, publicLink: false }
  const u = new SelfUpdate({ channel: () => 'beta', busy: () => busy, restart: () => void restarts.push(1), env: {}, root, update: async () => ({ status: 'updated', current: VERSION, latest: '99.0.0' }), ...over })
  return { u, busy, restarts }
}
const settled = async (u: SelfUpdate) => {
  for (let i = 0; i < 100; i++) {
    const s = await u.state()
    if (!['downloading', 'checking', 'installing'].includes(s.phase)) return s
    await new Promise((r) => setTimeout(r, 5))
  }
  throw new Error('still at work')
}

describe('updating from Settings', () => {
  it('follows the steps, then waits to be started again', async () => {
    const seen: string[] = []
    let u!: SelfUpdate
    ;({ u } = make({
      update: async (o, d) => {
        expect(o).toEqual({ apply: true })
        expect(d.channel).toBe('beta')
        for (const l of ['downloading x…', 'verifying checksum…', 'unpacking…', 'checking the new version runs…', 'installing (previous version kept for rollback)…']) (d.log!(l), seen.push((await u.state()).phase))
        return { status: 'updated', current: VERSION, latest: '99.0.0' }
      },
    }))
    expect(await u.start()).toBeNull()
    expect(await settled(u)).toMatchObject({ phase: 'installed', installed: '99.0.0', current: VERSION })
    expect(seen).toEqual(['downloading', 'checking', 'checking', 'checking', 'installing'])
    expect(await u.start()).toMatch(/installed already/)
  })
  it('looks for a newer one when asked, and says when it could not', async () => {
    let newer: { latest: string; url: string } | null = null
    let offline = false
    const { u } = make({ newer: () => newer, look: async () => { if (offline) throw new Error('GitHub answered 503'); newer = { latest: '99.0.0', url: 'https://x.test' } } })
    expect((await u.state()).newer).toBeUndefined()
    expect(await u.look()).toBeNull()
    expect((await u.state()).newer).toEqual({ latest: '99.0.0', url: 'https://x.test' })
    offline = true
    expect(await u.look()).toBe('GitHub answered 503')
  })
  it('says why it failed, and can be tried again', async () => {
    let fail = true
    const { u } = make({ update: async () => { if (fail) throw new Error('checksum mismatch, nothing was changed'); return { status: 'updated', current: VERSION, latest: '99.0.0' } } })
    await u.start()
    expect(await settled(u)).toMatchObject({ phase: 'failed', error: 'checksum mismatch, nothing was changed' })
    expect(u.restart(true)).toMatch(/no new version/)
    fail = false
    await u.start()
    expect((await settled(u)).phase).toBe('installed')
  })
  it('never interrupts work without being told', async () => {
    const { u, busy, restarts } = make()
    await u.start()
    await settled(u)
    busy.chats = 2
    expect(u.restart(false)).toMatch(/at work/)
    busy.chats = 0
    busy.publicLink = true
    expect(u.restart(false)).toMatch(/at work/)
    expect(restarts).toHaveLength(0)
    expect(u.restart(true)).toBeNull()
    await new Promise((r) => setTimeout(r, 400))
    expect(restarts).toHaveLength(1)
  })
  it('refuses where it cannot or may not, each with its reason', async () => {
    for (const [over, why] of [[{ root: null }, 'source'], [{ managed: () => true }, 'managed'], [{ env: { VARA_RUNTIME: 'android-linux' } }, 'app']] as const) {
      const { u } = make(over)
      expect((await u.state()).cannot).toBe(why)
      expect(await u.start()).toContain(why)
      expect(await u.back()).toContain(why)
    }
    if (process.platform !== 'win32' && process.getuid?.() !== 0) {
      await chmod(root, 0o500)
      expect((await make().u.state()).cannot).toBe('readonly')
      await chmod(root, 0o700)
    }
  })
  it('goes back to the version kept next to it', async () => {
    await mkdir(`${root}.prev`)
    await writeFile(join(`${root}.prev`, 'VERSION'), '0.0.1\n')
    await writeFile(join(root, 'VERSION'), VERSION)
    const { u } = make()
    expect((await u.state()).previous).toBe('0.0.1')
    expect(await u.back()).toBeNull()
    expect(await u.state()).toMatchObject({ installed: '0.0.1', phase: 'installed' })
    expect(await readFile(join(root, 'VERSION'), 'utf8')).toBe('0.0.1\n')
    // And forth again: the version that runs now needs no restart.
    expect(await u.back()).toBeNull()
    expect((await u.state()).installed).toBeUndefined()
  })
  it('is reached through the management routes, and only with a word they know', async () => {
    const { u } = make()
    const m = new Manager({ selfUpdate: u } as unknown as ManagerDeps)
    expect(await m.route('GET', ['self-update'], {})).toMatchObject({ ok: true, value: { phase: 'idle' } })
    expect(await m.route('POST', ['self-update'], { do: 'format' })).toMatchObject({ ok: false })
    expect(await m.route('POST', ['self-update'], { do: 'install' })).toMatchObject({ ok: true })
    await settled(u)
    expect(await new Manager({} as ManagerDeps).route('GET', ['self-update'], {})).toMatchObject({ ok: false, status: 404 })
  })
})

describe('starting again', () => {
  it('hands over the port once, and nothing else from outside', () => {
    const env: NodeJS.ProcessEnv = { VARA_RESTARTED: '{"port":7801,"lan":true,"x":1}' }
    expect(takeRestarted(env)).toEqual({ port: 7801, lan: true })
    expect(env['VARA_RESTARTED']).toBeUndefined()
    for (const bad of ['', 'x', '{}', '{"port":0}', '{"port":"7801"}', '{"port":70000}', 'null']) expect(takeRestarted({ VARA_RESTARTED: bad })).toBeNull()
  })
  // For real, on each system the tests run on: a program that starts itself again, with a space in its path.
  it('runs the same program with the same words, in the same folder', async () => {
    const home = join(dir, 'a folder')
    await mkdir(home)
    const out = join(home, 'out.json')
    const script = join(home, 'again.mjs')
    await writeFile(script, `import { writeFileSync } from 'node:fs'\nwriteFileSync(${JSON.stringify(out)}, JSON.stringify({ args: process.argv.slice(2), cwd: process.cwd(), r: process.env.VARA_RESTARTED }))\n`)
    const first = join(dir, 'first.ts')
    await writeFile(first, `import { startAgain } from ${JSON.stringify(join(process.cwd(), 'src/update/self-update.ts').replace(/\\/g, '/'))}\nstartAgain(['ui', '--port', '7801'], ${JSON.stringify(home)}, { port: 7801 }, { script: ${JSON.stringify(script)} })\n`)
    const r = spawnSync(process.execPath, ['--import', 'tsx', first], { cwd: process.cwd(), encoding: 'utf8', timeout: 60_000 })
    let got: { args: string[]; cwd: string; r: string } | null = null
    for (let i = 0; i < 200 && !got; i++) {
      got = await readFile(out, 'utf8').then((s) => JSON.parse(s) as typeof got, () => null)
      if (!got) await new Promise((w) => setTimeout(w, 100))
    }
    expect(got, r.stderr).toMatchObject({ args: ['ui', '--port', '7801'], r: '{"port":7801}' })
    expect(got!.cwd.endsWith('a folder')).toBe(true)
  }, 90_000)
  void startAgain
})
