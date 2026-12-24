import { argumentsForHistory, jsonBody } from './arguments.js'
import { openThinking, type Provider, type ProviderConfig, type ProviderEvent, type ProviderRequest, type AssistantTurn, type OpenThinking } from './provider.js'
import { readSSE } from './sse.js'
import { openaiThinkingParams } from './capabilities.js'
import { normalizeUsage, emptyUsage, type NormalizedUsage } from './usage.js'
import { isRetryable, retryDelay, parseRetryAfter, sleep } from './retry.js'
import { withPatience, again } from './patience.js'

const MAX_RETRIES = 3
const BASE_DELAY_MS = 1000
const MAX_DELAY_MS = 30_000
/** Tokens for one answer, thinking included. A model that thinks past it gets more from then on. */
const NORMAL_ROOM = 8_192
const MORE_ROOM = 32_768

/** The fields that give a model its own thinking back. */
function givenBack(blocks: unknown[] | undefined, model: string): Record<string, unknown> | null {
  const t = openThinking(blocks)
  if (!t || t.model !== model) return null
  return t.details?.length ? { reasoning_details: t.details } : t.text ? { [t.field]: t.text } : null
}

/** OpenRouter streams its structured thinking in pieces: the pieces of one block become one block again. */
function joinDetails(into: Array<Record<string, unknown>>, pieces: Array<Record<string, unknown>>): void {
  for (const p of pieces) {
    const last = into.at(-1)
    if (!last || last['type'] !== p['type'] || last['index'] !== p['index']) {
      into.push({ ...p })
      continue
    }
    for (const [k, v] of Object.entries(p)) last[k] = (k === 'text' || k === 'summary' || k === 'data') && typeof v === 'string' && typeof last[k] === 'string' ? (last[k] as string) + v : (v ?? last[k])
  }
}

/**
 * OpenAI-compatible provider. Works with OpenAI, OpenRouter, DeepSeek, Groq,
 * Ollama (/v1), LM Studio, vLLM — anything speaking the /chat/completions dialect.
 *
 * Features:
 *   - Streaming with `stream_options: { include_usage: true }`
 *   - Retry with exponential backoff on 429/500/502/503
 *   - Reasoning/thinking token support (o1/o3/o4 models)
 *   - Robust SSE parsing that tolerates malformed chunks
 */
