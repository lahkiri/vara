import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { DEFAULT_CONFIG } from '../src/config/config.js'
import { Engine } from '../src/core/engine.js'
import { buildSystemPrompt } from '../src/core/prompt.js'
import { proofOf, staleChecks } from '../src/core/proof.js'
import { createSession, CreateSessionInput } from '../src/core/session.js'
import type { Session } from '../src/core/types.js'
import type { AssistantTurn, Provider, ProviderEvent, ProviderRequest } from '../src/llm/provider.js'

type Did = [tool: string, args: unknown, output?: string]
function done(did: Did[], check = 'npm test'): Session {
  const at = (n: number): string => new Date(Date.UTC(2026, 11, 23, 9, 0, n)).toISOString()
  return {
    state: 'completed', evidence: [], activeRequirements: ['The total is right'],
    transcript: did.flatMap(([name, args, output = 'ok'], n) => [
      { role: 'assistant', content: '', at: at(n), toolCalls: [{ id: `c${n}`, name, arguments: JSON.stringify(args) }] },
      { role: 'tool', content: `[OK] ${output}`, at: at(n), toolCallId: `c${n}` },
    ]),
    completionClaim: { summary: 'Done', verificationPlan: check, verifiedRequirements: ['1'], proof: [{ requirement: '1', check }] },
  } as unknown as Session
}
const GREEN: Did = ['shell', { command: 'npm test' }, '[exit 0]\n Tests  5 passed (5)']

describe('what makes a green check worth less', () => {
  it('an assertion taken out of a test that was there', () => {
    const p = proofOf(done([['read_file', { path: 'tests/total.test.ts' }], ['edit_file', { path: 'tests/total.test.ts', oldString: '  expect(total(3)).toBe(9)\n  log()', newString: '  log()' }], GREEN]))
    expect(p.proven).toBe(1)
    expect(p.doubts).toEqual([{ kind: 'tests-changed', files: ['tests/total.test.ts'] }])
  })
  it('a test switched off, or a failure that is told to be ignored', () => {
    expect(proofOf(done([['edit_file', { path: 'src/a.test.ts', oldString: "it('adds'", newString: "it.skip('adds'" }], GREEN])).doubts).toEqual([{ kind: 'tests-off', files: ['src/a.test.ts'] }])
    expect(proofOf(done([['edit_file', { path: 'package.json', oldString: '"test": "vitest run"', newString: '"test": "vitest run || true"' }], GREEN])).doubts?.[0]).toMatchObject({ kind: 'tests-off' })
  })
  it('a run without a single test is no proof at all', () => {
    const p = proofOf(done([['write_file', { path: 'a.js', content: '1' }], ['shell', { command: 'node --test' }, '[exit 0]\nℹ tests 0\nℹ pass 0\nℹ fail 0']], 'node --test'))
    expect(p).toMatchObject({ proven: 0, doubts: [{ kind: 'nothing-ran', command: 'node --test' }] })
  })
  it('says nothing about honest work: a new test, more assertions, its own test rewritten', () => {
    expect(proofOf(done([['write_file', { path: 'tests/new.test.ts', content: 'expect(1).toBe(1)' }], ['edit_file', { path: 'tests/new.test.ts', oldString: 'expect(1).toBe(1)', newString: 'expect(2).toBe(2)' }], GREEN])).doubts).toBeUndefined()
    expect(proofOf(done([['read_file', { path: 'tests/a.test.ts' }], ['edit_file', { path: 'tests/a.test.ts', oldString: '  expect(a).toBe(1)', newString: '  expect(a).toBe(1)\n  expect(b).toBe(2)' }], GREEN])).doubts).toBeUndefined()
  })
  it('a page asked for with a word in it is a real check, also behind a pipe', () => {
    const c = "curl -sf http://127.0.0.1:5173/ | grep -q 'Split the bill'"
    expect(proofOf(done([['write_file', { path: 'index.html', content: 'x' }], ['shell', { command: c }, '[exit 0]']], c)).proven).toBe(1)
    const t = 'npm test | grep -q pass'
    expect(proofOf(done([['write_file', { path: 'a.js', content: 'x' }], ['shell', { command: t }, '[exit 0]']], t)).proven).toBe(0)
  })
})

