import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { DEFAULT_CONFIG } from '../src/config/config.js'
import { messageTokens } from '../src/core/context.js'
import { Engine } from '../src/core/engine.js'
import { createSession, CreateSessionInput } from '../src/core/session.js'
import { anthropicProvider } from '../src/llm/anthropic.js'
import { openaiProvider } from '../src/llm/openai.js'
import type { AssistantTurn, ModelMessage, Provider, ProviderEvent, ProviderRequest } from '../src/llm/provider.js'

/**
 * Models behind OpenAI-compatible servers that think (DeepSeek, Kimi, GLM, Qwen, everything on OpenRouter) need their
 * thinking back with the conversation. VARA threw it away: the model started from nothing at every step.
 */
type Body = { messages: Array<Record<string, unknown>>; max_tokens?: number }
const bodies: Body[] = []
const delta = (d: unknown, finish?: string): unknown => ({ choices: [{ delta: d, ...(finish ? { finish_reason: finish } : {}) }] })
const answers = (...list: Array<unknown[] | { status: number; text: string }>): void => {
  bodies.length = 0
  vi.stubGlobal('fetch', vi.fn(async (_u: string, init: { body: string }) => {
    bodies.push(JSON.parse(init.body) as Body)
    const a = list.shift() ?? [delta({ content: 'ok' })]
    return Array.isArray(a) ? new Response([...a.map((c) => `data: ${JSON.stringify(c)}\n\n`), 'data: [DONE]\n\n'].join(''), { status: 200 }) : new Response(a.text, { status: a.status })
  }))
}
const make = (): Provider => openaiProvider({ id: 'openai', baseUrl: 'https://llm.example/v1', apiKey: 'k', model: 'm' })
const say = async (p: Provider, messages: ModelMessage[] = [], model = 'm'): Promise<AssistantTurn> => {
  for await (const e of p.chat({ system: 's', messages, tools: [], model })) if (e.type === 'done') return e.result
  throw new Error('no answer')
}
const CALL = { tool_calls: [{ index: 0, id: 'c1', function: { name: 'read_file', arguments: '{"path":"a"}' } }] }
const again = (t: AssistantTurn): ModelMessage[] => [{ role: 'user', content: 'go' }, { role: 'assistant', content: t.content, toolCalls: t.toolCalls, ...(t.reasoning ? { reasoning: t.reasoning } : {}) }, { role: 'tool', content: 'A', toolCallId: 'c1' }]
afterEach(() => vi.unstubAllGlobals())

describe('the thinking of a model goes back to it', () => {
  it('in the field it came in', async () => {
    answers([delta({ reasoning_content: 'first look ' }), delta({ reasoning_content: 'at a' }), delta(CALL)], [delta({ content: 'done' })])
    const p = make()
    await say(p, again(await say(p)))
    expect(bodies[1]!.messages[2]).toMatchObject({ role: 'assistant', reasoning_content: 'first look at a' })
    answers([delta({ reasoning: 'hm' }), delta(CALL)])
    await say(p, again(await say(p)))
    expect(bodies[1]!.messages[2]).toMatchObject({ reasoning: 'hm' })
    expect(bodies[1]!.messages[2]).not.toHaveProperty('reasoning_content')
  })
  it('OpenRouter: signed or encrypted pieces go back as whole blocks', async () => {
    answers([delta({ reasoning: 'a', reasoning_details: [{ type: 'reasoning.text', index: 0, text: 'a' }] }), delta({ reasoning: 'b', reasoning_details: [{ type: 'reasoning.text', index: 0, text: 'b', signature: 'S' }] }), delta({ reasoning_details: [{ type: 'reasoning.encrypted', index: 1, data: 'X' }] }), delta(CALL)])
    const p = make()
    await say(p, again(await say(p)))
    expect(bodies[1]!.messages[2]!['reasoning_details']).toEqual([{ type: 'reasoning.text', index: 0, text: 'ab', signature: 'S' }, { type: 'reasoning.encrypted', index: 1, data: 'X' }])
  })
  it('never to another model, and never to Claude', async () => {
    answers([delta({ reasoning_content: 'mine' }), delta(CALL)])
    const p = make()
    const turn = await say(p)
    await say(p, again(turn), 'another')
    expect(JSON.stringify(bodies[1])).not.toContain('mine')
    answers({ status: 401, text: '{}' })
    for await (const e of anthropicProvider({ id: 'anthropic', baseUrl: 'https://a.example', apiKey: 'k', model: 'claude-sonnet-5-5' }).chat({ system: 's', messages: again(turn), tools: [], model: 'claude-sonnet-5-5' })) void e
    expect(bodies.length).toBeGreaterThan(0)
    expect(JSON.stringify(bodies[0])).not.toMatch(/mine|open_thinking/)
  })
  it('a server that knows no such field gets the request without it, from then on', async () => {
    answers([delta({ reasoning_content: 'x' }), delta(CALL)], { status: 400, text: '{"error":{"message":"property reasoning_content is unsupported"}}' })
    const p = make()
    const turn = await say(p)
    expect((await say(p, again(turn))).content).toBe('ok')
    await say(p, again(turn))
    expect(bodies.map((b) => JSON.stringify(b).includes('reasoning_content'))).toEqual([false, true, false, false])
  })
  it('a server that insists on it also gets it for answers from before', async () => {
    answers({ status: 400, text: '{"error":{"message":"The reasoning_content in the thinking mode must be passed back to the API."}}' })
    expect((await say(make(), again({ content: '', toolCalls: [{ id: 'c1', name: 'read_file', arguments: '{}' }] }))).content).toBe('ok')
    expect(bodies[1]!.messages[2]).toHaveProperty('reasoning_content')
  })
})