export function openaiProvider(config: ProviderConfig): Provider {
  /** What this server taught us: whether it takes thinking back, and whether answers need more room than usual. */
  let thinkingBack: 'as-sent' | 'always' | 'never' = 'as-sent'
  let room = NORMAL_ROOM
  return {
    id: 'openai',
    chat: (req: ProviderRequest): AsyncIterable<ProviderEvent> => withPatience(req, config, async function* (patience): AsyncGenerator<ProviderEvent> {
      const url = config.baseUrl.replace(/\/$/, '') + '/chat/completions'
      const modelId = (req.model || config.model).toLowerCase()

      // Reasoning models (o1, o3, o4) use developer messages instead of system
      // messages, and don't support certain parameters.
      const isReasoningModel = /\b(o1|o3|o4)(-|$)/i.test(modelId)

      const systemMessage = isReasoningModel
        ? { role: 'developer', content: req.system }
        : { role: 'system', content: req.system }

      const model = req.model || config.model
      const messages = (): unknown[] => [
          systemMessage,
          ...req.messages.map((m) => {
            const out: Record<string, unknown> = {
              role: m.role,
              content: m.role === 'assistant' && m.toolCalls?.length && !m.content ? null : (m.content ?? ''),
            }
            if (m.role === 'user' && m.images?.length) {
              out['content'] = [
                { type: 'text', text: m.content || '(see the attached images)' },
                ...m.images.map((i) => ({ type: 'image_url', image_url: { url: `data:${i.mime};base64,${i.data}` } })),
              ]
            }
            if (m.toolCalls?.length) {
              out['tool_calls'] = m.toolCalls.map((c, i) => ({
                id: c.id || `call_${i}`,
                type: 'function',
                function: { name: c.name, arguments: argumentsForHistory(c.arguments) },
              }))
            }
            if (m.role === 'tool') {
              out['tool_call_id'] = m.toolCallId || 'unknown_call'
            }
            if (m.role === 'assistant' && thinkingBack !== 'never') Object.assign(out, givenBack(m.reasoning, model) ?? (thinkingBack === 'always' ? { reasoning_content: ' ' } : {}))
            return out
          }),
      ]
      const body: Record<string, unknown> = {
        model,
        stream: true,
        stream_options: { include_usage: true },
        messages: messages(),
        ...(req.tools.length ? { tools: req.tools } : {}),
      }

      // Reasoning models don't support max_tokens — they use max_completion_tokens
      if (isReasoningModel) {
        body['max_completion_tokens'] = req.maxTokens ?? config.maxTokens ?? 16384
      } else {
        body['max_tokens'] = req.maxTokens ?? config.maxTokens ?? room
      }

      // OpenAI's own endpoint: a stable key keeps one session on one prompt cache. Other OpenAI-compatible servers may reject unknown fields, so only api.openai.com gets it.
      if (req.cacheKey && config.baseUrl.startsWith('https://api.openai.com')) body['prompt_cache_key'] = req.cacheKey

      // Thinking effort: only when the caller chose one AND this model is known to take it.
      if (req.thinking !== undefined) {
        Object.assign(body, openaiThinkingParams({ type: 'openai', baseUrl: config.baseUrl, model: modelId }, req.thinking))
      }

      // Retry loop with exponential backoff
      let response: Response | null = null
      let lastError = ''

      for (let attempt = 0; attempt <= MAX_RETRIES; attempt++) {
        patience.heard()
        try {
          response = await fetch(url, {
            method: 'POST',
            headers: {
              'content-type': 'application/json',
              ...(config.apiKey ? { authorization: `Bearer ${config.apiKey}` } : {}),
            },
            body: jsonBody(body),
            signal: patience.signal,
          })
        } catch (err) {
          if (req.signal?.aborted) {
            yield { type: 'error', message: 'Request cancelled.' }
            return
          }
          // Our own limit: it waited long enough once. The engine decides whether the whole request goes out again.
          if (patience.ranOut()) throw err
          lastError = (err as Error).message
          if (attempt < MAX_RETRIES) {
            const delay = retryDelay(attempt, { baseDelayMs: BASE_DELAY_MS, maxDelayMs: MAX_DELAY_MS })
            patience.rest()
            yield again(lastError, attempt + 1, MAX_RETRIES, delay)
            try { await sleep(delay, req.signal) } catch { break }
            continue
          }
          yield { type: 'error', message: `Model request failed after ${MAX_RETRIES + 1} attempts: ${lastError}` }
          return
        }

        if (response.ok) break

        const status = response.status
        const text = await response.text().catch(() => '')

        if (isRetryable(status) && attempt < MAX_RETRIES) {
          const retryAfter = parseRetryAfter(response)
          const delay = retryAfter ?? retryDelay(attempt, { baseDelayMs: BASE_DELAY_MS, maxDelayMs: MAX_DELAY_MS })
          lastError = `${status}: ${text.slice(0, 500)}`
          patience.rest()
          yield again(lastError, attempt + 1, MAX_RETRIES, delay)
          try { await sleep(delay, req.signal) } catch { break }
          continue
        }

        // Three things a server may not take, each tried once the other way.
        if (status === 400 || status === 422) {
          const about = /reasoning|thinking/i.test(text)
          if (about && thinkingBack === 'as-sent') {
            // DeepSeek wants it on every answer, also on those from before this model; others know no such field.
            thinkingBack = /must|missing|required|passed? back/i.test(text) ? 'always' : 'never'
            body['messages'] = messages()
            continue
          }
          if (room > NORMAL_ROOM && body['max_tokens'] === room && /max_tokens|max(?:imum)? (?:output|completion)|too (?:large|long)/i.test(text)) {
            room = NORMAL_ROOM
            body['max_tokens'] = room
            continue
          }
        }

        // Parse structured error message from the response
        const errorMsg = parseErrorMessage(status, text)
        yield { type: 'error', message: errorMsg }
        return
      }

      if (!response || !response.ok) {
        yield { type: 'error', message: `Model request failed: ${lastError || 'unknown error'}` }
        return
      }

      let content = ''
      let thought = ''
      let field: OpenThinking['field'] = 'reasoning_content'
      const details: Array<Record<string, unknown>> = []
      let cut = false
      let usage: NormalizedUsage | null = null
      const calls = new Map<string, { id: string; name: string; arguments: string }>()
      let lastCallKey: string | undefined

      for await (const payload of readSSE(response, patience.heard)) {
        let chunk: {
          choices?: Array<{
            delta?: {
              content?: string
              reasoning_content?: string
              /** OpenRouter's name for the same, with a structured form beside it. */
              reasoning?: string
              reasoning_details?: Array<Record<string, unknown>>
              tool_calls?: Array<{ index?: number; id?: string; function?: { name?: string; arguments?: string } }>
            }
            finish_reason?: string | null
          }>
          usage?: {
            prompt_tokens?: number
            completion_tokens?: number
            total_tokens?: number
            prompt_tokens_details?: { cached_tokens?: number }
            prompt_cache_hit_tokens?: number
            completion_tokens_details?: { reasoning_tokens?: number }
          }
          error?: { message?: string; type?: string }
        }
        try {
          chunk = JSON.parse(payload)
        } catch {
          continue
        }
        if (chunk.error) {
          yield { type: 'error', message: chunk.error.message ?? 'unknown provider error' }
          return
        }

        if (chunk.usage) {
          usage = normalizeUsage({
            totalInput: chunk.usage.prompt_tokens,
            // DeepSeek has a name of its own for it.
            cachedInput: chunk.usage.prompt_tokens_details?.cached_tokens ?? chunk.usage.prompt_cache_hit_tokens,
            output: chunk.usage.completion_tokens,
            source: 'provider',
          })
        }

        const choice = chunk.choices?.[0]
        if (!choice) continue
        const delta = choice.delta

        if (choice.finish_reason === 'length') cut = true

        // The model's thinking, where the server shows it.
        const more = delta?.reasoning_content || delta?.reasoning
        if (more) {
          if (!delta?.reasoning_content) field = 'reasoning'
          thought += more
          yield { type: 'thinking', text: more }
        }
        if (Array.isArray(delta?.reasoning_details)) joinDetails(details, delta.reasoning_details)

        if (delta?.content) {
          content += delta.content
          yield { type: 'text', delta: delta.content }
        }
        for (const tc of delta?.tool_calls ?? []) {
          // OpenAI numbers parallel calls with `index` and streams each one in pieces.
          // Gemini's compatible endpoint sends every call whole, with its own id and no
          // index — keying on the missing index would glue them into one unknown tool.
          let key: string
          if (typeof tc.index === 'number') key = `i${tc.index}`
          else if (tc.id) key = `id:${tc.id}`
          else key = lastCallKey ?? 'i0'
          lastCallKey = key
          const existing = calls.get(key) ?? { id: tc.id ?? `call_${calls.size}`, name: '', arguments: '' }
          if (tc.id) existing.id = tc.id
          if (tc.function?.name) existing.name += tc.function.name
          if (tc.function?.arguments) existing.arguments += tc.function.arguments
          calls.set(key, existing)
        }
      }

      const result: AssistantTurn = {
        content,
        toolCalls: [...calls.values()]
          .filter((c) => c.name)
          .map((c) => ({ id: c.id, name: c.name, arguments: c.arguments || '{}' })),
        ...(thought || details.length ? { reasoning: [{ type: 'open_thinking', model, field, text: thought, ...(details.length ? { details } : {}) } satisfies OpenThinking] } : {}),
        ...(cut ? { cut: true as const } : {}),
      }
      if (cut && thought && room === NORMAL_ROOM) room = MORE_ROOM
      yield { type: 'done', result, usage: usage ?? emptyUsage('provider') }
    }),
  }
}

/** Parse a provider error response into a human-readable message. */
function parseErrorMessage(status: number, body: string): string {
  try {
    const parsed = JSON.parse(body) as { error?: { message?: string; type?: string; code?: string } }
    if (parsed.error?.message) {
      const type = parsed.error.type ? ` (${parsed.error.type})` : ''
      return `Model error ${status}${type}: ${parsed.error.message}`
    }
  } catch { /* not JSON */ }

  const statusMessages: Record<number, string> = {
    400: 'Bad request — check model name and parameters',
    401: 'Invalid API key — check your configuration',
    403: 'Access denied — your API key may lack permissions for this model',
    404: 'Model not found — check the model name in your configuration',
    429: 'Rate limited — too many requests, try again later',
    500: 'Internal server error at the provider',
    502: 'Bad gateway — the provider may be temporarily unavailable',
    503: 'Service unavailable — the provider is overloaded',
  }
  const hint = statusMessages[status] ?? 'unexpected error'
  return `Model error ${status}: ${hint}. ${body.slice(0, 500)}`
}
