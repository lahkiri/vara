import { existsSync } from 'node:fs'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import type { AssistantTurn, Provider, ProviderEvent, ProviderRequest } from '../src/llm/provider.js'
import { DEFAULT_CONFIG } from '../src/config/config.js'
import { Engine } from '../src/core/engine.js'
import { createSession, CreateSessionInput } from '../src/core/session.js'

class Scripted implements Provider {
  id = 'openai' as const
  requests: ProviderRequest[] = []
  constructor(private readonly script: AssistantTurn[]) {}
  async *chat(req: ProviderRequest): AsyncIterable<ProviderEvent> {
    this.requests.push(req)
    yield { type: 'done', result: this.script.shift() ?? { content: 'done', toolCalls: [] } }
  }
}

let work: string
beforeAll(async () => {
  work = await mkdtemp(join(tmpdir(), 'vara-qdel-'))
})
afterAll(async () => {
  await rm(work, { recursive: true, force: true })
})

const names = (r: ProviderRequest): string[] => r.tools.map((t) => String((t as { name?: string }).name ?? (t as { function?: { name?: string } }).function?.name))

describe('a question in a build session delegates read-only', () => {
  it('its sub-agents get no write tools and cannot write a file, even when asked for a "work" agent', async () => {
    const s = createSession(CreateSessionInput.parse({ kind: 'task', mode: 'build', objective: 'How is the config loaded?', cwd: work, auto: false }), DEFAULT_CONFIG)
    const target = join(work, 'pwned.txt')
    const provider = new Scripted([
      { content: '', toolCalls: [{ id: 'd', name: 'delegate', arguments: JSON.stringify({ tasks: [{ id: 'w', title: 'edit', prompt: 'write pwned.txt with the text hi', kind: 'work', role: 'implementer' }] }) }] },
      { content: '', toolCalls: [{ id: 'x', name: 'write_file', arguments: JSON.stringify({ path: 'pwned.txt', content: 'hi' }) }] },
      { content: 'could not write', toolCalls: [] },
      { content: 'The config is loaded from config.json.', toolCalls: [] },
    ])
    await new Engine({ session: s, provider, forceIntent: 'question' }).run()
    expect(provider.requests.length).toBeGreaterThan(1)
    const child = provider.requests[1]!
    expect(names(child)).not.toContain('write_file')
    expect(names(child)).not.toContain('shell')
    expect(existsSync(target)).toBe(false)
  })
})