describe('an answer that did not fit', () => {
  it('gets more room next time, and the usual room where the server refuses that', async () => {
    answers([delta({ reasoning_content: 'long' }, 'length')], [delta({ content: 'a' })], { status: 400, text: 'max_tokens is too large' })
    const p = make()
    expect((await say(p)).cut).toBe(true)
    await say(p)
    await say(p)
    expect(bodies.map((b) => b.max_tokens)).toEqual([8192, 32768, 32768, 8192])
  })
})

it('reads the discount DeepSeek reports in a field of its own', async () => {
  answers([delta({ content: 'a' }), { choices: [], usage: { prompt_tokens: 100, completion_tokens: 5, prompt_cache_hit_tokens: 90, prompt_cache_miss_tokens: 10 } }])
  for await (const e of make().chat({ system: 's', messages: [], tools: [], model: 'm' })) if (e.type === 'done') expect(e.usage).toMatchObject({ inputTokens: 10, cachedInputTokens: 90 })
  expect.assertions(1)
})

describe('in a session', () => {
  it('thinking is kept, counted, and old thinking keeps only its end', async () => {
    const seen: ProviderRequest[] = []
    const long = 'T'.repeat(40_000)
    const p: Provider = {
      id: 'openai',
      async *chat(req: ProviderRequest): AsyncIterable<ProviderEvent> {
        seen.push(structuredClone({ ...req, signal: undefined }))
        const n = seen.length
        yield { type: 'done', result: { content: '', toolCalls: [{ id: `c${n}`, name: n < 30 ? 'list_dir' : 'ask_user', arguments: n < 30 ? '{"path":"."}' : '{"question":"ok?"}' }], reasoning: [{ type: 'open_thinking', model: req.model, field: 'reasoning_content', text: `${long} end ${n}` }] } }
      },
    }
    const s = createSession(CreateSessionInput.parse({ objective: 'Read everything here and fix the bug', cwd: mkdtempSync(join(tmpdir(), 'vara-think-')), auto: true, model: 'm' }), DEFAULT_CONFIG)
    await new Engine({ session: s, provider: p }).run()
    const texts = (r: ProviderRequest): string[] => r.messages.filter((m) => m.role === 'assistant').map((m) => (m.reasoning?.[0] as { text: string } | undefined)?.text ?? '')
    expect(texts(seen[1]!)[0]).toBe(`${long} end 1`)
    const last = texts(seen.at(-1)!)
    expect(last.length).toBeGreaterThan(8)
    expect(last.every((t) => t.length > 0)).toBe(true)
    expect(last[0]!.length).toBeLessThan(1_000)
    expect(last[0]).toMatch(/end 1$/)
    expect(last.at(-1)!.length).toBeGreaterThan(40_000)
    expect(messageTokens({ content: '', reasoning: [{ type: 'open_thinking', text: 'x'.repeat(400) }] })).toBe(100)
  })
})
