import { readFile, mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { DEFAULT_CONFIG } from '../src/config/config.js'
import { sessionEventsFile, sessionStateFile } from '../src/config/paths.js'
import { createSession, CreateSessionInput } from '../src/core/session.js'
import { appendEvent, loadSession, saveSession } from '../src/core/store.js'
import { registerSecret } from '../src/security/redact.js'

let home: string
const oldHome = process.env.VARA_HOME
beforeAll(async () => {
  home = await mkdtemp(join(tmpdir(), 'vara-redisk-'))
  process.env.VARA_HOME = home
})
afterAll(async () => {
  if (oldHome === undefined) delete process.env.VARA_HOME
  else process.env.VARA_HOME = oldHome
  await rm(home, { recursive: true, force: true })
})

const VAULT = 'vault-value-7f3a9c2e'
const PASTED = 'sk-ant-api03-AAAAAAAAAAAAAAAAAAAAAAAAAAAA'

// Audit 2026-12-19 (spec §3.3, §8 item 3): the model's text and tool arguments were stored unscrubbed in state.json.
describe('secrets never reach the disk', () => {
  it('state.json holds no secret from the user, the model or tool arguments; the live session is unchanged', async () => {
    registerSecret(VAULT, 'DEPLOY_TOKEN')
    const s = createSession(CreateSessionInput.parse({ kind: 'task', mode: 'build', objective: `deploy with ${PASTED}`, cwd: home, auto: false }), DEFAULT_CONFIG)
    s.transcript.push(
      { role: 'user', content: `my key is ${PASTED}`, at: new Date().toISOString() },
      {
        role: 'assistant',
        content: `I will use ${VAULT} now`,
        toolCalls: [{ id: 't1', name: 'shell', arguments: JSON.stringify({ command: `curl -H "x-key: ${VAULT}" https://example.test` }) }],
        reasoning: [{ type: 'thinking', thinking: `the token is ${VAULT}`, signature: 'sig1' }, { type: 'thinking', thinking: 'plan the deploy', signature: 'sig2' }],
        at: new Date().toISOString(),
      } as never,
      { role: 'user', content: 'data:image/png;base64,AKIAABCDEFGHIJKLMNOP', at: new Date().toISOString() },
    )
    await saveSession(s)
    const raw = await readFile(sessionStateFile(s.id), 'utf8')
    expect(raw).not.toContain(VAULT)
    expect(raw).not.toContain(PASTED)
    expect(raw).toContain('⟦DEPLOY_TOKEN⟧')
    // A signed reasoning block holding a secret is dropped (it cannot be edited); a clean one is kept as it was.
    expect(raw).not.toContain('sig1')
    expect(raw).toContain('sig2')
    // Inline images are left alone.
    expect(raw).toContain('data:image/png;base64,AKIAABCDEFGHIJKLMNOP')
    // The run in progress still has what it was given.
    expect(s.transcript.find((m) => m.role === 'assistant')!.content).toContain(VAULT)
    const back = (await loadSession(s.id))!
    expect(back.transcript.find((m) => m.role === 'assistant')!.toolCalls![0]!.arguments).toContain('⟦DEPLOY_TOKEN⟧')
  })

  it('events.jsonl is scrubbed too', async () => {
    const s = createSession(CreateSessionInput.parse({ kind: 'task', mode: 'build', objective: 'x', cwd: home, auto: false }), DEFAULT_CONFIG)
    await appendEvent(s.id, { type: 'error', message: `failed with ${PASTED} and ${VAULT}` })
    const raw = await readFile(sessionEventsFile(s.id), 'utf8')
    expect(raw).not.toContain(PASTED)
    expect(raw).not.toContain(VAULT)
  })
})
