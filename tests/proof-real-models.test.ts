import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { DEFAULT_CONFIG } from '../src/config/config.js'
import { bare, proofOf, staleChecks } from '../src/core/proof.js'
import type { AssistantTurn, Provider, ProviderEvent, ProviderRequest } from '../src/llm/provider.js'
import { McpHub } from '../src/mcp/hub.js'
import { AccessStore } from '../src/server/access.js'
import { VaraHost } from '../src/server/host.js'
import type { Session } from '../src/core/types.js'

/** A finished session: a file written, then commands with what they printed, then the claim. */
function session(runs: Array<[command: string, output: string, exitOk?: boolean]>, claim: Partial<NonNullable<Session['completionClaim']>>, points = ['The sum is right']): Session {
  const at = (n: number): string => new Date(Date.UTC(2026, 11, 22, 12, 0, n)).toISOString()
  const call = (id: string, name: string, args: unknown, out: string, ok: boolean, n: number) => [
    { role: 'assistant', content: '', at: at(n), toolCalls: [{ id, name, arguments: JSON.stringify(args) }] },
    { role: 'tool', content: `${ok ? '[OK]' : '[FAILED]'} ${out}`, at: at(n), toolCallId: id },
  ]
  return {
    state: 'completed', evidence: [], activeRequirements: points,
    transcript: [...call('w', 'write_file', { path: 'a.js', content: '1' }, 'Wrote', true, 1), ...runs.flatMap(([command, output, ok = true], i) => call(`c${i}`, 'shell', { command }, `[exit ${ok ? 0 : 1}]\n${output}`, ok, i + 2))],
    completionClaim: { summary: 'Done', verificationPlan: '', verifiedRequirements: points.map((_, i) => String(i + 1)), ...claim },
  } as unknown as Session
}
const NODE_OK = '✔ adds (0.6ms)\nℹ tests 10\nℹ pass 10\nℹ fail 0'
const NODE_BAD = '✖ adds (0.6ms)\nℹ tests 10\nℹ pass 9\nℹ fail 1'

describe('the proof, with what real models write', () => {
  it('knows a command without its folder and without how its output was shortened', () => {
    expect(bare('cd /root/work && node --test calc.test.js 2>&1 | tail -30')).toBe('node --test calc.test.js')
    expect(bare('npm test 2>&1 | grep -v ok | head -5; echo "exit $?"')).toBe('npm test')
    expect(bare('npm test && npm run build')).toBe('npm test && npm run build')
  })

  it('finds the check a model wrote as a sentence, under "1. …", without a `check`', () => {
    // As it came from a real model on a phone: the tests had run and passed, and VARA said that nothing was proven.
    const s = session([['node --test calc.test.js 2>&1 | tail -30', NODE_OK]], { proof: [{ requirement: '1. The calculator splits the bill. Proof: `node --test calc.test.js` exit 0, 10/10 pass.' }] })
    expect(proofOf(s).points[0]).toMatchObject({ proven: true, check: { state: 'passed', command: 'node --test calc.test.js' } })
  })

  it('never believes the exit code of `tail`: failed tests behind a pipe are not proof', () => {
    const claim = { proof: [{ requirement: '1', check: 'npm test 2>&1 | tail -20' }] }
    expect(proofOf(session([['npm test 2>&1 | tail -20', NODE_BAD]], claim)).points[0]).toMatchObject({ proven: false, check: { state: 'failed' } })
    expect(proofOf(session([['npm test 2>&1 | tail -20', NODE_OK]], claim)).proven).toBe(1)
    // Nothing in the output says how it went: then only the agent says so.
    expect(proofOf(session([['npm test 2>&1 | tail -20', 'some lines']], claim)).points[0]).toMatchObject({ proven: false, check: { state: 'reported' } })
    // With pipefail the exit code is the command's own again.
    expect(proofOf(session([['set -o pipefail; npm test | tail', 'some lines']], { proof: [{ requirement: '1', check: 'set -o pipefail; npm test | tail' }] })).proven).toBe(1)
  })

  it('takes nothing from words alone, and nothing that only looks around', () => {
    const say = (words: string) => ({ proof: [{ requirement: `1. ${words}` }], verificationPlan: words })
    expect(proofOf(session([], say('`npm test` passes'))).proven).toBe(0)
    expect(proofOf(session([['ls -la', 'a.js']], say('`ls -la` shows the file'))).proven).toBe(0)
    expect(proofOf(session([['npm test', NODE_BAD, false]], say('`npm test` passes'))).points[0]).toMatchObject({ proven: false, check: { state: 'failed' } })
  })

  it('does not spread one sentence over several points', () => {
    const s = session([['npm test', NODE_OK]], { verificationPlan: '`npm test` passes', proof: [{ requirement: '1. it adds: `npm test`' }] }, ['It adds', 'It looks right'])
    expect(proofOf(s).points.map((p) => p.proven)).toEqual([true, false])
  })
})

