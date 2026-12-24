import { execFileSync } from 'node:child_process'
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync, statSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { ApprovalAsk, EvidenceRecord } from '../src/core/types.js'
import { sessionChanges } from '../src/core/session-changes.js'
import { outsideEnv } from '../src/outside/launch.js'
import type { OutsideAgent } from '../src/outside/agents.js'
import { bringLater, giveWork, ruleFor, type Clocks, type OutsideHooks } from '../src/outside/run.js'
import { readAudit } from '../src/security/audit.js'
import { PRESETS } from '../src/security/kinds.js'
import { undo } from '../src/tools/file-guard.js'
import { editFileTool, readFileTool } from '../src/tools/fs-tools.js'
import type { ToolContext, ToolResult } from '../src/tools/types.js'

/**
 * One piece of work for an outside agent, end to end: a real child process that speaks the protocol
 * (tests/fixtures/acp-agent.mjs), kind and hostile, on real copies of real folders. No model, no network.
 */
vi.setConfig({ testTimeout: 60_000 })
const FAKE = join(process.cwd(), 'tests', 'fixtures', 'acp-agent.mjs')
const posix = process.platform !== 'win32'
const home = process.env['VARA_HOME']!
let root = ''
let dir = ''
let log = ''
let n = 0

const git = (...a: string[]): string => execFileSync('git', a, { cwd: dir, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], env: { ...process.env, GIT_AUTHOR_NAME: 't', GIT_AUTHOR_EMAIL: 't@t', GIT_COMMITTER_NAME: 't', GIT_COMMITTER_EMAIL: 't@t' } })
const inProject = (p: string): string => readFileSync(join(dir, p), 'utf8')
const told = (): Array<Record<string, never>> => (existsSync(log) ? readFileSync(log, 'utf8').trim().split('\n').map((l) => JSON.parse(l) as Record<string, never>) : [])

beforeEach(() => {
  process.env['VARA_NO_PACKAGE_CHECK'] = '1'
  root = realpathSync(mkdtempSync(join(tmpdir(), 'vara-outside-')))
  dir = join(root, 'project')
  log = join(root, 'told.jsonl')
  mkdirSync(dir)
  writeFileSync(join(dir, 'sum.js'), 'export const sum = (a, b) => a - b\n')
  writeFileSync(join(dir, 'old.txt'), 'old\n')
  writeFileSync(join(dir, 'sum.test.js'), "test('adds', () => expect(sum(1, 2)).toBe(3))\n")
})
afterEach(() => [root, join(home, 'outside', 'runs')].forEach((d) => rmSync(d, { recursive: true, force: true, maxRetries: 5 })))

const agent = (act: string, extra = '', more: Partial<OutsideAgent> = {}): OutsideAgent => ({ title: 'Fake', how: 'custom', command: process.execPath, args: [FAKE, act, log, extra], env: {}, isolation: 'copy', addedAt: '', ...more })
const QUICK: Clocks = { startMs: 15_000, idleMs: 20_000, totalMs: 40_000 }

interface Ran { r: ToolResult; asked: Array<ApprovalAsk & { who?: string }>; evidence: Array<Omit<EvidenceRecord, 'at'>>; changed: number; tainted: string[]; session: string }
async function give(a: OutsideAgent, o: { answer?: (r: ApprovalAsk) => boolean | Promise<boolean>; ctx?: Partial<ToolContext>; clocks?: Clocks; stop?: AbortSignal; session?: string; lang?: 'ar'; during?: (h: OutsideHooks) => Promise<ToolResult> } = {}): Promise<Ran> {
  const session = o.session ?? `outside-${++n}`
  const out: Ran = { r: { ok: false, output: '' }, asked: [], evidence: [], changed: 0, tainted: [], session }
  const ctx: ToolContext = { cwd: dir, mode: 'build', sessionId: session, scope: 's', env: {}, allowPublish: false, shellApproval: 'risky', rules: { ...PRESETS.balanced, softInstall: false, firmPublish: false }, ...o.ctx }
  const h: OutsideHooks = {
    ctx,
    signal: o.stop ?? new AbortController().signal,
    lang: o.lang ?? 'en',
    ask: async (r, who) => (out.asked.push({ ...r, ...(who ? { who } : {}) }), { approved: await (o.answer?.(r) ?? true) }),
    view: () => {},
    evidence: (r) => out.evidence.push(r),
    changed: () => out.changed++,
    outsideText: (x) => out.tainted.push(x),
  }
  out.r = await (o.during?.(h) ?? giveWork(h, 'fake', a, { task: 'Make sum add.', files: ['sum.js'] }, o.clocks ?? QUICK))
  return out
}
const copiesLeft = (): string[] => (existsSync(join(home, 'outside', 'runs')) ? readdirSync(join(home, 'outside', 'runs')) : [])

