import { afterEach, describe, expect, it, vi } from 'vitest'
import { baselineUsd } from '../src/core/usage-meter.js'
import { anthropicThinking, anthropicThinkingPlan, claudeThinkStyle, thinkingSupport, THINKING_BINDING_BETA } from '../src/llm/capabilities.js'
import { anthropicProvider } from '../src/llm/anthropic.js'
import { computeCost } from '../src/llm/cost.js'
import { findModel } from '../src/llm/registry.js'
import { normalizeUsage } from '../src/llm/usage.js'
import type { ProviderEvent } from '../src/llm/provider.js'

const ref = (model: string) => ({ type: 'anthropic' as const, baseUrl: 'https://api.anthropic.com', model })

describe('Claude thinking styles', () => {
  it('reads the style from the model id', () => {
    expect(claudeThinkStyle('claude-sonnet-4-5')).toBe('budget')
    expect(claudeThinkStyle('claude-haiku-4-5')).toBe('budget')
    expect(claudeThinkStyle('claude-sonnet-4-20250514')).toBe('budget') // a date is not a minor version
    expect(claudeThinkStyle('claude-opus-4-1')).toBe('budget')
    expect(claudeThinkStyle('claude-opus-4-6')).toBe('opt-in')
    expect(claudeThinkStyle('claude-opus-4-8')).toBe('opt-in')
    expect(claudeThinkStyle('claude-sonnet-4-6')).toBe('opt-in')
    expect(claudeThinkStyle('claude-opus-5')).toBe('default-on')
    expect(claudeThinkStyle('claude-sonnet-5')).toBe('default-on')
    expect(claudeThinkStyle('claude-fable-5')).toBe('always-on')
    expect(claudeThinkStyle('claude-haiku-5-5')).toBe('bound')
    expect(claudeThinkStyle('claude-sonnet-5-5')).toBe('bound')
    expect(claudeThinkStyle('claude-opus-5-5')).toBe('bound')
    expect(claudeThinkStyle('claude-fable-5-2')).toBe('bound')
    expect(claudeThinkStyle('claude-3-5-haiku')).toBeNull()
    expect(claudeThinkStyle('gpt-4o')).toBeNull()
  })

  it('offers no "off" where the model cannot switch thinking off', () => {
    expect(thinkingSupport(ref('claude-haiku-5-5'))).toMatchObject({ levels: ['low', 'medium', 'high'], default: 'medium', mechanism: 'adaptive' })
    expect(thinkingSupport(ref('claude-opus-4-7'))).toMatchObject({ levels: ['off', 'low', 'medium', 'high'], default: 'off', mechanism: 'adaptive' })
    expect(thinkingSupport(ref('claude-sonnet-4-5'))?.mechanism).toBe('budget')
  })

  it('never sends a token budget to a model that rejects it', () => {
    for (const model of ['claude-haiku-5-5', 'claude-sonnet-5-5', 'claude-opus-5-5', 'claude-opus-4-7', 'claude-sonnet-5', 'claude-fable-5-2']) {
      expect(anthropicThinking(ref(model), 'high')).toBeNull()
      for (const level of [undefined, 'off', 'low', 'medium', 'high'] as const) {
        const plan = anthropicThinkingPlan(ref(model), level)
        expect(plan.thinking?.['type']).not.toBe('enabled')
        expect(plan.thinking ?? {}).not.toHaveProperty('budget_tokens')
      }
    }
  })

  it('bound models: adaptive with drop_block, the beta header, and the lowest effort when no thinking is wanted', () => {
    const chat = anthropicThinkingPlan(ref('claude-haiku-5-5'), undefined)
    expect(chat).toEqual({
      thinking: { type: 'adaptive', display: 'summarized', block_binding: { prefix_mismatch_behavior: 'drop_block' } },
      effort: 'low',
      betas: [THINKING_BINDING_BETA],
      replayReasoning: true,
      minMaxTokens: 16_000,
    })
    expect(anthropicThinkingPlan(ref('claude-haiku-5-5'), 'high').effort).toBe('high')
    // A stored "off" from an older model entry is clamped to the default, never sent as disabled.
    expect(anthropicThinkingPlan(ref('claude-sonnet-5-5'), 'off').effort).toBe('medium')
  })

  it('opt-in and default-on models: off means no thinking, in the form each model accepts', () => {
    expect(anthropicThinkingPlan(ref('claude-opus-4-7'), 'off')).toEqual({ betas: [], replayReasoning: false })
    expect(anthropicThinkingPlan(ref('claude-opus-4-7'), 'medium')).toMatchObject({ thinking: { type: 'adaptive' }, effort: 'medium', replayReasoning: true })
    expect(anthropicThinkingPlan(ref('claude-sonnet-5'), undefined)).toEqual({ thinking: { type: 'disabled' }, betas: [], replayReasoning: false })
    expect(anthropicThinkingPlan(ref('claude-sonnet-5'), 'low')).toMatchObject({ thinking: { type: 'adaptive' }, effort: 'low' })
  })

  it('budget models keep the old behaviour', () => {
    expect(anthropicThinkingPlan(ref('claude-sonnet-4-5'), 'medium')).toEqual({ thinking: { type: 'enabled', budget_tokens: 8192 }, betas: [], replayReasoning: true, minMaxTokens: 8192 + 4096 })
    expect(anthropicThinkingPlan(ref('claude-sonnet-4-5'), undefined)).toEqual({ betas: [], replayReasoning: false })
  })
})

