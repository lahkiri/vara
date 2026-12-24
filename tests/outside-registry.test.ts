import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, statSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { DEFAULT_CONFIG, type VaraConfig } from '../src/config/config.js'
import { hostedLock } from '../src/config/hosted.js'
import { commandLine, envProblem, outsideNameProblem } from '../src/outside/agents.js'
import { agentFrom, binaryDir, fetchBinary, keptRegistry, loadRegistry, platformKey, readRegistry, type RegistryEntry } from '../src/outside/registry.js'
import { readAudit } from '../src/security/audit.js'
import { OutsideAgents, type OutsideRow } from '../src/server/outside-api.js'

/** The public list and what is added from it. No network: the list and the downloads are served by the test. */
const posix = process.platform !== 'win32'
const home = process.env['VARA_HOME']!
const key = platformKey()
let dir = ''
beforeAll(() => void ((dir = mkdtempSync(join(tmpdir(), 'vara-reg-'))), (process.env['VARA_NO_PACKAGE_CHECK'] = '1')))
afterAll(() => rmSync(dir, { recursive: true, force: true }))
beforeEach(() => rmSync(join(home, 'outside'), { recursive: true, force: true }))

const entry = (id: string, distribution: unknown, more: object = {}): object => ({ id, name: id.toUpperCase(), version: '1.0.0', description: 'does things', authors: ['Maker'], license: 'MIT', repository: 'https://github.com/x/y', license_url: 'https://github.com/x/y/LICENSE', distribution, ...more })
const listOf = (...agents: object[]): string => JSON.stringify({ version: '1.0.0', agents })
const serve = (files: Record<string, string | Buffer>, seen: string[] = []): typeof fetch =>
  (async (url: string) => {
    seen.push(String(url))
    const body = files[String(url).split('/').pop()!]
    return body === undefined ? new Response('no', { status: 404 }) : new Response(body as BodyInit, { headers: { 'content-length': String(Buffer.byteLength(body)) } })
  }) as unknown as typeof fetch

describe('the list', () => {
  it('names the maker, the licence, the version, and the exact command of each', () => {
    const r = readRegistry(listOf(entry('one', { npx: { package: '@a/one@1.2.3', args: ['--acp'], env: { SOME: 'on' } } }), entry('two', { uvx: { package: 'two==1.0', args: ['acp'] } })), 'now')
    expect(r.entries.map((e) => [e.id, e.by, e.license, e.version])).toEqual([['one', 'Maker', 'MIT', '1.0.0'], ['two', 'Maker', 'MIT', '1.0.0']])
    expect(commandLine(agentFrom(r.entries[0]!) as never)).toBe('SOME=on npx -y @a/one@1.2.3 --acp')
    expect(commandLine(agentFrom(r.entries[1]!) as never)).toBe('uvx two==1.0 acp')
  })

  it('leaves out what does not fit, and never shows something else than what would run', () => {
    const hidden = String.fromCodePoint(0x202e)
    const r = readRegistry(
      listOf(
        entry('../evil', { npx: { package: 'a@1' } }),
        entry('shell', { npx: { package: 'a; rm -rf ~' } }),
        entry('flagged', { npx: { package: '--registry=https://evil.example' } }),
        entry('hidden', { npx: { package: 'a@1', args: [`--x${hidden}y`] } }),
        entry('loads', { npx: { package: 'a@1', env: { NODE_OPTIONS: '--require /tmp/x.js' } } }),
        entry('paths', { binary: { [key]: { archive: 'https://x.example/a.tar.gz', cmd: '../../bin/sh' } } }),
        entry('plain', { binary: { [key]: { archive: 'http://x.example/a.tar.gz', cmd: './a' } } }),
        entry('sum', { binary: { [key]: { archive: 'https://x.example/a.tar.gz', cmd: './a', sha256: 'abc' } } }),
        entry('good', { npx: { package: 'a@1' } }, { name: `Go${hidden}od\u001b[31m`, repository: 'javascript:alert(1)' }),
        'not an object' as unknown as object,
      ),
      'now',
    )
    expect(r.entries.map((e) => e.id)).toEqual(['good'])
    expect(r.entries[0]).toMatchObject({ name: 'Good', url: '' })
    expect(r.skipped).toBe(9)
  })

  it('a build for another computer is shown and cannot be added', () => {
    const e = readRegistry(listOf(entry('far', { binary: { 'plan9-mips': { archive: 'https://x.example/a.tar.gz', cmd: './a' } } })), 'now').entries[0]!
    expect(e.otherSystems).toBe(true)
    expect(agentFrom(e)).toContain('no build for this computer')
  })

  it('names this computer as the list does, and never offers a glibc build on musl', () => {
    expect(platformKey('linux', 'x64', false)).toBe('linux-x86_64')
    expect(platformKey('linux', 'arm64', true)).toBe('linux-aarch64-musl')
    expect(platformKey('darwin', 'arm64')).toBe('darwin-aarch64')
    expect(platformKey('win32', 'x64')).toBe('windows-x86_64')
  })

  it('is read only when asked, kept for a day, and refused when it is no such list', async () => {
    const seen: string[] = []
    expect(await keptRegistry()).toBeNull()
    const list = listOf(entry('one', { npx: { package: 'a@1' } }))
    await loadRegistry({ fetchImpl: serve({ 'registry.json': list }, seen) })
    await loadRegistry({ fetchImpl: serve({ 'registry.json': list }, seen) })
    expect(seen).toHaveLength(1)
    await loadRegistry({ fresh: true, fetchImpl: serve({ 'registry.json': list }, seen) })
    expect(seen).toHaveLength(2)
    await expect(loadRegistry({ fresh: true, fetchImpl: serve({ 'registry.json': 'x'.repeat(5_000_000) }) })).rejects.toThrow('far larger')
    await expect(loadRegistry({ fresh: true, fetchImpl: serve({}) })).rejects.toThrow('404')
    // The good one is still there.
    expect((await keptRegistry())!.entries).toHaveLength(1)
  })
})