describe('a claim without proof is asked for it, once', () => {
  let dir: string
  beforeAll(async () => void (dir = await mkdtemp(join(tmpdir(), 'vara-ask-'))))
  afterAll(async () => void (await rm(dir, { recursive: true, force: true })))
  const play = async (steps: Array<[string, unknown]>) => {
    const s = createSession(CreateSessionInput.parse({ objective: 'Write sum.js', cwd: dir, kind: 'task' }), DEFAULT_CONFIG)
    s.transcript.push({ role: 'user', content: 'Write sum.js', at: 't' })
    const requests: ProviderRequest[] = []
    const p: Provider = {
      id: 'openai',
      async *chat(req): AsyncIterable<ProviderEvent> {
        requests.push(structuredClone({ ...req, signal: undefined }) as ProviderRequest)
        const [name, args] = steps.shift() ?? ['ask_user', { question: 'and now?' }]
        const turn: AssistantTurn = { content: '', toolCalls: [{ id: `t${requests.length}`, name, arguments: JSON.stringify(args) }] }
        yield { type: 'done', result: turn }
      },
    }
    await new Engine({ session: s, provider: p }).run()
    return { s, requests }
  }
  const write: [string, unknown] = ['write_file', { path: 'sum.js', content: 'module.exports = (a, b) => a + b\n' }]
  const claim = (check?: string, more: object = {}): [string, unknown] => ['complete', { summary: 'The sum is written.', verificationPlan: 'looked at it', verifiedRequirements: ['1'], proof: [{ requirement: '1', ...(check ? { check } : {}) }], ...more }]

  it('names what is missing; a real check then finishes the work', async () => {
    const check = `node -e "process.exit(require('./sum.js')(2,3)===5?0:1)"`
    const r = await play([write, claim(), ['shell', { command: check }], claim(check)])
    expect(r.s.state).toBe('completed')
    expect(proofOf(r.s).proven).toBe(1)
    expect(r.requests[2]!.messages.some((m) => m.content.includes('no command in the record checks it'))).toBe(true)
  })
  it('accepts the second claim as it is: an honest "not checked" is an answer', async () => {
    const r = await play([write, claim('npm test'), claim(undefined, { notChecked: ['No runner here'] })])
    expect(r.s.state).toBe('completed')
    expect(r.requests).toHaveLength(3)
    expect(proofOf(r.s)).toMatchObject({ proven: 0, notChecked: ['No runner here'] })
  })
})

describe('the agent knows whose work it is', () => {
  it('names VARA, its home and the model as two things, in work and in talk', () => {
    const s = createSession(CreateSessionInput.parse({ objective: 'x', cwd: '/tmp/x', kind: 'task' }), DEFAULT_CONFIG)
    s.config.model = 'some/model-9'
    for (const intent of ['task', 'chat', 'question'] as const) {
      const p = buildSystemPrompt(s, { intent })
      expect(p, intent).toContain('github.com/lahkiri/vara')
      expect(p, intent).toContain('made by lahkiri')
      expect(p, intent).toContain('some/model-9')
    }
  })
})