describe('Anthropic request for Claude Haiku 5.5', () => {
  const sse = (events: unknown[]) => new Response(events.map((e) => `data: ${JSON.stringify(e)}\n\n`).join(''), { status: 200 })
  afterEach(() => vi.unstubAllGlobals())

  const capture = () => {
    const calls: Array<{ body: Record<string, any>; headers: Record<string, string> }> = []
    return {
      calls,
      respond: (events: unknown[]) =>
        vi.stubGlobal(
          'fetch',
          vi.fn(async (_u: string, init: RequestInit) => {
            calls.push({ body: JSON.parse(String(init.body)), headers: init.headers as Record<string, string> })
            return sse(events)
          }),
        ),
    }
  }

  it('sends adaptive thinking, effort and the binding beta; no sampling parameters; replays the signed block', async () => {
    const c = capture()
    c.respond([
      { type: 'message_start', message: { usage: { input_tokens: 5, cache_read_input_tokens: 100, cache_creation_input_tokens: 0 } } },
      { type: 'content_block_start', index: 0, content_block: { type: 'thinking', thinking: '' } },
      { type: 'content_block_delta', index: 0, delta: { type: 'signature_delta', signature: 'SIG' } },
      { type: 'content_block_stop', index: 0 },
      { type: 'content_block_start', index: 1, content_block: { type: 'tool_use', id: 'tu1', name: 'read_file' } },
      { type: 'content_block_delta', index: 1, delta: { type: 'input_json_delta', partial_json: '{}' } },
      { type: 'content_block_stop', index: 1 },
      { type: 'message_delta', delta: { stop_reason: 'tool_use' }, usage: { output_tokens: 3 } },
    ])
    const provider = anthropicProvider({ id: 'anthropic', baseUrl: 'https://api.anthropic.com', apiKey: 'k', model: 'claude-haiku-5-5' })
    const tools = [{ type: 'function', function: { name: 'read_file', description: 'd', parameters: { type: 'object', properties: {} } } }]
    const events: ProviderEvent[] = []
    for await (const e of provider.chat({ system: 'SYS', messages: [{ role: 'user', content: 'go' }], tools, model: 'claude-haiku-5-5', thinking: 'medium' })) events.push(e)
    const done = events.find((e) => e.type === 'done') as Extract<ProviderEvent, { type: 'done' }>
    const first = c.calls[0]!
    expect(first.body['thinking']).toEqual({ type: 'adaptive', display: 'summarized', block_binding: { prefix_mismatch_behavior: 'drop_block' } })
    expect(first.body['output_config']).toEqual({ effort: 'medium' })
    expect(first.headers['anthropic-beta']).toBe(THINKING_BINDING_BETA)
    expect(first.body['max_tokens']).toBeGreaterThanOrEqual(16_000)
    for (const k of ['temperature', 'top_p', 'top_k']) expect(first.body).not.toHaveProperty(k)
    // Thinking text is empty unless summarized: the block is kept anyway, with its signature.
    expect(done.result.reasoning).toEqual([{ type: 'thinking', thinking: '', signature: 'SIG' }])

    // A chat turn (no thinking wanted) still replays the signed block and keeps the binding.
    for await (const _ of provider.chat({
      system: 'SYS',
      messages: [
        { role: 'user', content: 'go' },
        { role: 'assistant', content: '', toolCalls: done.result.toolCalls, reasoning: done.result.reasoning },
        { role: 'tool', content: '[OK] x', toolCallId: 'tu1' },
      ],
      tools,
      model: 'claude-haiku-5-5',
    })) {
      /* drain */
    }
    const second = c.calls[1]!
    expect(second.body['messages'][1].content[0]).toEqual({ type: 'thinking', thinking: '', signature: 'SIG' })
    expect(second.body['output_config']).toEqual({ effort: 'low' })
    expect(second.headers['anthropic-beta']).toBe(THINKING_BINDING_BETA)
  })

  it('reports a refusal as an error instead of an empty answer', async () => {
    const c = capture()
    c.respond([
      { type: 'message_start', message: { usage: { input_tokens: 5 } } },
      { type: 'content_block_start', index: 0, content_block: { type: 'text', text: '' } },
      { type: 'content_block_delta', index: 0, delta: { type: 'text_delta', text: 'Part' } },
      { type: 'content_block_stop', index: 0 },
      { type: 'message_delta', delta: { stop_reason: 'refusal', stop_details: { category: 'cyber' } }, usage: { output_tokens: 1 } },
    ])
    const provider = anthropicProvider({ id: 'anthropic', baseUrl: 'https://api.anthropic.com', apiKey: 'k', model: 'claude-haiku-5-5' })
    const events: ProviderEvent[] = []
    for await (const e of provider.chat({ system: 'S', messages: [{ role: 'user', content: 'x' }], tools: [], model: 'claude-haiku-5-5' })) events.push(e)
    const last = events[events.length - 1]!
    expect(last.type).toBe('error')
    expect((last as { message: string }).message).toMatch(/refusal.*cyber/)
    expect(events.some((e) => e.type === 'done')).toBe(false)
    // A refusal is still billed: the error carries what the call consumed.
    expect((last as { usage?: unknown }).usage).toMatchObject({ inputTokens: 5, outputTokens: 1 })
  })
})