describe('a program to download', () => {
  const pack = (name: string, make: (d: string) => void, how: (d: string, out: string) => void): Buffer => {
    const d = mkdtempSync(join(dir, 'pack-'))
    make(d)
    const out = join(dir, name)
    how(d, out)
    return readFileSync(out)
  }
  const tar = (...what: string[]) => (d: string, out: string) => void execFileSync('tar', ['-czf', out, '-C', d, ...what])
  const program = (d: string): void => (mkdirSync(join(d, 'bin')), writeFileSync(join(d, 'bin', 'tool'), '#!/bin/sh\necho hi\n', { mode: 0o4755 }))
  const binary = (archive: string, data: Buffer | null, cmd = './bin/tool'): RegistryEntry =>
    readRegistry(listOf(entry('tool', { binary: { [key]: { archive: `https://x.example/${archive}`, cmd, ...(data ? { sha256: createHash('sha256').update(data).digest('hex') } : {}) } } })), 'now').entries[0]!

  it.skipIf(!posix)('is compared with its checksum and put into a folder of VARA', async () => {
    const data = pack('tool.tar.gz', program, tar('bin'))
    const e = binary('tool.tar.gz', data)
    expect(await fetchBinary(e, { fetchImpl: serve({ 'tool.tar.gz': data }) })).toEqual({ checked: true })
    const at = (agentFrom(e) as { command: string }).command
    expect(at.startsWith(join(home, 'outside', 'programs', 'tool'))).toBe(true)
    expect(execFileSync(at, { encoding: 'utf8' })).toBe('hi\n')
    // It keeps no right to run as somebody else.
    expect(statSync(at).mode & 0o6000).toBe(0)
    expect(await fetchBinary(binary('tool.tar.gz', null), { fetchImpl: serve({ 'tool.tar.gz': data }) })).toEqual({ checked: false })
  })

  it.skipIf(!posix)('is thrown away when the checksum is another one, and nothing of it stays', async () => {
    const data = pack('tool.tar.gz', program, tar('bin'))
    const e = binary('tool.tar.gz', Buffer.from('something else'))
    await expect(fetchBinary(e, { fetchImpl: serve({ 'tool.tar.gz': data }) })).rejects.toThrow('the checksum does not match')
    expect(existsSync(binaryDir(e))).toBe(false)
    expect(existsSync(`${binaryDir(e)}.new`)).toBe(false)
  })

  it.skipIf(!posix)('cannot write outside its folder: a path that climbs, and a link that leads out', async () => {
    const climbs = pack('climb.tar.gz', (d) => (mkdirSync(join(d, 'in')), writeFileSync(join(d, 'climbed-out'), 'x'), writeFileSync(join(d, 'in', 'tool'), 'x')), (d, out) => void execFileSync('tar', ['-czPf', out, '../climbed-out', 'tool'], { cwd: join(d, 'in') }))
    await expect(fetchBinary(binary('climb.tar.gz', climbs, './tool'), { fetchImpl: serve({ 'climb.tar.gz': climbs }) })).rejects.toThrow(/not be unpacked safely|leads out/)
    const link = pack('link.tar.gz', (d) => (program(d), symlinkSync('/etc', join(d, 'etc'))), tar('bin', 'etc'))
    await expect(fetchBinary(binary('link.tar.gz', link), { fetchImpl: serve({ 'link.tar.gz': link }) })).rejects.toThrow('a link that leads out')
    expect(existsSync(join(home, 'outside', 'programs', 'tool', '1.0.0'))).toBe(false)
  })

  it.skipIf(!posix)('may be the program itself, without an archive; an archive that is none is refused', async () => {
    const raw = Buffer.from('#!/bin/sh\necho raw\n')
    const e = binary('tool-linux', raw, './tool-linux')
    await fetchBinary(e, { fetchImpl: serve({ 'tool-linux': raw }) })
    expect(execFileSync((agentFrom(e) as { command: string }).command, { encoding: 'utf8' })).toBe('raw\n')
    await expect(fetchBinary(binary('page.tar.gz', null), { fetchImpl: serve({ 'page.tar.gz': '<html>sign in</html>' }) })).rejects.toThrow('not the archive its name promises')
  })
})

