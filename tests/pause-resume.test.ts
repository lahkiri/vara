import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import type { Provider, ProviderEvent, ProviderRequest } from '../src/llm/provider.js'
import { DEFAULT_CONFIG } from '../src/config/config.js'
import { SessionRunner } from '../src/core/runner.js'
import { createSession, CreateSessionInput } from '../src/core/session.js'

/** The first request hangs until it is aborted (the user pressed stop); later ones answer. */
class Hanging implements Provider {
  id = 'openai' as const
  calls = 0
  seen: string[] = []
  async *chat(req: ProviderRequest): AsyncIterable<ProviderEvent> {
    this.calls++
    this.seen.push(JSON.stringify(req.messages))
    if (this.calls === 1) {
      await new Promise<void>((resolve) => req.signal?.addEventListener('abort', () => resolve(), { once: true }))
      yield { type: 'error', message: 'aborted' }
      return
    }
    yield { type: 'done', result: { content: 'hello again', toolCalls: [{ id: 'q', name: 'ask_user', arguments: JSON.stringify({ question: 'anything else?' }) }] } }
  }
}

let work: string
beforeAll(async () => {
  work = await mkdtemp(join(tmpdir(), 'vara-pr-'))
})
afterAll(() => rm(work, { recursive: true, force: true }))

describe('stopping a run does not strand the session', () => {
  it('a message sent while the run is stopping starts it again, and a later message still works', async () => {
    const session = createSession(CreateSessionInput.parse({ kind: 'task', mode: 'build', objective: 'do a thing', acceptance: ['x'], cwd: work, auto: false }), DEFAULT_CONFIG)
    const provider = new Hanging()
    const runner = new SessionRunner(session, provider, undefined, () => {})
    const first = runner.start()
    await new Promise((r) => setTimeout(r, 100))
    runner.pause()
    runner.send('please continue with plan B') // arrives while the stopped run is still unwinding
    await first
    expect(runner.isRunning).toBe(false)
    expect(provider.calls).toBeGreaterThanOrEqual(2)
    expect(provider.seen.join('')).toContain('plan B')
    // and the session accepts the next message normally
    runner.send('and one more thing')
    await runner.start()
    expect(provider.seen.join('')).toContain('one more thing')
  }, 20_000)
})

/** Answers in plain text (the run ends waiting for the person); remembers every request. */
class Answers implements Provider {
  id = 'openai' as const
  seen: string[] = []
  async *chat(req: ProviderRequest): AsyncIterable<ProviderEvent> {
    this.seen.push(JSON.stringify(req.messages))
    yield { type: 'done', result: { content: 'Here you go.', toolCalls: [{ id: `q${this.seen.length}`, name: 'ask_user', arguments: JSON.stringify({ question: 'anything else?' }) }] } }
  }
}

describe('a message sent as the run ends is not left waiting', () => {
  it('the run that was ending picks it up at once (it used to sit there until the next message)', async () => {
    const session = createSession(CreateSessionInput.parse({ kind: 'task', mode: 'build', objective: 'do a thing', acceptance: ['x'], cwd: work, auto: false }), DEFAULT_CONFIG)
    const provider = new Answers()
    let sent = false
    const runner: SessionRunner = new SessionRunner(session, provider, undefined, (e) => {
      // The engine has decided to wait for the person, the runner still counts as running: the message is queued
      // into an engine that will not look at it again.
      if (e.type === 'state' && e.state === 'waiting_user' && !sent) {
        sent = true
        runner.send('one last thing: the late message')
      }
    })
    await runner.start()
    expect(sent).toBe(true)
    expect(provider.seen.join('')).toContain('the late message')
    expect(runner.isRunning).toBe(false)
  }, 20_000)
  it('and so is the next one, and the one after it: a person who answers at once every time is heard every time', async () => {
    const session = createSession(CreateSessionInput.parse({ kind: 'task', mode: 'build', objective: 'do a thing', acceptance: ['x'], cwd: work, auto: false }), DEFAULT_CONFIG)
    const provider = new Answers()
    const words = ['the first answer', 'the second answer', 'the third answer']
    let n = 0
    const runner: SessionRunner = new SessionRunner(session, provider, undefined, (e) => {
      if (e.type === 'state' && e.state === 'waiting_user' && n < words.length) runner.send(words[n++]!)
    })
    await runner.start()
    for (const w of words) expect(provider.seen.at(-1)).toContain(w)
    // Each was asked once, and it came to an end.
    expect(provider.seen).toHaveLength(4)
    expect(runner.isRunning).toBe(false)
  }, 20_000)
})