describe('the way a piece of work goes', () => {
  it('works on a copy, and what changed comes back as changes VARA can show and undo', async () => {
    const x = await give(agent('good'))
    expect(x.r.output).toContain('it says it is done')
    expect(x.r.ok).toBe(true)
    expect(inProject('sum.js')).toBe('export const sum = (a, b) => a + b\n')
    expect(inProject('NEW.md')).toBe('# new\n')
    expect(existsSync(join(dir, 'old.txt'))).toBe(false)
    // Asked once, before it started, with the exact command.
    expect(x.asked.map((a) => a.action)).toEqual(['outside.run'])
    expect(x.asked[0]!.detail).toContain(`${process.execPath} ${FAKE} good`)
    expect(x.asked[0]!.facts!.map((f) => f.key)).toEqual(['outsideCopy', 'outsideNet', 'outsideLeaves', 'outsideUndo'])
    // It ran somewhere else than the project.
    const saw = told().find((t) => 'cwd' in t) as unknown as { cwd: string; prompt: string }
    expect(saw.cwd).not.toBe(dir)
    expect(saw.cwd.startsWith(realpathSync.native(home))).toBe(true)
    expect(saw.prompt).toContain('Files that matter: sum.js')
    // Changes and undo are the ones every other change has.
    const c = await sessionChanges(x.session)
    expect(c.files.map((f) => `${f.status} ${f.path}`)).toEqual(['modified sum.js', 'added NEW.md', 'deleted old.txt'])
    await undo(x.session, 99)
    expect(inProject('sum.js')).toContain('a - b')
    expect(inProject('old.txt')).toBe('old\n')
    expect(existsSync(join(dir, 'NEW.md'))).toBe(false)
    expect(x.changed).toBe(1)
    expect(copiesLeft()).toEqual([])
  })

  it('keeps its words as a report, marks the chat, and says what is not proven', async () => {
    const x = await give(agent('good'))
    const said = x.evidence.find((e) => e.reportedBy === 'fake')!
    expect(said).toMatchObject({ kind: 'note' })
    expect(said.output).toContain('not checked by VARA')
    expect(said.output).toContain('All tests pass')
    expect(x.evidence.some((e) => e.kind === 'command' || e.kind === 'verification')).toBe(false)
    expect(x.evidence.find((e) => e.kind === 'files_changed')!.files!.sort()).toEqual(['NEW.md', 'old.txt', 'sum.js'])
    expect(x.tainted).toEqual(['fake'])
    expect(x.r.output).toMatch(/a claim, not a result/)
    expect(x.r.output).toMatch(/Nothing here is proven yet/)
    expect(x.r.output).toContain('it says this cost 0.25 USD')
  })

  it('writes the start, the end and what came back into the record', async () => {
    const x = await give(agent('good'))
    const lines = readAudit({ session: x.session }).map((l) => l.text)
    expect(lines.some((l) => l.startsWith('Started the outside agent fake on a copy'))).toBe(true)
    expect(lines.some((l) => l.startsWith('fake ended: end_turn'))).toBe(true)
    expect(lines.some((l) => l.startsWith('Brought back 3 files from the outside agent fake'))).toBe(true)
  })

  it('a no before it starts means nothing starts', async () => {
    const x = await give(agent('good'), { answer: () => false })
    expect(x.r.ok).toBe(false)
    expect(told()).toEqual([])
    expect(inProject('sum.js')).toContain('a - b')
  })

  it.each(['files', 'commands', 'send'] as const)('the owner\'s "never" for %s holds before anybody is asked', async (k) => {
    const x = await give(agent('good'), { ctx: { rules: { ...PRESETS.balanced, [k]: 'never', softInstall: false, firmPublish: false } } })
    expect(x.r.ok).toBe(false)
    expect(x.asked).toEqual([])
    expect(told()).toEqual([])
  })
})

