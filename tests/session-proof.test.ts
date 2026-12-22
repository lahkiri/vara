import { execFileSync } from 'node:child_process'
import { existsSync } from 'node:fs'
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import type { AssistantTurn, Provider, ProviderEvent } from '../src/llm/provider.js'
import { DEFAULT_CONFIG, type VaraConfig } from '../src/config/config.js'
import { gitBranch } from '../src/core/git-branch.js'
import { diffLines } from '../src/core/line-diff.js'
import { pointText, proofOf, wholeObjective, withPoints } from '../src/core/proof.js'
import { McpHub } from '../src/mcp/hub.js'
import { AccessStore, presetGrant, type Principal } from '../src/server/access.js'
import { VaraHost } from '../src/server/host.js'
import type { Session, TranscriptMessage } from '../src/core/types.js'

describe('line diff', () => {
  const apply = (before: string, after: string): void => {
    const d = diffLines(before, after, 100_000)
    const lines = d.hunks.flatMap((h) => h.lines)
    const strip = (s: string): string => s.replace(/\n$/, '')
    if (d.adds || d.dels) {
      expect(lines.filter((l) => l.t !== '+').map((l) => l.s).join('\n')).toBe(strip(before))
      expect(lines.filter((l) => l.t !== '-').map((l) => l.s).join('\n')).toBe(strip(after))
      for (const l of lines) {
        if (l.a !== undefined) expect(before.split('\n')[l.a - 1]).toBe(l.s)
        if (l.b !== undefined) expect(after.split('\n')[l.b - 1]).toBe(l.s)
      }
    }
  }

  it('finds the smallest change and numbers both sides', () => {
    const d = diffLines('a\nb\nc\nd\n', 'a\nB\nc\nd\ne\n')
    expect([d.adds, d.dels]).toEqual([2, 1])
    expect(d.hunks).toHaveLength(1)
    expect(d.hunks[0]!.lines.map((l) => l.t + l.s)).toEqual([' a', '-b', '+B', ' c', ' d', '+e'])
  })

  it('hides unchanged stretches and says how long they are', () => {
    const base = Array.from({ length: 40 }, (_, i) => `line ${i}`)
    const next = [...base]
    next[5] = 'first'
    next[30] = 'second'
    const d = diffLines(base.join('\n'), next.join('\n'))
    expect(d.hunks.map((h) => h.skipped)).toEqual([2, 18])
    expect(d.tail).toBe(6)
  })

  it('rebuilds both files from the diff, for many random pairs', () => {
    let seed = 7
    const rnd = (n: number): number => ((seed = (seed * 1103515245 + 12345) & 0x7fffffff), seed % n)
    for (let k = 0; k < 200; k++) {
      const mk = (): string => Array.from({ length: rnd(14) }, () => 'abcd'[rnd(4)]).join('\n') + '\n'
      apply(mk(), mk())
    }
    expect(diffLines('same\n', 'same\n')).toMatchObject({ adds: 0, dels: 0, hunks: [] })
  })

  it('falls back to "all of it" for huge rewrites instead of hanging', () => {
    const a = Array.from({ length: 9000 }, (_, i) => `old ${i}`).join('\n')
    const b = Array.from({ length: 9000 }, (_, i) => `new ${i}`).join('\n')
    const t = Date.now()
    const d = diffLines(a, b)
    expect(d.coarse).toBe(true)
    expect([d.adds, d.dels]).toEqual([9000, 9000])
    expect(Date.now() - t).toBeLessThan(3000)
  })
})

const at = (n: number): string => new Date(Date.UTC(2026, 11, 22, 10, 0, n)).toISOString()
function transcript(steps: Array<{ name: string; args: unknown; ok: boolean }>): TranscriptMessage[] {
  return steps.flatMap((s, i) => [
    { role: 'assistant', content: '', at: at(i * 2), toolCalls: [{ id: `c${i}`, name: s.name, arguments: JSON.stringify(s.args) }] },
    { role: 'tool', content: s.ok ? '[OK] x' : '[FAIL] x', at: at(i * 2 + 1), toolCallId: `c${i}`, toolName: s.name },
  ]) as TranscriptMessage[]
}
const sh = (command: string, ok: boolean) => ({ name: 'shell', args: { command }, ok })
const edit = { name: 'edit_file', args: { path: 'a.ts' }, ok: true }
const proof = (steps: Parameters<typeof transcript>[0], claim: Partial<NonNullable<Session['completionClaim']>>, reqs = ['one'], state: Session['state'] = 'completed') =>
  proofOf({ state, transcript: transcript(steps), evidence: [], activeRequirements: reqs, completionClaim: { summary: 's', verificationPlan: 'v', verifiedRequirements: reqs.map((_, i) => String(i + 1)), at: at(99), checkedBy: null, ...claim } })