describe('Claude pricing', () => {
  it('knows the current models', () => {
    expect(findModel('claude-haiku-5-5')?.pricing).toMatchObject({ inputPer1M: 0.1, outputPer1M: 0.5, cachedInputPer1M: 0.01, cacheWritePer1M: 0.125 })
    expect(findModel('claude-sonnet-5-5')?.pricing).toMatchObject({ inputPer1M: 2, outputPer1M: 10, cachedInputPer1M: 0.1 })
    // claude-sonnet-5 is a prefix of claude-sonnet-5-5: the exact entry must win.
    expect(findModel('claude-sonnet-5')?.pricing?.cachedInputPer1M).toBe(0.2)
    expect(findModel('claude-opus-5-5')?.pricing?.inputPer1M).toBe(4)
  })

  it('switches Claude Haiku 5.5 to the long-prompt rate card above 100K prompt tokens', () => {
    const short = computeCost(normalizeUsage({ input: 10_000, cachedInput: 80_000, cacheWrite: 0, output: 1_000, source: 'provider' }), null, 'claude-haiku-5-5', 'anthropic')
    // 10K × $0.10 + 80K × $0.01 + 1K × $0.50, per million
    expect(short.totalUsd).toBeCloseTo(0.001 + 0.0008 + 0.0005, 10)
    const long = computeCost(normalizeUsage({ input: 10_000, cachedInput: 100_000, cacheWrite: 0, output: 1_000, source: 'provider' }), null, 'claude-haiku-5-5', 'anthropic')
    // 110K prompt tokens: every line at the long rates.
    expect(long.totalUsd).toBeCloseTo(0.005 + 0.005 + 0.0025, 10)
  })

  it('prices the plain-loop baseline at the long card too, past the step', () => {
    expect(baselineUsd('claude-haiku-5-5', 'anthropic', 50_000, 1_000)).toBeCloseTo(0.005 + 0.0005, 10)
    expect(baselineUsd('claude-haiku-5-5', 'anthropic', 200_000, 1_000)).toBeCloseTo(0.1 + 0.0025, 10)
  })
})