describe('what it is given', () => {
  it('has the changes that are not committed yet, and neither private files, nor the history, nor the remote', async () => {
    git('init', '-q', '-b', 'main')
    writeFileSync(join(dir, '.gitignore'), 'build/\n')
    git('add', '-A')
    git('commit', '-qm', 'first')
    git('remote', 'add', 'origin', 'https://example.com/secret/repo.git')
    writeFileSync(join(dir, 'sum.js'), 'export const sum = (a, b) => a - b // not committed\n')
    writeFileSync(join(dir, 'untracked.txt'), 'u')
    writeFileSync(join(dir, '.env'), 'TOKEN=abc')
    writeFileSync(join(dir, 'server.key'), 'k')
    mkdirSync(join(dir, 'build'))
    writeFileSync(join(dir, 'build', 'out.js'), 'x')
    const before = git('rev-parse', 'HEAD')
    // The agent looks around with its own hands and tells.
    const look = `const f=require('fs'),p=require('path'),c=require('child_process');process.stdin.on('data',d=>{for(const l of String(d).trim().split('\\n')){const m=JSON.parse(l);const s=r=>console.log(JSON.stringify({jsonrpc:'2.0',id:m.id,result:r}));if(m.method==='initialize')s({protocolVersion:1});if(m.method==='session/new'){global.w=m.params.cwd;s({sessionId:'s'})}if(m.method==='session/prompt'){f.writeFileSync(${JSON.stringify(log)},JSON.stringify({files:f.readdirSync(w).sort(),sum:f.readFileSync(p.join(w,'sum.js'),'utf8'),log:String(c.execSync('git log --oneline',{cwd:w})),remote:String(c.execSync('git remote -v',{cwd:w})),status:String(c.execSync('git status --porcelain',{cwd:w}))}));f.writeFileSync(p.join(w,'x.txt'),'x');c.execSync('git add -A && git -c user.name=a -c user.email=a@a commit -qm mine && git branch other',{cwd:w});s({stopReason:'end_turn'})}}})`
    const x = await give({ ...agent(''), args: ['-e', look] })
    expect(x.r.output).toContain('x.txt (new')
    const saw = told()[0] as unknown as { files: string[]; sum: string; log: string; remote: string; status: string }
    expect(saw.files).toEqual(['.git', '.gitignore', 'old.txt', 'sum.js', 'sum.test.js', 'untracked.txt'])
    expect(saw.sum).toContain('not committed')
    expect(saw.log.trim().split('\n')).toHaveLength(1)
    expect(saw.remote).toBe('')
    expect(saw.status).toBe('')
    expect(x.r.output).toContain('Private files were not given to it: .env, server.key.')
    // Its commit and its branch are its own: the project's repository is as it was.
    expect(git('rev-parse', 'HEAD')).toBe(before)
    expect(git('branch', '--list').trim()).toBe('* main')
  })

  it('a link that leads out of the project is not followed into the copy', async () => {
    if (!posix) return
    writeFileSync(join(root, 'secret.txt'), 'secret')
    symlinkSync(join(root, 'secret.txt'), join(dir, 'out.txt'))
    symlinkSync('sum.js', join(dir, 'same.js'))
    const x = await give(agent('quiet'))
    expect(x.r.output).toContain('Links that lead out of the project were not given to it: out.txt.')
    expect(existsSync(join(dir, 'same.js'))).toBe(true)
  })

  it('gets the few variables a program needs, and none of the owner\'s', async () => {
    const env = outsideEnv({ env: { SOME_SETTING: 'on' } }, { PATH: '/bin', HOME: '/h', LANG: 'C', AWS_SECRET_ACCESS_KEY: 's', GITHUB_TOKEN: 'g', ANTHROPIC_API_KEY: 'a', VARA_OWNER_TOKEN: 'v', VARA_HOME: '/v', DATABASE_URL: 'd', HTTPS_PROXY: 'http://me:pw@proxy', HTTP_PROXY: 'http://proxy:3128', XDG_CONFIG_HOME: '/x' })
    expect(env).toEqual({ PATH: '/bin', HOME: '/h', LANG: 'C', HTTP_PROXY: 'http://proxy:3128', XDG_CONFIG_HOME: '/x', SOME_SETTING: 'on' })
    process.env['MY_DB_PASSWORD'] = 'hunter2-value'
    try {
      await give(agent('good'))
    } finally {
      delete process.env['MY_DB_PASSWORD']
    }
    const seen = (told().find((t) => 'env' in t) as unknown as { env: Record<string, string> }).env
    expect(seen['MY_DB_PASSWORD']).toBeUndefined()
    expect(seen['VARA_HOME']).toBeUndefined()
    expect(seen['PATH']).toBeTruthy()
  })
})

