import { createServer, type Server } from 'node:http'
import type { AddressInfo } from 'node:net'
import { afterEach, describe, expect, it } from 'vitest'
import { argumentsForHistory, jsonBody, shortArguments } from '../src/llm/arguments.js'
import { createProvider } from '../src/llm/provider.js'

/** Half an emoji written out as JSON: what strict readers refuse. */
const HALF = /\\ud[89a-f][0-9a-f]{2}/i

describe('a tool call goes back to the provider as an object, whatever the model wrote', () => {
  it('leaves a good call exactly as it was', () => {
    const good = '{ "path": "a.ts",  "n": 1 }'
    expect(argumentsForHistory(good)).toBe(good)
  })
  it('makes an object of everything else', () => {
    for (const bad of ['', undefined, 'null', '[1,2]', '"text"', '5', 'not json', '{"a":', '```json\n{"a":1}\n```', '"{\\"a\\":1}"']) {
      const v = JSON.parse(argumentsForHistory(bad)) as unknown
      expect(v && typeof v === 'object' && !Array.isArray(v), String(bad)).toBe(true)
    }
    expect(JSON.parse(argumentsForHistory('"{\\"a\\":1}"'))).toEqual({ a: 1 })
    expect(JSON.parse(argumentsForHistory('{"path":"x","content":"cut he'))).toMatchObject({ path: 'x' })
  })
  it('never writes half an emoji', () => {
    expect(jsonBody({ messages: [{ content: 'done 😀'.slice(0, -1) }] })).not.toMatch(HALF)
    expect(argumentsForHistory('{"content":"cut \\ud83d"}')).not.toMatch(HALF)
    expect(jsonBody({ a: 'whole 😀' })).toBe('{"a":"whole 😀"}')
    // 80 characters are kept of a long text: here that is in the middle of one.
    expect(shortArguments(JSON.stringify({ path: 'a.md', content: 'x' + '😀'.repeat(400) }))).not.toMatch(HALF)
  })
  it('a shortened call keeps its fields and loses only the long text', () => {
    const v = JSON.parse(shortArguments(JSON.stringify({ path: 'index.html', content: '<p>'.repeat(5000) }))) as { path: string; content: string }
    expect(v.path).toBe('index.html')
    expect(v.content.length).toBeLessThan(200)
  })
})

describe('a chat with a badly written call in it goes on', () => {
  let server: Server | undefined
  afterEach(() => server?.close())
  /** Answers like the providers that refused it: every call's arguments must be an object, and the JSON must be strict. */
  const strict = async (): Promise<string> => {
    server = createServer((req, res) => {
      let raw = ''
      req.on('data', (d) => (raw += d))
      req.on('end', () => {
        const refuse = (why: string): void => void res.writeHead(400, { 'content-type': 'application/json' }).end(JSON.stringify({ error: { message: why } }))
        if (HALF.test(raw)) return refuse('Invalid JSON: lone leading surrogate in hex escape')
        const body = JSON.parse(raw) as { messages: Array<{ tool_calls?: Array<{ function: { arguments: string } }> }> }
        for (const m of body.messages)
          for (const c of m.tool_calls ?? []) {
            let v: unknown
            try { v = JSON.parse(c.function.arguments) } catch { v = null }
            if (!v || typeof v !== 'object' || Array.isArray(v)) return refuse('function.arguments must be a JSON object')
          }
        res.writeHead(200, { 'content-type': 'text/event-stream' })
        res.end('data: {"choices":[{"delta":{"content":"fine"}}]}\n\ndata: {"choices":[{"delta":{},"finish_reason":"stop"}]}\n\ndata: [DONE]\n\n')
      })
    })
    await new Promise<void>((r) => server!.listen(0, '127.0.0.1', r))
    return `http://127.0.0.1:${(server.address() as AddressInfo).port}/v1`
  }
  it('with a provider that checks both', async () => {
    const p = createProvider({ id: 'openai', baseUrl: await strict(), apiKey: 'k', model: 'm' })
    const events: string[] = []
    for (const bad of ['{"path":', '[]', 'null', 'x']) {
      for await (const e of p.chat({
        system: 's', model: 'm', tools: [], signal: new AbortController().signal,
        messages: [
          { role: 'user', content: 'go' },
          { role: 'assistant', content: '', toolCalls: [{ id: 'a', name: 'read_file', arguments: bad }] },
          { role: 'tool', content: 'cut in an emoji \ud83d', toolCallId: 'a' },
        ],
      } as never)) events.push(e.type === 'text' ? e.delta : e.type === 'error' ? e.message : '')
    }
    expect(events.filter(Boolean)).toEqual(['fine', 'fine', 'fine', 'fine'])
  })
})