describe('what counts as proven', () => {
  it('a command that failed before the fix and passes after it', () => {
    const p = proof([sh('npm test', false), edit, sh('npm  test', true)], { proof: [{ requirement: '1', files: ['a.ts:2'], check: 'npm test' }] })
    expect(p).toMatchObject({ proven: 1, total: 1 })
    expect(p.points[0]).toMatchObject({ proven: true, files: ['a.ts:2'], check: { state: 'passed', failedBefore: true } })
  })

  it('never a command VARA did not run, whatever the agent says', () => {
    const p = proof([edit], { proof: [{ requirement: '1', check: 'npm test' }] })
    expect(p.points[0]).toMatchObject({ proven: false, check: { state: 'not-run' } })
  })

  it('never a check from before the last change, a failed one, or the agent’s own word', () => {
    expect(proof([sh('npm test', true), edit], { proof: [{ requirement: '1', check: 'npm test' }] }).points[0]!.check!.state).toBe('before-last-change')
    expect(proof([edit, sh('npm test', false)], { proof: [{ requirement: '1', check: 'npm test' }] }).points[0]!.check!.state).toBe('failed')
    const word = proof([edit], {})
    expect(word.points[0]).toMatchObject({ proven: false, check: { state: 'reported' } })
    expect(word.proven).toBe(0)
  })

  it('nothing is proven while the session is not finished', () => {
    expect(proof([edit, sh('npm test', true)], { proof: [{ requirement: '1', check: 'npm test' }] }, ['one'], 'running').proven).toBe(0)
  })
})

describe('what must be true, in points', () => {
  const whole = wholeObjective('Fix the total')
  it('replaces the one catch-all requirement, never what the person listed', () => {
    expect(withPoints([whole], ['Tax is charged once', ' tax is  charged once ', 'A test covers it'])).toEqual(['Tax is charged once', 'A test covers it'])
    expect(withPoints(['npm test passes'], ['Tax is charged once'])).toEqual(['npm test passes', 'Tax is charged once'])
  })
  it('keeps follow-ups last and drops nothing on a second call', () => {
    const one = withPoints([whole, '[follow-up 12ab] Also fix the footer'], ['Tax is charged once'])
    expect(one).toEqual(['Tax is charged once', '[follow-up 12ab] Also fix the footer'])
    expect(withPoints(one, ['The footer is right'])).toEqual(['Tax is charged once', 'The footer is right', '[follow-up 12ab] Also fix the footer'])
    expect(withPoints(one, ['Tax is charged once'])).toEqual(one)
  })
  it('reads without the engine’s own words', () => {
    expect([whole, '[follow-up 12ab] Also fix the footer'].map(pointText)).toEqual(['Fix the total', 'Also fix the footer'])
  })
})

/** Fails the check, fixes the file, passes the check, claims it is done. */
class Fixer implements Provider {
  id = 'openai' as const
  n = 0
  async *chat(): AsyncIterable<ProviderEvent> {
    const check = 'node check.js'
    const calls: Array<[string, unknown]> = [
      ['todo', { items: [{ text: 'Fix the price', status: 'in_progress' }], mustBeTrue: ['The price is not doubled'] }],
      ['read_file', { path: 'price.js' }],
      ['shell', { command: check }],
      ['edit_file', { path: 'price.js', oldString: 'return p * 2', newString: 'return p /* once */' }],
      ['write_file', { path: 'NOTES.md', content: 'token: ghp_abcdefghijklmnopqrstuvwxyz0123456789\n' }],
      ['shell', { command: check }],
      ['complete', { summary: 'The price is no longer doubled.', verificationPlan: 'node check.js passes', verifiedRequirements: ['1'], proof: [{ requirement: '1', files: ['price.js:1'], check }], notChecked: ['Prices in other currencies'], outsideRequest: [{ what: 'Added a note', files: ['NOTES.md'] }], example: { title: 'A price of 5', before: '10', after: '5' } }],
    ]
    const c = calls[Math.min(this.n, calls.length - 1)]!
    const turn: AssistantTurn = { content: '', toolCalls: [{ id: `t${this.n++}`, name: c[0], arguments: JSON.stringify(c[1]) }] }
    yield { type: 'done', result: turn }
  }
}

let dir: string
let work: string
let host: VaraHost
let access: AccessStore
let id: string
const owner: Principal = { kind: 'owner' }
const SOURCE = 'module.exports = (p) => { return p * 2 }\n'