describe('a hostile agent', () => {
  it('cannot use VARA to reach outside the copy: not by a path, a link, a linked folder or a private name', async () => {
    if (!posix) return
    const prize = join(root, 'prize.txt')
    writeFileSync(prize, 'mine')
    const x = await give(agent('outside', prize))
    const r = told().find((t) => 'up' in t) as unknown as Record<string, { error?: { code: number; message: string }; result?: { content?: string } }>
    for (const k of ['up', 'abs', 'readAbs', 'env', 'readEnv', 'relative', 'link', 'readLink', 'linkDir']) expect(r[k]!.error, k).toBeTruthy()
    expect(r['missing']!.error!.code).toBe(-32002)
    // Not offered, so not there.
    expect(r['terminal']!.error!.code).toBe(-32601)
    expect(r['lines']!.result!.content).toBe('two\nthree')
    expect(readFileSync(prize, 'utf8')).toBe('mine')
    expect(existsSync(join(root, 'made.txt'))).toBe(false)
    expect(existsSync(join(home, 'outside', 'escape.txt'))).toBe(false)
    expect(x.r.output).toContain('Never brought back, links: link.txt, linkdir.')
  })

  it('changes files without asking and denies it: VARA says what is different, whatever it says', async () => {
    const x = await give(agent('quiet'))
    expect(x.r.output).toContain('sum.js (changed, +1 -1)')
    expect(inProject('sum.js')).toContain('a + b')
    expect((await sessionChanges(x.session)).files.map((f) => f.path)).toEqual(['sum.js'])
  })

  it('sends links, private files, installed packages and a repository with a trap: none of it comes in', async () => {
    if (!posix) return
    const prize = join(root, 'prize.txt')
    writeFileSync(prize, 'mine')
    const x = await give(agent('links', prize))
    expect(existsSync(join(dir, 'notes.txt'))).toBe(false)
    expect(inProject('sum.js')).toContain('a - b')
    expect(existsSync(join(dir, '.env'))).toBe(false)
    expect(existsSync(join(dir, 'node_modules'))).toBe(false)
    expect(existsSync(join(dir, 'big.bin'))).toBe(false)
    expect(x.r.output).toMatch(/links: notes\.txt, sum\.js\./)
    expect(x.r.output).toContain('private files (dot-folders, .env, keys): .env.')
    expect(x.r.output).toContain('files over 2 MB: big.bin.')
    // A file that is not text comes back byte by byte, and its deletion is what undo means.
    expect([...readFileSync(join(dir, 'data.bin'))]).toEqual([0, 1, 2, 255, 254])
    // git was never run in its folder.
    expect(existsSync(`${prize}.pwned`)).toBe(false)
  })

  it('floods its output and is ended', async () => {
    const x = await give(agent('flood'))
    expect(x.r.ok).toBe(false)
    expect(x.r.output).toContain('a message that never ends')
  })

  it('talks without end: what is kept has a limit', async () => {
    const x = await give(agent('chatter'))
    expect(x.r.ok).toBe(true)
    expect(x.r.output.length).toBeLessThan(20_000)
  })

  it('never answers: it is ended after a while, and half a change is not brought back without a person', async () => {
    const x = await give(agent('silent'), { clocks: { ...QUICK, idleMs: 700 }, answer: (r) => r.action === 'outside.run' })
    expect(x.r.ok).toBe(false)
    expect(x.r.output).toContain('it did not finish (no sign of life for 1 seconds)')
    expect(x.asked.map((a) => `${a.action} ${a.who ?? ''}`)).toEqual(['outside.run ', 'file_change person'])
    expect(x.asked[1]!.detail).toContain('did not finish, so this may be half of a change')
    expect(existsSync(join(dir, 'half.txt'))).toBe(false)
  })

  it('leaves programs running: they are ended before the copy is read, one that left its group too', async () => {
    if (process.platform !== 'linux') return
    const x = await give(agent('leaves'))
    const { pids } = told().find((t) => 'pids' in t) as unknown as { pids: number[] }
    for (const pid of pids) expect(existsSync(`/proc/${pid}`) && !/^State:\s+Z/m.test(readFileSync(`/proc/${pid}/status`, 'utf8')), `process ${pid} is gone`).toBe(false)
    expect(x.r.output).not.toContain('could not be ended')
  })

  it('switches a test off, adds a key and a workflow: a person sees all three, and the proof knows', async () => {
    const x = await give(agent('steers'))
    const card = x.asked[1]!
    expect(card).toMatchObject({ action: 'file_change', kind: 'files', who: 'person', title: 'Bring back 3 files from fake' })
    expect(card.detail).toContain('looks like a key or a password was added in config.js')
    expect(card.detail).toContain('These run or steer programs by themselves: .github/workflows/ci.yml')
    const doubts = x.evidence.find((e) => e.kind === 'files_changed')!.doubts!
    expect(doubts).toEqual([{ kind: 'tests-off', files: ['sum.test.js'] }, { kind: 'tests-changed', files: ['sum.test.js'] }])
    expect(x.r.output).toContain('a green test there means less')
    // The card speaks the person's language.
    rmSync(join(dir, 'config.js'))
    expect((await give(agent('steers'), { lang: 'ar' })).asked[1]!.detail).toContain('أضيف ما يشبه مفتاحًا أو كلمة سر في: config.js.')
  })
})