describe('checks that passed before the last change', () => {
  const stale = (command: string, check = command): string[] => {
    const s = session([[command, NODE_OK]], {})
    const last = { role: 'assistant', content: '', at: '2026-12-22T13:00:00.000Z', toolCalls: [{ id: 'z', name: 'write_file', arguments: '{"path":"page.html"}' }] }
    s.transcript.push(last as never, { role: 'tool', content: '[OK] Wrote', at: '2026-12-22T13:00:00.000Z', toolCallId: 'z' } as never)
    return staleChecks(s, { summary: 's', verificationPlan: '', verifiedRequirements: ['1'], proof: [{ requirement: '1', check }] })
  }
  it('are run again as they are, in their folder, and never anything with a second command in it', () => {
    expect(stale('cd app && npm test 2>&1 | tail -30', 'npm test')).toEqual(['cd app && npm test'])
    expect(stale('npm test')).toEqual(['npm test'])
    for (const c of ['npm test && npm publish', 'npm test; rm -rf build', 'npm test > out.txt', 'npm test $(cat x)', 'node seed.js']) expect(stale(c), c).toEqual([])
  })

  /** Writes a sum, checks it, changes a file after the check, and claims it is done. */
  const play = async (after: [path: string, content: string]) => {
    const work = await mkdtemp(join(tmpdir(), 'vara-stale-'))
    const data = await mkdtemp(join(tmpdir(), 'vara-stale-h-'))
    await writeFile(join(work, 'check.js'), "process.exit(require('./sum.js')(2, 3) === 5 ? 0 : 1)\n")
    const requests: string[] = []
    let n = 0
    const model: Provider = {
      id: 'openai',
      async *chat(req: ProviderRequest): AsyncIterable<ProviderEvent> {
        requests.push(String(req.messages.at(-1)?.content ?? '') + String(req.messages.at(-2)?.content ?? ''))
        const steps: Array<[string, unknown]> = [
          ['write_file', { path: 'sum.js', content: 'module.exports = (a, b) => a + b\n' }],
          ['shell', { command: 'node check.js 2>&1' }],
          ['write_file', { path: after[0], content: after[1] }],
          ['complete', { summary: 'The sum works now.', verificationPlan: 'node check.js', verifiedRequirements: ['1'], proof: [{ requirement: '1. it adds, `node check.js` passes' }] }],
        ]
        const s = steps[n++]
        const turn: AssistantTurn = s ? { content: '', toolCalls: [{ id: `t${n}`, name: s[0], arguments: JSON.stringify(s[1]) }] } : { content: 'I need help.', toolCalls: [{ id: `t${n}`, name: 'ask_user', arguments: '{"question":"What now?"}' }] }
        yield { type: 'done', result: turn }
      },
    }
    const host = new VaraHost({ config: () => ({ ...DEFAULT_CONFIG, mcp: { servers: {} } }), provider: () => model, hub: new McpHub(), access: new AccessStore(join(data, 'a')), cwd: work })
    try {
      const made = await host.create({ kind: 'owner' }, { message: 'Write sum.js so that it adds two numbers.', kind: 'task' })
      if (!made.ok) throw new Error(made.error)
      for (let i = 0; i < 400; i++) {
        const v = await host.get({ kind: 'owner' }, made.value.id)
        if (v.ok && ['completed', 'failed', 'waiting_user', 'paused'].includes(v.value.state)) return { state: v.value.state, proof: v.value.proof, requests }
        await new Promise((r) => setTimeout(r, 40))
      }
      throw new Error('timed out')
    } finally {
      await host.closeAll()
      await rm(work, { recursive: true, force: true })
      await rm(data, { recursive: true, force: true })
    }
  }

  it('VARA runs the check again on the final files, without another model request', async () => {
    const r = await play(['page.html', '<h1>Sum</h1>'])
    expect(r.state).toBe('completed')
    expect(r.proof).toMatchObject({ proven: 1, total: 1, points: [{ check: { state: 'passed', command: 'node check.js' } }] })
    expect(r.requests).toHaveLength(4)
  })

  it('and refuses the claim when the last change broke what had passed', async () => {
    const r = await play(['sum.js', 'module.exports = (a, b) => a - b\n'])
    expect(r.state).not.toBe('completed')
    expect(r.requests.at(-1)).toContain('files changed after it')
  })
})
