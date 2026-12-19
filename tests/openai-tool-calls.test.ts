import { afterEach, describe, expect, it, vi } from 'vitest'
import { openaiProvider } from '../src/llm/openai.js'
import type { ProviderConfig, ProviderEvent } from '../src/llm/provider.js'

/** A fake streaming response made of `data:` frames, one per chunk. */
function sse(chunks: unknown[]): Response {
  const encoder = new TextEncoder()
  const stream = new ReadableStream<Uint8Array>({
    start(controller) {
      for (const c of chunks) controller.enqueue(encoder.encode(`data: ${JSON.stringify(c)}\n\n`))
      controller.enqueue(encoder.encode('data: [DONE]\n\n'))
      controller.close()
    },
  })
  return new Response(stream, { status: 200 })
}

const CONFIG: ProviderConfig = { id: 'openai', baseUrl: 'https://fake.example/v1', apiKey: 'sk-fake', model: 'm' }

async function toolCallsFrom(chunks: unknown[]) {
  vi.stubGlobal('fetch', vi.fn(async () => sse(chunks)))
  const events: ProviderEvent[] = []
  for await (const e of openaiProvider(CONFIG).chat({ system: 's', messages: [], tools: [], model: 'm' })) events.push(e)
  const done = events.find((e) => e.type === 'done')
  if (done?.type !== 'done') throw new Error('no done event')
  return done.result.toolCalls
}

const toolDelta = (calls: unknown[]) => ({ choices: [{ delta: { tool_calls: calls } }] })

afterEach(() => vi.unstubAllGlobals())

describe('streamed tool calls', () => {
  it('keeps parallel calls apart when they come whole, with ids and no index (Gemini)', async () => {
    const calls = await toolCallsFrom([
      toolDelta([{ id: 'call_a', type: 'function', function: { name: 'read_file', arguments: '{"path":"cart.js"}' } }]),
      toolDelta([{ id: 'call_b', type: 'function', function: { name: 'read_file', arguments: '{"path":"test.js"}' } }]),
      toolDelta([{ id: 'call_c', type: 'function', function: { name: 'shell', arguments: '{"command":"node test.js"}' } }]),
    ])
    expect(calls).toEqual([
      { id: 'call_a', name: 'read_file', arguments: '{"path":"cart.js"}' },
      { id: 'call_b', name: 'read_file', arguments: '{"path":"test.js"}' },
      { id: 'call_c', name: 'shell', arguments: '{"command":"node test.js"}' },
    ])
  })

  it('still assembles calls streamed in pieces by index (OpenAI)', async () => {
    const calls = await toolCallsFrom([
      toolDelta([{ index: 0, id: 'call_1', type: 'function', function: { name: 'read_file', arguments: '' } }]),
      toolDelta([{ index: 1, id: 'call_2', type: 'function', function: { name: 'shell', arguments: '' } }]),
      toolDelta([{ index: 0, function: { arguments: '{"path":' } }]),
      toolDelta([{ index: 1, function: { arguments: '{"command":"ls"}' } }]),
      toolDelta([{ index: 0, function: { arguments: '"a.ts"}' } }]),
    ])
    expect(calls).toEqual([
      { id: 'call_1', name: 'read_file', arguments: '{"path":"a.ts"}' },
      { id: 'call_2', name: 'shell', arguments: '{"command":"ls"}' },
    ])
  })

  it('adds a piece with neither index nor id to the call before it', async () => {
    const calls = await toolCallsFrom([
      toolDelta([{ id: 'call_x', function: { name: 'read_file', arguments: '{"path":' } }]),
      toolDelta([{ function: { arguments: '"b.ts"}' } }]),
    ])
    expect(calls).toEqual([{ id: 'call_x', name: 'read_file', arguments: '{"path":"b.ts"}' }])
  })
})