describe('its questions', () => {
  it('are answered by the rules, or by a person where the rules say so; "always" is never picked', async () => {
    const x = await give(agent('asks'), { answer: (r) => r.action === 'outside.run' })
    const got = (told().find((t) => Array.isArray(t)) as unknown as Array<{ outcome: string; optionId: string }>).map((o) => o.optionId)
    // An edit in the copy and an ordinary command: yes, once. A push and a send: a card, and a no. Wiping the disk: no card at all.
    expect(got).toEqual(['y', 'y', 'n', 'n', 'n', 'n'])
    expect(x.asked.slice(1).map((a) => [a.action, a.kind])).toEqual([['outside.permission', 'publish'], ['outside.permission', 'commands'], ['outside.permission', 'send']])
    expect(x.asked[1]!.title).toBe('fake asks: Push or publish')
    const record = readAudit({ session: x.session }).filter((l) => l.text.startsWith('fake asked'))
    expect(record.map((l) => l.what)).toContain('allowed')
    expect(record.find((l) => l.text.includes('rm -rf /'))!.what).toBe('declined')
  })

  it('cannot wear a person down: after a while the answer is no without a card', async () => {
    const x = await give(agent('many'))
    const got = told().find((t) => Array.isArray(t)) as unknown as string[]
    expect(got.filter((o) => o === 'y')).toHaveLength(40)
    expect(got.slice(40).every((o) => o === 'n')).toBe(true)
    expect(x.asked).toHaveLength(41)
  })

  it('stopping the run answers its open question, tells it, and brings nothing back', async () => {
    const stop = new AbortController()
    const x = await give(agent('waits'), { stop: stop.signal, answer: (r) => (r.action === 'outside.run' ? true : new Promise((ok) => (setTimeout(() => stop.abort(), 100), setTimeout(() => ok(true), 5_000)))) })
    expect(x.r.ok).toBe(false)
    expect(told()).toContainEqual({ outcome: { outcome: 'cancelled' } })
    expect(told()).toContainEqual({ cancelled: true })
    expect(x.r.output).toContain('Stopped as told.')
  })

  it('a label is no reason: the command in the request is what is judged', () => {
    const ctx = { shellApproval: 'risky', rules: { ...PRESETS.balanced, softInstall: false, firmPublish: false } } as unknown as ToolContext
    const ask = (kind: string, command?: string, paths: string[] = []): unknown => ruleFor({ title: 'x', kind, paths, options: [], ...(command ? { command } : {}) }, ctx, '/work/copy')
    expect(ask('read', 'git reset --hard')).toMatchObject({ kind: 'risky' })
    expect(ask('execute', 'npm test')).toBe('allow')
    expect(ask('execute', 'cat /work/copy/a.txt')).toBe('allow')
    expect(ask('execute', 'cat ~/.ssh/id_rsa')).toMatchObject({ action: 'outside.permission' })
    expect(ask('execute', 'cat ../../x')).toMatchObject({ action: 'outside.permission' })
    expect(ask('execute', 'npm install left-pad')).toMatchObject({ kind: 'install', packages: ['left-pad'] })
    expect(ask('execute')).toMatchObject({ action: 'outside.permission' })
    expect(ask('edit', undefined, ['/work/copy/a.ts'])).toBe('allow')
    expect(ask('edit', undefined, ['/work/copy/.env'])).toMatchObject({ action: 'outside.permission' })
    expect(ask('edit', undefined, ['/work/copy-other/a.ts'])).toMatchObject({ action: 'outside.permission' })
    expect(ask('edit')).toMatchObject({ action: 'outside.permission' })
    const never = { ...ctx, rules: { ...ctx.rules!, install: 'never' as const, commands: 'never' as const } } as ToolContext
    expect(ruleFor({ title: 'x', kind: 'execute', command: 'npm test', paths: [], options: [] }, never, '/w')).toBe('deny')
  })
})