describe('two checks in one line are two checks', () => {
  const ran = (command: string, output: string, check: string): ReturnType<typeof proofOf> => proofOf(done([['write_file', { path: 'a.ts', content: '1' }], ['shell', { command }, output]], check))
  const state = (command: string, output: string, check: string): string | undefined => ran(command, output, check).points[0]!.check?.state
  it('each piece has its own result', () => {
    const line = 'npm test 2>&1 | tail -15 && npm run lint'
    expect(state(line, '[exit 0]\n Tests  5 passed (5)', 'npm test')).toBe('passed')
    expect(state(line, '[exit 0]\n Tests  5 passed (5)', 'npm run lint')).toBe('passed')
    expect(state(line, '[exit 0]\n Tests  1 failed | 4 passed (5)', 'npm test')).toBe('failed')
    expect(state('cd app && npm run build && npm test', '[exit 0]\nok', 'npm run build')).toBe('passed')
  })
  it('an exit code the line prints is read, and only for the command before it', () => {
    const line = 'npx tsc --noEmit; echo "tsc=$?"; npx vitest run a.test.ts | tail -5'
    expect(state(line, '[exit 0]\ntsc=0\n Tests  2 passed (2)', 'npx tsc --noEmit')).toBe('passed')
    expect(state(line, '[exit 0]\ntsc=2\n Tests  2 passed (2)', 'npx tsc --noEmit')).toBe('failed')
    expect(state(line, '[exit 0]\ntsc=2\n Tests  2 passed (2)', 'npx vitest run a.test.ts')).toBe('passed')
  })
  it('what cannot be read is not called passed', () => {
    // The words "5 passed" belong to the tests, not to the linter behind its own pipe.
    expect(state('npm test | tail && npm run lint | tail', '[exit 0]\n Tests  5 passed (5)', 'npm run lint')).toBe('reported')
    expect(state('npm run lint; ls', '[exit 0]\na.ts', 'npm run lint')).toBe('reported')
    expect(state('npm run lint || echo no; npm test', '[exit 0]\nno', 'npm run lint')).toBe('not-run')
    expect(state('echo "npm test; all good"; ls', '[exit 0]\n5 passed', 'npm test')).toBe('not-run')
  })
  it('then VARA runs it itself, plainly, in the folder it ran in', () => {
    const s = done([['write_file', { path: 'a.ts', content: '1' }], ['shell', { command: 'cd app && npm test | tail && npm run lint | tail' }, '[exit 0]\n Tests  5 passed (5)']], 'npm run lint')
    expect(staleChecks(s, s.completionClaim!)).toEqual(['cd app && npm run lint'])
  })
  it('a check written into the sentence instead of its place is found, tests first', () => {
    const s = done([['write_file', { path: 'a.ts', content: '1' }], ['shell', { command: 'npm test 2>&1 | tail -15 && npm run check 2>&1 | tail -5' }, '[exit 0]\n\u2139 pass 12\n\u2139 fail 0']])
    s.completionClaim!.proof = [{ requirement: '1. The total is right. Command and result: `npm test` 12 pass, `npm run check` exit 0' }]
    expect(proofOf(s)).toMatchObject({ proven: 1, points: [{ check: { state: 'passed', command: 'npm test' } }] })
  })
  it('a line named as a whole is run again as a whole, without its pipes', () => {
    const line = 'npx tsc --noEmit | head && npx vitest run a.test.ts | tail'
    const s = done([['shell', { command: line }, '[exit 0]\n Tests  5 passed (5)'], ['write_file', { path: 'a.ts', content: '1' }]], line)
    expect(staleChecks(s, s.completionClaim!)).toEqual(['npx tsc --noEmit && npx vitest run a.test.ts'])
    s.evidence.push({ kind: 'command', command: 'npx tsc --noEmit && npx vitest run a.test.ts', ok: true, output: '', at: '2026-12-23T10:00:00.000Z' } as never)
    expect(proofOf(s).proven).toBe(1)
  })
  it('a line is not good because its last command was', () => {
    expect(state('npm test; git status', '[exit 0]\n Tests  1 failed | 4 passed (5)', 'npm test; git status')).toBe('failed')
  })
})

describe('seen to fail on the old code', () => {
  const FIX: Did = ['edit_file', { path: 'src/a.ts', oldString: '1', newString: '2' }]
  const old = '[exit 0]\n Tests  2 failed | 1 passed (3)\nDropped refs/stash@{0}'
  it('the change put away, the test run, the change brought back, in one line', () => {
    const p = proofOf(done([FIX, ['shell', { command: 'git stash push src/a.ts && npx vitest run a.test.ts; git stash pop' }, old], ['shell', { command: 'npx vitest run a.test.ts' }, '[exit 0]\n Tests  3 passed (3)']], 'npx vitest run a.test.ts'))
    expect(p.points[0]!.check).toMatchObject({ state: 'passed', failedBefore: true })
  })
  it('or step by step; and a run on the old code never proves the new one', () => {
    const steps: Did[] = [FIX, ['shell', { command: 'npx vitest run a.test.ts' }, '[exit 0]\n Tests  3 passed (3)'], ['shell', { command: 'git stash' }], ['shell', { command: 'npx vitest run a.test.ts | tail' }, old], ['shell', { command: 'git stash pop' }]]
    expect(proofOf(done(steps, 'npx vitest run a.test.ts')).points[0]!.check).toMatchObject({ state: 'passed', failedBefore: true })
    const only = [FIX, ['shell', { command: 'git stash && npx vitest run a.test.ts && git stash pop' }, '[exit 0]\n Tests  3 passed (3)']] as Did[]
    expect(proofOf(done(only, 'npx vitest run a.test.ts')).proven).toBe(0)
  })
})