describe('adding one', () => {
  const fake = join(process.cwd(), 'tests', 'fixtures', 'acp-agent.mjs')
  let cfg: VaraConfig
  const api = (net: typeof fetch = serve({})): OutsideAgents => new OutsideAgents(() => cfg, async (fn) => (cfg = fn(cfg)), { fetchImpl: net })
  beforeEach(() => void (cfg = structuredClone(DEFAULT_CONFIG)))
  const rows = async (a: OutsideAgents): Promise<OutsideRow[]> => ((await a.route('GET', [], {})) as { value: { agents: OutsideRow[] } }).value.agents
  const settled = async (a: OutsideAgents): Promise<OutsideRow> => {
    for (;;) {
      const r = (await rows(a))[0]
      if (r?.checked && !r.busy) return r
      await new Promise((x) => setTimeout(x, 30))
    }
  }

  it('needs the exact command back that was shown, starts it once, and writes the record', async () => {
    const a = api()
    const command = `${process.execPath} ${fake} good`
    const p = (await a.route('POST', ['preview'], { name: 'fake', command })) as { value: { command: string } }
    expect(p.value.command).toBe(command)
    expect(await a.route('POST', [], { name: 'fake', command })).toMatchObject({ ok: false, status: 409 })
    expect(await a.route('POST', [], { name: 'fake', command, confirm: `${command} --more` })).toMatchObject({ ok: false, status: 409 })
    expect(cfg.outside.agents).toEqual({})
    expect(await a.route('POST', [], { name: 'fake', command, confirm: p.value.command })).toMatchObject({ ok: true })
    expect(cfg.outside.agents['fake']).toMatchObject({ how: 'custom', command: process.execPath, args: [fake, 'good'], isolation: 'copy' })
    // Its own name is its own text: the character that turns the reading direction is gone.
    expect((await settled(a)).checked).toMatchObject({ state: 'ready', says: 'Fake Agent 1.2.3' })
    expect(readAudit({ text: 'Added the outside agent fake' })).toHaveLength(1)
    expect(await a.route('DELETE', ['fake'], {})).toMatchObject({ ok: true, value: { agents: [] } })
    expect(cfg.outside.agents).toEqual({})
  })

  it('says when it wants a sign-in, by which ways, and signs in when the owner asks', async () => {
    const a = api()
    const account = join(dir, 'account')
    const command = `${process.execPath} ${fake} login ${join(tmpdir(), 'vara-fake-login')} ${account}`
    await a.route('POST', [], { name: 'shy', command, confirm: command })
    const r = await settled(a)
    expect(r.checked).toMatchObject({ state: 'sign_in', methods: [{ id: 'web', type: 'agent' }, { id: 'term', type: 'terminal' }] })
    // The way through a terminal is not started from here.
    await a.route('POST', ['shy', 'login'], { method: 'term' })
    expect((await settled(a)).checked).toMatchObject({ state: 'error', message: expect.stringContaining('vara outside login shy') })
    await a.route('POST', ['shy', 'login'], { method: 'web' })
    expect((await rows(a))[0]).toMatchObject({ busy: 'signing_in' })
    expect((await settled(a)).checked).toMatchObject({ state: 'ready' })
  })

  it('from the list: one press shows the command, the download is checked, and removing it removes the program', async () => {
    if (!posix) return
    const raw = Buffer.from(`#!${process.execPath}\nimport(${JSON.stringify(fake)})\n`)
    const list = listOf(entry('raw-agent', { binary: { [key]: { archive: 'https://x.example/raw-agent', cmd: './raw-agent', sha256: createHash('sha256').update(raw).digest('hex') } } }))
    const a = api(serve({ 'registry.json': list, 'raw-agent': raw }))
    expect(await a.route('POST', ['preview'], { id: 'raw-agent' })).toMatchObject({ ok: false, status: 404 })
    expect(await a.route('POST', ['registry'], {})).toMatchObject({ ok: true, value: { agents: [{ id: 'raw-agent', how: ['binary'], added: false }] } })
    const p = (await a.route('POST', ['preview'], { id: 'raw-agent' })) as { value: { command: string; download: object } }
    expect(p.value.download).toEqual({ from: 'https://x.example/raw-agent', checksum: true })
    await a.route('POST', [], { id: 'raw-agent', confirm: p.value.command })
    for (let i = 0; i < 100 && !cfg.outside.agents['raw-agent']; i++) await new Promise((x) => setTimeout(x, 30))
    const program = cfg.outside.agents['raw-agent']!.command
    expect(existsSync(program)).toBe(true)
    await a.route('DELETE', ['raw-agent'], {})
    expect(existsSync(program)).toBe(false)
  })

  it('refuses names that mean something else, keys on the command line, and characters nobody can see', async () => {
    cfg.swarm.roles['Audit'] = { kind: 'explore', instructions: 'x', color: 'blue', description: '' }
    for (const n of ['Audit', 'reviewer', 'web', 'a b', '../x', '']) expect(outsideNameProblem(n, cfg), n).toBeTruthy()
    const a = api()
    expect(await a.route('POST', ['preview'], { name: 'x', command: 'tool --api-key=sk-abcdefghijklmnopqrstuvwxyz' })).toMatchObject({ ok: false, error: expect.stringContaining('looks like a key') })
    expect(await a.route('POST', ['preview'], { name: 'x', command: `tool ${String.fromCodePoint(0x202e)}x` })).toMatchObject({ ok: false })
    for (const k of ['PATH', 'LD_PRELOAD', 'node_options', 'HTTPS_PROXY', 'NPM_CONFIG_REGISTRY', 'VARA_HOME']) expect(envProblem({ [k]: 'x' }), k).toBeTruthy()
  })

  it('on a host whose operator owns the settings, none can be added', async () => {
    const next = { ...cfg, outside: { agents: { x: { title: 'x', how: 'custom' as const, command: 'x', args: [], env: {}, isolation: 'copy' as const, addedAt: '' } } } }
    expect(hostedLock(cfg, next, new Set(['expert'])).outside.agents).toEqual({})
  })
})