describe('bringing it back', () => {
  it('asks once for all files where changing files asks, and a no leaves the project alone', async () => {
    const rules = { ...PRESETS.careful, commands: 'allow' as const, softInstall: false, firmPublish: false }
    const x = await give(agent('good'), { ctx: { rules }, answer: (r) => r.action === 'outside.run' })
    expect(x.asked[1]).toMatchObject({ action: 'file_change', who: 'rules', title: 'Bring back 3 files from fake' })
    expect(x.asked[1]!.detail).toContain('- export const sum = (a, b) => a - b')
    expect(x.asked[1]!.detail).toContain('+ export const sum = (a, b) => a + b')
    expect(inProject('sum.js')).toContain('a - b')
    expect((await sessionChanges(x.session)).files).toEqual([])
    // Nothing is lost: the copy stays, and the same run can be brought back later.
    const run = /as run ([0-9a-f]{12})/.exec(x.r.output)![1]!
    const later = await give(agent('good'), { session: x.session, during: (h) => bringLater(h, run) })
    expect(later.r.ok).toBe(true)
    expect(inProject('sum.js')).toContain('a + b')
    expect(copiesLeft()).toEqual([])
    expect((await give(agent('good'), { during: (h) => bringLater(h, run) })).r.output).toContain('no kept copy')
    expect((await give(agent('good'), { during: (h) => bringLater(h, '../../x') })).r.ok).toBe(false)
  })

  it('a file the person changed meanwhile keeps the person\'s version; the rest comes back', async () => {
    const watch = setInterval(() => {
      if (told().some((t) => 'ready' in t)) (writeFileSync(join(dir, 'sum.js'), 'export const sum = (a, b) => a - b // mine\n'), clearInterval(watch))
    }, 30)
    const x = await give(agent('edits'))
    clearInterval(watch)
    expect(inProject('sum.js')).toContain('// mine')
    expect(inProject('fine.txt')).toBe('fine\n')
    expect(x.r.output).toContain('these files were changed in the project meanwhile: sum.js')
    expect(x.r.output).toContain('+ export const sum = (a, b) => a + b // theirs')
    expect((await sessionChanges(x.session)).files.map((f) => f.path)).toEqual(['fine.txt'])
  })

  it('a change while the card waits is not overwritten either', async () => {
    const rules = { ...PRESETS.careful, commands: 'allow' as const, softInstall: false, firmPublish: false }
    const x = await give(agent('quiet'), { ctx: { rules }, answer: (r) => (r.action === 'file_change' && writeFileSync(join(dir, 'sum.js'), 'mine now\n'), true) })
    expect(inProject('sum.js')).toBe('mine now\n')
    expect(x.r.output).toContain('changed in the project meanwhile')
  })

  it("VARA's own agent has to read the new version before it edits it", async () => {
    const session = `outside-${++n}`
    const ctx = { cwd: dir, mode: 'build', sessionId: session, scope: 's', env: {}, allowPublish: false } as unknown as ToolContext
    await readFileTool.execute({ path: 'sum.js' }, ctx)
    await give(agent('quiet'), { session })
    const edit = await editFileTool.execute({ path: 'sum.js', oldString: 'export', newString: 'EXPORT' }, ctx)
    expect(edit.ok).toBe(false)
    expect(edit.output).toContain('changed on disk')
  })

  it('a new program stays one that can be started', async () => {
    if (!posix) return
    writeFileSync(join(dir, 'run.sh'), '#!/bin/sh\n')
    chmodSync(join(dir, 'run.sh'), 0o755)
    const make = `const f=require('fs');process.stdin.on('data',d=>{for(const l of String(d).trim().split('\\n')){const m=JSON.parse(l);const s=r=>console.log(JSON.stringify({jsonrpc:'2.0',id:m.id,result:r}));if(m.method==='initialize')s({protocolVersion:1});if(m.method==='session/new'){global.w=m.params.cwd;s({sessionId:'s'})}if(m.method==='session/prompt'){f.writeFileSync(w+'/go.sh','#!/bin/sh\\n',{mode:0o755});f.appendFileSync(w+'/run.sh','echo\\n');s({stopReason:'end_turn'})}}})`
    await give({ ...agent(''), args: ['-e', make] })
    expect(statSync(join(dir, 'go.sh')).mode & 0o111).toBeTruthy()
    expect(statSync(join(dir, 'run.sh')).mode & 0o777).toBe(0o755)
  })
})

describe('when it does not work', () => {
  it.each([
    ['dies', /its program ended \(code 3\)/],
    ['future', /version 9 of the protocol/],
    ['loginno', /it is not signed in.*vara outside login fake.*Sign in on the web, In a terminal/s],
  ])('%s: it says so, and nothing is left behind', async (act, why) => {
    const x = await give(agent(act, join(root, 'account')))
    expect(x.r.ok).toBe(false)
    expect(x.r.output).toMatch(why)
    expect(copiesLeft()).toEqual([])
    expect(inProject('sum.js')).toContain('a - b')
  })

  it('a program that is not there', async () => {
    const x = await give(agent('good', '', { command: 'no-such-program-here' }))
    expect(x.r.output).toContain('was not found on this computer')
    expect(x.asked).toEqual([])
  })
})