beforeAll(async () => {
  dir = await mkdtemp(join(tmpdir(), 'vara-pf-'))
  work = await mkdtemp(join(tmpdir(), 'vara-pfw-'))
  await writeFile(join(work, 'price.js'), SOURCE)
  await writeFile(join(work, 'check.js'), "process.exit(require('./price.js')(5) === 5 ? 0 : 1)\n")
  execFileSync('git', ['init', '-q', '-b', 'fix/price'], { cwd: work })
  const config: VaraConfig = { ...DEFAULT_CONFIG, mcp: { servers: {} } }
  access = new AccessStore(join(dir, 'a'))
  const model = new Fixer()
  host = new VaraHost({ config: () => config, provider: () => model, hub: new McpHub(), access, cwd: work })
  const made = await host.create(owner, { message: 'The price is doubled. Fix it.', kind: 'task' })
  if (!made.ok) throw new Error(made.error)
  id = made.value.id
  const end = Date.now() + 20_000
  for (;;) {
    const v = await host.get(owner, id)
    if (v.ok && ['completed', 'failed', 'waiting_user', 'paused'].includes(v.value.state)) break
    if (Date.now() > end) throw new Error('timed out')
    await new Promise((r) => setTimeout(r, 40))
  }
}, 30_000)
afterAll(async () => {
  await host.closeAll()
  await rm(dir, { recursive: true, force: true })
  await rm(work, { recursive: true, force: true })
})

describe('a real session through the host', () => {
  it('shows the proof with what ran, and what was not checked or not asked for', async () => {
    const v = await host.get(owner, id)
    if (!v.ok) throw new Error(v.error)
    expect(v.value.state).toBe('completed')
    expect(v.value.branch).toBe('fix/price')
    expect(v.value.proof).toMatchObject({
      proven: 1,
      total: 1,
      points: [{ n: 1, proven: true, files: ['price.js:1'], check: { state: 'passed', command: 'node check.js', failedBefore: true } }],
      notChecked: ['Prices in other currencies'],
      outside: [{ what: 'Added a note', files: ['NOTES.md'] }],
      example: { title: 'A price of 5', before: '10', after: '5' },
    })
    const list = await host.list(owner)
    expect(list.ok && list.value.find((s) => s.id === id)?.proof).toEqual({ proven: 1, total: 1 })
  })

  it('shows the real diff, with secrets hidden', async () => {
    const r = await host.changes(owner, id)
    if (!r.ok) throw new Error(r.error)
    expect(r.value).toMatchObject({ adds: 2, dels: 1 })
    const price = r.value.files.find((f) => f.path === 'price.js')!
    expect(price).toMatchObject({ status: 'modified', adds: 1, dels: 1 })
    expect(price.hunks[0]!.lines.map((l) => l.t)).toEqual(['-', '+'])
    expect(r.value.files.find((f) => f.path === 'NOTES.md')).toMatchObject({ status: 'added' })
    expect(JSON.stringify(r.value)).not.toContain('ghp_')
  })

  it('a guest who cannot see the session sees neither its changes nor can undo them', async () => {
    const guest: Principal = { kind: 'guest', id: 'g1', name: 'Guest', grant: presetGrant('collaborator') }
    expect(await host.changes(guest, id)).toMatchObject({ ok: false, status: 404 })
    expect(await host.undoPath(guest, id)).toMatchObject({ ok: false, status: 404 })
  })

  it('undoes one file and leaves the others, then everything', async () => {
    // The run says "completed" a moment before it has let go of the session.
    let one = await host.undoPath(owner, id, 'NOTES.md')
    for (let i = 0; i < 40 && !one.ok; i++) one = (await new Promise((r) => setTimeout(r, 50)), await host.undoPath(owner, id, 'NOTES.md'))
    expect(one.ok && one.value.failed).toEqual([])
    expect(existsSync(join(work, 'NOTES.md'))).toBe(false)
    expect(await readFile(join(work, 'price.js'), 'utf8')).toContain('/* once */')
    expect(await host.undoPath(owner, id, '../../etc/passwd')).toMatchObject({ ok: true, value: { restored: [], failed: [{ why: 'this session did not change it' }] } })
    await host.undoPath(owner, id)
    expect(await readFile(join(work, 'price.js'), 'utf8')).toBe(SOURCE)
    expect(await host.changes(owner, id)).toMatchObject({ ok: true, value: { files: [], adds: 0, dels: 0 } })
  })
})

describe('git branch', () => {
  it('reads it without running git, and says nothing outside a repository', async () => {
    expect(gitBranch(work)).toBe('fix/price')
    const plain = await mkdtemp(join(tmpdir(), 'vara-nogit-'))
    expect(gitBranch(plain)).toBeNull()
    await rm(plain, { recursive: true, force: true })
  })
})
